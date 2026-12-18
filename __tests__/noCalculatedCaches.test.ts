declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbQuery } from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import { createAndActivate } from '../src/db/repositories/profileRepository';
import { createConversation, appendTurn } from '../src/db/repositories/chatRepository';
import { computeCoreKundli, ensureAnalysisSubTabComputed } from '../src/engine/kundliEngine';
import { computeHoroscopeForHorizon } from '../src/engine/horoscopeEngine';
import {
  setTestCliExecutor,
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import { computeInitials, formatCoordsDisplay, formatYmdToDisplay } from '../src/utils/timeNormalization';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_no_caches_purge_test';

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

beforeAll(async () => {
  const { existsSync, mkdirSync, copyFileSync } = require('fs');
  const path = require('path');
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  const placesSrc = '/tmp/astro_build_cache/astro_places.sqlite';
  const placesDst = path.join(TEST_DB_DIR, 'astro_places.sqlite');
  if (existsSync(placesSrc) && !existsSync(placesDst)) {
    copyFileSync(placesSrc, placesDst);
  }
  setTestCliExecutor(args => {
    const rewritten = args[0] === 'init' ? ['init', TEST_DB_DIR] : args;
    const out = execFileSync(CLI_BIN, rewritten, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(out.trim());
  });
  setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_DB_DIR));
  await purgeAllUserData();
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady({ devResetOverrideForTest: true });
});

afterAll(() => {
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
  setTestCliExecutor(null);
});

describe('Zero Calculated-Report Persistence & Complete Disk File Purge', () => {
  test('computes Kundli, Horoscope, and AI turns with zero report/chart JSON in SQLite, and purges all user files while preserving astro_places.sqlite', async () => {
    const fs = require('fs');
    const path = require('path');

    const src = await createAndActivate({
      name: 'NoCache Probe',
      dateOfBirth: '1994-03-01',
      timeOfBirth: '11:42:00',
      birthplaceName: 'Jaipur',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
    });

    const prof: KundliProfile = {
      id: src.id,
      initials: computeInitials(src.name),
      name: src.name,
      dateOfBirth: formatYmdToDisplay(src.dateOfBirth),
      timeOfBirth: src.timeOfBirth,
      birthplace: src.birthplaceName,
      region: src.region,
      coords: formatCoordsDisplay(src.latitude, src.longitude),
      latitude: src.latitude,
      longitude: src.longitude,
      timezone: src.timezoneIana,
      birthTimeConfidence: src.birthTimeConfidence,
      birthTimeUncertaintyMinutes: src.birthTimeUncertaintyMin,
      settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
      moonSignIndex: 0,
      moonSign: '',
      lagnaSign: '',
      lagnaDegree: '',
      lagnaNakshatra: '',
      moonNakshatra: '',
      sunSign: '',
      sunNakshatra: '',
      dashaSummary: '',
    };

    const core = await computeCoreKundli(prof);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');
    await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });

    const conv = await createConversation(src.id, 'No Blob Chat');
    await appendTurn({
      conversationId: conv.id,
      profileId: src.id,
      userText: 'Career?',
      assistantText: 'Strong 10th house placement.',
      targetDateIso: '2026-06-15',
      categories: ['career'],
    });

    // Ensure ZERO tables named *cache* or prediction_results exist
    const cacheTables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE '%cache%' OR name LIKE '%prediction_result%' OR name = 'kv_store')`,
    );
    expect(cacheTables).toHaveLength(0);

    // Plant residual quarantine & temp export files and verify purgeAllUserData removes them cleanly
    fs.writeFileSync(path.join(TEST_DB_DIR, 'astro_user.corrupt.123.sqlite'), 'corrupt');
    fs.writeFileSync(path.join(TEST_DB_DIR, 'astro_user.export.json'), '{}');

    await purgeAllUserData();

    const remainingFiles = fs.readdirSync(TEST_DB_DIR) as string[];
    expect(remainingFiles.some(f => f.startsWith('astro_user.corrupt.'))).toBe(false);
    expect(remainingFiles.some(f => f.endsWith('.export.json'))).toBe(false);
    // Clean recreated empty DB has 0 profiles/conversations/comparisons
    const cnt = await dbQuery<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM kundli_profiles');
    expect(Number(cnt[0].cnt)).toBe(0);
    // Read-only places reference DB stays intact
    if (fs.existsSync('/tmp/astro_build_cache/astro_places.sqlite')) {
      expect(remainingFiles).toContain('astro_places.sqlite');
    }
  }, 30000);
});
