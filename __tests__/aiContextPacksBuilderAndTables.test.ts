declare const require: (mod: string) => unknown;
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  buildScopedContextPacks,
  PACK_HARD_TOKEN_LIMIT,
  PREV_ANSWER_CTX_MAX_TOKENS,
} from '../src/engine/llm/contextPackBuilder';
import {
  ASTRO_INTERPRETIVE_RELEASE_STATUS,
  evaluateChildrenContext,
  evaluateDoshaVisibility,
  evaluateEducationClusters,
  evaluateForeignContext,
  evaluateJobVsBusiness,
  INTERPRETIVE_RULES_VERSION,
} from '../src/engine/llm/interpretiveRuleTables';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { routeChatIntent } from '../src/engine/predictionIntentRouter';
import { ensureNativeEngineInitialized, setTestCliExecutor } from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import { PredictionInputPayload } from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makeEngineProfile(overrides?: Partial<KundliProfile>): KundliProfile {
  return {
    id: 'p2-engine-exact',
    initials: 'AR',
    name: 'Ananya Rao',
    dateOfBirth: '18 Dec 1995',
    timeOfBirth: '14:06',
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

describe('Phase P2: Interpretive Rule Tables & Modular Context Packs (1–7)', () => {
  const refDate = new Date('2026-12-18T14:06:00.000Z');
  let exactProfile: KundliProfile;
  let exactPayload: PredictionInputPayload;
  let unknownTobProfile: KundliProfile;
  let unknownTobPayload: PredictionInputPayload;

  beforeAll(async () => {
    const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
    const { execFileSync } = require('child_process') as {
      execFileSync: (f: string, a: string[], o: { encoding: string; maxBuffer: number }) => string;
    };
    if (!existsSync(CLI_BIN)) throw new Error(`Missing C++ CLI at ${CLI_BIN}`);
    setTestCliExecutor(args => {
      const out = execFileSync(CLI_BIN, args, {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 16,
      });
      return JSON.parse(out.trim());
    });
    await ensureNativeEngineInitialized();

    const buildFor = async (prof: KundliProfile) => {
      const bundle = await computeCoreKundli(prof, { bypassCache: true, refNowDate: refDate });
      const moon = bundle.planets.find(p => p.name === 'Moon')!;
      const gochara = await computeGocharaReport({
        natalMoonSignIdx: moon.signIndex,
        natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
        natalLagnaSignIdx: bundle.lagnaSignIndex,
        ayanamsa: 'lahiri',
        nodeMode: 'mean',
        latitude: prof.latitude,
        longitude: prof.longitude,
        offsetMin: bundle.timeMeta.tzOffsetMin,
        ianaTimezone: prof.timezone,
        ashtakavarga: bundle.ashtakavarga,
        refDate,
      });
      return buildPredictionInputPayload({
        profile: prof,
        bundle,
        gochara,
        targetDate: refDate,
      });
    };

    exactProfile = makeEngineProfile();
    exactPayload = await buildFor(exactProfile);

    unknownTobProfile = makeEngineProfile({
      id: 'p2-engine-unknown',
      birthTimeConfidence: 'unknown',
      birthTimeUncertaintyMinutes: 720,
    });
    unknownTobPayload = await buildFor(unknownTobProfile);
  });

  it('evaluates versioned interpretiveRuleTables with hedged [Unverified] wording, neutral unknown-TOB ties, and accurate 14:06 Mangal Dosha', () => {
    expect(INTERPRETIVE_RULES_VERSION).toBe('1.0.0');
    expect(ASTRO_INTERPRETIVE_RELEASE_STATUS).toContain(
      'internal only, release blocked pending Jyotish reviewer sign-off',
    );

    const edu = evaluateEducationClusters(exactPayload);
    expect(edu.ruleId).toBe('RULE_EDU_CLUSTERS');
    expect(edu.hedgedSummary.toLowerCase()).toMatch(/lean toward|suggest/);
    expect(edu.hedgedSummary).not.toMatch(/guaranteed|100%|certainly/i);

    const jobBiz = evaluateJobVsBusiness(exactPayload);
    expect(jobBiz.ruleId).toBe('RULE_JOB_VS_BIZ');
    expect(jobBiz.hedgedSummary).not.toMatch(/\bSAV\b|%|guaranteed/i);

    const foreign = evaluateForeignContext(exactPayload);
    expect(foreign.ruleId).toBe('RULE_FOREIGN_TRAVEL');

    const children = evaluateChildrenContext(exactPayload);
    expect(children.ruleId).toBe('RULE_CHILDREN_D7');
    expect(children.hedgedSummary).not.toMatch(/childless|boy|girl|miscarriage/i);

    // Unknown TOB OQ-1: balanced/neutral wording without house claims
    const eduUnknown = evaluateEducationClusters(unknownTobPayload);
    expect(eduUnknown.isTieOrNeutral).toBe(true);
    expect(eduUnknown.hedgedSummary).not.toMatch(/\bHouse\s+\d+|\b\d+(st|nd|rd|th)\s+house\b/i);

    // Table 5 Dosha visibility: Kuja on 14:06 Aries Lagna is Mild (Moon/Venus), NOT Cancelled; Kaal Sarp suppressed on career/study
    const doshaStudy = evaluateDoshaVisibility(exactPayload, 'education_choice');
    expect(doshaStudy.kaalSarpLine).toBeNull();
    expect(doshaStudy.kujaDoshaLine).toBeNull();

    const doshaMarriage = evaluateDoshaVisibility(exactPayload, 'marriage_relationships');
    expect(doshaMarriage.kaalSarpLine).toBeNull();
    expect(doshaMarriage.kujaDoshaLine).toContain('No Kuja Dosha from Lagna');

    const doshaYoga = evaluateDoshaVisibility(exactPayload, 'personality_yogas');
    expect(doshaYoga.kaalSarpLine).toContain('classical Parashari texts do not define this');
  });

  it('builds scoped Context Packs (1–7) for all 7 worked questions under token cap with zero banned labels, %, SAV, or unrequested transits', () => {
    const questions = [
      'what is my DOB',
      'which field of study will I do',
      'which business or job suits me',
      'will I marry soon',
      'when will I get a job',
      'how is my finance now',
      'how much percent will I succeed in business',
    ];

    const BANISHED_REGEX =
      /\b(short phase|sookshma \(fine shift\)|sookshma shift|main sub-chapter|clearing pace|sav points|ashtakavarga points|engine field clues|engine balance|tendency direction)\b/i;

    for (const q of questions) {
      const routed = routeChatIntent(q, { now: refDate });
      const report = evaluatePredictionReport({
        payload: exactPayload,
        jatakId: exactProfile.id,
        categories: routed.categories,
      });
      const scoped = buildScopedContextPacks({
        question: q,
        routedIntent: routed,
        profile: exactProfile,
        payload: exactPayload,
        report,
        todayDate: refDate,
      });

      expect(scoped.estimatedTokens).toBeLessThanOrEqual(PACK_HARD_TOKEN_LIMIT);
      expect(scoped.promptText).not.toMatch(/\d+\s*%/);
      expect(scoped.promptText).not.toMatch(BANISHED_REGEX);

      if (routed.resolvedType === 'A') {
        expect(scoped.promptText).toContain('18 Dec 1995');
        expect(scoped.facts.allowTransits).toBe(false);
        expect(scoped.facts.allowDashaDetails).toBe(false);
        expect(scoped.facts.allowDailyPhases).toBe(false);
        expect(scoped.promptText).not.toMatch(/\b(Transiting|Sade Sati|Tarabala|Chandrabala|Sookshma)\b/i);
      }
      if (routed.resolvedType === 'B') {
        expect(scoped.facts.allowTransits).toBe(false);
        expect(scoped.facts.allowDashaDetails).toBe(false);
        expect(scoped.facts.allowDailyPhases).toBe(false);
        expect(scoped.promptText).not.toMatch(/\b(Transiting|Sade Sati|Tarabala|Chandrabala|Sookshma|Mahadasha)\b/i);
      }
      if (routed.resolvedType === 'C') {
        expect(scoped.facts.allowTransits).toBe(true);
        expect(scoped.facts.allowDashaDetails).toBe(true);
        expect(scoped.facts.allowDailyPhases).toBe(false);
        expect(scoped.promptText).not.toMatch(/\b(Sade Sati|Tarabala|Chandrabala|Sookshma)\b/i);
      }
      if (routed.resolvedType === 'D') {
        expect(scoped.facts.allowTransits).toBe(true);
        expect(scoped.facts.allowDashaDetails).toBe(true);
        expect(scoped.facts.allowDailyPhases).toBe(true);
      }
      if (routed.resolvedType === 'E') {
        expect(scoped.facts.allowTransits).toBe(false);
        expect(scoped.packTexts.unsupported_boundary_pack).toContain('cannot compute an exact numerical percentage');
      }
    }
  });

  it('includes bounded previous_answer_context (<=45 tok) for Type F follow-up "Why?" and preserves OQ-1 unknown birth time safety', () => {
    const t1 = routeChatIntent('When will I get a job', { now: refDate });
    const t2 = routeChatIntent('Why?', {
      lastCategories: t1.categories,
      lastTurn: {
        questionType: t1.questionType,
        resolvedType: t1.resolvedType,
        subTopic: t1.subTopic,
        categories: t1.categories,
      },
      now: refDate,
    });
    const report = evaluatePredictionReport({
      payload: unknownTobPayload,
      jatakId: unknownTobProfile.id,
      categories: t2.categories,
    });
    const scoped = buildScopedContextPacks({
      question: 'Why?',
      routedIntent: t2,
      profile: unknownTobProfile,
      payload: unknownTobPayload,
      report,
      previousMessages: [
        { role: 'user', content: 'When will I get a job', queryCategories: ['career'] },
        {
          role: 'assistant',
          content:
            'Your strongest window runs through 01 May 2027 under Saturn and Rahu chapters. Supporting transits align well.',
          queryCategories: ['career'],
        },
      ],
      todayDate: refDate,
    });

    expect(scoped.packTexts.previous_answer_context).toBeTruthy();
    expect(Math.ceil((scoped.packTexts.previous_answer_context?.length ?? 0) / 3.5)).toBeLessThanOrEqual(
      PREV_ANSWER_CTX_MAX_TOKENS,
    );
    expect(scoped.promptText).not.toMatch(/\b(1st|2nd|4th|5th|6th|7th|9th|10th|11th)\s+house\b/i);
  });
});
