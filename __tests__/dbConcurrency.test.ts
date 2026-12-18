declare const require: (mod: string) => any;
import {
  _unsafeTestDbHooks,
  dbQuery,
  purgeAllDatabaseFiles,
  runInTransaction,
} from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import { createAndActivate } from '../src/db/repositories/profileRepository';
import { updateSettings } from '../src/db/repositories/settingsRepository';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_db_concurrency_test_cache';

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
  const { existsSync, mkdirSync } = require('fs');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_DB_DIR));
  await purgeAllDatabaseFiles();
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady({ devResetOverrideForTest: true });
});

afterAll(async () => {
  try {
    await _unsafeTestDbHooks.dispatchWorker({
      op: 'set_watchdog_ttl_ms',
      ttlMs: 10000,
    });
    await purgeAllDatabaseFiles();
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

describe('Whole-Transaction FIFO Serialization, txToken Guard & Orphaned-Tx Recovery', () => {
  test('serializes concurrent Promise.all writes & reads without SQLITE_BUSY or interleaved BEGIN', async () => {
    const tasks: Array<Promise<unknown>> = [];
    for (let i = 0; i < 12; i++) {
      tasks.push(
        createAndActivate({
          name: `Concurrent ${i}`,
          dateOfBirth: '1994-03-01',
          timeOfBirth: '11:42:00',
          birthplaceName: 'Jaipur',
          latitude: 26.9124,
          longitude: 75.7873,
          timezoneIana: 'Asia/Kolkata',
        }),
      );
      tasks.push(
        updateSettings({
          ayanamsa: i % 2 === 0 ? 'lahiri' : 'raman',
          weekMode: i % 2 === 0 ? 'iso_mon' : 'rolling_7d',
        }),
      );
      tasks.push(dbQuery('SELECT COUNT(*) AS cnt FROM kundli_profiles'));
    }
    await Promise.all(tasks);

    const activeRows = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles WHERE is_active = 1',
    );
    expect(Number(activeRows[0].cnt)).toBe(1);
  });

  test('rolls back failed transaction atomically and rejects out-of-band queries during open txToken', async () => {
    const before = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles',
    );
    await expect(
      runInTransaction(async tx => {
        await tx.exec(
          `INSERT INTO kundli_profiles (
            id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
            latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
            manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
          ) VALUES ('p_tx_rollback', 'Rollback Probe', '1990-01-01', '10:00:00', 'Delhi', '', 'IN',
            28.6, 77.2, 'Asia/Kolkata', 'exact', 0, NULL, 0, 0, 1000, 1000)`,
        );
        throw new Error('INTENTIONAL_ABORT');
      }),
    ).rejects.toThrow('INTENTIONAL_ABORT');

    const after = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles',
    );
    expect(after[0].cnt).toBe(before[0].cnt);

    // Out-of-band bypass attempt without txToken must throw TX_LEASE_VIOLATION
    const txToken = await _unsafeTestDbHooks.rawBeginTx();
    await expect(
      _unsafeTestDbHooks.rawQuery('SELECT 1', [], ''),
    ).rejects.toThrow('TX_LEASE_VIOLATION');
    await _unsafeTestDbHooks.rawRollbackTx(txToken);
    // Idempotent second rollback succeeds cleanly
    await expect(_unsafeTestDbHooks.rawRollbackTx(txToken)).resolves.toBeUndefined();
  });

  test('orphaned transaction recovers on simulate_invalidate (Module teardown / init) and watchdog expiry', async () => {
    const before = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles',
    );

    // 1. Open transaction, insert row without commit, then simulate JS reload / invalidate()
    const tok1 = await _unsafeTestDbHooks.rawBeginTx();
    await _unsafeTestDbHooks.rawExec(
      `INSERT INTO kundli_profiles (
        id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
        latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
        manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
      ) VALUES ('p_orphan_1', 'Orphan 1', '1992-05-05', '12:00:00', 'Mumbai', '', 'IN',
        19.07, 72.87, 'Asia/Kolkata', 'exact', 0, NULL, 0, 0, 1000, 1000)`,
      [],
      tok1,
    );
    await _unsafeTestDbHooks.dispatchWorker({ op: 'simulate_invalidate' });

    const afterReload = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles',
    );
    expect(afterReload[0].cnt).toBe(before[0].cnt);

    // 2. Watchdog expiry clears hung transaction lease cleanly
    await _unsafeTestDbHooks.dispatchWorker({
      op: 'set_watchdog_ttl_ms',
      ttlMs: 80,
    });
    const tok2 = await _unsafeTestDbHooks.rawBeginTx();
    await _unsafeTestDbHooks.rawExec(
      `INSERT INTO kundli_profiles (
        id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
        latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
        manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
      ) VALUES ('p_orphan_2', 'Orphan 2', '1992-05-05', '12:00:00', 'Mumbai', '', 'IN',
        19.07, 72.87, 'Asia/Kolkata', 'exact', 0, NULL, 0, 0, 1000, 1000)`,
      [],
      tok2,
    );
    await new Promise<void>(r => setTimeout(() => r(), 120));
    const afterWatchdog = await dbQuery<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM kundli_profiles',
    );
    expect(afterWatchdog[0].cnt).toBe(before[0].cnt);
  });
});
