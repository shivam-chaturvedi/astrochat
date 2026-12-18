import type {
  ContextParams,
  LlamaContext,
  RNLlamaOAICompatibleMessage,
} from 'llama.rn';
import {
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
  ModelConfigEntry,
} from './modelConfig';
import {
  getActiveModelProvider,
  ModelStateSnapshot,
} from './modelProvider';

declare const require: (mod: string) => unknown;

export const LLM_ATTEMPT_TIMEOUT_MS = 14_000;
export const LLM_TOTAL_TIMEOUT_MS = 24_000;

export const LLM_SYSTEM_PROMPT = [
  'You are a warm, calm, down-to-earth Vedic astrologer explaining someone\'s personal chart in simple everyday English.',
  '',
  'RULES YOU MUST FOLLOW:',
  '1. Answer the user\'s exact question first in 1 to 2 clear sentences, then explain why using their chart brief.',
  '2. Naturally weave in: (a) their current Dasha chapter, (b) the house and planet behind this topic in plain words, (c) current transits and Sade Sati if active, and (d) what to expect along with approximate date windows.',
  '3. STRICT TRUTH: Use ONLY planets, houses, signs, Dashas, transits, and dates written in the CHART BRIEF. Never invent new dates, years, planets, houses, remedies, gemstones, or medical/financial/legal promises.',
  '4. STYLE: Warm, practical, layman-level. Translate astrology terms simply (example: "your 10th house of career", "your Saturn chapter"). Keep total length around 110 to 170 words.',
  '5. FORMATTING: Plain text only. NO bullet lists unless comparing two date windows cleanly, NO asterisks (*), NO hashtags (#), NO markdown bold/italics, NO em dashes or en dashes (use commas or periods instead), NO fancy curly quotes, NO ellipsis character, and NO emojis.',
  '6. NEVER say "As an AI", "I am a language model", "based on the provided brief", or "Great question!". Speak directly as a thoughtful human guide.',
].join('\n');

export const STYLE_VARIANTS: readonly string[] = [
  'Structure approach: Start directly with a clear 1 to 2 sentence answer and your main date window, then explain how the Dasha chapter and transits support it.',
  'Structure approach: Begin by describing the active Dasha chapter in plain words, connect it to the relevant house and natal planet, then highlight upcoming dates.',
  'Structure approach: Open by balancing the strongest opportunity in the chart with the main caution to watch, then share practical timing windows.',
  'Structure approach: Walk forward chronologically from TODAY through the upcoming timing dates, tying each step to the natal house lord and current transits.',
];

export interface LlmGenerateParams {
  modelPath: string;
  modelConfig: ModelConfigEntry;
  briefPromptText: string;
  styleVariantIndex: number;
  seed: number;
  retryCorrection?: string;
  temperature?: number;
  repeatPenalty?: number;
  timeoutMs?: number;
  abortSignal?: { readonly aborted: boolean };
  jsonSchema?: string;
  customMessages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
}

export interface LlmGenerateResult {
  ok: boolean;
  rawText: string;
  aborted: boolean;
  timedOut: boolean;
  error?: string;
  latencyMs: number;
  tokensPredicted?: number;
  modelLoadMs?: number;
  promptPerSec?: number;
  predictedPerSec?: number;
}

export interface LlmWarmUpResult {
  ok: boolean;
  error?: string;
  latencyMs: number;
}

export interface LlmRuntime {
  warmUp?(
    modelPath: string,
    cfg?: ModelConfigEntry,
  ): Promise<LlmWarmUpResult>;
  generate(params: LlmGenerateParams): Promise<LlmGenerateResult>;
  stopActive(): Promise<void>;
  release(): Promise<void>;
  isLoaded(): boolean;
}

export type TestLlmExecutor = (
  params: LlmGenerateParams & {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  },
) => Promise<{
  text: string;
  aborted?: boolean;
  timedOut?: boolean;
  tokensPredicted?: number;
}>;

let testLlmExecutor: TestLlmExecutor | null = null;

export function setTestLlmExecutor(fn: TestLlmExecutor | null): void {
  testLlmExecutor = fn;
}

export function pickNextStyleVariant(lastIndex: number | undefined): number {
  if (lastIndex === undefined || lastIndex < 0 || lastIndex >= STYLE_VARIANTS.length) {
    return Math.floor(Math.random() * STYLE_VARIANTS.length);
  }
  const offset = 1 + Math.floor(Math.random() * (STYLE_VARIANTS.length - 1));
  return (lastIndex + offset) % STYLE_VARIANTS.length;
}

export function generatePerTurnSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

