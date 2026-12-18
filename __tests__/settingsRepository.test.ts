declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbQuery } from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  DEFAULT_APP_SETTINGS,
  hasCalculationSettingsChange,
  loadSettings,
  updateSettings,
} from '../src/db/repositories/settingsRepository';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_settings_repo_test_cache';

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
  await purgeAllUserData();
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady({ devResetOverrideForTest: true });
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

describe('Typed Single-Row app_settings Repository', () => {
  test('enforces id = 1 typed defaults, persists calculation/horoscope/theme fields, and rejects invalid values', async () => {
    const initial = await loadSettings();
    expect(initial.ayanamsa).toBe(DEFAULT_APP_SETTINGS.ayanamsa);
    expect(initial.nodeMode).toBe('mean');
    expect(initial.weekMode).toBe('iso_mon');
    expect(initial.useAstronomicalSunrise).toBe(true);
    expect(initial.minPanchangaOverlapMin).toBe(60);
    expect(initial.themePreference).toBe('dark');
    expect(initial.dailyHoroscope).toBe(DEFAULT_APP_SETTINGS.dailyHoroscope);
    expect(initial.dashaTransitions).toBe(DEFAULT_APP_SETTINGS.dashaTransitions);
    expect(initial.planetaryTransits).toBe(DEFAULT_APP_SETTINGS.planetaryTransits);
    expect(initial.significantPeriods).toBe(DEFAULT_APP_SETTINGS.significantPeriods);
    expect(initial.quietHoursStartMin).toBe(22 * 60);
    expect(initial.quietHoursEndMin).toBe(7 * 60);

    const updated = await updateSettings({
      ayanamsa: 'kp',
      nodeMode: 'true',
      weekMode: 'rolling_7d',
      useAstronomicalSunrise: false,
      minPanchangaOverlapMin: 0,
      themePreference: 'light',
      dailyHoroscope: false,
      quietHoursStartMin: 21 * 60,
      quietHoursEndMin: 8 * 60,
    });

    expect(updated.ayanamsa).toBe('kp');
    expect(updated.nodeMode).toBe('true');
    expect(updated.weekMode).toBe('rolling_7d');
    expect(updated.useAstronomicalSunrise).toBe(false);
    expect(updated.minPanchangaOverlapMin).toBe(0);
    expect(updated.themePreference).toBe('light');
    expect(updated.dailyHoroscope).toBe(false);
    expect(updated.quietHoursStartMin).toBe(21 * 60);
    expect(updated.quietHoursEndMin).toBe(8 * 60);

    // Re-read raw SQLite row cleanly
    const rawRows = await dbQuery<{
      id: number;
      ayanamsa: string;
      use_astronomical_sunrise: number;
    }>('SELECT id, ayanamsa, use_astronomical_sunrise FROM app_settings');
    expect(rawRows).toHaveLength(1);
    expect(rawRows[0].ayanamsa).toBe('kp');
    expect(rawRows[0].use_astronomical_sunrise).toBe(0);

    expect(hasCalculationSettingsChange({ ayanamsa: 'raman' })).toBe(true);
    expect(hasCalculationSettingsChange({ themePreference: 'dark' })).toBe(false);

    // CHECK & validation enforcement
    await expect(
      updateSettings({ minPanchangaOverlapMin: 30 as any }),
    ).rejects.toThrow();
    await expect(
      updateSettings({ ayanamsa: 'invalid_ayanamsa' as any }),
    ).rejects.toThrow();
    await expect(
      updateSettings({ quietHoursStartMin: 1500 }),
    ).rejects.toThrow();
  });
});
