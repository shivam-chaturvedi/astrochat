export type AiQuestionType = 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type AiResolvedQuestionType = 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E';

export interface AiTurnDebugTrace {
  turnId: string;
  timestampIso: string;
  questionPreview: string;
  questionType: AiQuestionType;
  resolvedType: AiResolvedQuestionType;
  subTopic: string;
  routerConfidence: number;
  routerRuleMatched: string;
  packsUsed: string[];
  packsDropped: string[];
  systemTokensApprox: number;
  briefTokensApprox: number;
  candidatesAttempted: number;
  source:
    | 'deterministic'
    | 'llm_primary'
    | 'llm_retry'
    | 'engine_fallback'
    | 'aborted';
  usedJsonGrammar: boolean;
  validationFailures: string[];
  similarityScoreVsRecent: number;
  generationMs: number;
  retryMs: number;
  modelLoadMs?: number;
  promptPerSec?: number;
  predictedPerSec?: number;
  candidate2SkippedReason?: string;
  totalTurnMs: number;
}

const MAX_LOG_ENTRIES = 50;
const devRingBuffer: AiTurnDebugTrace[] = [];

function isDevRuntime(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

export function recordAiPipelineDebugTrace(entry: AiTurnDebugTrace): void {
  if (!isDevRuntime()) return;
  devRingBuffer.push(entry);
  if (devRingBuffer.length > MAX_LOG_ENTRIES) {
    devRingBuffer.splice(0, devRingBuffer.length - MAX_LOG_ENTRIES);
  }
  console.log('[AI_PIPELINE_DEBUG]', JSON.stringify(entry));
}

export function getAiPipelineDebugTraces(): ReadonlyArray<AiTurnDebugTrace> {
  if (!isDevRuntime()) return [];
  return [...devRingBuffer];
}

export function clearAiPipelineDebugTraces(): void {
  devRingBuffer.length = 0;
}
