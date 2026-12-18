declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import { DEFAULT_APP_SETTINGS } from '../src/db/repositories/settingsRepository';
import {
  capDeliveredForProfile,
  expirePreviousDailyNotifications,
  listFeed,
  markAllRead,
  markRead,
  pruneDeliveredOlderThan,
  upsertNotificationByDedupeKey,
} from '../src/db/repositories/notificationRepository';
import { createAndActivate } from '../src/db/repositories/profileRepository';
import { syncNotificationsForActiveProfile } from '../src/services/notificationSyncService';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_db_notifications_test_cache';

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

describe('Dynamic Capped Notification Repository & Sync Service', () => {
  test('deduplicates notifications by dedupe_key, expires stale daily alerts, and enforces strict caps', async () => {
    await createAndActivate({
      id: 'p_notif_1',
      name: 'Aarav',
      dateOfBirth: '1994-05-14',
      timeOfBirth: '09:45:00',
      birthplaceName: 'Jaipur',
      region: 'Rajasthan',
      countryCode: 'IN',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
      birthTimeConfidence: 'exact',
      birthTimeUncertaintyMin: 0,
    });

    const now = Date.now();
    const first = await upsertNotificationByDedupeKey({
      profileId: 'p_notif_1',
      notificationType: 'dasha_transition',
      title: 'Mercury AD begins (Aarav)',
      body: 'Starts in 4 days.',
      targetTab: 'KundliTab',
      targetProfileId: 'p_notif_1',
      dedupeKey: 'dasha:p_notif_1:me_1',
      deliveryStatus: 'delivered',
      deliveredAt: now - 5000,
    });
    expect(first.inserted).toBe(true);

    const dup = await upsertNotificationByDedupeKey({
      profileId: 'p_notif_1',
      notificationType: 'dasha_transition',
      title: 'Mercury AD begins (Aarav)',
      body: 'Duplicate attempt',
      dedupeKey: 'dasha:p_notif_1:me_1',
      deliveryStatus: 'delivered',
      deliveredAt: now - 4000,
    });
    expect(dup.inserted).toBe(false);

    for (let i = 1; i <= 4; i++) {
      await upsertNotificationByDedupeKey({
        profileId: 'p_notif_1',
        notificationType: 'daily_horoscope',
        title: `Moon check ${i}`,
        body: `Body ${i}`,
        targetDateIso: `2026-06-1${i}`,
        dedupeKey: `daily:p_notif_1:2026-06-1${i}`,
        deliveryStatus: 'delivered',
        deliveredAt: now - (5 - i) * 100,
      });
    }

    await expirePreviousDailyNotifications('p_notif_1', '2026-06-14');
    await capDeliveredForProfile('p_notif_1', 3);
    await pruneDeliveredOlderThan(30, 6);

    const afterCap = await listFeed(20);
    expect(afterCap.length).toBeLessThanOrEqual(3);
    expect(afterCap.some(n => n.dedupeKey === 'daily:p_notif_1:2026-06-14')).toBe(true);
    expect(afterCap.some(n => n.dedupeKey === 'daily:p_notif_1:2026-06-11')).toBe(false);

    await markRead(afterCap[0].id);
    const afterRead = await listFeed(20);
    expect(afterRead.find(n => n.id === afterCap[0].id)?.isRead).toBe(true);

    await markAllRead();
    const afterAllRead = await listFeed(20);
    expect(afterAllRead.every(n => n.isRead)).toBe(true);
  });

  test('syncNotificationsForActiveProfile generates dynamic period/transit alerts and keeps <= 3 per profile', async () => {
    await createAndActivate({
      id: 'p_notif_2',
      name: 'Diya',
      dateOfBirth: '1997-02-10',
      timeOfBirth: '14:20:00',
      birthplaceName: 'Mumbai',
      region: 'Maharashtra',
      countryCode: 'IN',
      latitude: 19.076,
      longitude: 72.8777,
      timezoneIana: 'Asia/Kolkata',
      birthTimeConfidence: 'exact',
      birthTimeUncertaintyMin: 0,
    });

    await syncNotificationsForActiveProfile({
      profile: {
        id: 'p_notif_2',
        initials: 'DI',
        name: 'Diya',
        dateOfBirth: '10 Feb 1997',
        timeOfBirth: '14:20:00',
        birthplace: 'Mumbai',
        region: 'Maharashtra',
        coords: '19.08 N, 72.88 E',
        latitude: 19.076,
        longitude: 72.8777,
        timezone: 'Asia/Kolkata',
        birthTimeConfidence: 'exact',
        birthTimeUncertaintyMinutes: 0,
        moonSignIndex: 11,
        moonSign: 'Pisces',
        lagnaSign: 'Gemini',
        lagnaDegree: '14 deg',
        lagnaNakshatra: 'Ardra',
        moonNakshatra: 'Revati',
        sunSign: 'Capricorn',
        sunNakshatra: 'Dhanishta',
        dashaSummary: 'Ve-Ra-Me',
      },
      bundle: {
        inputHash: 'hash_p_notif_2',
        lagnaSign: 'Gemini',
        activeMahadashaPlanet: 'Venus',
        activeAntardashaPlanet: 'Rahu',
        dashaSummary: 'Ve-Ra-Me',
        upcomingDashaTransitions: [
          {
            id: 'tr_1',
            title: 'Sun PD begins',
            subtitle: 'Pratyantar shift',
            dateLabel: '18 Dec 2026',
            daysUntil: 5,
            jd: 2461393.5,
          },
        ],
      } as never,
      gochara: {
        computedAtIso: '2026-12-13T00:00:00.000Z',
        transits: [],
        chandrabala: {
          transitMoonSign: 'Sagittarius',
          houseFromNatalMoon: 10,
          favorable: true,
        },
        tarabala: {
          dayNakshatra: 'Purva Ashadha',
          taraNumber: 1,
          taraName: 'Janma',
          favorable: false,
        },
        sadeSati: {
          active: true,
          phase: 'Peak',
          saturnSign: 'Pisces',
          summary: 'Peak Sade Sati transit over natal Moon in Pisces.',
        },
        upcomingIngresses: [
          {
            id: 'ing_1',
            title: 'Jupiter enters Leo',
            subtitle: 'Slow planet ingress into 6th from Moon.',
            dateLabel: '24 Dec 2026',
            daysUntil: 11,
            jd: 2461399.5,
          },
        ],
      },
      dailyReport: {
        overallStatus: 'Supportive',
        overallSummary: 'Steady traction in 10th house work.',
      } as never,
      settings: {
        ...DEFAULT_APP_SETTINGS,
        dailyHoroscope: true,
        dashaTransitions: true,
        planetaryTransits: true,
        significantPeriods: true,
      },
    });

    const rows = (await listFeed(20)).filter(n => n.profileId === 'p_notif_2');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.length).toBeLessThanOrEqual(3);
  });
});
