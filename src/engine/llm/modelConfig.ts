export type ModelChatFormat = 'lfm2-chatml' | 'gemma3';

export interface ModelSamplingDefaults {
  temperature: number;
  topP: number;
  topK: number;
  minP: number;
  repeatPenalty: number;
  penaltyLastN: number;
  nPredict: number;
}

export interface ModelConfigEntry {
  readonly id: string;
  readonly displayName: string;
  readonly filename: string;
  readonly expectedByteSize: number;
  readonly sha256: string;
  readonly devDownloadUrl: string;
  readonly packName: string;
  readonly chatFormat: ModelChatFormat;
  readonly stopSequences: readonly string[];
  readonly contextSize: number;
  readonly licenseName: string;
  readonly samplingDefaults: ModelSamplingDefaults;
}

export const GRAMMAR_TESTED_TEMP_MIN = 0.38;
export const GRAMMAR_TESTED_TEMP_MAX = 0.6;
export const GRAMMAR_CANDIDATE_1_TEMP = 0.45;
export const GRAMMAR_CANDIDATE_2_TEMP = 0.52;
export const CANDIDATE_2_LATENCY_CUTOFF_MS = 6_500;

export const DEFAULT_OFFLINE_MODEL_ID = 'lfm2.5-350m-q4_k_m';

export const MODEL_REGISTRY: Readonly<Record<string, ModelConfigEntry>> = {
  'lfm2.5-350m-q4_k_m': {
    id: 'lfm2.5-350m-q4_k_m',
    displayName: 'LFM2.5 350M (Q4_K_M)',
    filename: 'LFM2.5-350M-Q4_K_M.gguf',
    expectedByteSize: 229312224,
    sha256: '7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4',
    devDownloadUrl:
      'https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/main/LFM2.5-350M-Q4_K_M.gguf',
    packName: 'ai-pack-llm',
    chatFormat: 'lfm2-chatml',
    stopSequences: ['<|im_end|>', '<|endoftext|>', '<|startoftext|>'],
    contextSize: 4096,
    licenseName: 'LFM Open License v1.0 (lfm1.0)',
    samplingDefaults: {
      temperature: 0.45,
      topP: 0.9,
      topK: 40,
      minP: 0.05,
      repeatPenalty: 1.05,
      penaltyLastN: 32,
      nPredict: 220,
    },
  },
  'gemma3-270m-q4_k_m': {
    id: 'gemma3-270m-q4_k_m',
    displayName: 'Gemma 3 270M Instruct (Q4_K_M)',
    filename: 'gemma-3-270m-it-Q4_K_M.gguf',
    expectedByteSize: 253000000,
    sha256: '',
    devDownloadUrl:
      'https://huggingface.co/unsloth/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q4_K_M.gguf',
    packName: 'ai-pack-llm',
    chatFormat: 'gemma3',
    stopSequences: ['<end_of_turn>', '<eos>'],
    contextSize: 2048,
    licenseName: 'Gemma Terms of Use',
    samplingDefaults: {
      temperature: 0.7,
      topP: 0.9,
      topK: 40,
      minP: 0.05,
      repeatPenalty: 1.04,
      penaltyLastN: 32,
      nPredict: 320,
    },
  },
};

export function getModelConfig(
  modelId: string = DEFAULT_OFFLINE_MODEL_ID,
): ModelConfigEntry {
  return MODEL_REGISTRY[modelId] ?? MODEL_REGISTRY[DEFAULT_OFFLINE_MODEL_ID];
}
