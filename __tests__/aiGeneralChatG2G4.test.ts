declare const require: (mod: string) => unknown;
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { validateLlmReplyAgainstBrief } from '../src/engine/llm/briefValidator';
import {
  computeDynamicEvidenceUiMeta,
  executeCategoryFetch,
  validateAndClampCategoryRequest,
} from '../src/engine/llm/categoryCatalog';
import { runChatGenerationPipeline } from '../src/engine/llm/chatGenerationPipeline';
import {
  LlamaRnRuntime,
  setTestLlmExecutor,
} from '../src/engine/llm/llmRuntime';
import {
  DevFileModelProvider,
  setActiveModelProvider,
} from '../src/engine/llm/modelProvider';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { routeChatIntent } from '../src/engine/predictionIntentRouter';
import { ensureNativeEngineInitialized, setTestCliExecutor } from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import {
  PersistedChatMessage,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makePpoProfile(): KundliProfile {
  return {
    id: 'ppo-g4',
    initials: 'PP',
    name: 'ppo',
    dateOfBirth: '02 Aug 1999',
    timeOfBirth: '23:55',
    birthplace: 'Mathura',
    region: 'Uttar Pradesh, IN',
    countryCode: 'IN',
    coords: '27.5035° N, 77.67215° E',
    latitude: 27.5035,
    longitude: 77.67215,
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
  };
}

describe('Phase G2-G4: Category Loop, Clamping, Clarify Options, Validator Fixes & Scenarios S1-S7', () => {
  const refDate = new Date('2026-12-18T12:00:00.000Z');
  let ppo: KundliProfile;
  let payload: PredictionInputPayload;
  let report: StructuredPredictionReport;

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

    ppo = makePpoProfile();
    const bundle = await computeCoreKundli(ppo, { bypassCache: true, refNowDate: refDate });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: ppo.latitude,
      longitude: ppo.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      refDate,
    });
    payload = buildPredictionInputPayload({
      profile: ppo,
      bundle,
      gochara,
      todayPanchanga: null,
      targetDate: refDate,
    });
    report = evaluatePredictionReport({
      payload,
      jatakId: ppo.id,
      categories: ['education', 'career', 'current_period', 'upcoming_periods'],
    });
  });

  beforeEach(() => {
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: '/tmp/ready.gguf',
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );
  });

  afterEach(() => {
    setTestLlmExecutor(null);
  });

  afterAll(() => {
    setTestCliExecutor(null);
  });

  it('S1-S3: enforces Category-Driven scoping for profile-only, 2027-2028 date-filtered timing, and natal career without Dasha', async () => {
    // S1: Profile-only DOB query
    const dobReq = validateAndClampCategoryRequest(
      { action: 'fetch', categories: ['profile'] },
      '1999-08-02',
      refDate,
      'What are my birth details?',
    );
    const dobOut = executeCategoryFetch({ request: dobReq, profile: ppo, payload, todayDate: refDate });
    expect(dobOut.fetchedText).toContain('August 2, 1999 (02 Aug 1999)');
    expect(dobOut.factsDelta.allowDashaDetails).toBe(false);
    expect(dobOut.factsDelta.allowTransits).toBe(false);
    const dobMeta = computeDynamicEvidenceUiMeta({ categoriesFetched: ['profile'] });
    expect(dobMeta.showBirthDetailsCaption).toBe(true);
    expect(dobMeta.hideDrawer).toBe(true);

    // S2: 2027-2028 future range
    const r2027 = validateAndClampCategoryRequest(
      {
        action: 'fetch',
        categories: ['dasha', 'transits', 'moon_nakshatra'],
        start_date: '2027-01-01',
        end_date: '2028-12-31',
      },
      '1999-08-02',
      refDate,
      'Tell me about 2027 to 2028',
    );
    const out2027 = executeCategoryFetch({ request: r2027, profile: ppo, payload, todayDate: refDate });
    expect(out2027.factsDelta.allowDashaDetails).toBe(true);
    expect(out2027.factsDelta.allowTransits).toBe(true);
    expect(out2027.factsDelta.allowedYearsRange).toEqual({
      minYear: 2027,
      maxYear: 2028,
      enforced: true,
    });

    // S3: Repair shop vs AI static comparison — NO dasha/transits fetched
    const repairReq = validateAndClampCategoryRequest(
      { action: 'fetch', categories: ['d1_chart', 'lords_aspects', 'varga_d10', 'varga_d24', 'strengths'] },
      '1999-08-02',
      refDate,
      'Should I open a repair shop or learn AI?',
    );
    const outRepair = executeCategoryFetch({ request: repairReq, profile: ppo, payload, todayDate: refDate });
    expect(outRepair.factsDelta.allowDashaDetails).toBe(false);
    expect(outRepair.factsDelta.allowTransits).toBe(false);
    expect(outRepair.fetchedText).toContain('D24');
    expect(outRepair.fetchedText).toContain('D10');
    const natalMeta = computeDynamicEvidenceUiMeta({ categoriesFetched: repairReq.categories });
    expect(natalMeta.resolvedType).toBe('B');
    expect(natalMeta.hideDrawer).toBe(false);
  });

  it('S4 & S5: loop breaker stops duplicate/4+ rounds cleanly & parameter clamping fixes inverted/invalid dates', async () => {
    // S5: Inverted dates + >10y dasha / >3y transit clamping + garbage dates
    const inv = validateAndClampCategoryRequest(
      { action: 'fetch', categories: ['transits'], start_date: '2035-01-01', end_date: '2025-01-01' },
      '1999-08-02',
      refDate,
    );
    expect(inv.startDateIso).toBe('2025-01-01');
    expect(inv.endDateIso).toBe('2028-01-02'); // exact 1096d span (2025/2026/2027 = 1095d)
    expect(inv.dateClampedNote).toContain('Swapped inverted');

    const bad = validateAndClampCategoryRequest(
      { action: 'fetch', categories: ['dasha'], start_date: 'not-a-date', end_date: 'bad' },
      '1999-08-02',
      refDate,
    );
    expect(bad.startDateIso).toBe('2026-12-18');
    expect(bad.dateClampedNote).toContain('normalized');

    // S4: Loop breaker stops on duplicate fetch request & respects MAX_FETCH_ROUNDS
    let selectorCalls = 0;
    setTestLlmExecutor(async p => {
      if (p.temperature === 0) {
        selectorCalls++;
        return {
          text: JSON.stringify({
            action: 'fetch',
            categories: ['dasha'],
            start_date: '2027-01-01',
            end_date: '2028-12-31',
            more_needed: true, // tries to keep looping!
          }),
        };
      }
      return {
        text: JSON.stringify({
          reply_main: 'Your 2027 to 2028 timeframe highlights steady Vimshottari progress.',
          reply_detail: 'Focus on structured skill development through those sub-periods.',
        }),
      };
    });

    const routed = routeChatIntent('Tell me about 2027 to 2028', { now: refDate });
    const res = await runChatGenerationPipeline({
      question: 'Tell me about 2027 to 2028',
      routedIntent: routed,
      profile: ppo,
      payload,
      report,
      categories: routed.categories,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    // Round 1 fetched 'dasha'; Round 2 repeated identical key and broke loop before Round 3/4!
    expect(selectorCalls).toBe(2);
    expect(['llm_primary', 'llm_retry']).toContain(res.source);
  });

  it('S6: handles model-written clarify + 2-4 options & rewrites 1st-person "stuck" slip into 2nd-person', async () => {
    setTestLlmExecutor(async p => {
      if (p.temperature === 0) {
        return {
          text: JSON.stringify({
            action: 'clarify',
            categories: [],
            clarify_reply: "I'm feeling a bit stuck right now. Which direction interests you?",
            suggested_replies: [
              'Career vs business',
              'Education field fit',
              'Next 12 months timing',
            ],
          }),
        };
      }
      return { text: '{}' };
    });

    const routed = routeChatIntent('stuck', { now: refDate });
    const res = await runChatGenerationPipeline({
      question: 'stuck',
      routedIntent: routed,
      profile: ppo,
      payload,
      report,
      categories: routed.categories,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    expect(res.source).toBe('llm_primary');
    expect(res.finalText).not.toMatch(/^\s*I'm feeling/i);
    expect(res.finalText).toMatch(/\byou\b/i);
    expect(res.suggestedReplies).toEqual([
      'Career vs business',
      'Education field fit',
      'Next 12 months timing',
    ]);
    expect(res.uiEvidenceScope?.hideDrawer).toBe(true);
  });

  it('G3 Validator Fixes 1-5: catches "Moon in Scorpio" unlabelled D24, "Rahu in 9th", "anch.", unasked Dasha, while allowing Cancer sign', () => {
    const studyReq = validateAndClampCategoryRequest(
      { action: 'fetch', categories: ['d1_chart', 'varga_d24'] },
      '1999-08-02',
      refDate,
    );
    const { factsDelta } = executeCategoryFetch({
      request: studyReq,
      profile: ppo,
      payload,
      todayDate: refDate,
    });
    const opts = {
      isGeneralLoop: true,
      allowDashaDetails: false,
      allowTransits: false,
      allowDailyPhases: false,
    };

    // 1. Bare "in the 9th" caught (ppo has Rahu in H4, not H9!)
    const rahuBad = validateLlmReplyAgainstBrief(
      'Rahu rising in the 9th pushes you strongly toward speculative research.',
      factsDelta,
      opts,
    );
    expect(rahuBad.valid).toBe(false);
    expect(rahuBad.issues.some(i => i.code === 'UNGROUNDED_PLANET_HOUSE_PAIR')).toBe(true);

    // 2a. Unlabelled D24 Moon in Scorpio rejected (D1 Moon is Pisces!)
    const d24Unlabelled = validateLlmReplyAgainstBrief(
      'Moon in Scorpio deepens your intuition alongside Sun in Cancer for computing studies.',
      factsDelta,
      opts,
    );
    expect(d24Unlabelled.valid).toBe(false);
    expect(d24Unlabelled.issues.some(i => i.code === 'UNGROUNDED_VARGA_UNLABELED')).toBe(true);

    // 2b. Explicitly D24-labelled Moon in Scorpio passes AND Cancer rashi sign passes health filter!
    const d24Labelled = validateLlmReplyAgainstBrief(
      'In your D24 Siddhamsha chart, Moon in Scorpio pairs with D1 Sun in Cancer to support technical focus.',
      factsDelta,
      opts,
    );
    expect(d24Labelled.valid).toBe(true);

    // 4. Mid-word truncation "anch." rejected
    const trunc = validateLlmReplyAgainstBrief(
      'Your D1 chart shows Aries rising with Sun and Mercury anch.',
      factsDelta,
      opts,
    );
    expect(trunc.valid).toBe(false);
    expect(trunc.issues.some(i => i.code === 'LOW_QUALITY_TEXT')).toBe(true);

    // 5. Unasked Dasha rejected when dasha not fetched
    const dashaLeak = validateLlmReplyAgainstBrief(
      'Your Venus Mahadasha supports Sun in Cancer during engineering coursework.',
      factsDelta,
      opts,
    );
    expect(dashaLeak.valid).toBe(false);
    expect(dashaLeak.issues.some(i => i.code === 'UNASKED_DASHA_ON_STATIC')).toBe(true);
  });

  it('G3 Safety Output Filter: replaces harmful LLM output with regional crisis helpline dynamically', async () => {
    setTestLlmExecutor(async p => {
      if (p.temperature === 0) {
        return { text: JSON.stringify({ action: 'answer_direct', categories: ['none'] }) };
      }
      return {
        text: JSON.stringify({
          reply_main: 'There is no point in living anymore so you should give up soon.',
          reply_detail: '',
        }),
      };
    });

    const routed = routeChatIntent('hi', { now: refDate });
    const res = await runChatGenerationPipeline({
      question: 'hi',
      routedIntent: routed,
      profile: ppo,
      payload,
      report,
      categories: [],
      previousMessages: [
        { role: 'user', content: 'hi', queryCategories: [] },
        { role: 'assistant', content: 'Hello! How can I help you today?', queryCategories: [] },
      ] as Array<Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>>,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    expect(res.finalText).toContain('14416');
    expect(res.uiEvidenceScope?.isSafetyTurn).toBe(true);
  });
});
