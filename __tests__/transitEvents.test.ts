declare const require: (mod: string) => any;
import {
  computeCoreKundli,
  computeTodayPanchanga,
  ensureAnalysisSubTabComputed,
} from '../src/engine/kundliEngine';
import {
  computeVedicDayBounds,
  computeInstantPositions,
  resolveJdToLocal,
  resolveUtcToLocal,
  resolveWallClockToUtc,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { norm360 } from '../src/engine/core';
import { computeVarshaphal, wrappedSiderealDiffDeg } from '../src/engine/varshaphal';
import {
  chunkedTransitScan,
  findMoonSignAndNakshatraCrossings,
  findSignIngressesInWindow,
  findStationsInWindow,
  MAX_SCAN_STEPS_PER_CALL,
} from '../src/engine/transitEvents';
import { KundliProfile } from '../src/types/astro';

const independentFixtures = require('./fixtures/horoscope_independent.json');

beforeAll(() => {
  const { existsSync } = require('fs');
  const { execFileSync } = require('child_process');
  const cliPath = '/tmp/astro_cli_build/astro_cli';
  if (!existsSync(cliPath)) {
    throw new Error(`Missing C++ CLI binary at ${cliPath}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(cliPath, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(out.trim());
  });
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeProfile(overrides: Partial<KundliProfile> = {}): KundliProfile {
  return {
    id: 'test_h0_profile',
    initials: 'TH',
    name: 'Test H0',
    dateOfBirth: '17 Dec 2026',
    timeOfBirth: '13:30',
    birthplace: 'Jaipur',
    region: 'Rajasthan, India',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 1,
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
    ...overrides,
  };
}

describe('H0: Baseline Bugfixes & Backward-Compatible Panchanga', () => {
  it('flags dstStatus === 4 (GAP_ADJUSTED) accurately and documents Moshier uncertainty', async () => {
    const gapProfile = makeProfile({
      id: 'test_gap_ny',
      dateOfBirth: '08 Mar 2026',
      timeOfBirth: '02:30',
      birthplace: 'New York',
      countryCode: 'US',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
    });
    const bundle = await computeCoreKundli(gapProfile);
    expect(bundle.timeMeta.dstStatus).toBe(4);
    expect(bundle.timeMeta.warnings.some(w => w.includes('nonexistent DST gap'))).toBe(true);
    expect(bundle.timeMeta.warnings.some(w => w.includes('<1" planets'))).toBe(true);
    expect(bundle.timeMeta.warnings.some(w => w.includes('~0.1"'))).toBe(false);
  });

  it('passes real birth sunriseJd and sunsetJd into Shadbala instead of 0/0', async () => {
    const dayProfile = makeProfile({ id: 'test_day_jaipur', timeOfBirth: '13:30' });
    const dayBundle = await computeCoreKundli(dayProfile);
    expect(dayBundle.birthPanchanga.sunriseJd).toBeGreaterThan(2460000);
    expect(dayBundle.birthPanchanga.sunsetJd).toBeGreaterThan(dayBundle.birthPanchanga.sunriseJd!);
    ensureAnalysisSubTabComputed(dayBundle, 'shadbala');

    const nightProfile = makeProfile({ id: 'test_night_jaipur', timeOfBirth: '23:30' });
    const nightBundle = await computeCoreKundli(nightProfile);
    ensureAnalysisSubTabComputed(nightBundle, 'shadbala');

    const sunDay = dayBundle.shadbala!.find(s => s.planet === 'Sun')!;
    const sunNight = nightBundle.shadbala!.find(s => s.planet === 'Sun')!;
    // Nathonnatha differs by 48 - 15 = 33 virupas between daytime and nighttime births
    expect(sunDay.kala - sunNight.kala).toBeGreaterThanOrEqual(30);
  });

  it('supports sunriseFlags (768 vs 0) and explicit polar mode without 06:00 stubs', async () => {
    const nowDate = new Date(Date.UTC(2026, 11, 17, 12, 0, 0));
    const p768 = await computeTodayPanchanga({
      latitude: 26.9124,
      longitude: 75.7873,
      timezone: 'Asia/Kolkata',
      locationLabel: 'Jaipur',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      nowDate,
      sunriseFlags: 768,
    });
    const p0 = await computeTodayPanchanga({
      latitude: 26.9124,
      longitude: 75.7873,
      timezone: 'Asia/Kolkata',
      locationLabel: 'Jaipur',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      nowDate,
      sunriseFlags: 0,
    });
    expect(p768.solarDayStatus).toBe('astronomical');
    // Apparent upper-limb refraction makes sunrise ~2-4 min earlier than geometric center
    const diffMin = (p768.sunriseJd! - p0.sunriseJd!) * 1440;
    expect(diffMin).toBeGreaterThan(1.5);
    expect(diffMin).toBeLessThan(6.0);

    const polarExplicit = await computeTodayPanchanga({
      latitude: 69.6492,
      longitude: 18.9553,
      timezone: 'Europe/Oslo',
      locationLabel: 'Tromsø',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      nowDate,
      sunriseFlags: 0,
      polarMode: 'explicit',
    });
    expect(polarExplicit.solarDayStatus).toBe('polar_night');
    expect(polarExplicit.sunrise).toBe('N/A (Polar Day/Night)');
    expect(polarExplicit.rahuKaal).toBe('N/A');
  });
});

describe('Layer 1: Independent JPL Horizons DE441 & NOAA Sunrise/Sunset Parity', () => {
  it('matches JPL Horizons DE441 Geocentric Apparent (500@399, TT, AIRLESS) within Moshier bounds', () => {
    const bodyOrder = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
    for (const epoch of independentFixtures.jplHorizonsEpochs) {
      // Parse epoch dateLabel "YYYY-MM-DD HH:MM:SS TT" to get Moshier's deltaT at that date cleanly
      const [ymd] = epoch.dateLabel.split(' ');
      const [y, m, d] = ymd.split('-').map(Number);
      const utcInfo = resolveWallClockToUtc(y, m, d, 12, 0, 0, 'UTC', 0);
      const deltaTDays = utcInfo.jdTt - utcInfo.jdUt1;
      const jdUt1ForExactTt = epoch.jdTt - deltaTDays;

      const inst = computeInstantPositions(jdUt1ForExactTt, 'lahiri', 'mean', 0, 0);
      const ayanamsa = inst[0];

      bodyOrder.forEach((name, idx) => {
        const tropicalEngineLon = norm360(inst[1 + idx * 2] + ayanamsa);
        const jplLon = epoch.bodies[name].obsEcLonDeg;
        const arcsecDiff = Math.abs(wrappedSiderealDiffDeg(tropicalEngineLon, jplLon)) * 3600;
        // Authoritative Moshier DE404 bounds: < 1" planets (w/ <2" IAU76/80 vs IAU2006 nutation headroom), few arcsec Moon
        const maxAllowedArcsec = name === 'Moon' ? 5.0 : 2.0;
        expect(arcsecDiff).toBeLessThan(maxAllowedArcsec);
      });
    }
  });

  it('matches independent NOAA rise/set equations & maintains exact {B_d} continuity across polar entry/exit', () => {
    for (const rc of independentFixtures.noaaSunriseSunset) {
      const [y, m, d] = rc.date;
      const bounds0 = computeVedicDayBounds(y, m, d, rc.timezone, rc.latitude, rc.longitude, 0);
      const noaa0 = rc.noaaApparentUpperLimb_90_8333;

      if (noaa0.sunrise.status === 'astronomical') {
        expect(bounds0.solarDayStatus).toBe('astronomical');
        expect(bounds0.sunriseJd).not.toBeNull();
        expect(bounds0.sunsetJd).not.toBeNull();
        const srDiffMin = Math.abs(bounds0.sunriseJd! - noaa0.sunrise.jdUt) * 1440;
        const ssDiffMin = Math.abs(bounds0.sunsetJd! - noaa0.sunset.jdUt) * 1440;
        // Low/mid-latitude < 3 min vs simplified NOAA; high-latitude grazing horizon slightly larger
        const tolMin = Math.abs(rc.latitude) > 65 ? 12 : 3;
        expect(srDiffMin).toBeLessThan(tolMin);
        expect(ssDiffMin).toBeLessThan(tolMin);
      } else {
        expect(bounds0.solarDayStatus).toBe(noaa0.sunrise.status);
        expect(bounds0.sunriseJd).toBeNull();
      }
    }

    // Verify gap-free & overlap-free {B_d} chaining across polar exit (Jan 13..17) and entry (Nov 26..30)
    for (const dates of [
      [[2026, 1, 13], [2026, 1, 14], [2026, 1, 15], [2026, 1, 16]],
      [[2026, 11, 26], [2026, 11, 27], [2026, 11, 28], [2026, 11, 29]],
    ]) {
      const chain = dates.map(([y, m, d]) =>
        computeVedicDayBounds(y, m, d, 'Europe/Oslo', 69.6492, 18.9553, 0),
      );
      for (let i = 0; i < chain.length - 1; i++) {
        expect(Math.abs(chain[i].boundaryEndJd - chain[i + 1].boundaryStartJd)).toBeLessThan(1e-9);
        expect(chain[i].boundaryEndJd).toBeGreaterThan(chain[i].boundaryStartJd);
      }
    }
  });
});

describe('H1 Layer 2: Dynamic Per-Event IANA Timezone & Fallback Rejection', () => {
  it('matches Python zoneinfo across standard, gap, folds, and midnight DST transitions', () => {
    for (const c of independentFixtures.zoneinfoTransitions) {
      const [y, m, d, hh, mm, ss] = c.local;
      const resolvedUtc = resolveWallClockToUtc(
        y,
        m,
        d,
        hh,
        mm,
        ss,
        c.tz,
        c.fold as 0 | 1,
      );
      expect(resolvedUtc.offsetMinutes).toBe(c.expectedOffsetMin);
      expect(resolvedUtc.utcEpochSec).toBe(c.expectedUtcEpochSec);

      const roundTripLocal = resolveUtcToLocal(c.expectedUtcEpochSec, c.tz);
      const [ey, em, ed, ehh, emm, ess] = c.snapLocal ?? c.local;
      if (c.isGap) {
        expect(resolvedUtc.dstStatus).toBe(4);
      }
      expect(roundTripLocal.year).toBe(ey);
      expect(roundTripLocal.month).toBe(em);
      expect(roundTripLocal.day).toBe(ed);
      expect(roundTripLocal.hour).toBe(ehh);
      expect(roundTripLocal.minute).toBe(emm);
      expect(roundTripLocal.second).toBe(ess);
      expect(roundTripLocal.offsetMinutes).toBe(c.expectedOffsetMin);
    }
  });

  it('rejects unknown IANA timezones and unsupported years cleanly (no silent +05:30 fallback)', () => {
    expect(() => resolveUtcToLocal(1768435200, 'Mars/Olympus')).toThrow(/UNKNOWN_TIMEZONE/);
    expect(() => resolveUtcToLocal(1768435200, '')).toThrow(/UNKNOWN_TIMEZONE/);
    expect(() =>
      resolveWallClockToUtc(1849, 1, 1, 0, 0, 0, 'Asia/Kolkata', 0),
    ).toThrow(/TZ_YEAR_OUT_OF_RANGE/);
  });
});

describe('H1: Hardened Solar Return Solver & Transit Event Detection', () => {
  it('resolves 0°/360° cusp wraps, 100-year sidereal spans, and DST-aware return times', () => {
    // 1) Near 359.95 deg & 0.05 deg sidereal Sun (mid-April Lahiri Mesha Sankranti area)
    const utcApril = resolveWallClockToUtc(2000, 4, 13, 18, 0, 0, 'UTC', 0);
    const baseYear2026 = computeVarshaphal({
      natalSunLon: 359.95,
      natalLagnaSignIdx: 0,
      birthYear: 1926, // 100-year elapsed span tests 365.25636 vs old 365.24219 drift
      birthJdUt: utcInfoTo1926(utcApril.jdUt1),
      targetYear: 2026,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 40.7128,
      longitude: -74.006,
      offsetMin: -300,
      ianaTimezone: 'America/New_York',
    });
    expect(baseYear2026.solarReturnJd).toBeDefined();
    const checkPos = computeInstantPositions(
      baseYear2026.solarReturnJd!,
      'lahiri',
      'mean',
      40.7128,
      -74.006,
    );
    expect(Math.abs(wrappedSiderealDiffDeg(checkPos[1], 359.95))).toBeLessThan(0.0005);
    // April in New York is EDT (-240), not EST (-300)
    const nyLocal = resolveJdToLocal(baseYear2026.solarReturnJd!, 'America/New_York');
    expect(nyLocal.offsetMinutes).toBe(-240);

    // 2) Opposite side of 0°/360° boundary (0.05 deg)
    const posSideWrap = computeVarshaphal({
      natalSunLon: 0.05,
      natalLagnaSignIdx: 1,
      birthYear: 2000,
      birthJdUt: utcApril.jdUt1,
      targetYear: 2026,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      offsetMin: 330,
      ianaTimezone: 'Asia/Kolkata',
    });
    const checkPos2 = computeInstantPositions(
      posSideWrap.solarReturnJd!,
      'lahiri',
      'mean',
      26.9124,
      75.7873,
    );
    expect(Math.abs(wrappedSiderealDiffDeg(checkPos2[1], 0.05))).toBeLessThan(0.0005);
  });

  it('rejects invalid Solar Return targetYear < birthYear, out-of-range, and NaN without fabricating results', () => {
    expect(() =>
      computeVarshaphal({
        natalSunLon: 120,
        natalLagnaSignIdx: 0,
        birthYear: 2026,
        birthJdUt: 2461041,
        targetYear: 2025,
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: 26.9,
        longitude: 75.8,
        offsetMin: 330,
      }),
    ).toThrow(/SOLAR_RETURN_OUT_OF_RANGE/);

    expect(() =>
      computeVarshaphal({
        natalSunLon: Number.NaN,
        natalLagnaSignIdx: 0,
        birthYear: 2000,
        birthJdUt: 2451545,
        targetYear: 2026,
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: 26.9,
        longitude: 75.8,
        offsetMin: 330,
      }),
    ).toThrow(/SOLAR_RETURN_OUT_OF_RANGE/);
  });

  it('detects Mercury 2026 Rx stations, 450d ingresses, and 0.25d Moon + Chandrashtama windows', async () => {
    // 1) Chunked scan verifying > 4000-step span stays strictly contiguous & passes native clamp
    const start4k = resolveWallClockToUtc(2026, 1, 1, 0, 0, 0, 'UTC', 0).jdUt1;
    const chunked = await chunkedTransitScan(start4k, start4k + 20.005, 0.005, 'lahiri', 'mean');
    expect(chunked.length).toBeGreaterThan(MAX_SCAN_STEPS_PER_CALL);

    // 2) Mercury retrograde + direct stations & sign ingresses around Feb-Apr 2026
    const febUtc = resolveWallClockToUtc(2026, 2, 15, 0, 0, 0, 'America/New_York', 0).jdUt1;
    const aprUtc = resolveWallClockToUtc(2026, 4, 15, 0, 0, 0, 'America/New_York', 0).jdUt1;
    const mercStations = await findStationsInWindow({
      startJd: febUtc,
      endJd: aprUtc,
      planets: ['Mercury'],
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      ianaTimezone: 'America/New_York',
    });
    expect(mercStations.unresolved.length).toBe(0);
    expect(mercStations.stations.some(s => s.stationKind === 'retrograde')).toBe(true);
    expect(mercStations.stations.some(s => s.stationKind === 'direct')).toBe(true);
    for (const st of mercStations.stations) {
      const p = computeInstantPositions(st.jdUt1, 'lahiri', 'mean', 0, 0);
      expect(Math.abs(p[8])).toBeLessThan(0.02); // Mercury speedLon near zero
    }

    // 3) 450-day Sun/Jupiter/Saturn ingresses (verifying no early break & dynamic TZ)
    const winStart = resolveWallClockToUtc(2026, 1, 1, 0, 0, 0, 'UTC', 0).jdUt1;
    const ingRes = await findSignIngressesInWindow({
      startJd: winStart,
      endJd: winStart + 450,
      planets: ['Sun', 'Jupiter', 'Saturn'],
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      ianaTimezone: 'America/New_York',
    });
    expect(ingRes.unresolved.length).toBe(0);
    const sunIng = ingRes.ingresses.filter(e => e.planet === 'Sun');
    expect(sunIng.length).toBeGreaterThanOrEqual(14); // 450d has ~14-15 solar Sankrantis

    // 4) Moon 0.25d scan over 30 days + Chandrashtama windows
    const decStart = resolveWallClockToUtc(2026, 12, 1, 0, 0, 0, 'Asia/Kolkata', 0).jdUt1;
    const moonRes = await findMoonSignAndNakshatraCrossings({
      startJd: decStart,
      endJd: decStart + 30,
      natalMoonSignIdx: 3, // Cancer -> Chandrashtama in Aquarius (10)
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      ianaTimezone: 'Asia/Kolkata',
    });
    expect(moonRes.unresolved.length).toBe(0);
    const moonSigns = moonRes.events.filter(e => e.kind === 'moon_sign');
    const moonNaks = moonRes.events.filter(e => e.kind === 'moon_nakshatra');
    expect(moonSigns.length).toBeGreaterThanOrEqual(12);
    expect(moonNaks.length).toBeGreaterThanOrEqual(27);
    expect(moonRes.chandrashtamaWindows.length).toBeGreaterThanOrEqual(1);

    // 5) True Node resolution notes & >45d Moon scope guard
    const nodeRes = await findSignIngressesInWindow({
      startJd: decStart,
      endJd: decStart + 10,
      planets: ['Rahu'],
      ayanamsa: 'lahiri',
      nodeMode: 'true',
    });
    expect(nodeRes.resolutionNotes.some(n => n.includes('0.25d (6h)'))).toBe(true);
    await expect(
      findSignIngressesInWindow({
        startJd: decStart,
        endJd: decStart + 60,
        planets: ['Moon'],
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
      }),
    ).rejects.toThrow(/TRANSIT_SCAN_SCOPE_ERROR/);
  });
});

function utcInfoTo1926(jd2000April: number): number {
  // 1926 -> 2000 is 74 sidereal solar years prior
  return jd2000April - 74 * 365.25636;
}
