declare const require: (mod: string) => unknown;
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  BRIEF_HARD_TOKEN_LIMIT,
  buildAnswerBrief,
  buildPreviousTurnSlot,
  estimateTokenCount,
  formatHumanDuration,
  PREVIOUS_TURN_MAX_TOKENS,
  stripInternalProvenance,
} from '../src/engine/llm/answerBriefBuilder';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { ALL_PREDICTION_CATEGORIES } from '../src/engine/predictionTemplates';
import {
  findSignIngressesInWindow,
  findStationsInWindow,
} from '../src/engine/transitEvents';
import { dateToJd } from '../src/utils/timeNormalization';
import {
  ensureNativeEngineInitialized,
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import {
  PersistedChatMessage,
  PredictionCategoryId,
} from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makeProfile(overrides: Partial<KundliProfile> = {}): KundliProfile {
  return {
    id: 'l3-test-profile',
    initials: 'AR',
    name: 'Ananya Rao',
    dateOfBirth: '18 Dec 1995',
    timeOfBirth: '02:06 PM',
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
    moonSignIndex: 11,
    moonSign: 'Pisces',
    lagnaSign: 'Aries',
    lagnaDegree: "10°00'",
    lagnaNakshatra: 'Ashwini',
    moonNakshatra: 'Revati',
    sunSign: 'Sagittarius',
    sunNakshatra: 'Mula',
    dashaSummary: '',
    ...overrides,
  };
}

const SAMPLE_QUESTIONS: Record<PredictionCategoryId, string> = {
  career: 'When will I get a good job or promotion?',
  finance: 'How are my finances and savings discipline looking?',
  relationships: 'How do partnerships and marriage look this year?',
  education: 'Is this a good period for exams and focused study?',
  health: 'How are my daily energy and stress levels?',
  family_property: 'Is home life stable for buying property?',
  personality: 'What are my core strengths in this chart?',
  current_period: 'How is my current Dasha and transit period right now?',
  upcoming_periods: 'What major changes are coming over the next year?',
};

describe('Phase L3: Answer Brief Builder & StructuredBriefFacts (Programmatic Engine Fixtures)', () => {
  const refDate = new Date('2026-12-18T14:06:00.000Z');

  beforeAll(async () => {
    const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
    const { execFileSync } = require('child_process') as {
      execFileSync: (
        f: string,
        a: string[],
        o: { encoding: string; maxBuffer: number },
      ) => string;
    };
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
    await ensureNativeEngineInitialized();
  });

  afterAll(() => {
    setTestCliExecutor(null);
  });

  test('formatHumanDuration and stripInternalProvenance remove 0d, negative days, hashes, and rule codes', () => {
    expect(formatHumanDuration(0, 'left')).toBe('shifting today');
    expect(formatHumanDuration(-2, 'away')).toBe('starting today');
    expect(formatHumanDuration(60, 'away')).toBe('in about 2 months');
    expect(formatHumanDuration(610, 'left')).toContain('1 year');

    const raw =
      'FIN_L1_H2_H11_LORDS: L1_NATAL_PROMISE active (in 0 days) [-3d] fnv128:deadbeef SEFLG_MOSEPH — steady gains.';
    const clean = stripInternalProvenance(raw);
    expect(clean).not.toMatch(/FIN_L1_H2_H11_LORDS|L1_NATAL_PROMISE|fnv128:|SEFLG_MOSEPH|0d|-3d|\u2014/);
    expect(clean).toContain('starting today');
    expect(clean).toContain('steady gains');
  });

  test('builds <1000-token grounded briefs & StructuredBriefFacts across all 9 topics from real engine data', async () => {
    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: refDate,
    });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const startJd = dateToJd(refDate);
    const endJd = startJd + 450;

    const [gochara, ingRes, stRes] = await Promise.all([
      computeGocharaReport({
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
        refDate,
      }),
      findSignIngressesInWindow({
        startJd,
        endJd,
        planets: ['Jupiter', 'Saturn', 'Rahu', 'Ketu'],
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: profile.latitude,
        longitude: profile.longitude,
        ianaTimezone: profile.timezone,
      }),
      findStationsInWindow({
        startJd,
        endJd,
        planets: ['Jupiter', 'Saturn'],
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: profile.latitude,
        longitude: profile.longitude,
        ianaTimezone: profile.timezone,
      }),
    ]);

    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      transitIngresses: ingRes.ingresses,
      transitStations: stRes.stations,
      targetDate: refDate,
    });
    const report = evaluatePredictionReport({ payload, jatakId: profile.id });

    for (const category of ALL_PREDICTION_CATEGORIES) {
      const brief = buildAnswerBrief({
        question: SAMPLE_QUESTIONS[category],
        payload,
        report,
        categories: [category],
        todayDate: refDate,
      });

      expect(brief.estimatedTokens).toBeLessThan(BRIEF_HARD_TOKEN_LIMIT);
      expect(brief.promptText).toContain(`QUESTION: ${SAMPLE_QUESTIONS[category]}`);
      expect(brief.promptText).toContain('TODAY: 18 Dec 2026');
      expect(brief.promptText).toContain('ACTIVE_DASHA:');
      expect(brief.promptText).not.toMatch(/\b0d\b|\b-\d+d\b|\bfnv128:|SEFLG_MOSEPH|suppressedChartComponents|\b[A-Z]+_L[1-6]_/);
      expect(/[\u2012\u2013\u2014\u2015]/.test(brief.promptText)).toBe(false);

      expect(brief.facts.dashaLevelPlanet.md).toBe(
        payload.dashaSystems.vimshottari.activeChainAtTarget!.md,
      );
      expect(brief.facts.dashaLevelPlanet.ad).toBe(
        payload.dashaSystems.vimshottari.activeChainAtTarget!.ad,
      );
      expect(brief.facts.dashaLevelPlanet.pd).toBe(
        payload.dashaSystems.vimshottari.activeChainAtTarget!.pd,
      );
      expect(brief.facts.planetSign.Moon.natal).toBe(moon.sign);
      expect(brief.facts.allowedPlanets.size).toBeGreaterThanOrEqual(3);
      expect(brief.facts.allowedSigns.size).toBeGreaterThanOrEqual(2);
      expect(brief.facts.windows.length).toBeGreaterThan(0);
    }
  });

  test('OQ-1: unknown TOB silently omits Lagna, TOPIC_HOUSES, and natal houses without emitting chat warnings', async () => {
    const unknownProfile = makeProfile({
      id: 'l3-unknown-tob',
      dateOfBirth: '14 May 1994',
      timeOfBirth: '09:45 AM',
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    const bundle = await computeCoreKundli(unknownProfile, {
      bypassCache: true,
      refNowDate: refDate,
    });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: unknownProfile.latitude,
      longitude: unknownProfile.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      ianaTimezone: unknownProfile.timezone,
      ashtakavarga: bundle.ashtakavarga,
      refDate,
    });
    const payload = buildPredictionInputPayload({
      profile: unknownProfile,
      bundle,
      gochara,
      targetDate: refDate,
    });
    const report = evaluatePredictionReport({
      payload,
      jatakId: unknownProfile.id,
      categories: ['career'],
    });

    const brief = buildAnswerBrief({
      question: 'When will my career improve?',
      payload,
      report,
      categories: ['career'],
      todayDate: refDate,
    });

    expect(brief.promptText).not.toContain('TOPIC_HOUSES:');
    expect(brief.promptText).not.toContain('rising');
    expect(brief.promptText).not.toMatch(/unknown birth time|gated|suppressed/i);
    expect(brief.promptText).toContain(`Moon in ${moon.sign}`);
    expect(brief.facts.planetHouse.Saturn.natal).toBeNull();
    expect(brief.facts.planetHouse.Saturn.transitFromLagna).toBeUndefined();
    expect(brief.facts.planetRulesHouses.Saturn).toEqual([]);
  });

  test('uncertain 15m TOB silently omits unreliable varga diagnostics cleanly', async () => {
    const approxProfile = makeProfile({
      id: 'l3-approx-tob',
      birthTimeConfidence: '15m',
      birthTimeUncertaintyMinutes: 15,
    });
    const bundle = await computeCoreKundli(approxProfile, {
      bypassCache: true,
      refNowDate: refDate,
    });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: approxProfile.latitude,
      longitude: approxProfile.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      ianaTimezone: approxProfile.timezone,
      ashtakavarga: bundle.ashtakavarga,
      refDate,
    });
    const payload = buildPredictionInputPayload({
      profile: approxProfile,
      bundle,
      gochara,
      targetDate: refDate,
    });
    const report = evaluatePredictionReport({
      payload,
      jatakId: approxProfile.id,
      categories: ['finance'],
    });
    const brief = buildAnswerBrief({
      question: 'How is my savings outlook?',
      payload,
      report,
      categories: ['finance'],
      todayDate: refDate,
    });
    expect(brief.promptText).not.toMatch(/suppressed|gated|±15|uncertainty/i);
    expect(brief.estimatedTokens).toBeLessThan(BRIEF_HARD_TOKEN_LIMIT);
  });

  test('PREVIOUS_TURN follow-up slot stays <= 80 tokens and carries prior context in memory', async () => {
    const prevMsgs: Array<
      Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>
    > = [
      {
        role: 'user',
        content: 'How are my finances and monthly savings looking for early next year?',
        queryCategories: ['finance'],
      },
      {
        role: 'assistant',
        content:
          'Your Saturn Mahadasha keeps income steady with disciplined expense tracking through February 2027. Jupiter shifts on 25 Jan 2027 to support better saving habits.',
        queryCategories: ['finance'],
      },
    ];

    const slot = buildPreviousTurnSlot(prevMsgs, 'Why is February 2027 important?');
    expect(slot).not.toBeNull();
    expect(estimateTokenCount(slot!)).toBeLessThanOrEqual(PREVIOUS_TURN_MAX_TOKENS);
    expect(slot).toContain('finance');

    const profile = makeProfile();
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: refDate,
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
      refDate,
    });
    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      targetDate: refDate,
    });
    const report = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
      categories: ['finance'],
    });
    const brief = buildAnswerBrief({
      question: 'Why is February 2027 important?',
      payload,
      report,
      categories: ['finance'],
      previousMessages: prevMsgs,
      todayDate: refDate,
    });

    expect(brief.previousTurnSlot).toBe(slot);
    expect(brief.promptText).toContain(`PREVIOUS_TURN: ${slot}`);
    expect(brief.estimatedTokens).toBeLessThan(BRIEF_HARD_TOKEN_LIMIT);
  });
});
