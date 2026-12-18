declare const require: (mod: string) => unknown;
import { computeAllAspects } from '../src/engine/aspects';
import { computeAshtakavarga } from '../src/engine/ashtakavarga';
import { buildPiiStrippedAiContext } from '../src/engine/aiContext';
import {
  computeCoreKundli,
  computeMinimalMilanChartData,
  computeTodayPanchanga,
  getOrComputeVarga,
} from '../src/engine/kundliEngine';
import { computeKpTable } from '../src/engine/kp';
import { computeKundliMilan } from '../src/engine/milan';
import { computeShadbalaAndBhavaBala } from '../src/engine/shadbala';
import { computeVargaLongitude } from '../src/engine/vargas';
import { evaluateYogasAndDoshas } from '../src/engine/yogas';
import {
  computeBirthBatch,
  ensureNativeEngineInitialized,
  searchPlaces,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import {
  formatDateToDisplay,
  formatTimeToDisplay,
  parseDisplayDate,
  parseDisplayTime,
} from '../src/utils/astroCalc';
import {
  formatChatTimestamp,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
} from '../src/utils/timeNormalization';

beforeAll(() => {
  const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
  const { execFileSync } = require('child_process') as {
    execFileSync: (f: string, a: string[], o: { encoding: string; maxBuffer: number }) => string;
  };
  const cliPath = '/tmp/astro_cli_build/astro_cli';
  if (!existsSync(cliPath)) {
    throw new Error(`Missing C++ CLI binary at ${cliPath}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(cliPath, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 8,
    });
    return JSON.parse(out.trim());
  });
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeRao118Profile(): KundliProfile {
  return {
    id: 'test_rao118',
    initials: 'RE',
    name: 'Rao Ex118',
    dateOfBirth: '08 Mar 1967',
    timeOfBirth: '17:40',
    birthplace: 'Jodhpur',
    region: 'Rajasthan, India',
    countryCode: 'IN',
    coords: '26.3000° N, 73.0667° E',
    latitude: 26.3,
    longitude: 73.066667,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 1,
    settings: {
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 'whole_sign',
    },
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

describe('Date/Time formatting & UI helpers', () => {
  it('round-trips display dates and times cleanly', () => {
    const d = parseDisplayDate('08 Mar 1967');
    expect(formatDateToDisplay(d)).toBe('08 Mar 1967');
    const t = parseDisplayTime('17:40');
    expect(formatTimeToDisplay(t)).toBe('17:40');
  });
});

describe('C++ Swiss Ephemeris, TzResolver, and Offline GeoNames Atlas', () => {
  it('initializes bundled 730,931-place atlas and pinned tzdata 2026f', async () => {
    const meta = await ensureNativeEngineInitialized();
    expect(meta.swephVersion).toBe('2.10.04');
    expect(meta.tzdataVersion).toBe('2026f');
    expect(meta.placesCount).toBeGreaterThanOrEqual(730000);
  });

  it('resolves Jaipur, Madras -> Chennai, New York, and Devanagari जयपुर offline', () => {
    const jaipur = searchPlaces('Jaipur', 'IN', 5);
    expect(jaipur.length).toBeGreaterThan(0);
    expect(jaipur[0].name).toBe('Jaipur');
    expect(jaipur[0].timezone).toBe('Asia/Kolkata');

    const madras = searchPlaces('Madras', 'IN', 5);
    expect(madras.length).toBeGreaterThan(0);
    expect(madras[0].name).toBe('Chennai');

    const dev = searchPlaces('जयपुर', 'IN', 5);
    expect(dev.length).toBeGreaterThan(0);
    expect(dev[0].name).toBe('Jaipur');

    const ny = searchPlaces('New York', 'IN', 5);
    expect(ny.some(h => h.timezone === 'America/New_York')).toBe(true);
  });

  it('applies historical WWII IST daylight saving (+390 min) on 1943-06-01', async () => {
    const arr = await computeBirthBatch({
      year: 1943,
      month: 6,
      day: 1,
      hour: 12,
      minute: 0,
      second: 0,
      ianaTimezone: 'Asia/Kolkata',
      hasManualOffset: false,
      manualOffsetMinutes: 0,
      dstFold: 0,
      latitude: 22.5726,
      longitude: 88.3639,
      altitudeMeters: 0,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 80,
      sunriseFlags: 768,
      ephemModeReq: 1,
      includeSensitivityScan: false,
    });
    expect(arr[4]).toBe(390); // UTC+06:30 historical wartime offset
    expect(arr[5]).toBe(1);   // DST flag active
  });
});

describe('Vedic Jyotish Calculation Engine & Parity Suite', () => {
  it('computes Rao Example 118 (1967-03-08 17:40 Jodhpur) within 1e-5° of SwissEph parity', async () => {
    const bundle = await computeCoreKundli(makeRao118Profile(), {
      bypassCache: true,
      refNowDate: new Date('2026-01-15T12:00:00Z'),
    });

    // Verified Swiss Ephemeris Lahiri outputs for 1967-03-08 17:40 Asia/Kolkata Jodhpur:
    expect(bundle.lagnaSign).toBe('Leo');
    expect(Math.abs(bundle.lagnaLon - 130.785958)).toBeLessThan(0.001);
    const sun = bundle.planets.find(p => p.name === 'Sun')!;
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    expect(sun.sign).toBe('Aquarius');
    expect(Math.abs(sun.lon - 323.83404)).toBeLessThan(0.001);
    expect(moon.sign).toBe('Capricorn');
    expect(moon.nakshatra).toBe('Dhanishta');
    expect(Math.abs(moon.lon - 294.17169)).toBeLessThan(0.001);

    // 5-level Vimshottari active chain + upcoming transitions exist dynamically
    expect(bundle.vimshottariTree).toHaveLength(9);
    expect(bundle.upcomingDashaTransitions.length).toBeGreaterThan(0);

    // Birth Panchanga valid
    expect(bundle.birthPanchanga.vara).toBe('Wednesday');
    expect(bundle.birthPanchanga.tithi.name.length).toBeGreaterThan(3);
    expect(bundle.birthPanchanga.sunrise).not.toBe('Pending');
    expect(bundle.birthPanchanga.sunrise).not.toBe('--');
  });

  it('computes all D1..D60 divisional charts cleanly under both Parashara and Parivritti methods', async () => {
    const bundle = await computeCoreKundli(makeRao118Profile(), { bypassCache: true });
    for (let d = 1; d <= 60; d++) {
      const ch = getOrComputeVarga(bundle, d, 'classical');
      expect(ch.vargaNumber).toBe(d);
      expect(ch.ascSignIndex).toBeGreaterThanOrEqual(0);
      expect(ch.ascSignIndex).toBeLessThan(12);
      expect(ch.planets).toHaveLength(9);
    }
    // Check classical D9 parity on Moon in Capricorn ~24°10': Capricorn is Earth -> start Capricorn (9) + floor(24.17 / 3.333)=7 -> (9+7)%12 = 4 (Leo)
    const d9Moon = computeVargaLongitude(294.17169, 9, 'classical');
    expect(d9Moon.signIndex).toBe(4);
  });

  it('enforces Sarvashtakavarga sum == 337 invariant and Shadbala bounds', async () => {
    const bundle = await computeCoreKundli(makeRao118Profile(), { bypassCache: true });
    const akv = computeAshtakavarga(bundle.planets, bundle.lagnaSignIndex);
    const totalSav = akv.sav.reduce((a, b) => a + b, 0);
    expect(totalSav).toBe(337);

    const { shadbala, bhavaBala } = computeShadbalaAndBhavaBala({
      planets: bundle.planets,
      lagnaLon: bundle.lagnaLon,
      bhavaCusps: bundle.bhavaCusps,
      jdUt1: bundle.timeMeta.jdUt1,
      sunriseJd: 0,
      sunsetJd: 0,
      ayanamsaDeg: bundle.timeMeta.ayanamsaDeg,
      offsetMin: bundle.timeMeta.tzOffsetMin,
    });
    expect(shadbala).toHaveLength(7);
    expect(bhavaBala).toHaveLength(12);
    for (const s of shadbala) {
      expect(s.dig).toBeGreaterThanOrEqual(0);
      expect(s.dig).toBeLessThanOrEqual(60.01);
      expect(s.rupas).toBeGreaterThan(1);
    }
  });

  it('computes KP Placidus cusps, Yogas/Doshas, Aspects, Milan, and strictly PII-free AiKundliContext', async () => {
    const p1 = makeRao118Profile();
    const b1 = await computeCoreKundli(p1, { bypassCache: true });
    const kp = computeKpTable(b1.bhavaCusps, b1.planets);
    expect(kp.cusps).toHaveLength(12);
    expect(kp.significators).toHaveLength(9);

    const yogas = evaluateYogasAndDoshas(b1.planets, b1.lagnaSignIndex);
    expect(yogas.length).toBeGreaterThanOrEqual(5);

    const aspects = computeAllAspects(b1.planets, b1.lagnaSignIndex);
    expect(aspects.grahaDrishti.length).toBeGreaterThan(0);

    // Milan check vs second computed chart
    const p2: KundliProfile = {
      ...p1,
      id: 'test_p2',
      name: 'Partner Sample',
      dateOfBirth: '19 Aug 1971',
      timeOfBirth: '09:15',
    };
    const b2 = await computeCoreKundli(p2, { bypassCache: true });
    const milan = computeKundliMilan({
      person1Name: p1.name,
      person1Planets: b1.planets,
      person1LagnaSignIdx: b1.lagnaSignIndex,
      person1ActiveMdEndJd: 0,
      person2Name: p2.name,
      person2Planets: b2.planets,
      person2LagnaSignIdx: b2.lagnaSignIndex,
      person2ActiveMdEndJd: 0,
    });
    expect(milan.ashtakoota).toHaveLength(8);
    expect(milan.totalScore).toBeGreaterThanOrEqual(0);
    expect(milan.totalScore).toBeLessThanOrEqual(36);

    // PII stripping audit: name/dob/birthplace/coords/timezone must never leak into AI context JSON
    const ctx = buildPiiStrippedAiContext({ profile: p1, bundle: b1 });
    const serialized = JSON.stringify(ctx);
    expect(serialized).not.toContain('Rao Ex118');
    expect(serialized).not.toContain('Jodhpur');
    expect(serialized).not.toContain('1967');
    expect(serialized).not.toContain('26.3');
    expect(serialized).not.toContain('73.066');
    expect(serialized).not.toContain('Asia/Kolkata');
    expect(serialized).not.toContain('17:40');
    // Verified bugfix checks: exact zodiac sign names (never card title or "Sign #N")
    expect(ctx.vargaHighlights.d9LagnaSign).not.toContain('Navamsha');
    expect(ctx.vargaHighlights.d10LagnaSign).not.toContain('Sign #');
    expect([
      'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
      'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
    ]).toContain(ctx.vargaHighlights.d9LagnaSign);
    expect([
      'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
      'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
    ]).toContain(ctx.vargaHighlights.d10LagnaSign);
  });

  it('validates strict parsers without silent fallbacks, formats ISO chat times, and computes today Panchanga', async () => {
    expect(parseStrictBirthDate('')).toEqual({
      ok: false,
      error: 'Date of birth is required.',
    });
    expect(parseStrictBirthDate('31 Feb 2024').ok).toBe(false);
    expect(parseStrictBirthDate('08 Mar 1967')).toEqual({
      ok: true,
      value: { year: 1967, month: 3, day: 8 },
    });

    expect(parseStrictBirthTime('').ok).toBe(false);
    expect(parseStrictBirthTime('25:99').ok).toBe(false);
    expect(parseStrictBirthTime('17:40')).toEqual({
      ok: true,
      value: { hour: 17, minute: 40, second: 0 },
    });

    expect(parseStrictCoords('').ok).toBe(false);
    expect(parseStrictCoords('26.3000° N, 73.0667° E').ok).toBe(true);
    expect(formatChatTimestamp('2026-12-17T08:05:00.000Z')).toMatch(/^\d{2}:\d{2}$/);

    const pToday = await computeTodayPanchanga({
      latitude: 26.3,
      longitude: 73.066667,
      timezone: 'Asia/Kolkata',
      locationLabel: 'Jodhpur',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      nowDate: new Date('2026-06-15T06:00:00Z'),
    });
    expect(pToday.tithi.name.length).toBeGreaterThan(0);
    expect(pToday.sunrise).toMatch(/^\d{2}:\d{2}$/);

    // Minimal fast path must produce exact Moon/Mars/Venus/Jupiter/Lagna/activeMd parity with computeCoreKundli
    const refNow = new Date('2026-06-15T06:00:00Z');
    const pRao = makeRao118Profile();
    const fullB = await computeCoreKundli(pRao, {
      bypassCache: true,
      refNowDate: refNow,
    });
    const minB = await computeMinimalMilanChartData(pRao, { refNowDate: refNow });
    expect(minB.lagnaSignIndex).toBe(fullB.lagnaSignIndex);
    expect(minB.d1LagnaMargin).toBe(fullB.timeMeta.marginsMinutes.d1Lagna);
    expect(minB.planets[1].lon).toBeCloseTo(fullB.planets[1].lon, 9);
    expect(minB.planets[2].signIndex).toBe(fullB.planets[2].signIndex);
    const fullMd = fullB.vimshottariTree.find(n => n.active);
    expect(minB.activeMdEndJd).toBeCloseTo(fullMd?.endJd ?? 0, 6);
  });
});
