import { KundliProfile } from '../../types/astro';
import {
  PersistedChatMessage,
  PredictionInputPayload,
} from '../../types/prediction';
import { splitSentencesSafe } from './outputSanitizer';
import { isSafetyAssistantContent } from './safetyResponder';

export const CHART_DIGEST_TARGET_MAX_TOKENS = 120;
export const MEMORY_WINDOW_MAX_TOKENS = 230;
export const MAX_MEMORY_TURNS = 5;
export const MIN_MEMORY_TURNS = 4;

const MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const PLANET_SHORT: Readonly<Record<string, string>> = {
  Sun: 'Sun',
  Moon: 'Moon',
  Mars: 'Mars',
  Mercury: 'Mer',
  Jupiter: 'Jup',
  Venus: 'Ven',
  Saturn: 'Sat',
  Rahu: 'Rah',
  Ketu: 'Ket',
};

const SIGN_SHORT: Readonly<Record<string, string>> = {
  Aries: 'Ari',
  Taurus: 'Tau',
  Gemini: 'Gem',
  Cancer: 'Can',
  Leo: 'Leo',
  Virgo: 'Vir',
  Libra: 'Lib',
  Scorpio: 'Sco',
  Sagittarius: 'Sag',
  Capricorn: 'Cap',
  Aquarius: 'Aqu',
  Pisces: 'Pis',
};

export interface ChatTurnPair {
  turnNumber: number;
  userText: string;
  assistantText: string;
  categories: string[];
}

export interface ConversationMemoryBundle {
  turnsIncluded: ChatTurnPair[];
  earlierSummaryLine: string;
  priorQuestionAnchor: string | null;
  chatMlHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  estimatedTokens: number;
}

/**
 * Formats dates unambiguously (e.g., "August 2, 1999 (02 Aug 1999)") so small
 * models never transpose DD/MM and MM/DD forms.
 */
export function formatUnambiguousDate(rawDobOrIso: string): string {
  const s = rawDobOrIso.trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const yr = Number(iso[1]);
    const mo0 = Number(iso[2]) - 1;
    const day = Number(iso[3]);
    if (mo0 >= 0 && mo0 < 12 && day >= 1 && day <= 31) {
      const dd = String(day).padStart(2, '0');
      return `${MONTHS_FULL[mo0]} ${day}, ${yr} (${dd} ${MONTHS_SHORT[mo0]} ${yr})`;
    }
  }
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const monKey = dMonY[2].slice(0, 3).toLowerCase();
    const mo0 = MONTHS_SHORT.findIndex(m => m.toLowerCase() === monKey);
    const yr = Number(dMonY[3]);
    if (mo0 >= 0 && day >= 1 && day <= 31) {
      const dd = String(day).padStart(2, '0');
      return `${MONTHS_FULL[mo0]} ${day}, ${yr} (${dd} ${MONTHS_SHORT[mo0]} ${yr})`;
    }
  }
  return s;
}

export function estimateTokensApprox(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 3.8));
}

function formatShortSign(sign: string | null | undefined): string {
  if (!sign) return '?';
  return SIGN_SHORT[sign] ?? sign.slice(0, 3);
}

/**
 * Chart-Only Always-On Digest (~95-115 tokens):
 * - Name, unambiguous DOB, birth time, birthplace, Lagna, Moon sign/nakshatra, and 9 D1 planets.
 * - ZERO active Dasha or transit predictions (so non-timing answers never leak Dasha).
 * - When TOB is unknown (OQ-1), omits rising sign and house numbers cleanly.
 */
export function buildChartOnlyDigest(
  profile: KundliProfile | null | undefined,
  payload: PredictionInputPayload,
): string {
  const name = profile?.name?.trim() || 'Native';
  const dobFormatted = formatUnambiguousDate(
    profile?.dateOfBirth || payload.birthData.dateNormalizedIso || 'Unknown DOB',
  );
  const tobUnknown =
    !payload.houses.natalHouseFrameReliable ||
    profile?.birthTimeConfidence === 'unknown';
  const timeText = tobUnknown
    ? 'Birth time unknown'
    : profile?.timeOfBirth || payload.birthData.timeNormalizedIso || 'Unknown time';
  const placeText =
    profile?.birthplace ||
    profile?.region ||
    'Unknown birthplace';

  const moon = payload.planetaryPositions.find(p => p.name === 'Moon');
  const moonLine = moon?.signName
    ? `${moon.signName}${
        moon.nakshatraName
          ? ` (${moon.nakshatraName}${moon.pada ? ` P${moon.pada}` : ''})`
          : ''
      }`
    : 'Unknown';

  const lagnaText =
    tobUnknown || !payload.houses.ascendant
      ? 'Unknown (TOB needed)'
      : payload.houses.ascendant.signName;

  const planetTokens: string[] = [];
  for (const p of payload.planetaryPositions) {
    const abbr = PLANET_SHORT[p.name] ?? p.name.slice(0, 3);
    const sShort = formatShortSign(p.signName);
    const flags: string[] = [];
    if (p.dignity === 'Exalted') flags.push('ex');
    else if (p.dignity === 'Own Sign' || p.dignity === 'Moolatrikona') flags.push('own');
    else if (p.dignity === 'Debilitated') flags.push('deb');
    if (p.isRetrograde) flags.push('R');
    if (p.isCombust) flags.push('C');
    const flagStr = flags.length > 0 ? `,${flags.join(',')}` : '';
    const housePrefix =
      !tobUnknown && p.wholeSignHouse ? ` H${p.wholeSignHouse}` : '';
    planetTokens.push(`${abbr}${housePrefix}(${sShort}${flagStr})`);
  }

  return [
    'CHART DIGEST (no timing):',
    `${name} | Born: ${dobFormatted}, ${timeText}, ${placeText} | Lagna: ${lagnaText} | Moon: ${moonLine}`,
    `D1: ${planetTokens.join(' ')}`,
  ].join('\n');
}

