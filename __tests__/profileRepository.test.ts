declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbQuery } from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  createAndActivate,
  deleteProfile,
  getActiveProfile,
  listProfiles,
  setActiveProfile,
  updateProfile,
} from '../src/db/repositories/profileRepository';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  setTestCliExecutor,
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';
import { computeInitials, formatCoordsDisplay, formatYmdToDisplay } from '../src/utils/timeNormalization';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_profile_repo_test_cache';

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
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestCliExecutor(args => {
    const out = execFileSync(CLI_BIN, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 8,
    });
    return JSON.parse(out.trim());
  });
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
  setTestCliExecutor(null);
});

describe('ProfileRepository Pure Source Persistence & Dynamic Chart Reconstruction', () => {
  test('enforces single active profile via two-step swap, promotes next on delete, and avoids storing initials or charts', async () => {
    const p1 = await createAndActivate({
      name: 'Rao Ex118',
      dateOfBirth: '08 Mar 1967',
      timeOfBirth: '17:40:00',
      birthplaceName: 'Jodhpur',
      region: 'Rajasthan, India',
      countryCode: 'IN',
      latitude: 26.3,
      longitude: 73.066667,
      timezoneIana: 'Asia/Kolkata',
    });
    const p2 = await createAndActivate({
      name: 'Meera Sharma',
      dateOfBirth: '1994-03-01',
      timeOfBirth: '11:42:00',
      birthplaceName: 'Jaipur',
      region: 'Rajasthan, India',
      countryCode: 'IN',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
    });

    expect((await getActiveProfile())?.id).toBe(p2.id);
    await setActiveProfile(p1.id);
    expect((await getActiveProfile())?.id).toBe(p1.id);

    // Schema column check: zero initials or computed chart columns
    const cols = await dbQuery<{ name: string }>('PRAGMA table_info(kundli_profiles)');
    const colNames = cols.map(c => c.name);
    expect(colNames).not.toContain('initials');
    expect(colNames).not.toContain('moon_sign');
    expect(colNames).not.toContain('lagna_sign');
    expect(colNames).not.toContain('input_hash');
    expect(computeInitials(p1.name)).toBe('RE');

    // Update profile metadata cleanly
    const updatedP1 = await updateProfile(p1.id, {
      name: 'Rao Updated',
      dateOfBirth: '08 Mar 1967',
      timeOfBirth: '17:40:00',
      birthplaceName: 'Jodhpur',
      region: 'Rajasthan, India',
      countryCode: 'IN',
      latitude: 26.3,
      longitude: 73.066667,
      timezoneIana: 'Asia/Kolkata',
    });
    expect(updatedP1?.name).toBe('Rao Updated');

    // Deleting active p1 promotes p2 automatically; deleting p2 leaves null
    const del1 = await deleteProfile(p1.id);
    expect(del1.deleted).toBe(true);
    expect(del1.nextActiveProfileId).toBe(p2.id);
    expect((await getActiveProfile())?.id).toBe(p2.id);

    const del2 = await deleteProfile(p2.id);
    expect(del2.nextActiveProfileId).toBeNull();
    expect(await listProfiles()).toHaveLength(0);
  });

  test('re-opening persisted birth source reconstructs identical dynamic D1, D9, and Dashas', async () => {
    const refNow = new Date('2026-06-15T12:00:00Z');
    const saved = await createAndActivate({
      name: 'Reproduction Check',
      dateOfBirth: '15 May 1990',
      timeOfBirth: '08:30:00',
      birthplaceName: 'Jaipur',
      region: 'Rajasthan, India',
      countryCode: 'IN',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
    });
    const toUiProfile = (src: typeof saved): KundliProfile => ({
      id: src.id,
      initials: computeInitials(src.name),
      name: src.name,
      dateOfBirth: formatYmdToDisplay(src.dateOfBirth),
      timeOfBirth: src.timeOfBirth,
      birthplace: src.birthplaceName,
      region: src.region,
      countryCode: src.countryCode ?? undefined,
      coords: formatCoordsDisplay(src.latitude, src.longitude),
      latitude: src.latitude,
      longitude: src.longitude,
      timezone: src.timezoneIana,
      birthTimeConfidence: src.birthTimeConfidence,
      birthTimeUncertaintyMinutes: src.birthTimeUncertaintyMin,
      manualUtcOffsetMinutes: src.manualUtcOffsetMin,
      dstFold: src.dstFold,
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
    });

    const firstBundle = await computeCoreKundli(toUiProfile(saved), {
      bypassCache: true,
      refNowDate: refNow,
    });
    const reloaded = await getActiveProfile();
    expect(reloaded).not.toBeNull();
    const secondBundle = await computeCoreKundli(toUiProfile(reloaded!), {
      bypassCache: true,
      refNowDate: refNow,
    });

    expect(secondBundle.lagnaLon).toBeCloseTo(firstBundle.lagnaLon, 9);
    expect(secondBundle.divisionalCharts.D9.ascSignIndex).toBe(
      firstBundle.divisionalCharts.D9.ascSignIndex,
    );
    expect(secondBundle.dashaSummary).toBe(firstBundle.dashaSummary);
  });
});