export function buildLlmMessages(params: {
  briefPromptText: string;
  styleVariantIndex: number;
  retryCorrection?: string;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const variantLine =
    STYLE_VARIANTS[params.styleVariantIndex % STYLE_VARIANTS.length] ??
    STYLE_VARIANTS[0];
  const userParts = [
    params.retryCorrection
      ? `CORRECTION REQUIRED: ${params.retryCorrection}\n`
      : null,
    variantLine,
    '',
    'CHART BRIEF:',
    params.briefPromptText,
  ].filter((x): x is string => x !== null);

  return [
    { role: 'system', content: LLM_SYSTEM_PROMPT },
    { role: 'user', content: userParts.join('\n') },
  ];
}

interface LlamaRnModuleLike {
  initLlama: (
    params: ContextParams,
    onProgress?: (progress: number) => void,
  ) => Promise<LlamaContext>;
}

function loadLlamaRnModule(): LlamaRnModuleLike {
  return require('llama.rn') as LlamaRnModuleLike;
}

export class LlamaRnRuntime implements LlmRuntime {
  private context: LlamaContext | null = null;
  private loadedModelPath: string | null = null;
  private loadPromise: Promise<LlamaContext> | null = null;
  private activeGenerating = false;

  isLoaded(): boolean {
    return this.context !== null;
  }

  async warmUp(
    modelPath: string,
    cfg: ModelConfigEntry = getModelConfig(DEFAULT_OFFLINE_MODEL_ID),
  ): Promise<LlmWarmUpResult> {
    const startMs = Date.now();
    if (!modelPath) {
      return {
        ok: false,
        error: 'MISSING_MODEL_PATH',
        latencyMs: Date.now() - startMs,
      };
    }
    if (testLlmExecutor) {
      return { ok: true, latencyMs: Date.now() - startMs };
    }
    try {
      await this.ensureContext(modelPath, cfg);
      return { ok: true, latencyMs: Date.now() - startMs };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - startMs,
      };
    }
  }

  private async ensureContext(
    modelPath: string,
    cfg: ModelConfigEntry,
  ): Promise<LlamaContext> {
    if (this.context && this.loadedModelPath === modelPath) {
      return this.context;
    }
    if (this.loadPromise && this.loadedModelPath === modelPath) {
      return this.loadPromise;
    }
    if (this.context && this.loadedModelPath !== modelPath) {
      await this.release();
    }

    this.loadedModelPath = modelPath;
    const mod = loadLlamaRnModule();
    this.loadPromise = mod
      .initLlama({
        model: modelPath,
        n_ctx: cfg.contextSize,
        n_threads: 4,
        n_gpu_layers: 0,
        use_mmap: true,
        use_mlock: false,
      })
      .then(ctx => {
        this.context = ctx;
        this.loadPromise = null;
        return ctx;
      })
      .catch(err => {
        this.loadPromise = null;
        this.loadedModelPath = null;
        throw err;
      });
    return this.loadPromise;
  }

  async stopActive(): Promise<void> {
    if (this.context && this.activeGenerating) {
      try {
        await this.context.stopCompletion();
      } catch {
        // Ignore stop errors if already stopped or released
      }
    }
  }

  async release(): Promise<void> {
    await this.stopActive();
    const ctx = this.context;
    this.context = null;
    this.loadedModelPath = null;
    this.loadPromise = null;
    if (ctx) {
      try {
        await ctx.release();
      } catch {
        // Ignore teardown error
      }
    }
  }

  async generate(params: LlmGenerateParams): Promise<LlmGenerateResult> {
    const startMs = Date.now();
    const messages =
      params.customMessages && params.customMessages.length > 0
        ? params.customMessages
        : buildLlmMessages({
            briefPromptText: params.briefPromptText,
            styleVariantIndex: params.styleVariantIndex,
            retryCorrection: params.retryCorrection,
          });

    if (params.abortSignal?.aborted) {
      return {
        ok: false,
        rawText: '',
        aborted: true,
        timedOut: false,
        latencyMs: Date.now() - startMs,
      };
    }

    const timeoutMs = params.timeoutMs ?? LLM_ATTEMPT_TIMEOUT_MS;

    if (testLlmExecutor) {
      try {
        const res = await testLlmExecutor({ ...params, messages });
        if (params.abortSignal?.aborted || res.aborted) {
          return {
            ok: false,
            rawText: '',
            aborted: true,
            timedOut: false,
            latencyMs: Date.now() - startMs,
          };
        }
        return {
          ok: !res.timedOut && res.text.trim().length > 0,
          rawText: res.text,
          aborted: false,
          timedOut: Boolean(res.timedOut),
          latencyMs: Date.now() - startMs,
          tokensPredicted: res.tokensPredicted,
        };
      } catch (err) {
        return {
          ok: false,
          rawText: '',
          aborted: Boolean(params.abortSignal?.aborted),
          timedOut: false,
          error: err instanceof Error ? err.message : String(err),
          latencyMs: Date.now() - startMs,
        };
      }
    }

    const alreadyLoaded =
      this.context !== null && this.loadedModelPath === params.modelPath;
    const loadStartMs = Date.now();
    let ctx: LlamaContext;
    try {
      ctx = await this.ensureContext(params.modelPath, params.modelConfig);
    } catch (err) {
      return {
        ok: false,
        rawText: '',
        aborted: Boolean(params.abortSignal?.aborted),
        timedOut: false,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - startMs,
      };
    }
    const modelLoadMs = alreadyLoaded ? 0 : Date.now() - loadStartMs;

    if (params.abortSignal?.aborted) {
      return {
        ok: false,
        rawText: '',
        aborted: true,
        timedOut: false,
        latencyMs: Date.now() - startMs,
      };
    }

    let timedOut = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    let abortPollTimer: ReturnType<typeof setInterval> | null = null;
    this.activeGenerating = true;

    try {
      deadlineTimer = setTimeout(() => {
        timedOut = true;
        void this.stopActive();
      }, timeoutMs);

      if (params.abortSignal) {
        abortPollTimer = setInterval(() => {
          if (params.abortSignal?.aborted) {
            void this.stopActive();
          }
        }, 80);
      }

      const defaults = params.modelConfig.samplingDefaults;
      const result = await ctx.completion({
        messages: messages as RNLlamaOAICompatibleMessage[],
        n_predict: defaults.nPredict,
        temperature: params.temperature ?? defaults.temperature,
        top_p: defaults.topP,
        top_k: defaults.topK,
        min_p: defaults.minP,
        penalty_repeat: params.repeatPenalty ?? defaults.repeatPenalty,
        penalty_last_n: defaults.penaltyLastN,
        seed: params.seed,
        stop: [...params.modelConfig.stopSequences],
        ...(params.jsonSchema ? { json_schema: params.jsonSchema } : {}),
        enable_thinking: false,
        reasoning_format: 'none',
      });

      if (params.abortSignal?.aborted) {
        return {
          ok: false,
          rawText: '',
          aborted: true,
          timedOut: false,
          latencyMs: Date.now() - startMs,
        };
      }

      if (timedOut) {
        return {
          ok: false,
          rawText: '',
          aborted: false,
          timedOut: true,
          latencyMs: Date.now() - startMs,
          tokensPredicted: result.tokens_predicted,
          modelLoadMs,
        };
      }

      const rawText = result.text || result.content || '';
      return {
        ok: rawText.trim().length > 0,
        rawText,
        aborted: false,
        timedOut: false,
        latencyMs: Date.now() - startMs,
        tokensPredicted: result.tokens_predicted,
        modelLoadMs,
        promptPerSec: result.timings?.prompt_per_second,
        predictedPerSec: result.timings?.predicted_per_second,
      };
    } catch (err) {
      return {
        ok: false,
        rawText: '',
        aborted: Boolean(params.abortSignal?.aborted),
        timedOut,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - startMs,
      };
    } finally {
      this.activeGenerating = false;
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      if (abortPollTimer !== null) clearInterval(abortPollTimer);
    }
  }
}

let activeRuntime: LlmRuntime = new LlamaRnRuntime();

export function getLlmRuntime(): LlmRuntime {
  return activeRuntime;
}

export function setLlmRuntimeForTest(runtime: LlmRuntime): void {
  activeRuntime = runtime;
}

export async function warmUpLlmRuntime(
  modelPath: string,
  cfg: ModelConfigEntry = getModelConfig(DEFAULT_OFFLINE_MODEL_ID),
): Promise<LlmWarmUpResult> {
  if (typeof activeRuntime.warmUp === 'function') {
    return activeRuntime.warmUp(modelPath, cfg);
  }
  return { ok: true, latencyMs: 0 };
}

export async function stopActiveLlmGeneration(): Promise<void> {
  await activeRuntime.stopActive();
}

export async function releaseLlmRuntime(): Promise<void> {
  await activeRuntime.release();
}

export async function resolveReadyModelForTurn(
  modelId: string = DEFAULT_OFFLINE_MODEL_ID,
): Promise<{ snapshot: ModelStateSnapshot; config: ModelConfigEntry }> {
  const provider = getActiveModelProvider();
  const snapshot = await provider.getState(modelId);
  return {
    snapshot,
    config: getModelConfig(modelId),
  };
}
