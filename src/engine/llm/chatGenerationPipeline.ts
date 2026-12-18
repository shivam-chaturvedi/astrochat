import { KundliProfile } from '../../types/astro';
import {
  AiEvidenceUiMeta,
  PersistedChatMessage,
  PredictionCategoryId,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../../types/prediction';
import { RoutedIntent } from '../predictionIntentRouter';
import {
  AiTurnDebugTrace,
  recordAiPipelineDebugTrace,
} from './aiPipelineDebugLogger';
import {
  AnswerBrief,
  buildAnswerBrief,
  StructuredBriefFacts,
} from './answerBriefBuilder';
import {
  buildEngineFallbackProse,
  buildGeneralLoopFallbackProse,
  GeneralValidationOptions,
  validateLlmReplyAgainstBrief,
} from './briefValidator';
import {
  CLARIFY_JSON_SCHEMA,
  computeDynamicEvidenceUiMeta,
  DataCategoryId,
  executeCategoryFetch,
  FETCHED_DATA_MAX_TOKENS,
  LOOP_BREAKER_MS,
  MAX_FETCH_ROUNDS,
  MIN_DECODE_TOKENS_PER_SEC,
  needsTransitHydration,
  RawCategorySelection,
  ROUND1_FETCH_OR_DIRECT_SCHEMA,
  ROUND1_SELECTOR_SCHEMA,
  suggestCategoryHints,
  SYNTHESIS_JSON_SCHEMA,
  validateAndClampCategoryRequest,
  ValidatedCategoryRequest,
} from './categoryCatalog';
import {
  buildScopedContextPacks,
} from './contextPackBuilder';
import {
  buildChartOnlyDigest,
  buildConversationMemory,
  estimateTokensApprox,
} from './conversationMemoryBuilder';
import {
  generatePerTurnSeed,
  getLlmRuntime,
  LLM_ATTEMPT_TIMEOUT_MS,
  LLM_TOTAL_TIMEOUT_MS,
  LlmRuntime,
  pickNextStyleVariant,
  resolveReadyModelForTurn,
} from './llmRuntime';
import {
  CANDIDATE_2_LATENCY_CUTOFF_MS,
  GRAMMAR_CANDIDATE_1_TEMP,
  GRAMMAR_CANDIDATE_2_TEMP,
} from './modelConfig';
import { ModelStateSnapshot } from './modelProvider';
import { sanitizeLlmOutput } from './outputSanitizer';
import {
  assembleGeneralSynthesisProse,
  assembleProseFromJsonSlots,
  buildCategorySelectorMessages,
  buildClarifyMessages,
  buildGeneralSynthesisMessages,
  computeSoftSimilarityRank,
  extractJsonSlots,
  extractSynthesisJsonSlots,
  guardClarifyOutput,
  SlotOrder,
  validateJsonSlotValues,
  validateSynthesisSlotValues,
} from './promptAndSchemaBuilder';
import {
  buildSafetyReply,
  containsUnsafeLlmOutput,
} from './safetyResponder';

export interface ReplyValidationIssue {
  code: string;
  detail: string;
}

export interface ReplyValidationResult {
  valid: boolean;
  issues: ReplyValidationIssue[];
  correctionHint?: string;
}

export type BriefValidatorFn = (
  sanitizedReply: string,
  facts: StructuredBriefFacts,
  opts?: GeneralValidationOptions,
) => ReplyValidationResult;

export type FallbackProseBuilderFn = (
  brief: AnswerBrief,
  report: StructuredPredictionReport,
) => string;

export interface ChatGenerationPipelineResult {
  finalText: string;
  brief: AnswerBrief;
  styleVariantIndex: number;
  source:
    | 'deterministic'
    | 'llm_primary'
    | 'llm_retry'
    | 'engine_fallback'
    | 'aborted';
  modelState: ModelStateSnapshot;
  aborted: boolean;
  uiEvidenceScope?: AiEvidenceUiMeta;
  suggestedReplies?: string[];
  categoriesFetched?: DataCategoryId[];
  debugTrace?: AiTurnDebugTrace;
}

export function buildBasicFallbackProse(
  brief: AnswerBrief,
  _report: StructuredPredictionReport,
): string {
  const sentences: string[] = [];
  if (brief.facts.dashaLevelPlanet.md) {
    const md = brief.facts.dashaLevelPlanet.md;
    const ad = brief.facts.dashaLevelPlanet.ad;
    const pd = brief.facts.dashaLevelPlanet.pd;
    const endDate = brief.facts.dashaLevelEndDate.pd;
    sentences.push(
      `Your chart currently runs the ${md} major chapter with ${ad} and ${pd}${
        endDate ? ` active through ${endDate}` : ''
      }.`,
    );
  }
  if (brief.evidencePoints.length > 0) {
    sentences.push(brief.evidencePoints.slice(0, 2).join(' '));
  }
  if (brief.favorableWindows.length > 0) {
    sentences.push(brief.favorableWindows[0]);
  } else if (brief.cautiousWindows.length > 0) {
    sentences.push(brief.cautiousWindows[0]);
  }
  return sanitizeLlmOutput(
    sentences.join(' ').trim() ||
      'Your chart reading has been updated from your active Dashas and current transits.',
  );
}

function tryAssembleLegacyCandidate(params: {
  rawText: string;
  slotOrder: SlotOrder;
  joinerIndex: number;
}): { ok: boolean; text: string; failureCode?: string; failureDetail?: string } {
  const extracted = extractJsonSlots(params.rawText);
  if (extracted.ok && extracted.slots) {
    const slotVal = validateJsonSlotValues(extracted.slots);
    if (!slotVal.ok) {
      return {
        ok: false,
        text: '',
        failureCode: 'SLOT_ECHO_OR_PADDING',
        failureDetail: slotVal.detail ?? 'Echoed schema key, newline, bullet, or padded slot',
      };
    }
    return {
      ok: true,
      text: assembleProseFromJsonSlots({
        slots: extracted.slots,
        slotOrder: params.slotOrder,
        joinerIndex: params.joinerIndex,
      }),
    };
  }
  const trimmed = params.rawText.trim();
  if (trimmed.startsWith('{') || trimmed.includes('"direct_answer"')) {
    return {
      ok: false,
      text: sanitizeLlmOutput(trimmed),
      failureCode: 'MALFORMED_JSON_SLOTS',
      failureDetail: 'Could not parse JSON slots cleanly',
    };
  }
  return {
    ok: true,
    text: sanitizeLlmOutput(trimmed),
  };
}

function tryAssembleGeneralCandidate(params: {
  rawText: string;
  isConversationalDirect: boolean;
  slotOrder?: SlotOrder;
  joinerIndex?: number;
}): { ok: boolean; text: string; failureCode?: string; failureDetail?: string } {
  const ext = extractSynthesisJsonSlots(params.rawText);
  if (ext.ok && ext.slots) {
    const slotVal = validateSynthesisSlotValues(ext.slots, {
      isConversationalDirect: params.isConversationalDirect,
    });
    if (!slotVal.ok) {
      return {
        ok: false,
        text: '',
        failureCode: 'SLOT_ECHO_OR_PADDING',
        failureDetail: slotVal.detail ?? 'Invalid synthesis slot structure',
      };
    }
    return {
      ok: true,
      text: assembleGeneralSynthesisProse({
        slots: ext.slots,
        slotOrder: params.slotOrder,
        joinerIndex: params.joinerIndex,
      }),
    };
  }
  const trimmed = params.rawText.trim();
  if (trimmed.startsWith('{') || trimmed.includes('"reply_main"') || trimmed.includes('"direct_answer"')) {
    return {
      ok: false,
      text: sanitizeLlmOutput(trimmed),
      failureCode: 'MALFORMED_JSON_SLOTS',
      failureDetail: 'Could not parse synthesis JSON slots cleanly',
    };
  }
  return {
    ok: true,
    text: sanitizeLlmOutput(trimmed),
  };
}

function parseRawSelectorJson(rawText: string): RawCategorySelection | null {
  const trimmed = rawText.trim();
  const s = trimmed.indexOf('{');
  const e = trimmed.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    const obj = JSON.parse(trimmed.slice(s, e + 1)) as RawCategorySelection;
    if (obj && typeof obj === 'object') return obj;
    return null;
  } catch {
    return null;
  }
}

