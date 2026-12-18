declare const require: (mod: string) => any;
declare const __dirname: string;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbQuery } from '../src/db/client';
import {
  ensureDatabaseReady,
  EXPECTED_BASELINE_TABLES,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_storage_enforce_test_cache';

let workerProc: any = null;

function startWorker(cliPath: string, dbDir: string) {
  const { spawn } = require('child_process');
  const readline = require('readline');
  workerProc = spawn(cliPath, ['db_worker', dbDir], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const pending: Array<{
    resolve: (v: Record<string, unknown>) => void;
    reject: (e: Error) => void;
  }> = [];
  const rl = readline.createInterface({ input: workerProc.stdout });
  rl.on('line', (line: string) => {
    const item = pending.shift();
    if (!item) return;
    try {
      item.resolve(JSON.parse(line));
    } catch (err) {
      item.reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return (cmd: TestDbWorkerOp): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      workerProc.stdin.write(`${JSON.stringify(cmd)}\n`);
    });
}

beforeAll(() => {
  const { existsSync, mkdirSync } = require('fs');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_PATH_SAFE()}`);
  }
  function CLI_PATH_SAFE() {
    return CLI_BIN;
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_DB_DIR));
  resetMigrationRunnerCacheForTests();
});

afterAll(async () => {
  try {
    await purgeAllUserData();
  } catch {
    // Ignore
  }
  if (workerProc) {
    try {
      workerProc.stdin.write('{"op":"quit"}\n');
      workerProc.kill();
    } catch {
      // Ignore
    }
    workerProc = null;
  }
  setTestDbWorkerExecutor(null);
});

function walkFiles(dir: string): string[] {
  const { readdirSync, statSync } = require('fs');
  const path = require('path');
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (entry === 'build' || entry === 'node_modules' || entry === 'Pods') {
      continue;
    }
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|kt|java|swift|m|mm|h|cpp)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe('Zero-KV, Zero-JSON-Blob & Static Storage Ban Enforcement', () => {
  test('source tree and native wrappers contain zero banned KV/non-SQLite APIs or legacy helpers', () => {
    const path = require('path');
    const fs = require('fs');
    const root = path.resolve(__dirname, '..');

    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const bannedPkg of [
      '@react-native-async-storage/async-storage',
      'react-native-mmkv',
      'react-native-keychain',
      'expo-secure-store',
      'expo-sqlite',
      'react-native-fs',
    ]) {
      expect(allDeps[bannedPkg]).toBeUndefined();
    }

    const targets = [
      ...walkFiles(path.join(root, 'src')),
      ...walkFiles(path.join(root, 'android', 'app', 'src')),
      ...walkFiles(path.join(root, 'ios', 'AstroChat')),
      ...walkFiles(path.join(root, 'cpp')),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
    ].filter(p => fs.existsSync(p));

    const bannedCodePatterns = [
      /\bAsyncStorage\b/,
      /\bMMKV\b/,
      /\bSecureStore\b/,
      /\blocalStorage\b/,
      /\bSharedPreferences\b/,
      /\bRNFS\b/,
      /\bexecUserStorageOp\b/,
      /\bexecUserSqlJson\b/,
      /\bchatDbExecuteJson\b/,
      /\bensureUserSchemaMigrated\b/,
      /\bprofileStorage\b/,
      /\bchatStorage\b/,
    ];

    for (const filePath of targets) {
      // client.ts & nativeEngine.ts intentionally use paramsJson/opsJson JSI transport strings
      const content = fs.readFileSync(filePath, 'utf8');
      for (const pat of bannedCodePatterns) {
        expect({ filePath, match: pat.exec(content)?.[0] ?? null }).toEqual({
          filePath,
          match: null,
        });
      }
    }

    // Legacy files must be physically deleted
    expect(fs.existsSync(path.join(root, 'src/services/profileStorage.ts'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/services/chatStorage.ts'))).toBe(false);
  });

  test('live sqlite_master contains exact 10 normalized tables with zero key/value or *_json columns', async () => {
    await purgeAllUserData();
    resetMigrationRunnerCacheForTests();
    const boot = await ensureDatabaseReady();
    expect(boot.status).toBe('ready');

    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
    );
    expect(tables.map(t => t.name)).toEqual(EXPECTED_BASELINE_TABLES);

    for (const tbl of tables) {
      const cols = await dbQuery<{ name: string }>(`PRAGMA table_info(${tbl.name})`);
      for (const c of cols) {
        const lower = c.name.toLowerCase();
        expect(lower).not.toBe('key');
        expect(lower).not.toBe('value');
        expect(lower).not.toBe('value_type');
        expect(lower.endsWith('_json')).toBe(false);
        expect(lower.includes('payload')).toBe(false);
        expect(lower.includes('blob')).toBe(false);
      }
    }
  });
});
