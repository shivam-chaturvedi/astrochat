declare const require: (mod: string) => any;
import { exportAllUserDataJson, purgeAllUserData } from '../src/db/exportAndPurge';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import { dbQuery } from '../src/db/client';
import {
  DEFAULT_APP_SETTINGS,
  loadSettings,
  updateSettings,
} from '../src/db/repositories/settingsRepository';
import {
  setTestCliExecutor,
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';
import {
  computeCoreKundli,
  ensureAnalysisSubTabComputed,
} from '../src/engine/kundliEngine';
import { computeHoroscopeForHorizon } from '../src/engine/horoscopeEngine';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_horoscope_storage_test_cache';

let workerProc: any = null;

function createWorkerBridge(cliPath: string, dbDir: string) {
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
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestCliExecutor(args => {
    const out = execFileSync(CLI_BIN, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(out.trim());
  });
  setTestDbWorkerExecutor(createWorkerBridge(CLI_BIN, TEST_DB_DIR));
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady();
});

afterAll(async () => {
  try {
    await purgeAllUserData();
  } catch {
    // Ignore cleanup errors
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
  setTestCliExecutor(null);
});

function makeGoldenProfile(): KundliProfile {
  return {
    id: 'golden_jaipur_1990',
    initials: 'GJ',
    name: 'Golden Probe',
    dateOfBirth: '15 May 1990',
    timeOfBirth: '08:30:00',
    birthplace: 'Jaipur',
    region: 'Rajasthan, India',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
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
}

describe('H7 & H9: Typed Horoscope Settings, Zero Horoscope Persistence, Export/Purge & Golden Guardrails', () => {
  test('persists typed Horoscope settings in app_settings without storing any Horoscope output in SQLite', async () => {
    await purgeAllUserData();
    const initial = await loadSettings();
    expect(initial.useAstronomicalSunrise).toBe(DEFAULT_APP_SETTINGS.useAstronomicalSunrise);

    const updated = await updateSettings({
      useAstronomicalSunrise: false,
      weekMode: 'rolling_7d',
      minPanchangaOverlapMin: 0,
    });
    expect(updated.useAstronomicalSunrise).toBe(false);
    expect(updated.weekMode).toBe('rolling_7d');
    expect(updated.minPanchangaOverlapMin).toBe(0);

    const prof = makeGoldenProfile();
    const core = await computeCoreKundli(prof);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');
    await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });

    // Zero Horoscope cache tables or rows exist in SQLite
    const tables = await dbQuery<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%horoscope%'`,
    );
    expect(tables).toHaveLength(0);

    const exported = JSON.parse(await exportAllUserDataJson());
    expect(exported.horoscopeCache).toBeUndefined();
    expect(exported.appSettings.use_astronomical_sunrise).toBe(0);
    expect(exported.appSettings.week_mode).toBe('rolling_7d');
  }, 30000);

  test('verifies Golden end-to-end Daily Horoscope contract & copy guardrails', async () => {
    const prof = makeGoldenProfile();
    const core = await computeCoreKundli(prof);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');
    const daily = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });

    expect(daily.activeDashaLabel.length).toBeGreaterThan(3);
    expect(daily.ephemModeUsed).toBe('SEFLG_MOSEPH');
    expect(daily.disclaimer).toContain('Swiss Ephemeris');

    const healthBlob = `${daily.categories.health.summaryText} ${daily.categories.health.factors.map(f => f.detail).join(' ')}`.toLowerCase();
    expect(healthBlob).not.toMatch(/cancer|diabetes|tumor|diagnosis|prescrib/);

    const relBlob = `${daily.categories.relationships.summaryText} ${daily.categories.relationships.factors.map(f => f.detail).join(' ')}`.toLowerCase();
    expect(relBlob).not.toMatch(/manglik|kuja dosha|kaal sarp/);

    const fullStr = JSON.stringify(daily).toLowerCase();
    expect(fullStr).not.toMatch(/lucky number|lucky color/);
  }, 30000);
});
