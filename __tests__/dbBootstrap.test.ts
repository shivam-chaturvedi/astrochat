declare const require: (mod: string) => any;
import {
  dbExec,
  dbQuery,
  execScriptDirect,
  purgeAllDatabaseFiles,
} from '../src/db/client';
import {
  ensureDatabaseReady,
  EXPECTED_BASELINE_TABLES,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  BUNDLED_MIGRATIONS,
  LATEST_SCHEMA_VERSION,
} from '../src/db/migrations';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_db_bootstrap_test_cache';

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
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_DB_DIR));
});

afterAll(async () => {
  try {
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

describe('Database Bootstrap, Dev-Reset & Release Recovery Guards', () => {
  test('fresh install creates all 10 tables, user_version=3, foreign_keys=1, and default app_settings row', async () => {
    await purgeAllDatabaseFiles();
    resetMigrationRunnerCacheForTests();
    const res = await ensureDatabaseReady({ devResetOverrideForTest: true });
    expect(res.status).toBe('ready');
    expect(res.schemaVersion).toBe(LATEST_SCHEMA_VERSION);

    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
    );
    expect(tables.map(t => t.name)).toEqual(EXPECTED_BASELINE_TABLES);

    const uv = await dbQuery<{ user_version: number }>('PRAGMA user_version;');
    expect(Number(uv[0].user_version)).toBe(LATEST_SCHEMA_VERSION);
    const fk = await dbQuery<{ foreign_keys: number }>('PRAGMA foreign_keys;');
    expect(Number(fk[0].foreign_keys)).toBe(1);

    const settings = await dbQuery<{ id: number; ayanamsa: string }>(
      'SELECT id, ayanamsa FROM app_settings',
    );
    expect(settings).toHaveLength(1);
    expect(settings[0].id).toBe(1);
    expect(settings[0].ayanamsa).toBe('lahiri');
  });

  test('dev-reset wipes legacy kv_store/jataks cleanly when devResetOverrideForTest=true, while release mode enters recovery_required without wiping', async () => {
    await purgeAllDatabaseFiles();
    await execScriptDirect(
      `CREATE TABLE kv_store (namespace TEXT, key TEXT, value_json TEXT);
       INSERT INTO kv_store VALUES ('meta', 'profiles_list', '[{"id":"legacy_1"}]');`,
    );

    // Release build mode (!__DEV__) must NEVER wipe on mismatch -> opens recovery_required
    resetMigrationRunnerCacheForTests();
    const relBoot = await ensureDatabaseReady({ devResetOverrideForTest: false });
    expect(relBoot.status).toBe('recovery_required');
    expect(relBoot.recoveryReason).toBe('SCHEMA_BASELINE_MISMATCH');
    const legacyStillThere = await dbQuery<{ key: string }>(
      `SELECT key FROM kv_store`,
    );
    expect(legacyStillThere).toHaveLength(1);

    // Dev build mode (__DEV__) wipes stale legacy DB and recreates clean 9-table baseline
    resetMigrationRunnerCacheForTests();
    const devBoot = await ensureDatabaseReady({ devResetOverrideForTest: true });
    expect(devBoot.status).toBe('dev_reset');
    expect(devBoot.schemaVersion).toBe(LATEST_SCHEMA_VERSION);

    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kv_store'`,
    );
    expect(tables).toHaveLength(0);
  });

  test('enforces downgrade guard and migration checksum mismatch without wiping in non-dev mode', async () => {
    await purgeAllDatabaseFiles();
    resetMigrationRunnerCacheForTests();
    await ensureDatabaseReady({ devResetOverrideForTest: true });

    // Downgrade guard
    await execScriptDirect('PRAGMA user_version = 99;');
    resetMigrationRunnerCacheForTests();
    const dgRes = await ensureDatabaseReady({ devResetOverrideForTest: false });
    expect(dgRes.status).toBe('recovery_required');
    expect(dgRes.recoveryReason).toBe('DB_VERSION_NEWER_THAN_APP');

    // Restore user_version=2 & tamper checksum_sha256
    await execScriptDirect(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION};`);
    await dbExec(
      `UPDATE schema_migrations SET checksum_sha256 = 'tampered_sha' WHERE version = 1`,
    );
    resetMigrationRunnerCacheForTests();
    const csRes = await ensureDatabaseReady({ devResetOverrideForTest: false });
    expect(csRes.status).toBe('recovery_required');
    expect(csRes.recoveryReason).toBe('MIGRATION_CHECKSUM_MISMATCH');
  });

  test('upgrades v1 database to v3 cleanly preserving all profiles, chats, milan comparisons, and settings in both dev and release modes', async () => {
    for (const devMode of [false, true]) {
      await purgeAllDatabaseFiles();
      const v1 = BUNDLED_MIGRATIONS[0];
      await execScriptDirect(
        `${v1.sql}
         INSERT INTO schema_migrations (version, name, checksum_sha256, app_version, execution_ms, applied_at)
         VALUES (1, '${v1.name}', '${v1.checksumSha256}', '0.0.1', 5, 1700000000000);
         UPDATE app_settings
            SET ayanamsa = 'kp', node_mode = 'true', theme_preference = 'light', updated_at = 1700000000000
          WHERE id = 1;
         INSERT INTO kundli_profiles (
           id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
           latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
           manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
         ) VALUES (
           'prof_v1', 'Aarav V1', '1994-05-12', '08:30:00', 'Jaipur', 'Rajasthan', 'IN',
           26.9124, 75.7873, 'Asia/Kolkata', 'exact', 0, NULL, 0, 1, 1700000000000, 1700000000000
         );
         INSERT INTO ai_conversations (id, profile_id, title, created_at, updated_at)
         VALUES ('conv_v1', 'prof_v1', 'Career Question', 1700000000000, 1700000000000);
         INSERT INTO ai_messages (id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at)
         VALUES ('msg_v1', 'conv_v1', 'prof_v1', 'user', 'How is my career?', 'text', '2026-06-15', 1, 1700000000000);
         INSERT INTO milan_comparisons (
           id, cache_key, ayanamsa, node_mode, house_system, raw_total_score, adjusted_total_score,
           verdict_label, verdict_tone, created_at, updated_at
         ) VALUES (
           'milan_v1', 'cache_v1', 'lahiri', 'mean', 'whole_sign', 24.5, 24.5, 'Good', 'good', 1700000000000, 1700000000000
         );
         INSERT INTO milan_comparison_partners (
           comparison_id, slot, role, profile_id, name, date_of_birth, time_of_birth, birthplace_name,
           region, country_code, latitude, longitude, timezone_iana, birth_time_confidence,
           birth_time_uncertainty_min, manual_utc_offset_min, dst_fold
         ) VALUES (
           'milan_v1', 1, 'groom', 'prof_v1', 'Aarav V1', '1994-05-12', '08:30:00', 'Jaipur',
           'Rajasthan', 'IN', 26.9124, 75.7873, 'Asia/Kolkata', 'exact', 0, NULL, 0
         );
         INSERT INTO notifications (
           id, profile_id, notification_type, title, body, delivery_status, scheduled_at, dedupe_key, created_at
         ) VALUES (
           'notif_v1', 'prof_v1', 'daily_horoscope', 'Daily', 'Old body', 'pending', 1700000000000, 'dedupe_1', 1700000000000
         );
         PRAGMA user_version = 1;`,
      );

      resetMigrationRunnerCacheForTests();
      const res = await ensureDatabaseReady({ devResetOverrideForTest: devMode });
      expect(res.status).toBe('ready');
      expect(res.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
      const migrations = await dbQuery<{ version: number }>(
        'SELECT version FROM schema_migrations ORDER BY version ASC',
      );
      expect(migrations.map(m => Number(m.version))).toEqual([1, 2, 3]);

      const tables = await dbQuery<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
      );
      expect(tables.map(t => t.name)).toEqual(EXPECTED_BASELINE_TABLES);

      const profs = await dbQuery<{ id: string; name: string }>('SELECT id, name FROM kundli_profiles');
      expect(profs).toEqual([{ id: 'prof_v1', name: 'Aarav V1' }]);
      const msgs = await dbQuery<{ id: string }>('SELECT id FROM ai_messages');
      expect(msgs).toEqual([{ id: 'msg_v1' }]);
      const milan = await dbQuery<{ id: string }>('SELECT id FROM milan_comparisons');
      expect(milan).toEqual([{ id: 'milan_v1' }]);
      const settings = await dbQuery<{ ayanamsa: string; node_mode: string; theme_preference: string }>(
        'SELECT ayanamsa, node_mode, theme_preference FROM app_settings WHERE id = 1',
      );
      expect(settings).toEqual([{ ayanamsa: 'kp', node_mode: 'true', theme_preference: 'light' }]);
    }
  });

  test('upgrades v2 database to v3 cleanly preserving profiles/settings and creating notifications table', async () => {
    await purgeAllDatabaseFiles();
    const v1 = BUNDLED_MIGRATIONS[0];
    const v2 = BUNDLED_MIGRATIONS[1];
    await execScriptDirect(
      `${v1.sql}
       ${v2.sql}
       INSERT INTO schema_migrations (version, name, checksum_sha256, app_version, execution_ms, applied_at)
       VALUES (1, '${v1.name}', '${v1.checksumSha256}', '0.0.1', 5, 1700000000000),
              (2, '${v2.name}', '${v2.checksumSha256}', '0.0.2', 5, 1700000000001);
       INSERT INTO kundli_profiles (
         id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
         latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
         manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
       ) VALUES (
         'prof_v2', 'Meera V2', '1996-08-21', '14:15:00', 'Pune', 'Maharashtra', 'IN',
         18.5204, 73.8567, 'Asia/Kolkata', 'exact', 0, NULL, 0, 1, 1700000000000, 1700000000000
       );
       PRAGMA user_version = 2;`,
    );

    resetMigrationRunnerCacheForTests();
    const res = await ensureDatabaseReady({ devResetOverrideForTest: false });
    expect(res.status).toBe('ready');
    expect(res.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    const profs = await dbQuery<{ id: string }>('SELECT id FROM kundli_profiles');
    expect(profs).toEqual([{ id: 'prof_v2' }]);
    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notifications'`,
    );
    expect(tables).toEqual([{ name: 'notifications' }]);
  });

  test('quarantines corrupt database file (capped at 1) and recreates fresh baseline', async () => {
    const fs = require('fs');
    const path = require('path');
    await purgeAllDatabaseFiles();

    // Re-init DB dir after writing corrupt header
    await _writeCorruptDb();

    async function _writeCorruptDb() {
      const worker = require('../src/services/nativeEngine').getTestDbWorkerExecutor();
      fs.writeFileSync(
        path.join(TEST_DB_DIR, 'astro_user.sqlite'),
        'NOT_A_VALID_SQLITE_HEADER_CORRUPT_DATA',
        'utf8',
      );
      await worker({ op: 'reinit', dbDir: TEST_DB_DIR });
    }

    resetMigrationRunnerCacheForTests();
    const recBoot = await ensureDatabaseReady({ devResetOverrideForTest: false });
    expect(recBoot.status).toBe('recovered_corrupt');
    const corruptFiles = fs
      .readdirSync(TEST_DB_DIR)
      .filter((f: string) => f.startsWith('astro_user.corrupt.'));
    expect(corruptFiles.length).toBe(1);

    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
    );
    expect(tables.map(t => t.name)).toEqual(EXPECTED_BASELINE_TABLES);
  });
});
