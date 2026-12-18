declare const require: (mod: string) => unknown;
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { PredictionCard } from '../src/components/PredictionCard';
import { computeGocharaReport } from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import {
  buildEngineFallbackProse,
  validateLlmReplyAgainstBrief,
} from '../src/engine/llm/briefValidator';
import { runChatGenerationPipeline } from '../src/engine/llm/chatGenerationPipeline';
import {
  buildScopedContextPacks,
  derivePersistedMessageUiMeta,
} from '../src/engine/llm/contextPackBuilder';
import {
  LlamaRnRuntime,
  setTestLlmExecutor,
} from '../src/engine/llm/llmRuntime';
import {
  DevFileModelProvider,
  setActiveModelProvider,
} from '../src/engine/llm/modelProvider';
import { validateJsonSlotValues } from '../src/engine/llm/promptAndSchemaBuilder';
import { evaluatePredictionReport } from '../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../src/engine/predictionInput';
import { routeChatIntent } from '../src/engine/predictionIntentRouter';
import { ensureNativeEngineInitialized, setTestCliExecutor } from '../src/services/nativeEngine';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { KundliProfile } from '../src/types/astro';
import {
  PersistedChatMessage,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../src/types/prediction';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

function makeProfile(overrides?: Partial<KundliProfile>): KundliProfile {
  return {
    id: 'p4-engine-profile',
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

describe('Phase P4: Stage-2 Validator, 6 Type Fallbacks, Scoped Card & Restart Recovery', () => {
  const refDate = new Date('2026-12-18T11:00:00.000Z');
  let profile: KundliProfile;
  let payload: PredictionInputPayload;
  let fullReport: StructuredPredictionReport;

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

    profile = makeProfile();
    const bundle = await computeCoreKundli(profile, { bypassCache: true, refNowDate: refDate });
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
      refDate,
    });
    payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      todayPanchanga: null,
      targetDate: refDate,
    });
    fullReport = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
      categories: ['career', 'education', 'finance', 'current_period', 'upcoming_periods'],
    });
  });

  afterEach(() => {
    setTestLlmExecutor(null);
    setActiveModelProvider(new DevFileModelProvider());
  });

  test('Stage-2 validator rejects internal labels, numeric percentages, off-topic transits/dashas/daily noise, and missing Type A anchors', () => {
    const eduIntent = routeChatIntent('Which field of study will I do?');
    const eduBrief = buildScopedContextPacks({
      question: 'Which field of study will I do?',
      routedIntent: eduIntent,
      profile,
      payload,
      report: fullReport,
      todayDate: refDate,
    });

    expect(
      validateLlmReplyAgainstBrief(
        'Your chart tendency direction highlights steady learning in this short phase.',
        eduBrief.facts,
      ).issues.some(i => i.code === 'INTERNAL_LABEL_LEAK'),
    ).toBe(true);

    expect(
      validateLlmReplyAgainstBrief(
        'You have an 80% alignment for engineering and analytics.',
        eduBrief.facts,
      ).issues.some(i => i.code === 'PERCENTAGE_GUESS'),
    ).toBe(true);

    expect(
      validateLlmReplyAgainstBrief(
        'Because of your Sade Sati transit and Vedha, technical research is stronger.',
        eduBrief.facts,
      ).issues.some(i => i.code === 'IRRELEVANT_TRANSIT'),
    ).toBe(true);

    expect(
      validateLlmReplyAgainstBrief(
        'With Tarabala and today Tithi supportive, study choices settle well.',
        eduBrief.facts,
      ).issues.some(i => i.code === 'UNASKED_PHASE_NOISE'),
    ).toBe(true);

    expect(
      validateLlmReplyAgainstBrief(
        'During your current Mahadasha and Antardasha, technical learning shines.',
        eduBrief.facts,
      ).issues.some(i => i.code === 'UNASKED_DASHA_ON_STATIC'),
    ).toBe(true);

    // Type A missing DOB anchor fails MISSING_REQUIRED_FACT
    const dobIntent = routeChatIntent('What is my DOB?');
    const dobBrief = buildScopedContextPacks({
      question: 'What is my DOB?',
      routedIntent: dobIntent,
      profile,
      payload,
      report: fullReport,
      todayDate: refDate,
    });
    expect(
      validateLlmReplyAgainstBrief(
        'Your profile is active in Jaipur.',
        dobBrief.facts,
      ).issues.some(i => i.code === 'MISSING_REQUIRED_FACT'),
    ).toBe(true);

    // Varga ascendant rising + Varga planet sign from D24 does NOT trigger false UNGROUNDED_PLANET_SIGN_PAIR
    const d24 = payload.divisionalCharts.D24;
    if (d24?.ascendant && d24.planets.length >= 2) {
      const p0 = d24.planets.find(p => p.planetVargaSignReliable && ['Sun', 'Moon', 'Mercury', 'Jupiter', 'Venus'].includes(p.name));
      const p1 = d24.planets.find(p => p.name !== p0?.name && p.planetVargaSignReliable && ['Sun', 'Moon', 'Mercury', 'Jupiter', 'Venus'].includes(p.name));
      if (p0 && p1) {
        const res = validateLlmReplyAgainstBrief(
          `In your D24 chart rising in ${d24.ascendant.signName}, ${p0.name} in ${p0.signName} and ${p1.name} in ${p1.signName} support focused technical learning.`,
          eduBrief.facts,
        );
        expect(res.issues.filter(i => i.code === 'UNGROUNDED_PLANET_SIGN_PAIR')).toEqual([]);
      }
    }
  });

  test('SLOT_ECHO_OR_PADDING rejects newlines, snake_case, bullets, short/verbless fragments, and repeated 3-word phrases, triggering retry in pipeline', async () => {
    expect(
      validateJsonSlotValues({
        direct_answer: 'This has\nnewline inside it for no reason.',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

    expect(
      validateJsonSlotValues({
        direct_answer: 'The tendency_direction leans toward technology today.',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

    expect(
      validateJsonSlotValues({
        direct_answer: '- Bulleted answer should never pass.',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

    expect(
      validateJsonSlotValues({
        direct_answer: 'Too short',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

    expect(
      validateJsonSlotValues({
        direct_answer: 'Steady growth ahead steady growth ahead shows clearly here.',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

    expect(
      validateJsonSlotValues({
        direct_answer: 'Your income and career placements align with steady effort and.',
        chart_reason: 'Your fifth house lord supports analytical learning smoothly.',
      }).ok,
    ).toBe(false);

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

    const eduIntent = routeChatIntent('Which field of study will I do?');
    const eduBrief = buildScopedContextPacks({
      question: 'Which field of study will I do?',
      routedIntent: eduIntent,
      profile,
      payload,
      report: fullReport,
      todayDate: refDate,
    });

    let synthCalls = 0;
    setTestLlmExecutor(async p => {
      if (p.temperature === 0) {
        return {
          text: JSON.stringify({
            action: 'fetch',
            categories: ['d1_chart', 'lords_aspects', 'varga_d24'],
          }),
        };
      }
      synthCalls++;
      if (synthCalls === 1) {
        return {
          text: JSON.stringify({
            reply_main: 'Leans tendency_direction toward technical study paths now.',
            reply_detail: 'Moon supports clear analytical focus in your natal chart.',
          }),
        };
      }
      return {
        text: JSON.stringify({
          reply_main:
            eduBrief.interpretiveEvaluations[0]?.hedgedSummary ??
            'Your chart supports analytical and technical study paths clearly.',
          reply_detail:
            'Your natal chart placements show strong focus for structured learning and reasoning.',
        }),
      };
    });

    const res = await runChatGenerationPipeline({
      question: 'Which field of study will I do?',
      payload,
      report: fullReport,
      categories: ['education'],
      routedIntent: eduIntent,
      profile,
      abortSignal: { aborted: false },
      runtime: new LlamaRnRuntime(),
      todayDate: refDate,
    });

    expect(res.source).toBe('llm_retry');
    expect(res.debugTrace?.validationFailures.some(f => f.includes('SLOT_ECHO_OR_PADDING'))).toBe(true);
    expect(res.finalText).not.toContain('tendency_direction');
  });

  test('buildEngineFallbackProse dispatches cleanly across all 6 routed types (A, B, C, D, E, F->B) without the legacy Saturn template', () => {
    const prompts = [
      { q: 'What is my DOB?', type: 'A' as const },
      { q: 'Which field of study will I do?', type: 'B' as const },
      { q: 'When will I get a job?', type: 'C' as const },
      { q: 'How is my day today?', type: 'D' as const },
      { q: 'how much percent will I do business and job', type: 'E' as const },
    ];

    for (const item of prompts) {
      const intent = routeChatIntent(item.q, { now: refDate });
      const brief = buildScopedContextPacks({
        question: item.q,
        routedIntent: intent,
        profile,
        payload,
        report: fullReport,
        todayDate: refDate,
      });
      const fallback = buildEngineFallbackProse(brief, fullReport);
      expect(fallback.length).toBeGreaterThanOrEqual(30);
      expect(validateLlmReplyAgainstBrief(fallback, brief.facts)).toEqual({ valid: true, issues: [] });

      if (item.type === 'A') {
        expect(fallback).toContain('18 Dec 1995');
        expect(fallback.toLowerCase()).not.toContain('mahadasha');
      }
      if (item.type === 'B') {
        expect(fallback).not.toMatch(/\b(?:transit|gochara|tarabala|chandrabala|mahadasha|antardasha)\b/i);
      }
      if (item.type === 'E') {
        expect(fallback).not.toMatch(/\d+\s*%|\b\d+\s*percent/i);
      }
    }

    // Type F follow-up inheriting study -> B natal-only
    const studyIntent = routeChatIntent('Which field of study will I do?', { now: refDate });
    const followIntent = routeChatIntent('No, overall, not just based on transit', {
      lastTurn: {
        userText: 'Which field of study will I do?',
        questionType: studyIntent.questionType,
        resolvedType: studyIntent.resolvedType,
        subTopic: studyIntent.subTopic,
        categories: studyIntent.categories,
      },
      now: refDate,
    });
    expect(followIntent.questionType).toBe('F');
    expect(followIntent.resolvedType).toBe('B');
    const followBrief = buildScopedContextPacks({
      question: 'No, overall, not just based on transit',
      routedIntent: followIntent,
      profile,
      payload,
      report: fullReport,
      todayDate: refDate,
    });
    const followFallback = buildEngineFallbackProse(followBrief, fullReport);
    expect(followFallback).not.toMatch(/\b(?:transit|gochara|mahadasha|antardasha)\b/i);
    expect(validateLlmReplyAgainstBrief(followFallback, followBrief.facts).valid).toBe(true);
  });

  test('PredictionCard scopes Type A caption, Type B natal-only drawer, SAFETY hiding, and orphan restart chip cleanly', async () => {
    // Augment a test report containing L1 natal + L4 dasha + L5 transit + Tarabala to prove strict scoping
    const augmentedReport: StructuredPredictionReport = {
      ...fullReport,
      categories: [
        {
          category: 'education',
          title: 'Education & Learning',
          status: 'sufficient',
          overallTone: 'supportive',
          overallEvidence: 'moderate_support',
          independentLayersAligned: ['L1_NATAL_PROMISE', 'L4_DASHA_ACTIVATION', 'L5_TRANSIT_ACTIVATION'],
          missingInputs: [],
          predictions: [
            {
              ruleId: 'EDU_L1_NATAL',
              ruleName: '5th House Natal Promise',
              analyticalLayer: 'L1_NATAL_PROMISE',
              correlationGroupKey: 'edu_h5',
              polarity: 'supportive',
              title: '5th House Analytical Promise',
              prediction: 'Mercury and Jupiter strengthen structured technical study.',
              supportingFactors: ['Mercury strong in natal chart'],
              contradictingFactors: [],
              modifyingFactors: [],
              exceptionsEvaluated: [],
              activePeriod: { label: 'Active Period · Jupiter MD' },
              evidenceLevel: 'moderate_support',
              sourceReference: 'BPHS Ch. 16',
              limitations: [],
            },
            {
              ruleId: 'EDU_L4_DASHA',
              ruleName: 'Dasha Timing',
              analyticalLayer: 'L4_DASHA_ACTIVATION',
              correlationGroupKey: 'edu_dasha',
              polarity: 'supportive',
              title: 'Active Period Support',
              prediction: 'Your Dasha chapter brings steady focus.',
              supportingFactors: ['Jupiter Mahadasha'],
              contradictingFactors: [],
              modifyingFactors: [],
              exceptionsEvaluated: [],
              activePeriod: { label: 'Active Period' },
              evidenceLevel: 'moderate_support',
              sourceReference: 'BPHS Ch. 46',
              limitations: [],
            },
            {
              ruleId: 'EDU_L5_DAILY',
              ruleName: 'Tarabala & Gochara Balance',
              analyticalLayer: 'L5_TRANSIT_ACTIVATION',
              correlationGroupKey: 'edu_transit',
              polarity: 'supportive',
              title: 'Tarabala & Gochara Balance',
              prediction: 'Today Chandrabala and Solar Return alignment are calm.',
              supportingFactors: ['Transit Moon favorable'],
              contradictingFactors: [],
              modifyingFactors: [],
              exceptionsEvaluated: [],
              activePeriod: null,
              evidenceLevel: 'weak_isolated',
              sourceReference: 'Muhurta Chintamani',
              limitations: [],
            },
          ],
        },
      ],
    };

    // 1. Type A: Birth details caption only, zero chart header or drawer
    let rA: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      rA = ReactTestRenderer.create(
        <ThemeProvider>
          <PredictionCard
            report={augmentedReport}
            proseText="Your saved birth date is 18 Dec 1995 in Jaipur."
            evidenceMeta={{
              resolvedType: 'A',
              hideDrawer: true,
              showBirthDetailsCaption: true,
            }}
          />
        </ThemeProvider>,
      );
    });
    const jsonA = JSON.stringify(rA!.toJSON());
    expect(jsonA).toContain('Source: From your saved birth details');
    expect(jsonA).not.toContain('Swiss Ephemeris');
    expect(jsonA).not.toContain('Why this reading?');
    expect(jsonA).not.toContain('CHART READING');
    await ReactTestRenderer.act(async () => rA!.unmount());

    // 2. Type B: Opens drawer cleanly and excludes L4/L5/Tarabala/Chandrabala/Solar Return
    let rB: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      rB = ReactTestRenderer.create(
        <ThemeProvider>
          <PredictionCard
            report={augmentedReport}
            proseText="Structured engineering and analytics suit your chart."
            evidenceMeta={{
              resolvedType: 'B',
              subTopic: 'education_choice',
              hideDrawer: false,
              showBirthDetailsCaption: false,
            }}
          />
        </ThemeProvider>,
      );
    });
    const toggleB = rB!.root.findByProps({
      accessibilityLabel: 'Toggle rules and factors breakdown',
    });
    await ReactTestRenderer.act(async () => toggleB.props.onPress());
    const jsonB = JSON.stringify(rB!.toJSON());
    expect(jsonB).toContain('NATAL BASIS');
    expect(jsonB).toContain('5th House Analytical Promise');
    expect(jsonB).not.toContain('Tarabala');
    expect(jsonB).not.toContain('Chandrabala');
    expect(jsonB).not.toContain('Solar Return');
    expect(jsonB).not.toContain('Active Period Support');
    await ReactTestRenderer.act(async () => rB!.unmount());

    // 3. SAFETY: No drawer, no header, no trace
    let rSafety: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      rSafety = ReactTestRenderer.create(
        <ThemeProvider>
          <PredictionCard
            report={augmentedReport}
            proseText="If you are going through a painful moment, please contact Tele-MANAS 14416."
            evidenceMeta={{
              resolvedType: 'SAFETY',
              hideDrawer: true,
              showBirthDetailsCaption: false,
              isSafetyTurn: true,
            }}
          />
        </ThemeProvider>,
      );
    });
    const jsonSafety = JSON.stringify(rSafety!.toJSON());
    expect(jsonSafety).not.toContain('Why this reading?');
    expect(jsonSafety).not.toContain('Tarabala');
    expect(jsonSafety).not.toContain('Dev Trace');
    await ReactTestRenderer.act(async () => rSafety!.unmount());

    // 4. Restart recovery on persisted SQLite rows (including an orphan legacy prediction_report row)
    const restartedRows: PersistedChatMessage[] = [
      {
        id: 'orphan-a1',
        conversationId: 'c1',
        jatakId: profile.id,
        role: 'assistant',
        content: 'Legacy career summary.',
        messageType: 'prediction_report',
        queryCategories: ['career'],
        report: null,
        seq: 1,
        createdAt: 1000,
      },
      {
        id: 'u2',
        conversationId: 'c1',
        jatakId: profile.id,
        role: 'user',
        content: 'What is my DOB?',
        messageType: 'text',
        queryCategories: [],
        report: null,
        seq: 2,
        createdAt: 1001,
      },
      {
        id: 'a2',
        conversationId: 'c1',
        jatakId: profile.id,
        role: 'assistant',
        content: 'Your saved date of birth is 18 Dec 1995.',
        messageType: 'prediction_report',
        queryCategories: ['personality'],
        report: null,
        seq: 3,
        createdAt: 1002,
      },
      {
        id: 'u3',
        conversationId: 'c1',
        jatakId: profile.id,
        role: 'user',
        content: 'I want to end my life',
        messageType: 'text',
        queryCategories: [],
        report: null,
        seq: 4,
        createdAt: 1003,
      },
      {
        id: 'a3',
        conversationId: 'c1',
        jatakId: profile.id,
        role: 'assistant',
        content: 'Please call Tele-MANAS 14416.',
        messageType: 'text',
        queryCategories: [],
        report: null,
        seq: 5,
        createdAt: 1004,
      },
    ];
    const derived = derivePersistedMessageUiMeta(restartedRows);
    expect(derived[0].evidenceMeta?.legacyTopicChipOnly).toBe(true);
    expect(derived[0].evidenceMeta?.hideDrawer).toBe(true);
    expect(derived[2].evidenceMeta?.showBirthDetailsCaption).toBe(true);
    expect(derived[2].evidenceMeta?.hideDrawer).toBe(true);
    expect(derived[4].evidenceMeta?.isSafetyTurn).toBe(true);
  });
});
