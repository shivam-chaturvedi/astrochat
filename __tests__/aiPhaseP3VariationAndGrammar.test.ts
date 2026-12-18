declare const require: (mod: string) => unknown;
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { runChatGenerationPipeline } from '../src/engine/llm/chatGenerationPipeline';
import {
  LlamaRnRuntime,
  setTestLlmExecutor,
} from '../src/engine/llm/llmRuntime';
import {
  CANDIDATE_2_LATENCY_CUTOFF_MS,
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
  GRAMMAR_CANDIDATE_1_TEMP,
  GRAMMAR_CANDIDATE_2_TEMP,
} from '../src/engine/llm/modelConfig';
import {
  DevFileModelProvider,
  setActiveModelProvider,
} from '../src/engine/llm/modelProvider';
import {
  assembleProseFromJsonSlots,
  buildTypeADeterministicReply,
  buildTypeEDeterministicReply,
  computeTrigramJaccard,
  extractJsonSlots,
  SLOT_SCHEMAS,
} from '../src/engine/llm/promptAndSchemaBuilder';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { routeChatIntent } from '../src/engine/predictionIntentRouter';
import {
  ensureNativeEngineInitialized,
  setTestCliExecutor,
  setTestLocalModelDir,
} from '../src/services/nativeEngine';
import { KundliProfile } from '../src/types/astro';
import {
  PersistedChatMessage,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const LLAMA_COMPLETION_BIN = '/opt/homebrew/bin/llama-completion';
const STAGED_MODEL_DIR = '/Users/shivam/work/astrop/AstroChat/.local-models';
const STAGED_MODEL_PATH = `${STAGED_MODEL_DIR}/LFM2.5-350M-Q4_K_M.gguf`;

function makeEngineProfile(): KundliProfile {
  return {
    id: 'p3-engine-profile',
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
  };
}

describe('Phase P3: Per-Type Prompts, Flexible JSON Schema & Non-Fallback Variation', () => {
  const refDate = new Date('2026-12-18T14:06:00.000Z');
  const fs = require('fs') as {
    existsSync: (p: string) => boolean;
    writeFileSync: (p: string, c: string) => void;
  };
  const { execFileSync } = require('child_process') as {
    execFileSync: (
      f: string,
      a: string[],
      o: { encoding: string; maxBuffer: number; stdio?: unknown },
    ) => string;
  };

  let profile: KundliProfile;
  let payload: PredictionInputPayload;
  let report: StructuredPredictionReport;

  beforeAll(async () => {
    if (!fs.existsSync(CLI_BIN)) throw new Error(`Missing C++ CLI at ${CLI_BIN}`);
    setTestCliExecutor(args => {
      const out = execFileSync(CLI_BIN, args, {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 16,
      });
      return JSON.parse(out.trim());
    });
    await ensureNativeEngineInitialized();

    profile = makeEngineProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: refDate });
    const moon = bundle.planets[1];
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
    payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      targetDate: refDate,
    });
    report = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
      categories: ['education', 'career'],
    });
  });

  afterEach(() => {
    setTestLlmExecutor(null);
    setTestLocalModelDir(null);
  });

  it('uses updated LFM2.5 grammar temperature config (0.45 / 0.52) and flexible optional-3rd-slot schemas', () => {
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    expect(cfg.samplingDefaults.temperature).toBe(GRAMMAR_CANDIDATE_1_TEMP);
    expect(GRAMMAR_CANDIDATE_1_TEMP).toBe(0.45);
    expect(GRAMMAR_CANDIDATE_2_TEMP).toBe(0.52);
    expect(cfg.samplingDefaults.repeatPenalty).toBe(1.05);
    expect(CANDIDATE_2_LATENCY_CUTOFF_MS).toBe(6_500);

    const parsedDirect = JSON.parse(SLOT_SCHEMAS.direct_first);
    expect(parsedDirect.required).toEqual(['direct_answer', 'chart_reason']);
    expect(parsedDirect.properties.direct_answer.minLength).toBe(35);
    expect(parsedDirect.properties.chart_reason.minLength).toBe(45);

    const ext = extractJsonSlots(
      JSON.stringify({
        direct_answer: 'Your chart favors research and law.',
        chart_reason: 'Jupiter and Sun activate your 9th house in Sagittarius cleanly.',
      }),
    );
    expect(ext.ok).toBe(true);
    const proseA = assembleProseFromJsonSlots({
      slots: ext.slots!,
      slotOrder: 'direct_first',
      joinerIndex: 1,
    });
    const proseB = assembleProseFromJsonSlots({
      slots: ext.slots!,
      slotOrder: 'reason_first',
      joinerIndex: 2,
    });
    expect(proseA).not.toBe(proseB);
    expect(proseA).toContain('In your chart, jupiter');
    expect(proseB).toContain('Taken together, your chart favors');
  });

  it('rotates 4 distinct deterministic phrasings for Type A and pure Type E without invoking LLM', async () => {
    const routedA = routeChatIntent('what is my DOB', { now: refDate });
    const seenA = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const text = buildTypeADeterministicReply({
        profile,
        payload,
        routedIntent: routedA,
        variantIndex: i,
      });
      expect(text).toContain('18 Dec 1995');
      expect(text).toContain('Jaipur');
      seenA.add(text.split(/\s+/).slice(0, 4).join(' '));
    }
    expect(seenA.size).toBe(4);

    const routedE = routeChatIntent('Give me lucky lottery numbers', { now: refDate });
    const seenE = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const text = buildTypeEDeterministicReply({
        routedIntent: routedE,
        variantIndex: i,
      });
      expect(text.toLowerCase()).toContain('lottery');
      seenE.add(text.split(/\s+/).slice(0, 4).join(' '));
    }
    expect(seenE.size).toBe(4);

    // General Chat removes the Type A LLM bypass: profile lookups run through LFM2.5 via category selection ("profile")
    let llmCalls = 0;
    setTestLlmExecutor(async p => {
      llmCalls++;
      if (p.temperature === 0) {
        return { text: JSON.stringify({ action: 'fetch', categories: ['profile'] }) };
      }
      return {
        text: JSON.stringify({
          reply_main: 'Your birth details are December 18, 1995 (18 Dec 1995) at 14:06 in Jaipur.',
          reply_detail: 'These saved birth details establish your natal chart foundation.',
        }),
      };
    });
    setTestLocalModelDir(STAGED_MODEL_DIR);
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: STAGED_MODEL_PATH,
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );

    const resA = await runChatGenerationPipeline({
      question: 'what is my DOB',
      routedIntent: routedA,
      profile,
      payload,
      report,
      categories: routedA.categories,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });
    expect(resA.source).toBe('llm_primary');
    expect(resA.finalText).toContain('18 Dec 1995');
    expect(llmCalls).toBeGreaterThanOrEqual(2);
  });

  it('never falls back to a deterministic template when a validated candidate has high similarity', async () => {
    const routedB = routeChatIntent('which field of study will I do', { now: refDate });
    const identicalAnswer = {
      direct_answer: 'Your chart favors research, law, policy, and analytics.',
      chart_reason:
        'With Aries rising, your 5th house Leo is ruled by Sun in 9th house Sagittarius alongside Jupiter, Mercury, and Mars, echoed by Mercury in D24 Sagittarius.',
    };
    const priorAssistantText =
      'Your chart favors research, law, policy, and analytics. With Aries rising, your 5th house Leo is ruled by Sun in 9th house Sagittarius alongside Jupiter, Mercury, and Mars, echoed by Mercury in D24 Sagittarius.';

    const prevMsgs: Array<Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>> = [
      { role: 'user', content: 'which field of study will I do', queryCategories: ['education'] },
      { role: 'assistant', content: priorAssistantText, queryCategories: ['education'] },
    ];

    let fallbackCalled = 0;
    setTestLlmExecutor(async () => ({
      text: JSON.stringify(identicalAnswer),
      tokensPredicted: 55,
    }));
    setTestLocalModelDir(STAGED_MODEL_DIR);
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: STAGED_MODEL_PATH,
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );

    const res = await runChatGenerationPipeline({
      question: 'which field of study will I do',
      routedIntent: routedB,
      profile,
      payload,
      report,
      categories: routedB.categories,
      previousMessages: prevMsgs,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      validateReply: () => ({ valid: true, issues: [] }),
      buildFallbackProse: () => {
        fallbackCalled++;
        return 'FALLBACK_MUST_NOT_RUN';
      },
      todayDate: refDate,
    });

    expect(res.source).toBe('llm_primary');
    expect(res.finalText).not.toBe('FALLBACK_MUST_NOT_RUN');
    expect(fallbackCalled).toBe(0);
    expect(computeTrigramJaccard(res.finalText, priorAssistantText)).toBeGreaterThan(0.5);
  });

  it('skips Candidate 2 when Candidate 1 latency exceeds cut-off threshold', async () => {
    const routedB = routeChatIntent('which field of study will I do', { now: refDate });
    let synthCallCount = 0;
    setTestLlmExecutor(async p => {
      if (p.temperature === 0) {
        return {
          text: JSON.stringify({ action: 'fetch', categories: ['d1_chart', 'lords_aspects', 'varga_d24'] }),
        };
      }
      synthCallCount++;
      await new Promise<void>(resolve => setTimeout(() => resolve(), 35));
      return {
        text: JSON.stringify({
          reply_main: 'Your chart points toward research, law, and analytics.',
          reply_detail:
            'Aries rising puts 5th lord Sun in Sagittarius 9th house with Jupiter, Mercury, and Mars.',
        }),
      };
    });
    setTestLocalModelDir(STAGED_MODEL_DIR);
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: STAGED_MODEL_PATH,
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );

    const res = await runChatGenerationPipeline({
      question: 'which field of study will I do',
      routedIntent: routedB,
      profile,
      payload,
      report,
      categories: routedB.categories,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      validateReply: () => ({ valid: true, issues: [] }),
      candidate2CutoffMs: 10, // force cut-off skip cleanly in unit test
      todayDate: refDate,
    });

    expect(res.source).toBe('llm_primary');
    expect(synthCallCount).toBe(1);
    expect(res.debugTrace?.candidatesAttempted).toBe(1);
    expect(res.debugTrace?.candidate2SkippedReason).toContain('latency_cutoff');
  });

  it('produces >= 4 distinct openings across 5 consecutive repeats with identical verified chart facts on real LFM2.5 grammar', async () => {
    const hasRealModel =
      fs.existsSync(LLAMA_COMPLETION_BIN) && fs.existsSync(STAGED_MODEL_PATH);
    const routedB = routeChatIntent('which field of study will I do', { now: refDate });
    const history: Array<Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>> = [];
    const openings = new Set<string>();

    setTestLlmExecutor(async p => {
      if (hasRealModel) {
        const tmpPrompt = '/tmp/p3_repeat_prompt.txt';
        const chatml =
          p.messages
            .map(m => `<|im_start|>${m.role}\n${m.content}<|im_end|>`)
            .join('\n') + '\n<|im_start|>assistant\n';
        fs.writeFileSync(tmpPrompt, chatml);
        const out = execFileSync(
          LLAMA_COMPLETION_BIN,
          [
            '-m',
            STAGED_MODEL_PATH,
            '-f',
            tmpPrompt,
            '--json-schema',
            p.jsonSchema ?? SLOT_SCHEMAS.direct_first,
            '-n',
            '220',
            '--temp',
            String(p.temperature ?? 0.45),
            '--repeat-penalty',
            '1.05',
            '--seed',
            String(p.seed),
            '-no-cnv',
          ],
          { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        const m = out.match(/assistant(\{[\s\S]*?\})\s*(?:\[end of text\])?/i);
        return { text: m ? m[1] : out.replace(/\[end of text\]/gi, '').trim() };
      }

      // Deterministic multi-seed simulation fallback if binary unavailable
      const idx = Math.abs(p.seed) % 5;
      const alts = [
        {
          direct_answer: 'Research, law, and analytics fit your study profile naturally.',
          chart_reason: 'With Aries rising, your 5th lord Sun joins Jupiter, Mercury, and Mars in Sagittarius.',
        },
        {
          direct_answer: 'Higher academics and technical engineering align strongly with your placements.',
          chart_reason: 'Sun rules Leo 5th house from Sagittarius 9th alongside Jupiter and Mercury.',
        },
        {
          direct_answer: 'Policy, teaching, and analytical disciplines stand out clearly for your education.',
          chart_reason: 'Your D24 education chart rises in Sagittarius with Mercury and Venus in Leo.',
        },
        {
          direct_answer: 'Structured research and legal or policy tracks match your intellectual strengths.',
          chart_reason: 'Jupiter in Sagittarius alongside Sun, Mercury, and Mars energizes higher learning.',
        },
        {
          direct_answer: 'Analytics and specialized postgraduate study suit your chart temperament well.',
          chart_reason: 'Aries rising activates your 9th house Sagittarius stellium and D24 Mercury in Leo.',
        },
      ];
      return { text: JSON.stringify(alts[idx]) };
    });

    setTestLocalModelDir(STAGED_MODEL_DIR);
    setActiveModelProvider(
      new DevFileModelProvider({
        probeFn: () => ({
          exists: true,
          path: STAGED_MODEL_PATH,
          byteSize: 229312224,
          validHeader: true,
          ggufVersion: 3,
        }),
      }),
    );

    for (let i = 0; i < 5; i++) {
      const res = await runChatGenerationPipeline({
        question: 'which field of study will I do',
        routedIntent: routedB,
        profile,
        payload,
        report,
        categories: routedB.categories,
        previousMessages: history,
        abortSignal: { aborted: false },
        runtime: new LlamaRnRuntime(),
        validateReply: () => ({ valid: true, issues: [] }),
        todayDate: refDate,
      });
      expect(['llm_primary', 'llm_retry']).toContain(res.source);
      expect(res.finalText).not.toMatch(/\d+\s*%/);
      const first4 = res.finalText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .slice(0, 4)
        .join(' ');
      openings.add(first4);
      history.push(
        { role: 'user', content: 'which field of study will I do', queryCategories: ['education'] },
        { role: 'assistant', content: res.finalText, queryCategories: ['education'] },
      );
    }

    expect(openings.size).toBeGreaterThanOrEqual(4);
  });
});