function truncateClean(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

function compressAssistantTurn(text: string): string {
  const sentences = splitSentencesSafe(text.replace(/\s+/g, ' ').trim());
  if (sentences.length === 0) return truncateClean(text, 130);
  const first = sentences[0];
  if (first.length >= 120 || sentences.length === 1) {
    return truncateClean(first, 140);
  }
  const combined = `${first} ${sentences[1]}`;
  return truncateClean(combined, 145);
}

const REFERENTIAL_OR_META_RE =
  /\b(last\s+question|previous\s+question|what\s+did\s+i\s+ask|before\s+this|pick\s+(?:from|form)|choose\s+from|from\s+(?:these|those|above)|what\s+about|how\s+about|and\s+(?:for|what|in)|that\s+idea|earlier|summarize|continue|go\s+back|you\s+said)\b/i;

/**
 * Reconstructs up to 4-5 compressed conversation turns + an older-thread summary
 * + optional Prior Question anchor directly from persisted ai_messages in SQLite
 * (zero new tables or columns). Excludes past SAFETY crisis messages from chart recap.
 */
export function buildConversationMemory(
  previousMessages:
    | ReadonlyArray<
        Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> &
          Partial<Pick<PersistedChatMessage, 'messageType' | 'evidenceMeta'>>
      >
    | undefined,
  currentQuestion: string,
): ConversationMemoryBundle {
  const pairs: ChatTurnPair[] = [];
  const msgs = previousMessages ?? [];

  let pendingUser: string | null = null;
  for (const m of msgs) {
    if (m.messageType === 'error') continue;
    if (m.role === 'user') {
      pendingUser = m.content.trim();
    } else if (m.role === 'assistant' && pendingUser !== null) {
      const isSafety =
        Boolean(m.evidenceMeta?.isSafetyTurn) ||
        isSafetyAssistantContent(m.content);
      if (!isSafety && m.content.trim().length > 0) {
        pairs.push({
          turnNumber: pairs.length + 1,
          userText: pendingUser,
          assistantText: m.content.trim(),
          categories: m.queryCategories ? [...m.queryCategories] : [],
        });
      }
      pendingUser = null;
    }
  }

  let windowCount = Math.min(MAX_MEMORY_TURNS, pairs.length);
  const olderPairs = pairs.slice(0, Math.max(0, pairs.length - windowCount));

  const formatTurns = (slice: ChatTurnPair[]) =>
    slice.map(p => ({
      ...p,
      userCompressed: truncateClean(p.userText, 110),
      assistantCompressed: compressAssistantTurn(p.assistantText),
    }));

  let recent = formatTurns(pairs.slice(-windowCount));

  const buildSummary = (old: ChatTurnPair[]): string => {
    if (old.length === 0) return '';
    const topics = Array.from(
      new Set(
        old
          .flatMap(p => p.categories)
          .filter(Boolean)
          .map(c => c.replace(/_/g, ' ')),
      ),
    );
    const topicText =
      topics.length > 0
        ? topics.slice(0, 4).join(', ')
        : old
            .slice(-2)
            .map(p => truncateClean(p.userText, 36))
            .join('; ');
    return `Earlier summary (${old.length} prior turn${old.length > 1 ? 's' : ''}): discussed ${topicText}.`;
  };

  let earlierSummaryLine = buildSummary(olderPairs);

  const countMemTokens = (
    sumLine: string,
    turns: ReturnType<typeof formatTurns>,
  ): number =>
    estimateTokensApprox(
      [
        sumLine,
        ...turns.map(t => `${t.userCompressed}\n${t.assistantCompressed}`),
      ].join('\n'),
    );

  // Drop 5th oldest turn down to 4 if compressed memory exceeds 230 tokens
  if (
    windowCount > MIN_MEMORY_TURNS &&
    countMemTokens(earlierSummaryLine, recent) > MEMORY_WINDOW_MAX_TOKENS
  ) {
    windowCount = MIN_MEMORY_TURNS;
    recent = formatTurns(pairs.slice(-windowCount));
    earlierSummaryLine = buildSummary(
      pairs.slice(0, Math.max(0, pairs.length - windowCount)),
    );
  }

  const chatMlHistory: Array<{ role: 'user' | 'assistant'; content: string }> =
    [];
  for (const t of recent) {
    chatMlHistory.push({ role: 'user', content: t.userCompressed });
    chatMlHistory.push({ role: 'assistant', content: t.assistantCompressed });
  }

  const latestPair = pairs.length > 0 ? pairs[pairs.length - 1] : null;
  const wordCount = currentQuestion.trim().split(/\s+/).filter(Boolean).length;
  const isReferential =
    latestPair !== null &&
    (REFERENTIAL_OR_META_RE.test(currentQuestion) || wordCount <= 7);

  const priorQuestionAnchor =
    isReferential && latestPair
      ? `Prior question (#${latestPair.turnNumber}): "${truncateClean(latestPair.userText, 120)}"`
      : null;

  return {
    turnsIncluded: recent,
    earlierSummaryLine,
    priorQuestionAnchor,
    chatMlHistory,
    estimatedTokens:
      countMemTokens(earlierSummaryLine, recent) +
      (priorQuestionAnchor ? estimateTokensApprox(priorQuestionAnchor) : 0),
  };
}
