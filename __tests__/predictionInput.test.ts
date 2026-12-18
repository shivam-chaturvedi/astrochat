declare const require: (mod: string) => unknown;
import { buildPiiStrippedAiContext } from '../src/engine/aiContext';
import { computeGocharaReport } from '../src/engine/gochara';
import {
  PAYLOAD_EAGER_VARGAS,
  computeCoreKundli,
  computeTodayPanchanga,
} from '../src/engine/kundliEngine';
import {
  buildPayloadFromAiContext,
  buildPredictionInputPayload,
  computeCanonicalPayloadDigest,
  stableStringifyPayload,
} from '../src/engine/predictionInput';
import {
  ensureNativeEngineInitialized,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import { PREDICTION_INPUT_SCHEMA_VERSION } from '../src/types/prediction';

beforeAll(async () => {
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
  await ensureNativeEngineInitialized();
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeTestProfile(overrides: Partial<KundliProfile> = {}): KundliProfile {
  return {
    id: 'test-jaatak-001',
    initials: 'AR',
    name: 'Aarav Sharma PrivatePII',
    dateOfBirth: '14 May 1994',
    timeOfBirth: '09:45 AM',
    birthplace: 'Jaipur SecretCity',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: {
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      houseSystem: 'whole_sign',
    },
    moonSignIndex: 2,
    moonSign: 'Gemini',
    lagnaSign: 'Gemini',
    lagnaDegree: '12°00\'',
    lagnaNakshatra: 'Ardra',
    moonNakshatra: 'Punarvasu',
    sunSign: 'Taurus',
    sunNakshatra: 'Krittika',
    dashaSummary: '',
    ...overrides,
  };
}

describe('PredictionInputPayload v1.0.0 Builder & Uncertainty Contract (Phase P2)', () => {
  const fixedTargetDate = new Date('2026-06-15T10:30:00.000Z');

  it('builds complete D1 (9 Grahas, 12 houses), 21 Vargas, Shadbala, BhavaBala, BAV/SAV, KP & Panchanga cleanly', async () => {
    const profile = makeTestProfile();
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: profile.latitude,
      longitude: profile.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      ianaTimezone: profile.timezone,
      ashtakavarga: bundle.ashtakavarga,
      refDate: fixedTargetDate,
    });
    const todayPanchanga = await computeTodayPanchanga({
      latitude: profile.latitude,
      longitude: profile.longitude,
      timezone: profile.timezone,
      locationLabel: 'Jaipur',
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      nowDate: fixedTargetDate,
    });

    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      todayPanchanga,
      targetDate: fixedTargetDate,
    });

    expect(payload.schemaVersion).toBe(PREDICTION_INPUT_SCHEMA_VERSION);
    expect(payload.sourceMode).toBe('full_bundle');

    // 1. D1 9 Grahas + 12 houses
    expect(payload.planetaryPositions).toHaveLength(9);
    expect(payload.houses.natalHouseFrameReliable).toBe(true);
    expect(payload.houses.wholeSignHouseLords).toHaveLength(12);
    expect(payload.houses.bhavaCuspsPlacidusDeg).toHaveLength(12);
    expect(payload.houses.ascendant).not.toBeNull();

    // 2. All 21 PAYLOAD_EAGER_VARGAS present
    for (const vNum of PAYLOAD_EAGER_VARGAS) {
      const key = `D${vNum}`;
      expect(payload.divisionalCharts[key]).toBeDefined();
      expect(payload.divisionalCharts[key].planets).toHaveLength(9);
      expect(payload.divisionalCharts[key].ascendantUncertaintyGate.marginSource).not.toBe(
        'unmeasured',
      );
    }

    // 3. Shadbala (7), BhavaBala (12), BAV (7x12) + SAV (12) + savByHouse
    expect(payload.planetaryStrengths).toHaveLength(7);
    expect(payload.bhavaBala).toHaveLength(12);
    expect(Object.keys(payload.ashtakavarga!.bav)).toHaveLength(7);
    expect(payload.ashtakavarga!.sav).toHaveLength(12);
    expect(payload.ashtakavarga!.savByHouse).not.toBeNull();

    // 4. Yogini & Ashtottari explicitly tagged 'partial'
    expect(payload.availability.dashaSystems.yogini.status).toBe('partial');
    expect(payload.availability.dashaSystems.ashtottari.status).toBe('partial');
    expect(payload.dashaSystems.yogini[0].startJd).toBeNull();

    // 5. Strict PII exclusion
    const json = stableStringifyPayload(payload);
    expect(json).not.toContain('Aarav');
    expect(json).not.toContain('PrivatePII');
    expect(json).not.toContain('SecretCity');
    expect(json).not.toContain('test-jaatak-001');
  });

  it('triggers lazy sections on un-warmed bundle and achieves identical payloadHash parity with pre-warmed bundle', async () => {
    const profile = makeTestProfile();
    const coldBundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    // Strip optional lazy fields to simulate unvisited Analysis/Varshaphal tabs
    delete coldBundle.shadbala;
    delete coldBundle.bhavaBala;
    delete coldBundle.ashtakavarga;
    delete coldBundle.yogasAndDoshas;
    delete coldBundle.aspects;
    delete coldBundle.kp;
    delete coldBundle.varshaphal;

    const payloadFromCold = buildPredictionInputPayload({
      profile,
      bundle: coldBundle,
      targetDate: fixedTargetDate,
    });
    const warmBundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const payloadFromWarm = buildPredictionInputPayload({
      profile,
      bundle: warmBundle,
      targetDate: fixedTargetDate,
    });

    expect(payloadFromCold.planetaryStrengths).toHaveLength(7);
    expect(payloadFromCold.yogas.length + payloadFromCold.doshas.length).toBeGreaterThan(0);
    expect(payloadFromCold.kpData).not.toBeNull();
    expect(payloadFromCold.varshaphal).not.toBeNull();
    expect(payloadFromCold.payloadHash).toBe(payloadFromWarm.payloadHash);
  });

  it('decouples Varga Ascendant suppression from reliable planetary Varga signs (D10 suppressed, D10 Saturn/Jupiter preserved)', async () => {
    const baseProfile = makeTestProfile();
    const baselineBundle = await computeCoreKundli(baseProfile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const margins = baselineBundle.timeMeta.marginsMinutes;

    // Pick uncertainty strictly > d10Lagna margin and < d1Lagna margin when possible
    const targetedUncertainty =
      margins.d10Lagna + 2 < margins.d1Lagna
        ? Math.ceil(margins.d10Lagna) + 1
        : Math.max(margins.d10Lagna + 1, 15);

    const uncertainProfile = makeTestProfile({
      birthTimeConfidence: '15m',
      birthTimeUncertaintyMinutes: targetedUncertainty,
    });
    const uncertainBundle = await computeCoreKundli(uncertainProfile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const payload = buildPredictionInputPayload({
      profile: uncertainProfile,
      bundle: uncertainBundle,
      targetDate: fixedTargetDate,
    });

    const d10 = payload.divisionalCharts.D10;
    expect(d10.ascendantUncertaintyGate.suppressed).toBe(true);
    expect(d10.componentStatus.ascendantAndHouses).toBe('suppressed_uncertainty');
    expect(d10.ascendant).toBeNull();
    expect(d10.planets.every(p => p.house === null)).toBe(true);

    // Slow planets (Saturn, Jupiter) still retain reliable D10 sign placements
    const d10Saturn = d10.planets.find(p => p.name === 'Saturn')!;
    expect(d10Saturn.planetVargaSignReliable).toBe(true);
    expect(d10Saturn.signIndex).not.toBeNull();
    expect(d10.componentStatus.planetarySigns).not.toBe('suppressed_uncertainty');
  });

  it('suppresses D1 wholeSignHouse frame when time uncertainty exceeds d1Lagna while retaining planet signs', async () => {
    const unknownProfile = makeTestProfile({
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    const bundle = await computeCoreKundli(unknownProfile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const payload = buildPredictionInputPayload({
      profile: unknownProfile,
      bundle,
      targetDate: fixedTargetDate,
    });

    expect(payload.houses.natalHouseFrameReliable).toBe(false);
    expect(payload.houses.ascendant).toBeNull();
    expect(payload.houses.wholeSignHouseLords).toBeNull();
    expect(payload.availability.natalHouseFrame.status).toBe('suppressed_uncertainty');
    expect(payload.availability.bhavaBala.status).toBe('suppressed_uncertainty');
    expect(payload.ashtakavarga?.savByHouse).toBeNull();

    // Slow outer planets still have reliable D1 signs while Moon nakshatra & house are nulled
    const jupiter = payload.planetaryPositions.find(p => p.name === 'Jupiter')!;
    expect(jupiter.wholeSignHouse).toBeNull();
    expect(jupiter.signIndex).not.toBeNull();
  });

  it('supports irregular D30 (Trimshamsha) cusp margins and optional all_d1_to_d60 scope', async () => {
    const profile = makeTestProfile();
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      targetDate: fixedTargetDate,
      vargaScope: 'all_d1_to_d60',
    });

    expect(Object.keys(payload.divisionalCharts)).toHaveLength(60);
    expect(payload.divisionalCharts.D30.ascendantUncertaintyGate.exactBoundaryMarginMinutes).not.toBeNull();
    expect(payload.divisionalCharts.D30.planets[0].degInSignFloat).not.toBeNull();
    expect(payload.divisionalCharts.D33.isClassicalParashara).toBe(false);
    expect(payload.availability.divisionalCharts.D33.detail).toBe(
      'cyclic_parivritti_non_bphs',
    );
  });

  it('marks omitted sections properly when adapting fallback AiKundliContext', async () => {
    const profile = makeTestProfile();
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: fixedTargetDate,
    });
    const aiCtx = buildPiiStrippedAiContext({ profile, bundle, gochara: null });
    const fallbackPayload = buildPayloadFromAiContext({
      aiContext: aiCtx,
      targetDate: fixedTargetDate,
    });

    expect(fallbackPayload.sourceMode).toBe('ai_context_fallback');
    expect(fallbackPayload.availability.planetaryStrengths.status).toBe(
      'omitted_in_source',
    );
    expect(fallbackPayload.availability.ashtakavarga.status).toBe('omitted_in_source');
    expect(fallbackPayload.availability.divisionalCharts.D10.status).toBe('partial');
    expect(fallbackPayload.planetaryPositions).toHaveLength(9);
  });

  it('produces identical canonical hash regardless of object key serialization order', () => {
    const a: Record<string, unknown> = { z: 1, a: { c: 3, b: 2 } };
    const b: Record<string, unknown> = { a: { b: 2, c: 3 }, z: 1 };
    expect(computeCanonicalPayloadDigest(a)).toBe(computeCanonicalPayloadDigest(b));
  });
});
