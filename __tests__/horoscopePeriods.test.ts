declare const require: (mod: string) => any;
import { setTestCliExecutor } from '../src/services/nativeEngine';
import { computeCoreKundli, ensureAnalysisSubTabComputed } from '../src/engine/kundliEngine';
import { computeHoroscopeForHorizon } from '../src/engine/horoscopeEngine';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

beforeAll(() => {
  const { existsSync } = require('fs');
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(CLI_BIN, args, {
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
    id: 'test_h5_profile',
    initials: 'HP',
    name: 'Horizon Probe',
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
    ...overrides,
  };
}

describe('H5: Multi-Horizon Horoscope Engines (Daily, Weekly, Monthly, Yearly + Tajaka)', () => {
  test('Daily: uses daytime midpoint, switches sunriseFlags (768 vs 0) and observer location cleanly', async () => {
    const prof = makeProfile();
    const core = await computeCoreKundli(prof);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');
    const refDate = new Date('2026-06-15T06:00:00Z');

    const day768 = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate,
      sunriseFlags: 768,
    });
    const day0 = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate,
      sunriseFlags: 0,
    });
    const dayNy = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate,
      observer: {
        label: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timezone: 'America/New_York',
        isBirthplaceDefault: false,
      },
      sunriseFlags: 768,
    });

    expect(day768.cacheKey).not.toBe(day0.cacheKey);
    expect(day768.cacheKey).not.toBe(dayNy.cacheKey);
    expect(day768.dailyPanchanga?.daytimeMidpointJd).toBeGreaterThan(
      day768.periodStartJd,
    );
    expect(day768.categories.career.factors.some(f => f.slot === 'D')).toBe(true);
    expect(day768.tarabala).toBeDefined();
    expect(day768.chandrabala).toBeDefined();
  });

  test('Weekly: separates ISO Monday-Sunday vs Rolling Next 7 Days cleanly across DST transition week', async () => {
    const prof = makeProfile();
    const bundle = await computeCoreKundli(prof);
    // 2026-03-08 is US DST spring-forward Sunday
    const refDate = new Date('2026-03-06T12:00:00Z');
    const nyObs = {
      label: 'New York, US',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
      isBirthplaceDefault: false,
    };

    const isoWk = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'week',
      weekMode: 'iso_mon',
      refDate,
      observer: nyObs,
    });
    const rollWk = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'week',
      weekMode: 'rolling_7d',
      refDate,
      observer: nyObs,
    });

    expect(isoWk.periodKey).toMatch(/^2026-03-02_iso7d$/);
    expect(rollWk.periodKey).toMatch(/^2026-03-06_roll7d$/);
    expect(isoWk.cacheKey).not.toBe(rollWk.cacheKey);
    expect(isoWk.dayHighlights?.bestDays.length).toBeGreaterThan(0);
    expect(isoWk.dayHighlights?.bestDays.length).toBeLessThanOrEqual(2);
    expect(isoWk.categories.career.factors.some(f => f.subGroup === 'fast')).toBe(true);
    expect(isoWk.categories.career.factors.some(f => f.subGroup === 'slow')).toBe(true);
  });

  test('Monthly: excludes Slot D daily Moon from macro score, detects Mercury Rx & Best/Careful 3 Days', async () => {
    const prof = makeProfile();
    const core = await computeCoreKundli(prof);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');

    // March 2026 contains Mercury Retrograde
    const monthReport = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'month',
      refDate: new Date('2026-03-10T12:00:00Z'),
    });

    expect(monthReport.periodKey).toBe('2026-03');
    expect(monthReport.categories.career.factors.some(f => f.slot === 'D')).toBe(false);
    expect(monthReport.dayHighlights?.bestDays.length).toBe(3);
    expect(monthReport.dayHighlights?.carefulDays.length).toBe(3);
    expect((monthReport.retrogradeSpells?.length ?? 0)).toBeGreaterThan(0);
    expect(monthReport.retrogradeSpells!.some(s => s.planet === 'Mercury')).toBe(true);
  });

  test('Yearly: separates Calendar Year 12-month strip from 2 intersecting Varshaphal cards & gates Varsha Lagna when birth time unknown', async () => {
    const exactProf = makeProfile();
    const core = await computeCoreKundli(exactProf);
    const bundle = ensureAnalysisSubTabComputed(core, 'akv');

    const yearExact = await computeHoroscopeForHorizon({
      profile: exactProf,
      bundle,
      horizon: 'year',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });

    expect(yearExact.periodKey).toBe('2026');
    expect(yearExact.monthBreakdown?.length).toBe(12);
    expect(yearExact.categories.career.factors.some(f => f.slot === 'D')).toBe(false);
    expect(yearExact.solarReturnCards?.length).toBe(2);
    expect(yearExact.solarReturnCards![0].lagnaReliable).toBe(true);
    expect(yearExact.solarReturnCards![1].lagnaReliable).toBe(true);
    expect(yearExact.doubleTransitHighlights).toBeDefined();

    // Unknown birth time: Solar Return Varsha Lagna & Muntha MUST be gated as unreliable!
    const unknownProf = makeProfile({
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    const yearUnknown = await computeHoroscopeForHorizon({
      profile: unknownProf,
      bundle,
      horizon: 'year',
      refDate: new Date('2026-06-15T12:00:00Z'),
    });
    expect(yearUnknown.overallConfidence).toBe('low');
    expect(yearUnknown.solarReturnCards?.every(c => !c.lagnaReliable)).toBe(true);
    expect(yearUnknown.solarReturnCards![0].varshaLagnaSign).toContain('Unreliable');
  });
});