function mergeCategoryFacts(
  base: StructuredBriefFacts,
  delta: StructuredBriefFacts,
): StructuredBriefFacts {
  const mergedAllowedPlanets = new Set([...base.allowedPlanets, ...delta.allowedPlanets]);
  const mergedAllowedSigns = new Set([...base.allowedSigns, ...delta.allowedSigns]);
  const mergedAllowedHouses = new Set([...base.allowedHouses, ...delta.allowedHouses]);
  const mergedAllowedYears = new Set([...base.allowedYearSet, ...delta.allowedYearSet]);
  const mergedPlanetSign = { ...base.planetSign };
  for (const [k, v] of Object.entries(delta.planetSign)) {
    mergedPlanetSign[k] = { ...mergedPlanetSign[k], ...v };
  }
  const mergedPlanetHouse = { ...base.planetHouse };
  for (const [k, v] of Object.entries(delta.planetHouse)) {
    mergedPlanetHouse[k] = { ...mergedPlanetHouse[k], ...v };
  }
  const mergedRules = { ...base.planetRulesHouses };
  for (const [k, arr] of Object.entries(delta.planetRulesHouses)) {
    mergedRules[k] = Array.from(new Set([...(mergedRules[k] ?? []), ...arr]));
  }
  const mergedVargaSigns = { ...(base.vargaPlanetSigns ?? {}) };
  for (const [k, arr] of Object.entries(delta.vargaPlanetSigns ?? {})) {
    mergedVargaSigns[k] = Array.from(new Set([...(mergedVargaSigns[k] ?? []), ...arr]));
  }
  const mergedVargaHouses = { ...(base.vargaPlanetHouses ?? {}) };
  for (const [k, arr] of Object.entries(delta.vargaPlanetHouses ?? {})) {
    mergedVargaHouses[k] = Array.from(new Set([...(mergedVargaHouses[k] ?? []), ...arr]));
  }
  return {
    ...base,
    planetSign: mergedPlanetSign,
    planetHouse: mergedPlanetHouse,
    planetRulesHouses: mergedRules,
    dashaLevelPlanet: delta.dashaLevelPlanet.md ? delta.dashaLevelPlanet : base.dashaLevelPlanet,
    dashaLevelEndDate: delta.dashaLevelEndDate.md ? delta.dashaLevelEndDate : base.dashaLevelEndDate,
    sadeSatiPhase: delta.sadeSatiPhase !== 'Inactive' ? delta.sadeSatiPhase : base.sadeSatiPhase,
    saturnPhaseKind: delta.saturnPhaseKind !== 'Inactive' ? delta.saturnPhaseKind : base.saturnPhaseKind,
    windows: [...base.windows, ...delta.windows],
    allowedPlanets: mergedAllowedPlanets,
    allowedSigns: mergedAllowedSigns,
    allowedHouses: mergedAllowedHouses,
    allowedYearSet: mergedAllowedYears,
    ascendantSigns: Array.from(new Set([...(base.ascendantSigns ?? []), ...(delta.ascendantSigns ?? [])])),
    houseSigns: Array.from(new Set([...(base.houseSigns ?? []), ...(delta.houseSigns ?? [])])),
    vargaPlanetSigns: mergedVargaSigns,
    vargaPlanetHouses: mergedVargaHouses,
  };
}

