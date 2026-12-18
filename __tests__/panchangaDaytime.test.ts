declare const require: (mod: string) => any;
import { setTestCliExecutor, computeVedicDayBounds } from '../src/services/nativeEngine';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  computeHoroscopeForHorizon,
  computePanchangaCautionSpans,
} from '../src/engine/horoscopeEngine';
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

function makeJaipurProfile(): KundliProfile {
  return {
    id: 'test_h4_jaipur',
    initials: 'TJ',
    name: 'Jaipur Probe',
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
    moonSignIndex: 9,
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

describe('H4: Sunrise-to-Sunrise Panchanga Caution Spans & Polar Separation', () => {
  test('bisects exact Amavasya & Vishti spans, preserves full astronomical spans, and applies 60m daytime overlap filter cleanly', async () => {
    // Near June 2026 New Moon (Amavasya ~2026-06-14/15) where Vishti (K14-1st / idx 56) & Amavasya occur
    const bounds = computeVedicDayBounds(
      2026,
      6,
      14,
      'Asia/Kolkata',
      26.9124,
      75.7873,
      768,
    );
    expect(bounds.solarDayStatus).toBe('astronomical');

    const res60 = await computePanchangaCautionSpans({
      vedicDayStartJd: bounds.boundaryStartJd,
      vedicDayEndJd: bounds.boundaryEndJd,
      sunriseJd: bounds.sunriseJd!,
      sunsetJd: bounds.sunsetJd!,
      solarDayStatus: 'astronomical',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      ianaTimezone: 'Asia/Kolkata',
      minOverlapMinutes: 60,
    });

    const res0 = await computePanchangaCautionSpans({
      vedicDayStartJd: bounds.boundaryStartJd,
      vedicDayEndJd: bounds.boundaryEndJd,
      sunriseJd: bounds.sunriseJd!,
      sunsetJd: bounds.sunsetJd!,
      solarDayStatus: 'astronomical',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      ianaTimezone: 'Asia/Kolkata',
      minOverlapMinutes: 0,
    });

    // All exact spans preserved identically regardless of UI threshold
    expect(res60.cautionSpans.length).toBeGreaterThan(0);
    expect(res60.cautionSpans.length).toBe(res0.cautionSpans.length);
    for (const s of res60.cautionSpans) {
      expect(s.startJd).toBeGreaterThanOrEqual(bounds.boundaryStartJd);
      expect(s.endJd).toBeLessThanOrEqual(bounds.boundaryEndJd + 1e-9);
      expect(s.endJd).toBeGreaterThan(s.startJd);
    }
    // Check daytime overlap invariant
    for (const h of res60.headlineCautions) {
      expect(h.daytimeOverlapMinutes).toBeGreaterThanOrEqual(60);
    }
  });

  test('detects Krishna Rikta Tithi (Tithi 19/24/29) accurately', async () => {
    // Scan a couple days after Full Moon (~2026-06-03/04 covers Krishna Chaturthi Tithi 19)
    const foundRikta: string[] = [];
    for (let d = 1; d <= 10; d++) {
      const b = computeVedicDayBounds(2026, 6, d, 'Asia/Kolkata', 26.9124, 75.7873, 768);
      const res = await computePanchangaCautionSpans({
        vedicDayStartJd: b.boundaryStartJd,
        vedicDayEndJd: b.boundaryEndJd,
        sunriseJd: b.sunriseJd!,
        sunsetJd: b.sunsetJd!,
        solarDayStatus: 'astronomical',
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: 26.9124,
        longitude: 75.7873,
        ianaTimezone: 'Asia/Kolkata',
      });
      for (const s of res.cautionSpans) {
        if (s.kind === 'rikta' && s.label.includes('Krishna')) {
          foundRikta.push(s.label);
        }
      }
    }
    expect(foundRikta.length).toBeGreaterThan(0);
  });

  test('handles polar night in Tromso explicitly without fabricating 06:00-18:00 daytime cautions', async () => {
    const prof = makeJaipurProfile();
    const bundle = await computeCoreKundli(prof);

    const polarDaily = await computeHoroscopeForHorizon({
      profile: prof,
      bundle,
      horizon: 'day',
      refDate: new Date('2026-12-17T12:00:00Z'),
      observer: {
        label: 'Tromsø, Norway',
        latitude: 69.6492,
        longitude: 18.9553,
        timezone: 'Europe/Oslo',
        isBirthplaceDefault: false,
      },
      sunriseFlags: 768,
    });

    expect(polarDaily.dailyPanchanga?.solarDayStatus).toBe('polar_night');
    expect(polarDaily.dailyPanchanga?.panchanga.sunrise).toContain('N/A');
    expect(polarDaily.dailyPanchanga?.headlineCautions).toEqual([]);
    expect(polarDaily.overallConfidence).not.toBe('high');
  });
});
