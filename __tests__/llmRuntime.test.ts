import {
  buildLlmMessages,
  generatePerTurnSeed,
  LLM_ATTEMPT_TIMEOUT_MS,
  LLM_SYSTEM_PROMPT,
  LlamaRnRuntime,
  pickNextStyleVariant,
  setTestLlmExecutor,
  STYLE_VARIANTS,
} from '../src/engine/llm/llmRuntime';
import {
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
} from '../src/engine/llm/modelConfig';

describe('Phase L4: LlmRuntime, Style Variants, Deadline Timeout & Cancellation', () => {
  afterEach(() => {
    setTestLlmExecutor(null);
  });

  test('pickNextStyleVariant rotates away from lastIndex across 4 structure frames', () => {
    expect(STYLE_VARIANTS).toHaveLength(4);
    for (let prev = 0; prev < 4; prev++) {
      for (let i = 0; i < 12; i++) {
        const next = pickNextStyleVariant(prev);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(4);
        expect(next).not.toBe(prev);
      }
    }
  });

  test('generatePerTurnSeed generates positive unsigned 32-bit integers and non-identical seeds', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 10; i++) {
      const seed = generatePerTurnSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      seen.add(seed);
    }
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  test('buildLlmMessages formats ChatML system/user messages with retry correction when present', () => {
    const msgs = buildLlmMessages({
      briefPromptText: 'QUESTION: How is finance?\nTODAY: 18 Dec 2026',
      styleVariantIndex: 2,
      retryCorrection: 'Keep Saturn in House 12.',
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toBe(LLM_SYSTEM_PROMPT);
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain('CORRECTION REQUIRED: Keep Saturn in House 12.');
    expect(msgs[1].content).toContain(STYLE_VARIANTS[2]);
    expect(msgs[1].content).toContain('CHART BRIEF:');
  });

  test('LlamaRnRuntime stays unloaded lazily, executes via executor hook, and discards aborted results', async () => {
    const runtime = new LlamaRnRuntime();
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    expect(runtime.isLoaded()).toBe(false);

    const abortSignal = { aborted: false };
    setTestLlmExecutor(async params => {
      expect(params.messages[0].role).toBe('system');
      expect(params.timeoutMs ?? LLM_ATTEMPT_TIMEOUT_MS).toBe(LLM_ATTEMPT_TIMEOUT_MS);
      return {
        text: 'Your Saturn chapter favors steady discipline through February 2027.',
        tokensPredicted: 12,
      };
    });

    const okRes = await runtime.generate({
      modelPath: '/data/user/0/com.astrochat.kundli/files/models/LFM2.5-350M-Q4_K_M.gguf',
      modelConfig: cfg,
      briefPromptText: 'QUESTION: How is finance?\nTODAY: 18 Dec 2026',
      styleVariantIndex: 0,
      seed: 12345,
      abortSignal,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.aborted).toBe(false);
    expect(okRes.rawText).toContain('February 2027');

    // Aborted turn must discard output cleanly
    abortSignal.aborted = true;
    const abortedRes = await runtime.generate({
      modelPath: '/data/user/0/com.astrochat.kundli/files/models/LFM2.5-350M-Q4_K_M.gguf',
      modelConfig: cfg,
      briefPromptText: 'QUESTION: How is finance?\nTODAY: 18 Dec 2026',
      styleVariantIndex: 1,
      seed: 67890,
      abortSignal,
    });
    expect(abortedRes.ok).toBe(false);
    expect(abortedRes.aborted).toBe(true);
    expect(abortedRes.rawText).toBe('');
  });

  test('LlamaRnRuntime handles hard deadline timeout cleanly', async () => {
    const runtime = new LlamaRnRuntime();
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);

    setTestLlmExecutor(async () => ({
      text: 'partial text that timed out',
      timedOut: true,
    }));

    const res = await runtime.generate({
      modelPath: '/tmp/fake.gguf',
      modelConfig: cfg,
      briefPromptText: 'QUESTION: How is finance?',
      styleVariantIndex: 3,
      seed: 999,
      timeoutMs: 25,
    });
    expect(res.ok).toBe(false);
    expect(res.timedOut).toBe(true);
  });

  test('LlamaRnRuntime.warmUp handles empty path failure cleanly and succeeds with active runtime', async () => {
    const runtime = new LlamaRnRuntime();
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);

    const bad = await runtime.warmUp('', cfg);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe('MISSING_MODEL_PATH');

    setTestLlmExecutor(async () => ({ text: 'ok' }));
    const ok = await runtime.warmUp('/tmp/ready.gguf', cfg);
    expect(ok.ok).toBe(true);
  });
});