export async function runChatGenerationPipeline(params: {
  question: string;
  payload: PredictionInputPayload;
  report: StructuredPredictionReport;
  categories: PredictionCategoryId[];
  previousMessages?: ReadonlyArray<
    Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> &
      Partial<Pick<PersistedChatMessage, 'messageType' | 'evidenceMeta'>>
  >;
  lastStyleVariantIndex?: number;
  abortSignal: { readonly aborted: boolean };
  onStageChange?: (stageLabel: string) => void;
  onEnsureTimingHydration?: (opts: {
    targetDate: Date;
    includeTransitEvents: boolean;
    includeGochara: boolean;
  }) => Promise<PredictionInputPayload | null>;
  runtime?: LlmRuntime;
  validateReply?: BriefValidatorFn;
  buildFallbackProse?: FallbackProseBuilderFn;
  totalBudgetMs?: number;
  attemptBudgetMs?: number;
  todayDate?: Date;
  routedIntent?: RoutedIntent;
  profile?: KundliProfile | null;
  candidate2CutoffMs?: number;
}): Promise<ChatGenerationPipelineResult> {
  const {
    question,
    report,
    categories,
    previousMessages,
    abortSignal,
    onStageChange,
  } = params;
  let activePayload = params.payload;
  const runtime = params.runtime ?? getLlmRuntime();
  const buildFallback = params.buildFallbackProse ?? buildEngineFallbackProse;
  const validateFn = params.validateReply ?? validateLlmReplyAgainstBrief;
  const totalBudgetMs = params.totalBudgetMs ?? 16_000;
  const attemptBudgetMs = params.attemptBudgetMs ?? LLM_ATTEMPT_TIMEOUT_MS;
  const candidate2CutoffMs =
    params.candidate2CutoffMs ?? CANDIDATE_2_LATENCY_CUTOFF_MS;
  const styleVariantIndex = pickNextStyleVariant(params.lastStyleVariantIndex);
  const logMeta = params.routedIntent;
  const turnCount = (previousMessages ?? []).filter(m => m.role === 'assistant').length;
  const nowDate = params.todayDate ?? new Date();

  const brief = params.routedIntent
    ? buildScopedContextPacks({
        question,
        routedIntent: params.routedIntent,
        profile: params.profile,
        payload: activePayload,
        report,
        previousMessages,
        todayDate: nowDate,
      })
    : buildAnswerBrief({
        question,
        payload: activePayload,
        report,
        categories,
        previousMessages,
        todayDate: nowDate,
      });

  const { snapshot: modelState, config: modelConfig } =
    await resolveReadyModelForTurn();

  if (abortSignal.aborted) {
    return {
      finalText: '',
      brief,
      styleVariantIndex,
      source: 'aborted',
      modelState,
      aborted: true,
    };
  }

  // Fallback immediately if model file not available yet
  if (modelState.status !== 'ready' || !modelState.modelPath) {
    const hints = suggestCategoryHints(
      question,
      [...(previousMessages ?? [])].reverse().find(m => m.role === 'user')?.content,
    );
    const req = validateAndClampCategoryRequest(
      { action: 'fetch', categories: hints },
      activePayload.birthData.dateNormalizedIso || params.profile?.dateOfBirth || '1990-01-01',
      nowDate,
      question,
    );
    const fetched = executeCategoryFetch({
      request: req,
      profile: params.profile,
      payload: activePayload,
      todayDate: nowDate,
    });
    const fallbackText = logMeta
      ? buildGeneralLoopFallbackProse({
          fetchedLines: fetched.fetchedLines,
          lagnaSign: activePayload.houses.ascendant?.signName ?? null,
          moonSign: activePayload.planetaryPositions[1]?.signName ?? null,
          isConversationalDirect: req.categories.includes('none'),
          categoriesFetched: req.categories,
        })
      : sanitizeLlmOutput(buildFallback(brief, report));

    const uiEvidenceScope: AiEvidenceUiMeta = logMeta
      ? computeDynamicEvidenceUiMeta({
          categoriesFetched: req.categories,
          isComparison: logMeta.isComparison,
          unsupportedReason: logMeta.unsupportedReason,
        })
      : { resolvedType: 'C', hideDrawer: false, showBirthDetailsCaption: false };

    const debugTrace: AiTurnDebugTrace = {
      turnId: `turn_${Date.now()}`,
      timestampIso: new Date().toISOString(),
      questionPreview: question.slice(0, 80),
      questionType: logMeta?.questionType ?? 'C',
      resolvedType: uiEvidenceScope.resolvedType,
      subTopic: logMeta?.subTopic ?? (categories.join(',') || 'overview'),
      routerConfidence: logMeta?.confidence ?? 1,
      routerRuleMatched: logMeta?.routerRuleMatched ?? 'legacy_router',
      packsUsed: req.categories,
      packsDropped: [],
      systemTokensApprox: 0,
      briefTokensApprox: estimateTokensApprox(fetched.fetchedText),
      candidatesAttempted: 0,
      source: 'engine_fallback',
      usedJsonGrammar: false,
      validationFailures: [`MODEL_NOT_READY:${modelState.status}`],
      similarityScoreVsRecent: 0,
      generationMs: 0,
      retryMs: 0,
      totalTurnMs: 0,
    };
    recordAiPipelineDebugTrace(debugTrace);
    return {
      finalText: fallbackText,
      brief,
      styleVariantIndex,
      source: 'engine_fallback',
      modelState,
      aborted: false,
      uiEvidenceScope,
      categoriesFetched: req.categories,
      debugTrace,
    };
  }

  const pipelineStartMs = Date.now();
  const baseSeed = generatePerTurnSeed();

  // =========================================================================
  // NEW GENERAL CHAT ARCHITECTURE: CATEGORY-DRIVEN 4-ROUND DATA-REQUEST LOOP
  // =========================================================================
  if (logMeta) {
    const chartDigest = buildChartOnlyDigest(params.profile, activePayload);
    const memory = buildConversationMemory(previousMessages, question);
    const priorUserQ =
      memory.turnsIncluded.length > 0
        ? memory.turnsIncluded[memory.turnsIncluded.length - 1].userText
        : null;
    const birthDateRef =
      activePayload.birthData.dateNormalizedIso || params.profile?.dateOfBirth || '1990-01-01';

    const seenKeys = new Set<string>();
    const allFetchedCategories = new Set<DataCategoryId>();
    const allFetchedLines: string[] = [];
    let accumulatedTokens = 0;
    let fetchRound = 0;
    let selectorMsTotal = 0;
    let isClarifyAction = false;
    let clarifyResultText = '';
    let clarifyOptions: string[] = [];
    let minRequestedYear: number | null = null;
    let maxRequestedYear: number | null = null;
    let anyDateRangeEnforced = false;
    let spanDaysForScope = 365;
    let allowDashaDetails = false;
    let allowTransits = false;
    let allowDailyPhases = false;
    const requiredProfileAnchors: string[] = [];

    // Initialize mergedFacts from Chart-Only Digest baseline (empty none fetch)
    let mergedFacts: StructuredBriefFacts = executeCategoryFetch({
      request: validateAndClampCategoryRequest(
        { action: 'answer_direct', categories: ['none'] },
        birthDateRef,
        nowDate,
        question,
      ),
      profile: params.profile,
      payload: activePayload,
      todayDate: nowDate,
    }).factsDelta;

    while (fetchRound < MAX_FETCH_ROUNDS) {
      const elapsed = Date.now() - pipelineStartMs;
      if (elapsed > LOOP_BREAKER_MS || accumulatedTokens >= FETCHED_DATA_MAX_TOKENS) {
        break;
      }

      onStageChange?.(
        fetchRound === 0 ? 'Selecting chart categories...' : 'Checking additional details...',
      );

      const hints =
        fetchRound === 0 ? suggestCategoryHints(question, priorUserQ) : (['none'] as DataCategoryId[]);
      const allowClarify = fetchRound === 0 && hints[0] === 'none';
      const selMsgs = buildCategorySelectorMessages({
        question,
        chartDigest,
        memory,
        hints,
        allowClarify,
        alreadyFetchedText:
          allFetchedLines.length > 0 ? allFetchedLines.join('\n') : undefined,
      });

      const selRes = await runtime.generate({
        modelPath: modelState.modelPath,
        modelConfig,
        briefPromptText: '',
        styleVariantIndex,
        seed: (baseSeed + fetchRound * 17) >>> 0,
        temperature: 0.0,
        timeoutMs: Math.min(attemptBudgetMs, Math.max(200, totalBudgetMs - elapsed)),
        abortSignal,
        jsonSchema: allowClarify ? ROUND1_SELECTOR_SCHEMA : ROUND1_FETCH_OR_DIRECT_SCHEMA,
        customMessages: selMsgs,
      });
      selectorMsTotal += selRes.latencyMs;

      if (abortSignal.aborted || selRes.aborted) {
        return {
          finalText: '',
          brief,
          styleVariantIndex,
          source: 'aborted',
          modelState,
          aborted: true,
        };
      }

      let resolvedRaw: RawCategorySelection =
        parseRawSelectorJson(selRes.rawText) ??
        (fetchRound === 0
          ? { action: 'fetch', categories: hints }
          : { action: 'answer_direct', categories: ['none'] });

      // Never allow explicit timing/topic queries (hints !== ['none']) to drop all categories silently
      if (
        fetchRound === 0 &&
        !allowClarify &&
        (resolvedRaw.action === 'answer_direct' ||
          !resolvedRaw.categories?.some(c => c !== 'none'))
      ) {
        resolvedRaw = {
          ...resolvedRaw,
          action: 'fetch',
          categories: hints,
        };
      }

      // If open/ambiguous prompt on Round 1 skipped clarify for answer_direct, engage model-written clarify + options
      const isVagueOpenPrompt =
        allowClarify &&
        /^\s*(?:what\s+do\s+you\s+think|tell\s+me\s+something|hmm|not\s+sure|stuck|help|guide\s+me|any\s+advice)\b/i.test(
          question.trim(),
        );
      if (
        fetchRound === 0 &&
        isVagueOpenPrompt &&
        resolvedRaw.action === 'answer_direct'
      ) {
        resolvedRaw = { ...resolvedRaw, action: 'clarify' };
      }

      const validatedReq: ValidatedCategoryRequest = validateAndClampCategoryRequest(
        resolvedRaw,
        birthDateRef,
        nowDate,
        question,
      );

      // Model-written clarifying question branch (with 2-4 tappable options)
      if (fetchRound === 0 && validatedReq.action === 'clarify') {
        isClarifyAction = true;
        if (
          validatedReq.clarifyReply &&
          validatedReq.clarifyReply.length >= 20 &&
          validatedReq.suggestedReplies &&
          validatedReq.suggestedReplies.length >= 2
        ) {
          const guarded = guardClarifyOutput({
            replyText: validatedReq.clarifyReply,
            suggestedReplies: validatedReq.suggestedReplies,
          });
          clarifyResultText = guarded.replyText;
          clarifyOptions = guarded.suggestedReplies;
        } else {
          // Dedicated CLARIFY JSON generation pass if selector omitted options
          const clarifyMsgs = buildClarifyMessages({
            question,
            chartDigest,
            memory,
          });
          const clarAttempt = await runtime.generate({
            modelPath: modelState.modelPath,
            modelConfig,
            briefPromptText: '',
            styleVariantIndex,
            seed: (baseSeed ^ 0x3a2b1c) >>> 0,
            temperature: 0.45,
            timeoutMs: Math.min(attemptBudgetMs, Math.max(200, totalBudgetMs - (Date.now() - pipelineStartMs))),
            abortSignal,
            jsonSchema: CLARIFY_JSON_SCHEMA,
            customMessages: clarifyMsgs,
          });
          selectorMsTotal += clarAttempt.latencyMs;
          if (abortSignal.aborted || clarAttempt.aborted) {
            return {
              finalText: '',
              brief,
              styleVariantIndex,
              source: 'aborted',
              modelState,
              aborted: true,
            };
          }
          let parsedClarReply = '';
          let parsedClarOpts: string[] = [];
          try {
            const cText = clarAttempt.rawText.trim();
            const cs = cText.indexOf('{');
            const ce = cText.lastIndexOf('}');
            if (cs >= 0 && ce > cs) {
              const obj = JSON.parse(cText.slice(cs, ce + 1)) as {
                reply_text?: unknown;
                suggested_replies?: unknown[];
              };
              if (typeof obj.reply_text === 'string') parsedClarReply = obj.reply_text;
              if (Array.isArray(obj.suggested_replies)) {
                parsedClarOpts = obj.suggested_replies.filter(
                  (x): x is string => typeof x === 'string',
                );
              }
            }
          } catch {
            // handled by guardClarifyOutput
          }
          const guarded = guardClarifyOutput({
            replyText: parsedClarReply,
            suggestedReplies: parsedClarOpts,
          });
          clarifyResultText = guarded.replyText;
          clarifyOptions = guarded.suggestedReplies;
        }
        break;
      }

      // Loop breaker: stop on answer_direct / none / empty / duplicate request
      if (
        validatedReq.action === 'answer_direct' ||
        validatedReq.categories.length === 0 ||
        validatedReq.categories.every(c => c === 'none') ||
        seenKeys.has(validatedReq.dedupeKey)
      ) {
        if (fetchRound === 0) allFetchedCategories.add('none');
        break;
      }
      seenKeys.add(validatedReq.dedupeKey);

      // Selective on-demand timing/Gochara hydration ONLY if loop requested transits/timing/sade_sati/panchanga
      // Also re-hydrate whenever requested date range mid-point is > 14 days away from active payload targetDate!
      if (needsTransitHydration(validatedReq.categories) && params.onEnsureTimingHydration) {
        const midMs =
          (Date.parse(`${validatedReq.startDateIso}T12:00:00.000Z`) +
            Date.parse(`${validatedReq.endDateIso}T12:00:00.000Z`)) /
          2;
        const activeTargetMs = Date.parse(activePayload.calculationMeta.targetQueryUtcIso);
        const targetShifted =
          !Number.isFinite(activeTargetMs) ||
          Math.abs(midMs - activeTargetMs) > 14 * 86_400_000;
        if (!activePayload.gochara || !activePayload.transitEvents || targetShifted) {
          const hydrated = await params.onEnsureTimingHydration({
            targetDate: new Date(midMs),
            includeTransitEvents:
              validatedReq.categories.includes('transits') ||
              validatedReq.categories.includes('timing_windows'),
            includeGochara: true,
          });
          if (hydrated) activePayload = hydrated;
        }
      }

      const fetchOut = executeCategoryFetch({
        request: validatedReq,
        profile: params.profile,
        payload: activePayload,
        todayDate: nowDate,
      });

      fetchRound++;
      for (const c of validatedReq.categories) allFetchedCategories.add(c);
      for (const line of fetchOut.fetchedLines) {
        if (!allFetchedLines.includes(line)) {
          allFetchedLines.push(line);
        }
      }
      accumulatedTokens = estimateTokensApprox(allFetchedLines.join('\n'));
      mergedFacts = mergeCategoryFacts(mergedFacts, fetchOut.factsDelta);
      if (fetchOut.factsDelta.allowDashaDetails) allowDashaDetails = true;
      if (fetchOut.factsDelta.allowTransits) allowTransits = true;
      if (fetchOut.factsDelta.allowDailyPhases) allowDailyPhases = true;
      for (const anc of fetchOut.factsDelta.requiredProfileAnchors) {
        if (!requiredProfileAnchors.includes(anc)) requiredProfileAnchors.push(anc);
      }
      if (fetchOut.factsDelta.allowedYearsRange?.enforced) {
        anyDateRangeEnforced = true;
        const { minYear, maxYear } = fetchOut.factsDelta.allowedYearsRange;
        minRequestedYear = minRequestedYear === null ? minYear : Math.min(minRequestedYear, minYear);
        maxRequestedYear = maxRequestedYear === null ? maxYear : Math.max(maxRequestedYear, maxYear);
      }
      const reqSpan = Math.max(
        1,
        Math.round(
          (Date.parse(`${validatedReq.endDateIso}T12:00:00.000Z`) -
            Date.parse(`${validatedReq.startDateIso}T12:00:00.000Z`)) /
            86_400_000,
        ),
      );
      spanDaysForScope = Math.max(spanDaysForScope, reqSpan);

      const lowSpeed =
        typeof selRes.predictedPerSec === 'number' &&
        selRes.predictedPerSec > 0 &&
        selRes.predictedPerSec < MIN_DECODE_TOKENS_PER_SEC;
      if (!validatedReq.moreNeeded || lowSpeed) {
        break;
      }
    }

    const catsFetchedList = Array.from(allFetchedCategories);
    const uiEvidenceScope: AiEvidenceUiMeta = computeDynamicEvidenceUiMeta({
      categoriesFetched: catsFetchedList,
      isClarify: isClarifyAction,
      isComparison: logMeta.isComparison,
      unsupportedReason: logMeta.unsupportedReason,
      spanDays: spanDaysForScope,
    });

    // Return early if Clarify path completed cleanly (and passed safety filter!)
    if (isClarifyAction) {
      let finalClarify = clarifyResultText;
      let finalOpts = clarifyOptions;
      let isSafetyOverride = false;
      if (containsUnsafeLlmOutput(finalClarify)) {
        finalClarify = buildSafetyReply({
          subMode: 'distress',
          profile: params.profile,
        });
        finalOpts = [];
        isSafetyOverride = true;
      }
      const debugTrace: AiTurnDebugTrace = {
        turnId: `turn_${Date.now()}`,
        timestampIso: new Date().toISOString(),
        questionPreview: question.slice(0, 80),
        questionType: isSafetyOverride ? 'SAFETY' : logMeta.questionType,
        resolvedType: isSafetyOverride ? 'SAFETY' : 'B',
        subTopic: 'clarify_with_options',
        routerConfidence: logMeta.confidence,
        routerRuleMatched: logMeta.routerRuleMatched,
        packsUsed: ['clarify'],
        packsDropped: [],
        systemTokensApprox: estimateTokensApprox(chartDigest),
        briefTokensApprox: memory.estimatedTokens,
        candidatesAttempted: 1,
        source: isSafetyOverride ? 'deterministic' : 'llm_primary',
        usedJsonGrammar: true,
        validationFailures: [],
        similarityScoreVsRecent: 0,
        generationMs: selectorMsTotal,
        retryMs: 0,
        totalTurnMs: Date.now() - pipelineStartMs,
      };
      recordAiPipelineDebugTrace(debugTrace);
      return {
        finalText: finalClarify,
        brief,
        styleVariantIndex,
        source: isSafetyOverride ? 'deterministic' : 'llm_primary',
        modelState,
        aborted: false,
        suggestedReplies: finalOpts,
        categoriesFetched: ['none'],
        uiEvidenceScope: isSafetyOverride
          ? computeDynamicEvidenceUiMeta({ categoriesFetched: [], isSafety: true })
          : uiEvidenceScope,
        debugTrace,
      };
    }

    // =========================================================================
    // FINAL ROUND: GROUNDED SYNTHESIS FROM CHART-ONLY DIGEST + FETCHED DATA
    // =========================================================================
    onStageChange?.('Composing response...');
    const isConversationalDirect =
      catsFetchedList.length === 0 ||
      (catsFetchedList.length === 1 && catsFetchedList[0] === 'none');
    const fetchedDataText = allFetchedLines.join('\n');
    const validationFailures: string[] = [];
    let candidatesAttempted = 1;
    let retryMs = 0;

    const isLastQAsk = /\b(?:last|previous)\s+question\b/i.test(question);
    const valOpts: GeneralValidationOptions = {
      isGeneralLoop: true,
      isConversationalDirect,
      allowPercentages: false,
      allowDashaDetails,
      allowTransits,
      allowDailyPhases,
      allowedYearsRange:
        anyDateRangeEnforced && minRequestedYear !== null && maxRequestedYear !== null
          ? { minYear: minRequestedYear, maxYear: maxRequestedYear, enforced: true }
          : undefined,
      requiredProfileAnchors,
      expectedLastQuestion: isLastQAsk ? priorUserQ : null,
      unsupportedReason: logMeta.unsupportedReason,
    };

    const synthSlotOrder1: SlotOrder =
      turnCount % 2 === 0 ? 'direct_first' : 'reason_first';
    const synthSlotOrder2: SlotOrder =
      synthSlotOrder1 === 'direct_first' ? 'reason_first' : 'direct_first';

    const synthMsgs1 = buildGeneralSynthesisMessages({
      question,
      chartDigest,
      memory,
      fetchedDataText,
      unsupportedReason: logMeta.unsupportedReason,
      styleLensIndex: turnCount,
    });

    const elapsedBeforeSynth = Date.now() - pipelineStartMs;
    const remSynth1 = Math.max(50, Math.min(attemptBudgetMs, totalBudgetMs - elapsedBeforeSynth));

    const firstAttempt = await runtime.generate({
      modelPath: modelState.modelPath,
      modelConfig,
      briefPromptText: fetchedDataText || chartDigest,
      styleVariantIndex,
      seed: (baseSeed + 99) >>> 0,
      temperature: GRAMMAR_CANDIDATE_1_TEMP,
      timeoutMs: remSynth1,
      abortSignal,
      jsonSchema: SYNTHESIS_JSON_SCHEMA,
      customMessages: synthMsgs1,
    });

    if (abortSignal.aborted || firstAttempt.aborted) {
      return {
        finalText: '',
        brief,
        styleVariantIndex,
        source: 'aborted',
        modelState,
        aborted: true,
      };
    }

    if (firstAttempt.ok && !firstAttempt.timedOut) {
      onStageChange?.('Checking chart facts...');
      const assembled1 = tryAssembleGeneralCandidate({
        rawText: firstAttempt.rawText,
        isConversationalDirect,
        slotOrder: synthSlotOrder1,
        joinerIndex: turnCount,
      });
      const valFirst = assembled1.ok
        ? validateFn(assembled1.text, mergedFacts, valOpts)
        : {
            valid: false,
            issues: [
              {
                code: assembled1.failureCode ?? 'MALFORMED_JSON_SLOTS',
                detail: assembled1.failureDetail ?? 'Could not parse synthesis JSON',
              },
            ],
            correctionHint: 'Write complete natural English sentences in each JSON field without truncations or schema names.',
          };

      if (valFirst.valid) {
        let bestText = assembled1.text;
        const rank1 = computeSoftSimilarityRank({
          candidateText: assembled1.text,
          previousMessages,
          activeCategories: categories,
        });
        let bestSim = rank1.maxTrigSim;
        let bestRank = rank1.rankScore;
        let cand2Ms = 0;
        let cand2SkippedReason: string | undefined;

        const elapsedAfter1 = Date.now() - pipelineStartMs;
        const remBudget2 = totalBudgetMs - elapsedAfter1;
        const lowTokSpeed =
          typeof firstAttempt.predictedPerSec === 'number' &&
          firstAttempt.predictedPerSec > 0 &&
          firstAttempt.predictedPerSec < MIN_DECODE_TOKENS_PER_SEC;

        if (!abortSignal.aborted && !isConversationalDirect) {
          if (firstAttempt.latencyMs > candidate2CutoffMs) {
            cand2SkippedReason = `latency_cutoff(${firstAttempt.latencyMs}ms)`;
          } else if (lowTokSpeed) {
            cand2SkippedReason = `low_speed(${firstAttempt.predictedPerSec?.toFixed(1)})`;
          } else if (remBudget2 <= 4_000) {
            cand2SkippedReason = `insufficient_budget(${remBudget2}ms)`;
          } else {
            candidatesAttempted = 2;
            const synthMsgs2 = buildGeneralSynthesisMessages({
              question,
              chartDigest,
              memory,
              fetchedDataText,
              unsupportedReason: logMeta.unsupportedReason,
              styleLensIndex: turnCount + 1,
            });
            const secondAttempt = await runtime.generate({
              modelPath: modelState.modelPath,
              modelConfig,
              briefPromptText: fetchedDataText || chartDigest,
              styleVariantIndex: (styleVariantIndex + 1) % 4,
              seed: (baseSeed ^ 0x5f3759df) >>> 0,
              temperature: GRAMMAR_CANDIDATE_2_TEMP,
              timeoutMs: Math.min(candidate2CutoffMs, remBudget2 - 400),
              abortSignal,
              jsonSchema: SYNTHESIS_JSON_SCHEMA,
              customMessages: synthMsgs2,
            });
            cand2Ms = secondAttempt.latencyMs;
            if (abortSignal.aborted || secondAttempt.aborted) {
              return {
                finalText: '',
                brief,
                styleVariantIndex,
                source: 'aborted',
                modelState,
                aborted: true,
              };
            }
            if (secondAttempt.ok && !secondAttempt.timedOut) {
              const assembled2 = tryAssembleGeneralCandidate({
                rawText: secondAttempt.rawText,
                isConversationalDirect,
                slotOrder: synthSlotOrder2,
                joinerIndex: turnCount + 1,
              });
              if (assembled2.ok && validateFn(assembled2.text, mergedFacts, valOpts).valid) {
                const rank2 = computeSoftSimilarityRank({
                  candidateText: assembled2.text,
                  previousMessages,
                  activeCategories: categories,
                });
                if (rank2.rankScore < bestRank) {
                  bestText = assembled2.text;
                  bestSim = rank2.maxTrigSim;
                  bestRank = rank2.rankScore;
                }
              }
            }
          }
        }

        // Post-generation output safety net
        if (containsUnsafeLlmOutput(bestText)) {
          const safeText = buildSafetyReply({
            subMode: 'distress',
            profile: params.profile,
          });
          return {
            finalText: safeText,
            brief,
            styleVariantIndex,
            source: 'deterministic',
            modelState,
            aborted: false,
            uiEvidenceScope: computeDynamicEvidenceUiMeta({ categoriesFetched: [], isSafety: true }),
          };
        }

        const debugTrace: AiTurnDebugTrace = {
          turnId: `turn_${Date.now()}`,
          timestampIso: new Date().toISOString(),
          questionPreview: question.slice(0, 80),
          questionType: logMeta.questionType,
          resolvedType: uiEvidenceScope.resolvedType,
          subTopic: logMeta.subTopic,
          routerConfidence: logMeta.confidence,
          routerRuleMatched: logMeta.routerRuleMatched,
          packsUsed: catsFetchedList,
          packsDropped: [],
          systemTokensApprox: estimateTokensApprox(chartDigest) + memory.estimatedTokens,
          briefTokensApprox: estimateTokensApprox(fetchedDataText),
          candidatesAttempted,
          source: 'llm_primary',
          usedJsonGrammar: true,
          validationFailures: [],
          similarityScoreVsRecent: Number(bestSim.toFixed(3)),
          generationMs: selectorMsTotal + firstAttempt.latencyMs,
          retryMs: cand2Ms,
          modelLoadMs: firstAttempt.modelLoadMs,
          promptPerSec: firstAttempt.promptPerSec,
          predictedPerSec: firstAttempt.predictedPerSec,
          ...(cand2SkippedReason ? { candidate2SkippedReason: cand2SkippedReason } : {}),
          totalTurnMs: Date.now() - pipelineStartMs,
        };
        recordAiPipelineDebugTrace(debugTrace);
        return {
          finalText: bestText,
          brief,
          styleVariantIndex,
          source: 'llm_primary',
          modelState,
          aborted: false,
          uiEvidenceScope,
          categoriesFetched: catsFetchedList,
          debugTrace,
        };
      }

      for (const iss of valFirst.issues) {
        validationFailures.push(`primary:${iss.code}(${iss.detail})`);
      }

      const elapsedAfterVal = Date.now() - pipelineStartMs;
      const remRetry = totalBudgetMs - elapsedAfterVal;
      if (remRetry > 2_000 && !abortSignal.aborted) {
        candidatesAttempted = 2;
        const retryMsgs = buildGeneralSynthesisMessages({
          question,
          chartDigest,
          memory,
          fetchedDataText,
          unsupportedReason: logMeta.unsupportedReason,
          styleLensIndex: turnCount,
          retryCorrection: valFirst.correctionHint,
        });
        const retryAttempt = await runtime.generate({
          modelPath: modelState.modelPath,
          modelConfig,
          briefPromptText: fetchedDataText || chartDigest,
          styleVariantIndex,
          seed: (baseSeed + 101) >>> 0,
          temperature: 0.25,
          repeatPenalty: 1.04,
          timeoutMs: Math.min(attemptBudgetMs, remRetry),
          abortSignal,
          jsonSchema: SYNTHESIS_JSON_SCHEMA,
          customMessages: retryMsgs,
        });
        retryMs = retryAttempt.latencyMs;
        if (abortSignal.aborted || retryAttempt.aborted) {
          return {
            finalText: '',
            brief,
            styleVariantIndex,
            source: 'aborted',
            modelState,
            aborted: true,
          };
        }
        if (retryAttempt.ok && !retryAttempt.timedOut) {
          const assembledRetry = tryAssembleGeneralCandidate({
            rawText: retryAttempt.rawText,
            isConversationalDirect,
            slotOrder: synthSlotOrder1,
            joinerIndex: turnCount,
          });
          const valRetry = assembledRetry.ok
            ? validateFn(assembledRetry.text, mergedFacts, valOpts)
            : {
                valid: false,
                issues: [
                  {
                    code: assembledRetry.failureCode ?? 'MALFORMED_JSON_SLOTS',
                    detail: assembledRetry.failureDetail ?? 'Retry JSON failed',
                  },
                ],
              };
          if (valRetry.valid) {
            if (containsUnsafeLlmOutput(assembledRetry.text)) {
              const safeText = buildSafetyReply({
                subMode: 'distress',
                profile: params.profile,
              });
              return {
                finalText: safeText,
                brief,
                styleVariantIndex,
                source: 'deterministic',
                modelState,
                aborted: false,
                uiEvidenceScope: computeDynamicEvidenceUiMeta({ categoriesFetched: [], isSafety: true }),
              };
            }
            const debugTrace: AiTurnDebugTrace = {
              turnId: `turn_${Date.now()}`,
              timestampIso: new Date().toISOString(),
              questionPreview: question.slice(0, 80),
              questionType: logMeta.questionType,
              resolvedType: uiEvidenceScope.resolvedType,
              subTopic: logMeta.subTopic,
              routerConfidence: logMeta.confidence,
              routerRuleMatched: logMeta.routerRuleMatched,
              packsUsed: catsFetchedList,
              packsDropped: [],
              systemTokensApprox: estimateTokensApprox(chartDigest) + memory.estimatedTokens,
              briefTokensApprox: estimateTokensApprox(fetchedDataText),
              candidatesAttempted,
              source: 'llm_retry',
              usedJsonGrammar: true,
              validationFailures,
              similarityScoreVsRecent: 0,
              generationMs: selectorMsTotal + firstAttempt.latencyMs,
              retryMs,
              modelLoadMs: firstAttempt.modelLoadMs,
              promptPerSec: firstAttempt.promptPerSec,
              predictedPerSec: firstAttempt.predictedPerSec,
              totalTurnMs: Date.now() - pipelineStartMs,
            };
            recordAiPipelineDebugTrace(debugTrace);
            return {
              finalText: assembledRetry.text,
              brief,
              styleVariantIndex,
              source: 'llm_retry',
              modelState,
              aborted: false,
              uiEvidenceScope,
              categoriesFetched: catsFetchedList,
              debugTrace,
            };
          }
          for (const iss of valRetry.issues) {
            validationFailures.push(`retry:${iss.code}(${iss.detail})`);
          }
        } else {
          validationFailures.push(
            retryAttempt.timedOut ? 'retry:TIMEOUT' : `retry:ERR(${retryAttempt.error ?? 'unknown'})`,
          );
        }
      }
    } else {
      validationFailures.push(
        firstAttempt.timedOut ? 'primary:TIMEOUT' : `primary:ERR(${firstAttempt.error ?? 'unknown'})`,
      );
    }

    const fallbackText = buildGeneralLoopFallbackProse({
      fetchedLines: allFetchedLines,
      facts: mergedFacts,
      lagnaSign: activePayload.houses.ascendant?.signName ?? null,
      moonSign: activePayload.planetaryPositions[1]?.signName ?? null,
      isConversationalDirect,
      categoriesFetched: catsFetchedList,
      expectedLastQuestion: isLastQAsk ? priorUserQ : null,
    });
    const debugTrace: AiTurnDebugTrace = {
      turnId: `turn_${Date.now()}`,
      timestampIso: new Date().toISOString(),
      questionPreview: question.slice(0, 80),
      questionType: logMeta.questionType,
      resolvedType: uiEvidenceScope.resolvedType,
      subTopic: logMeta.subTopic,
      routerConfidence: logMeta.confidence,
      routerRuleMatched: logMeta.routerRuleMatched,
      packsUsed: catsFetchedList,
      packsDropped: [],
      systemTokensApprox: estimateTokensApprox(chartDigest) + memory.estimatedTokens,
      briefTokensApprox: estimateTokensApprox(fetchedDataText),
      candidatesAttempted,
      source: 'engine_fallback',
      usedJsonGrammar: true,
      validationFailures,
      similarityScoreVsRecent: 0,
      generationMs: selectorMsTotal + firstAttempt.latencyMs,
      retryMs,
      modelLoadMs: firstAttempt.modelLoadMs,
      promptPerSec: firstAttempt.promptPerSec,
      predictedPerSec: firstAttempt.predictedPerSec,
      totalTurnMs: Date.now() - pipelineStartMs,
    };
    recordAiPipelineDebugTrace(debugTrace);
    return {
      finalText: fallbackText,
      brief,
      styleVariantIndex,
      source: 'engine_fallback',
      modelState,
      aborted: false,
      uiEvidenceScope,
      categoriesFetched: catsFetchedList,
      debugTrace,
    };
  }

  // Legacy fallback path ONLY when direct unit callers invoke runChatGenerationPipeline without routedIntent
  const legacyAttempt = await runtime.generate({
    modelPath: modelState.modelPath,
    modelConfig,
    briefPromptText: brief.promptText,
    styleVariantIndex,
    seed: baseSeed,
    temperature: modelConfig.samplingDefaults.temperature,
    timeoutMs: Math.min(attemptBudgetMs, LLM_TOTAL_TIMEOUT_MS),
    abortSignal,
  });

  if (abortSignal.aborted || legacyAttempt.aborted) {
    return {
      finalText: '',
      brief,
      styleVariantIndex,
      source: 'aborted',
      modelState,
      aborted: true,
    };
  }

  if (legacyAttempt.ok && !legacyAttempt.timedOut) {
    const assembled = tryAssembleLegacyCandidate({
      rawText: legacyAttempt.rawText,
      slotOrder: 'direct_first',
      joinerIndex: turnCount,
    });
    const valLegacy = assembled.ok
      ? validateFn(assembled.text, brief.facts)
      : { valid: false, issues: [{ code: 'MALFORMED_JSON_SLOTS', detail: 'Invalid slots' }], correctionHint: undefined };
    if (valLegacy.valid) {
      return {
        finalText: assembled.text,
        brief,
        styleVariantIndex,
        source: 'llm_primary',
        modelState,
        aborted: false,
      };
    }

    const legacyRetry = await runtime.generate({
      modelPath: modelState.modelPath,
      modelConfig,
      briefPromptText: brief.promptText,
      styleVariantIndex,
      seed: (baseSeed + 1) >>> 0,
      temperature: 0.25,
      repeatPenalty: 1.04,
      retryCorrection: valLegacy.correctionHint,
      timeoutMs: Math.min(attemptBudgetMs, LLM_TOTAL_TIMEOUT_MS),
      abortSignal,
    });
    if (abortSignal.aborted || legacyRetry.aborted) {
      return {
        finalText: '',
        brief,
        styleVariantIndex,
        source: 'aborted',
        modelState,
        aborted: true,
      };
    }
    if (legacyRetry.ok && !legacyRetry.timedOut) {
      const assembledRetry = tryAssembleLegacyCandidate({
        rawText: legacyRetry.rawText,
        slotOrder: 'direct_first',
        joinerIndex: turnCount,
      });
      if (assembledRetry.ok && validateFn(assembledRetry.text, brief.facts).valid) {
        return {
          finalText: assembledRetry.text,
          brief,
          styleVariantIndex,
          source: 'llm_retry',
          modelState,
          aborted: false,
        };
      }
    }
  }

  return {
    finalText: sanitizeLlmOutput(buildFallback(brief, report)),
    brief,
    styleVariantIndex,
    source: 'engine_fallback',
    modelState,
    aborted: false,
  };
}
