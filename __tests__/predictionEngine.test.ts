declare const require: (mod: string) => unknown;
import { buildPiiStrippedAiContext } from '../src/engine/aiContext';
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import {
  buildPayloadFromAiContext,
  buildPredictionInputPayload,
} from '../src/engine/predictionInput';
import {
  FINANCE_BANNED_TERMS,
  HEALTH_BANNED_TERMS,
} from '../src/engine/predictionTemplates';
import {
  ensureNativeEngineInitialized,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import { PredictionRuleSpec } from '../src/types/prediction';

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

function makeProfile(overrides: Partial<KundliProfile> = {}): KundliProfile {
  return {
    id: 'test-engine-jaatak',
    initials: 'VS',
    name: 'Vikram Singh',
    dateOfBirth: '14 May 1994',
    timeOfBirth: '09:45 AM',
    birthplace: 'Jaipur',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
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

describe('Parashari Rule & Evidence Prediction Engine (Phase P3)', () => {
  const targetNow = new Date('2026-06-15T10:30:00.000Z');

  it('produces complete structured readings across all 9 categories without banned Health/Finance terms', async () => {
    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: targetNow });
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
      refDate: targetNow,
    });
    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      targetDate: targetNow,
    });

    const report = evaluatePredictionReport({ payload, jatakId: profile.id });
    expect(report.ruleSystem).toBe('parashari');
    expect(report.categories).toHaveLength(9);
    expect(report.disclaimer).toContain('never medical');

    for (const cat of report.categories) {
      if (cat.category !== 'upcoming_periods') {
        expect(cat.predictions.length).toBeGreaterThan(0);
      }
      expect(cat.independentLayersAligned.length).toBeGreaterThanOrEqual(
        cat.category === 'upcoming_periods' ? 0 : 1,
      );
    }

    const healthCat = report.categories.find(c => c.category === 'health')!;
    // Normalize zodiac sign "Cancer" (Karka Rashi) before scanning medical terms
    const healthText = JSON.stringify(healthCat)
      .replace(/(in|lagna|sign|ascendant|:)\s*Cancer\b/gi, '$1KarkaRashi')
      .replace(/\bCancer\s+(lagna|sign|ascendant|d\d+)\b/gi, 'KarkaRashi $1')
      .toLowerCase();
    for (const term of HEALTH_BANNED_TERMS) {
      expect(healthText).not.toContain(term);
    }

    const finCat = report.categories.find(c => c.category === 'finance')!;
    const finText = JSON.stringify(finCat).toLowerCase();
    for (const term of FINANCE_BANNED_TERMS) {
      expect(finText).not.toContain(term);
    }
  });

  it('produces genuinely distinct charts for different native Ascendants/latitudes & past vs future Dasha dates', async () => {
    const pJaipur = makeProfile({ id: 'jaipur-1' });
    const pNewYork = makeProfile({
      id: 'ny-2',
      dateOfBirth: '22 Nov 1988',
      timeOfBirth: '11:20 PM',
      birthplace: 'New York',
      region: 'NY, US',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
      coords: '40.7128° N, 74.0060° W',
    });

    const b1 = await computeCoreKundli(pJaipur, { bypassCache: true, refNowDate: targetNow });
    const b2 = await computeCoreKundli(pNewYork, { bypassCache: true, refNowDate: targetNow });

    const pay1Present = buildPredictionInputPayload({
      profile: pJaipur,
      bundle: b1,
      targetDate: targetNow,
    });
    const pay1Future = buildPredictionInputPayload({
      profile: pJaipur,
      bundle: b1,
      targetDate: new Date('2044-06-15T10:30:00.000Z'),
    });
    const pay2 = buildPredictionInputPayload({
      profile: pNewYork,
      bundle: b2,
      targetDate: targetNow,
    });

    const rep1 = evaluatePredictionReport({
      payload: pay1Present,
      jatakId: pJaipur.id,
      categories: ['career', 'current_period'],
    });
    const rep1Future = evaluatePredictionReport({
      payload: pay1Future,
      jatakId: pJaipur.id,
      categories: ['career', 'current_period'],
    });
    const rep2 = evaluatePredictionReport({
      payload: pay2,
      jatakId: pNewYork.id,
      categories: ['career', 'current_period'],
    });

    expect(rep1.summaryBanner).not.toBe(rep2.summaryBanner);
    expect(rep1.categories[1].predictions[0].title).not.toBe(
      rep1Future.categories[1].predictions[0].title,
    );
  });

  it('gating skips D10 Lagna under 15m uncertainty while keeping reliable D10 Saturn/Sun signs', async () => {
    const profile = makeProfile({
      birthTimeConfidence: '15m',
      birthTimeUncertaintyMinutes: 15,
    });
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: targetNow });
    const payload = buildPredictionInputPayload({ profile, bundle, targetDate: targetNow });
    const report = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
      categories: ['career'],
    });

    const career = report.categories[0];
    const ruleIds = career.predictions.map(p => p.ruleId);
    expect(ruleIds).not.toContain('CAREER_L3_D10_LAGNA');
    expect(ruleIds).toContain('CAREER_L3_D10_PLANETS');
    expect(
      report.birthTimeMeta.suppressedChartComponents.some(
        c => c.chartId === 'D10' && c.scope === 'ascendant_and_houses',
      ),
    ).toBe(true);
  });

  it('prevents anti-correlation inflation when multiple rules share (analyticalLayer, correlationGroupKey)', async () => {
    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: targetNow });
    const payload = buildPredictionInputPayload({ profile, bundle, targetDate: targetNow });

    const duplicateSyntheticRules: PredictionRuleSpec[] = [1, 2, 3, 4].map(n => ({
      ruleId: `SYNTH_${n}`,
      ruleName: `Correlated Rule ${n}`,
      system: 'parashari',
      category: 'career',
      applicableChart: 'D1',
      analyticalLayer: 'L1_NATAL_PROMISE',
      correlationGroupKey: 'same_group',
      requiredInputs: ['planetaryPositions'],
      basePolarity: 'supportive',
      priority: 100 - n,
      sourceReference: 'Synthetic Test',
      exceptionsChecked: [],
      limitations: [],
      evaluate: () => ({
        title: `Metric ${n}`,
        supportingFactors: [{ code: `F${n}`, label: `Factor ${n}` }],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: null,
        renderedSummary: `Summary ${n}`,
        baseStrength: 'strong',
      }),
    }));

    const rep = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
      categories: ['career'],
      rules: duplicateSyntheticRules,
    });
    expect(rep.categories[0].independentLayersAligned).toHaveLength(1);
    expect(rep.categories[0].overallEvidence).toBe('weak_isolated');
  });

  it('runs gracefully on AiKundliContext fallback without crashing or inventing missing metrics', async () => {
    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: targetNow });
    const aiCtx = buildPiiStrippedAiContext({ profile, bundle, gochara: null });
    const fallbackPayload = buildPayloadFromAiContext({ aiContext: aiCtx, targetDate: targetNow });

    const rep = evaluatePredictionReport({ payload: fallbackPayload, jatakId: profile.id });
    expect(rep.sourceMode).toBe('ai_context_fallback');
    expect(rep.categories).toHaveLength(9);
    expect(rep.availabilitySummary.omittedOrPendingGroups.length).toBeGreaterThan(5);
  });
});
