declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbQuery } from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  deleteComparisonById,
  listRecentComparisons,
  recalculateAndUpdateComparison,
  upsertComparison,
} from '../src/db/repositories/milanRepository';
import {
  createAndActivate,
  deleteProfile,
  updateProfile,
} from '../src/db/repositories/profileRepository';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_milan_repo_test_cache';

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

describe('MilanRepository Normalized Persistence, Conflict Safety & Profile Snapshots', () => {
  test('reuses existing id and skips partner inserts on cache_key conflict, preserves snapshot names, and enforces 50-row FIFO cap', async () => {
    const p1 = await createAndActivate({
      name: 'Partner One',
      dateOfBirth: '1991-02-14',
      timeOfBirth: '09:15:00',
      birthplaceName: 'Jaipur',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
    });

    const first = await upsertComparison({
      cacheKey: 'pair_cache_key_1',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 'whole_sign',
      symmetricMode: false,
      vashyaVariant: 'astroyogi',
      bhakootStrictD9: false,
      nadiLenientPada: false,
      includeHouse2InKuja: true,
      rawTotalScore: 24,
      adjustedTotalScore: 28,
      verdictLabel: 'Good Match',
      verdictTone: 'good',
      partners: [
        {
          slot: 1,
          role: 'groom',
          profileId: p1.id,
          name: p1.name,
          dateOfBirth: p1.dateOfBirth,
          timeOfBirth: p1.timeOfBirth,
          birthplaceName: p1.birthplaceName,
          latitude: p1.latitude,
          longitude: p1.longitude,
          timezoneIana: p1.timezoneIana,
        },
        {
          slot: 2,
          role: 'bride',
          profileId: null,
          name: 'Manual Bride',
          dateOfBirth: '1993-07-20',
          timeOfBirth: '16:40:00',
          birthplaceName: 'Udaipur',
          latitude: 24.5854,
          longitude: 73.7125,
          timezoneIana: 'Asia/Kolkata',
        },
      ],
    });

    // Re-running identical cache_key must return exact same ID and keep exactly 2 partner rows (Adjustment 2)
    const second = await upsertComparison({
      cacheKey: 'pair_cache_key_1',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 'whole_sign',
      symmetricMode: false,
      vashyaVariant: 'astroyogi',
      bhakootStrictD9: false,
      nadiLenientPada: false,
      includeHouse2InKuja: true,
      rawTotalScore: 24,
      adjustedTotalScore: 28,
      verdictLabel: 'Good Match',
      verdictTone: 'good',
      partners: [
        {
          slot: 1,
          role: 'groom',
          profileId: p1.id,
          name: p1.name,
          dateOfBirth: p1.dateOfBirth,
          timeOfBirth: p1.timeOfBirth,
          birthplaceName: p1.birthplaceName,
          latitude: p1.latitude,
          longitude: p1.longitude,
          timezoneIana: p1.timezoneIana,
        },
        {
          slot: 2,
          role: 'bride',
          profileId: null,
          name: 'Manual Bride',
          dateOfBirth: '1993-07-20',
          timeOfBirth: '16:40:00',
          birthplaceName: 'Udaipur',
          latitude: 24.5854,
          longitude: 73.7125,
          timezoneIana: 'Asia/Kolkata',
        },
      ],
    });
    expect(second.id).toBe(first.id);
    const partnerRows = await dbQuery<{ comparison_id: string }>(
      `SELECT comparison_id FROM milan_comparison_partners WHERE comparison_id = ?`,
      [first.id],
    );
    expect(partnerRows).toHaveLength(2);

    // Editing linked kundli_profile sets profileUpdated=true without altering comparison-time snapshot name [D5]
    await updateProfile(p1.id, {
      name: 'Partner One Renamed',
      dateOfBirth: p1.dateOfBirth,
      timeOfBirth: p1.timeOfBirth,
      birthplaceName: p1.birthplaceName,
      latitude: p1.latitude,
      longitude: p1.longitude,
      timezoneIana: p1.timezoneIana,
    });
    const listAfterEdit = await listRecentComparisons(50);
    expect(listAfterEdit[0].partners[0].name).toBe('Partner One');
    expect(listAfterEdit[0].profileUpdated).toBe(true);

    // Explicit recalculation updates snapshot name & clears profileUpdated
    const recalc = await recalculateAndUpdateComparison(first.id, {
      cacheKey: 'pair_cache_key_1_recalc',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 'whole_sign',
      symmetricMode: false,
      vashyaVariant: 'astroyogi',
      bhakootStrictD9: false,
      nadiLenientPada: false,
      includeHouse2InKuja: true,
      rawTotalScore: 25,
      adjustedTotalScore: 29,
      verdictLabel: 'Good Match',
      verdictTone: 'good',
      partners: [
        {
          slot: 1,
          role: 'groom',
          profileId: p1.id,
          name: 'Partner One Renamed',
          dateOfBirth: p1.dateOfBirth,
          timeOfBirth: p1.timeOfBirth,
          birthplaceName: p1.birthplaceName,
          latitude: p1.latitude,
          longitude: p1.longitude,
          timezoneIana: p1.timezoneIana,
        },
        {
          slot: 2,
          role: 'bride',
          profileId: null,
          name: 'Manual Bride',
          dateOfBirth: '1993-07-20',
          timeOfBirth: '16:40:00',
          birthplaceName: 'Udaipur',
          latitude: 24.5854,
          longitude: 73.7125,
          timezoneIana: 'Asia/Kolkata',
        },
      ],
    });
    expect(recalc?.profileUpdated).toBe(false);
    expect(recalc?.partners[0].name).toBe('Partner One Renamed');

    // Deleting linked kundli_profile nulls profile_id (ON DELETE SET NULL) cleanly without losing comparison
    await deleteProfile(p1.id);
    const afterProfileDel = await listRecentComparisons(50);
    expect(afterProfileDel).toHaveLength(1);
    expect(afterProfileDel[0].partners[0].profileId).toBeNull();
    expect(afterProfileDel[0].partners[0].name).toBe('Partner One Renamed');

    // Insert 55 distinct comparisons -> FIFO cap keeps max 50
    for (let i = 0; i < 55; i++) {
      await upsertComparison({
        cacheKey: `pair_fifo_${i}`,
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        houseSystem: 'whole_sign',
        symmetricMode: true,
        vashyaVariant: 'saravali',
        bhakootStrictD9: false,
        nadiLenientPada: false,
        includeHouse2InKuja: true,
        rawTotalScore: 20,
        adjustedTotalScore: 20,
        verdictLabel: 'Average',
        verdictTone: 'default',
        partners: [
          {
            slot: 1,
            role: 'groom',
            name: `A${i}`,
            dateOfBirth: '1990-01-01',
            timeOfBirth: '10:00:00',
            birthplaceName: 'Jaipur',
            latitude: 26.9124,
            longitude: 75.7873,
            timezoneIana: 'Asia/Kolkata',
          },
          {
            slot: 2,
            role: 'bride',
            name: `B${i}`,
            dateOfBirth: '1992-01-01',
            timeOfBirth: '11:00:00',
            birthplaceName: 'Delhi',
            latitude: 28.6139,
            longitude: 77.209,
            timezoneIana: 'Asia/Kolkata',
          },
        ],
      });
    }
    const capped = await listRecentComparisons(50);
    expect(capped).toHaveLength(50);
    await deleteComparisonById(capped[0].id);
    expect(await listRecentComparisons(50)).toHaveLength(49);
  });
});
