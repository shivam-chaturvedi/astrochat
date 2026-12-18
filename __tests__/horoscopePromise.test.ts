declare const require: (mod: string) => any;
import { setTestCliExecutor } from '../src/services/nativeEngine';
import { computeCoreKundli, ensureAnalysisSubTabComputed } from '../src/engine/kundliEngine';
import {
  AD_TRANSIT_OVERLAP_CAP,
  collectOverlappingDashaSpans,
  computeDualLordRelevance,
  computeSlotANatalFactors,
  computeSlotBDashaFactors,
} from '../src/engine/horoscopePromise';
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
    id: 'test_h3_profile',
    initials: 'HP',
    name: 'Promise Probe',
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

describe('H3: Disjoint Slot A (Natal Promise) & Slot B (Dasha Trigger)', () => {
  test('applies equal dual-house weighting without Moolatrikona asymmetry (Q-DualLord)', () => {
    // Saturn owns Aquarius (Moolatrikona) and Capricorn; neither dominates in dual-lord weighting
    const oneOfTwo = computeDualLordRelevance([10, 11], [10, 6, 1]);
    const otherOfTwo = computeDualLordRelevance([10, 11], [11, 2, 5]);
    expect(oneOfTwo.equalShareWeight).toBeCloseTo(0.5, 6);
    expect(otherOfTwo.equalShareWeight).toBeCloseTo(0.5, 6);

    const bothOwned = computeDualLordRelevance([10, 11], [10, 11, 2]);
    expect(bothOwned.equalShareWeight).toBeCloseTo(1.0, 6);
  });

  test('gates D1 house lords, SAV, D9, and D10 cleanly under high birth-time uncertainty & omits Kuja/Kaal Sarp', async () => {
    const exactProf = makeProfile();
    const core = await computeCoreKundli(exactProf);
    const fullBundle = ensureAnalysisSubTabComputed(core, 'akv');

    // Full exact chart: all Slot A factors for career & relationships should be available
    const careerExact = computeSlotANatalFactors({
      profile: exactProf,
      bundle: fullBundle,
      category: 'career',
    });
    expect(careerExact.some(f => f.id.endsWith('-d10') && f.available)).toBe(true);
    expect(careerExact.every(f => f.available)).toBe(true);

    // Relationships must NEVER mention Manglik / Kuja Dosha / Kaal Sarp
    const relExact = computeSlotANatalFactors({
      profile: exactProf,
      bundle: fullBundle,
      category: 'relationships',
    });
    const relText = relExact.map(f => `${f.label} ${f.detail}`).join(' ').toLowerCase();
    expect(relText).not.toMatch(/manglik|kuja dosha|kaal sarp/);

    // Mid-uncertainty (e.g. 20 min): D1 Lagna reliable, D10 Lagna gated out!
    const midProf = makeProfile({
      birthTimeConfidence: '15m',
      birthTimeUncertaintyMinutes: 20,
    });
    const careerMid = computeSlotANatalFactors({
      profile: midProf,
      bundle: fullBundle,
      category: 'career',
    });
    expect(careerMid.some(f => f.id.endsWith('-d10') && !f.available)).toBe(true);
    expect(careerMid.some(f => f.id.includes('-lord-') && f.available)).toBe(true);

    // Unknown birth time: Lagna-indexed lords, SAV, D10 must have available === false while Karakas stay available
    const unknownProf = makeProfile({
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    const careerUnknown = computeSlotANatalFactors({
      profile: unknownProf,
      bundle: fullBundle,
      category: 'career',
    });
    const unavail = careerUnknown.filter(f => !f.available);
    const avail = careerUnknown.filter(f => f.available);
    expect(unavail.length).toBeGreaterThan(0);
    expect(avail.every(f => f.id.includes('-karaka-'))).toBe(true);
  });

  test('partitions overlapping MD/AD intervals with tau sum === 1 and caps Slot B overlap weight at 0.50x', async () => {
    const prof = makeProfile();
    const bundle = await computeCoreKundli(prof);

    // Pick two consecutive ADs inside an MD so our span crosses the exact AD transition boundary
    const firstMd = bundle.vimshottariTree[0];
    const ad0 = firstMd.children![0];
    const ad1 = firstMd.children![1];
    const mid0 = (ad0.startJd! + ad0.endJd!) / 2;
    const mid1 = (ad1.startJd! + ad1.endJd!) / 2;

    const spans = collectOverlappingDashaSpans(bundle.vimshottariTree, mid0, mid1);
    expect(spans.length).toBe(2);
    const tauSum = spans.reduce((s, sp) => s + sp.tau, 0);
    expect(tauSum).toBeCloseTo(1.0, 6);

    const noTransitOverlap = computeSlotBDashaFactors({
      profile: prof,
      bundle,
      category: 'career',
      periodStartJd: mid0,
      periodEndJd: mid1,
      activeTransitPlanetsInSlotC: new Set(),
    });
    const withAdTransitOverlap = computeSlotBDashaFactors({
      profile: prof,
      bundle,
      category: 'career',
      periodStartJd: mid0,
      periodEndJd: mid1,
      activeTransitPlanetsInSlotC: new Set([ad0.planet]),
    });

    expect(noTransitOverlap[0].weight).toBeCloseTo(1.0, 3);
    expect(withAdTransitOverlap[0].weight).toBeCloseTo(AD_TRANSIT_OVERLAP_CAP, 3);
  });
});
