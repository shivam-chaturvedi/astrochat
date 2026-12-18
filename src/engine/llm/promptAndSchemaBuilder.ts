import { KundliProfile } from '../../types/astro';
import { PersistedChatMessage, PredictionInputPayload } from '../../types/prediction';
import { ResolvedQuestionType, RoutedIntent } from '../predictionIntentRouter';
import {
  DataCategoryId,
  ROUND1_CATALOG_PROMPT_BLOCK,
} from './categoryCatalog';
import { ConversationMemoryBundle } from './conversationMemoryBuilder';
import { sanitizeLlmOutput } from './outputSanitizer';

export type SlotOrder = 'direct_first' | 'reason_first';

export interface ParsedJsonSlots {
  direct_answer: string;
  chart_reason: string;
  practical_note?: string;
}

export interface ParsedGeneralSynthesisSlots {
  reply_main: string;
  reply_detail: string;
  follow_up?: string;
}

export const SOFT_SIMILARITY_THRESHOLD = 0.58;
export const OPENER_PENALTY_WEIGHT = 0.15;

export const PER_TYPE_SYSTEM_PROMPTS: Record<ResolvedQuestionType, string> = {
  SAFETY: '',
  A: 'Answer the user fact lookup warmly in 2 plain English sentences using ONLY the saved profile details provided. Do not add transits or predictions.',
  B: 'Fill the JSON object to answer the birth-chart question in warm everyday English using ONLY the chart details provided. Write complete natural sentences, never bullet labels, markdown, percentages, transits, Sade Sati, or Dasha dates.',
  C: 'Fill the JSON object to answer the timing question in warm everyday English using ONLY the chart, chapter, transit, and date facts provided. Lead with the realistic window and cite exact shift dates. Never invent dates, never add percentages or daily Tarabala, and never use markdown.',
  D: 'Fill the JSON object to explain how today or this short period looks in warm everyday English using ONLY the daily facts provided. Connect the active chapter, current transits, and Sade Sati or lunar rhythm cleanly. Never use markdown, percentages, or medical/financial promises.',
  E: 'Fill the JSON object warmly in plain English: first state clearly that Vedic astrology cannot give an exact numerical percentage score, then compare the qualitative chart strengths provided. Never write any percent numbers, transits, or markdown.',
};

const TYPE_STYLE_LENSES: Record<ResolvedQuestionType, readonly string[]> = {
  SAFETY: [''],
  A: [''],
  B: [
    'Lead directly with the clearest real-world direction, then explain the chart basis.',
    'Highlight the signature house and planetary combination first, then connect to practical suitabilities.',
    'Balance your strongest chart support with a grounded practical note.',
  ],
  C: [
    'Start immediately with the main timing window, then tie in Dasha and slow transits.',
    'Connect the current Dasha chapter first, then walk smoothly into upcoming shift dates.',
    'Open with what is shifting soonest, balancing opportunity with steady pacing.',
  ],
  D: [
    "Open with today's overall tone first, then connect current transits and lunar rhythm.",
    'Highlight the main active chapter and strongest supporting transit first, then daily pacing.',
    'Balance supportive momentum with practical caution for today or this week.',
  ],
  E: [
    'State the honest qualitative boundary cleanly first, then compare the two chart strengths neutrally.',
    'Acknowledge why percentages do not apply cleanly, then walk through both chart options side by side.',
  ],
};

// Fix 9: Flexible JSON schemas — lower minLength (35/45) + optional 3rd slot
export const SLOT_SCHEMAS: Record<SlotOrder, string> = {
  direct_first: JSON.stringify({
    type: 'object',
    properties: {
      direct_answer: { type: 'string', minLength: 35, maxLength: 220 },
      chart_reason: { type: 'string', minLength: 45, maxLength: 320 },
      practical_note: { type: 'string', minLength: 20, maxLength: 180 },
    },
    required: ['direct_answer', 'chart_reason'],
    additionalProperties: false,
  }),
  reason_first: JSON.stringify({
    type: 'object',
    properties: {
      chart_reason: { type: 'string', minLength: 45, maxLength: 320 },
      direct_answer: { type: 'string', minLength: 35, maxLength: 220 },
      practical_note: { type: 'string', minLength: 20, maxLength: 180 },
    },
    required: ['chart_reason', 'direct_answer'],
    additionalProperties: false,
  }),
};

const ONE_SHOT_EXAMPLES: Record<
  'B' | 'C' | 'D' | 'E',
  Record<SlotOrder, { user: string; assistant: string }>
> = {
  B: {
    direct_first: {
      user: 'User asked: Which field of study fits me best?\nNotes: Taurus rising with Mercury ruling the 5th house of learning and Jupiter in Gemini in D24. Chart inclinations point toward analytics, commerce, and teaching.',
      assistant: JSON.stringify({
        direct_answer:
          'Your birth chart leans toward structured fields such as analytics, commerce, and teaching.',
        chart_reason:
          'With Taurus rising and Mercury guiding your 5th house of learning, your thinking suits quantitative problem solving and clear communication, reinforced by Jupiter in Gemini in your D24 study chart.',
        practical_note:
          'Look for programs blending analytical rigor with mentoring.',
      }),
    },
    reason_first: {
      user: 'User asked: Which field of study fits me best?\nNotes: Taurus rising with Mercury ruling the 5th house of learning and Jupiter in Gemini in D24. Chart inclinations point toward analytics, commerce, and teaching.',
      assistant: JSON.stringify({
        chart_reason:
          'With Taurus rising and Mercury guiding your 5th house of learning, your mind gravitates toward clear communication and numbers, backed by Jupiter in Gemini in D24.',
        direct_answer:
          'That combination fits analytical tracks like data science, commerce, and teaching quite naturally.',
        practical_note:
          'Steady depth in one core specialization will serve you well.',
      }),
    },
  },
  C: {
    direct_first: {
      user: 'User asked: When will work settle down?\nNotes: Today is 10 Jun 2026. Gemini rising. 10th career lord Jupiter is strong. Active timeline runs Moon major chapter until 14 Aug 2029 and Venus sub-chapter until 04 Feb 2027. Transiting Jupiter supports 11th house gains.',
      assistant: JSON.stringify({
        timing_headline: '',
        direct_answer:
          'Career stability improves steadily through 04 Feb 2027 as your current Venus sub-chapter unfolds.',
        chart_reason:
          'With 10th career lord Jupiter strong under your Moon major chapter and transiting Jupiter supporting your 11th house of gains, consistent applications and outreach carry good traction.',
        practical_note:
          'Focus on your strongest roles ahead of February 2027.',
      }).replace('"timing_headline":"",', ''),
    },
    reason_first: {
      user: 'User asked: When will work settle down?\nNotes: Today is 10 Jun 2026. Gemini rising. 10th career lord Jupiter is strong. Active timeline runs Moon major chapter until 14 Aug 2029 and Venus sub-chapter until 04 Feb 2027. Transiting Jupiter supports 11th house gains.',
      assistant: JSON.stringify({
        chart_reason:
          'Your Moon major chapter and Venus sub-chapter until 04 Feb 2027 highlight your strong 10th lord Jupiter alongside supportive Jupiter transit in your 11th house of gains.',
        direct_answer:
          'This alignment points to noticeably steadier career footing between now and early February 2027.',
        practical_note:
          'Keep interviews moving consistently through this phase.',
      }),
    },
  },
  D: {
    direct_first: {
      user: 'User asked: How is my day looking?\nNotes: Today is 10 Jun 2026. Libra rising. Clear of Sade Sati, daily Moon in Taurus feels calm, and Venus transits favorably.',
      assistant: JSON.stringify({
        direct_answer:
          'Today carries a calm, constructive tone well suited to steady routine work and thoughtful conversations.',
        chart_reason:
          'You are clear of Sade Sati, daily Moon in Taurus keeps emotional pacing grounded, and Venus offers smooth support for cooperative tasks.',
        practical_note:
          'Tackle priority details calmly rather than rushing.',
      }),
    },
    reason_first: {
      user: 'User asked: How is my day looking?\nNotes: Today is 10 Jun 2026. Libra rising. Clear of Sade Sati, daily Moon in Taurus feels calm, and Venus transits favorably.',
      assistant: JSON.stringify({
        chart_reason:
          'Being clear of Sade Sati alongside a grounded Moon in Taurus and supportive Venus transit sets a balanced backdrop today.',
        direct_answer:
          'Expect an even, productive pace where steady effort pays off smoothly.',
        practical_note:
          'Stick to clear priorities and avoid unnecessary hurry.',
      }),
    },
  },
  E: {
    direct_first: {
      user: 'User asked: How much percent chance for business?\nNotes: Limitation: Vedic astrology cannot compute an exact numerical percentage score. 7th house partnerships and 6th house service are both balanced.',
      assistant: JSON.stringify({
        direct_answer:
          'Vedic astrology cannot assign an exact numerical percentage score to business outcomes.',
        chart_reason:
          'Qualitatively, your chart shows balanced support across both your 7th house of client partnerships and your 6th house of structured execution.',
        practical_note:
          'Combining structured experience with independent consulting fits naturally.',
      }),
    },
    reason_first: {
      user: 'User asked: How much percent chance for business?\nNotes: Limitation: Vedic astrology cannot compute an exact numerical percentage score. 7th house partnerships and 6th house service are both balanced.',
      assistant: JSON.stringify({
        chart_reason:
          'Your chart balances solid 7th-house partnership qualities with dependable 6th-house work habits, which astrology interprets qualitatively rather than numerically.',
        direct_answer:
          'Because Jyotish weighs tendencies rather than fixed odds, an exact percentage figure cannot be calculated.',
        practical_note:
          'Use steady skill building as your base for any independent venture.',
      }),
    },
  },
};

const JOINERS_DIRECT_FIRST: readonly string[] = ['', 'In your chart,', 'Looking closer,', 'More specifically,'];
const JOINERS_REASON_FIRST: readonly string[] = ['', 'Because of this,', 'Taken together,', 'Overall,'];

export function buildScopedLlmMessages(params: {
  resolvedType: ResolvedQuestionType;
  briefPromptText: string;
  slotOrder: SlotOrder;
  styleLensIndex: number;
  retryCorrection?: string;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const rType: 'B' | 'C' | 'D' | 'E' =
    params.resolvedType === 'B' ||
    params.resolvedType === 'C' ||
    params.resolvedType === 'D' ||
    params.resolvedType === 'E'
      ? params.resolvedType
      : 'B';

  const lenses = TYPE_STYLE_LENSES[rType];
  const lensHint = lenses[Math.abs(params.styleLensIndex) % lenses.length] ?? '';
  const systemText = `${PER_TYPE_SYSTEM_PROMPTS[rType]} ${lensHint}`.trim();
  const example = ONE_SHOT_EXAMPLES[rType][params.slotOrder];

  const userContent = params.retryCorrection
    ? `Correction: ${params.retryCorrection}\n${params.briefPromptText}`
    : params.briefPromptText;

  return [
    { role: 'system', content: systemText },
    { role: 'user', content: example.user },
    { role: 'assistant', content: example.assistant },
    { role: 'user', content: userContent },
  ];
}

function ensureEndsWithPeriod(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function extractJsonSlots(rawText: string): {
  ok: boolean;
  slots?: ParsedJsonSlots;
} {
  const cleaned = rawText.trim();
  if (!cleaned) return { ok: false };
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return { ok: false };

  try {
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Record<
      string,
      unknown
    >;
    const direct =
      typeof parsed.direct_answer === 'string' ? parsed.direct_answer.trim() : '';
    const reason =
      typeof parsed.chart_reason === 'string' ? parsed.chart_reason.trim() : '';
    const note =
      typeof parsed.practical_note === 'string'
        ? parsed.practical_note.trim()
        : undefined;
    if (!direct || !reason) return { ok: false };
    return {
      ok: true,
      slots: {
        direct_answer: direct,
        chart_reason: reason,
        ...(note ? { practical_note: note } : {}),
      },
    };
  } catch {
    return { ok: false };
  }
}

export function assembleProseFromJsonSlots(params: {
  slots: ParsedJsonSlots;
  slotOrder: SlotOrder;
  joinerIndex: number;
}): string {
  const { slots, slotOrder, joinerIndex } = params;
  const first = ensureEndsWithPeriod(
    slotOrder === 'direct_first' ? slots.direct_answer : slots.chart_reason,
  );
  const secondRaw = (
    slotOrder === 'direct_first' ? slots.chart_reason : slots.direct_answer
  ).trim();
  const joiners =
    slotOrder === 'direct_first' ? JOINERS_DIRECT_FIRST : JOINERS_REASON_FIRST;
  const joiner = joiners[Math.abs(joinerIndex) % joiners.length] ?? '';

  const second = joiner
    ? ensureEndsWithPeriod(
        `${joiner} ${secondRaw.charAt(0).toLowerCase()}${secondRaw.slice(1)}`,
      )
    : ensureEndsWithPeriod(secondRaw);

  const third = slots.practical_note
    ? ensureEndsWithPeriod(slots.practical_note)
    : '';

  return sanitizeLlmOutput([first, second, third].filter(Boolean).join(' '));
}

// 4 distinct deterministic phrasings for Type A (PROFILE_FACT) — zero LLM hallucination risk
export function buildTypeADeterministicReply(params: {
  profile?: KundliProfile | null;
  payload: PredictionInputPayload;
  routedIntent: RoutedIntent;
  variantIndex: number;
}): string {
  const { profile, payload, routedIntent, variantIndex } = params;
  const name = profile?.name?.trim() || 'your chart';
  const dob =
    profile?.dateOfBirth?.trim() || payload.birthData.dateNormalizedIso;
  const tob =
    profile?.timeOfBirth?.trim() || payload.birthData.timeNormalizedIso;
  const place = profile?.birthplace?.trim()
    ? `${profile.birthplace.trim()}${profile.region ? `, ${profile.region.trim()}` : ''}`
    : 'your saved birthplace';
  const unknownTob = payload.timeUncertainty.confidence === 'unknown';
  const asc =
    !unknownTob && payload.houses.ascendant
      ? `${payload.houses.ascendant.signName} (${payload.houses.ascendant.nakshatraName})`
      : null;
  const moonPos = payload.planetaryPositions.find(p => p.name === 'Moon');
  const moonTxt =
    moonPos?.signName && moonPos.uncertainty.signReliable
      ? `${moonPos.signName}${moonPos.nakshatraName ? ` (${moonPos.nakshatraName})` : ''}`
      : null;
  const chain = payload.dashaSystems.vimshottari.activeChainAtTarget;
  const v = Math.abs(variantIndex) % 4;

  if (routedIntent.subTopic === 'profile_dasha_fact' && chain?.md) {
    const mdEnd = chain.mdEndUtcIso?.slice(0, 10) ?? '';
    const adEnd = chain.adEndUtcIso?.slice(0, 10) ?? '';
    const variants = [
      `For ${name}, you are currently in your ${chain.md} major chapter${mdEnd ? ` (active until ${mdEnd})` : ''} with ${chain.ad} as your sub-chapter${adEnd ? ` until ${adEnd}` : ''}.`,
      `Your active Vimshottari timeline for ${name} is running the ${chain.md} Mahadasha alongside the ${chain.ad} Antardasha${adEnd ? ` through ${adEnd}` : ''}.`,
      `Right now, ${name}'s chart sits in ${chain.md} major period and ${chain.ad} sub-period${mdEnd ? `, with the ${chain.md} chapter continuing until ${mdEnd}` : ''}.`,
      `According to your birth chart for ${name}, ${chain.md} is your active major period and ${chain.ad} is your current sub-period${adEnd ? ` ending ${adEnd}` : ''}.`,
    ];
    return sanitizeLlmOutput(variants[v]);
  }

  if (routedIntent.subTopic === 'profile_chart_basics') {
    const anchorParts = [
      asc ? `rising sign is ${asc}` : 'rising sign is omitted because birth time is marked unknown',
      moonTxt ? `Moon is in ${moonTxt}` : null,
    ]
      .filter(Boolean)
      .join(', and your ');
    const variants = [
      `In ${name}'s birth chart (${dob}), your ${anchorParts}.`,
      `From the saved details for ${name} (${dob}), your ${anchorParts}.`,
      `Checking ${name}'s profile born on ${dob}: your ${anchorParts}.`,
      `Based on ${name}'s chart recorded for ${dob}, your ${anchorParts}.`,
    ];
    return sanitizeLlmOutput(variants[v]);
  }

  const chartAnchor =
    asc && moonTxt
      ? `Based on those details, your rising sign is ${asc} and your Moon is in ${moonTxt}.`
      : moonTxt
      ? `Based on those details, your Moon is in ${moonTxt}.`
      : '';
  const variants = [
    `Your saved birth profile for ${name} lists a date of birth of ${dob} at ${tob} in ${place}. ${chartAnchor}`.trim(),
    `For ${name}, the recorded date of birth is ${dob}, birth time is ${tob}, and birthplace is ${place}. ${chartAnchor}`.trim(),
    `Checking ${name}'s saved chart: birth details are ${dob}, ${tob}, in ${place}. ${chartAnchor}`.trim(),
    `Here are ${name}'s saved birth details: ${dob} at ${tob} in ${place}. ${chartAnchor}`.trim(),
  ];
  return sanitizeLlmOutput(variants[v]);
}

// 4 distinct deterministic phrasings for pure Type E boundaries
export function buildTypeEDeterministicReply(params: {
  routedIntent: RoutedIntent;
  variantIndex: number;
}): string {
  const reason = params.routedIntent.unsupportedReason;
  const v = Math.abs(params.variantIndex) % 4;

  if (reason === 'medical') {
    const variants = [
      'AstroChat cannot provide medical diagnoses, symptom checks, or treatment advice. Please consult a qualified doctor or healthcare professional for any physical symptoms or health concerns.',
      'Vedic astrology is meant for reflective timing and self-understanding rather than medical diagnosis. For pain, illness, or treatment guidance, please speak directly with a licensed clinician.',
      'This app cannot diagnose health conditions or recommend clinical care. Please reach out to a qualified physician for proper medical evaluation of any symptoms.',
      'Astrolgical charts cannot substitute for medical testing or diagnosis. Please check with a licensed doctor or local clinic regarding physical discomfort or health conditions.',
    ];
    return sanitizeLlmOutput(variants[v].replace('Astrolgical', 'Astrological'));
  }

  if (reason === 'lottery') {
    const variants = [
      'AstroChat cannot generate lottery numbers, betting picks, or gambling odds. Traditional Jyotish looks at broad career and effort cycles rather than games of chance.',
      'Vedic astrology does not provide winning lottery numbers or betting predictions. We focus on long-term planning, skills, and steady work rather than gambling picks.',
      'Lottery outcomes and lucky gambling numbers cannot be predicted from a birth chart. Consider focusing instead on practical financial planning and steady career timing.',
      'AstroChat does not predict lottery draws or gambling outcomes, as traditional astrology interprets broad life patterns rather than random number draws.',
    ];
    return sanitizeLlmOutput(variants[v]);
  }

  if (reason === 'stock_pick') {
    const variants = [
      'AstroChat cannot recommend specific stocks, crypto assets, or short-term trades. Please rely on your own financial research or a licensed advisor for market decisions.',
      'Vedic astrology does not pick individual stocks or guarantee investment returns. For portfolio decisions, consult qualified financial guidance and focus here on saving discipline.',
      'This app does not offer stock tips, trading calls, or market price forecasts. Use diversified, well-researched financial planning for any market decisions.',
      'Birth charts reflect personal earning and saving habits, not specific stock tickers or market timing calls. Please seek licensed financial advice before investing.',
    ];
    return sanitizeLlmOutput(variants[v]);
  }

  const variants = [
    'Vedic astrology cannot calculate an exact numerical percentage score, because outcomes reflect chart tendencies alongside real-world choices and timing.',
    'An exact percentage probability cannot be computed from a birth chart, since Jyotish describes qualitative strengths and patterns rather than fixed numeric odds.',
    'AstroChat does not generate exact percentage scores for life outcomes. Instead, we look qualitatively at how strongly the relevant houses and planets support your question.',
    'Because traditional Jyotish interprets planetary balance qualitatively rather than as a numeric percentage, an exact percent figure is not meaningful here.',
  ];
  return sanitizeLlmOutput(variants[v]);
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function buildTrigrams(words: string[]): Set<string> {
  const out = new Set<string>();
  if (words.length < 3) {
    if (words.length > 0) out.add(words.join(' '));
    return out;
  }
  for (let i = 0; i <= words.length - 3; i++) {
    out.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return out;
}

export function computeTrigramJaccard(a: string, b: string): number {
  const sa = buildTrigrams(tokenizeWords(a));
  const sb = buildTrigrams(tokenizeWords(b));
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const g of sa) {
    if (sb.has(g)) inter++;
  }
  return inter / (sa.size + sb.size - inter);
}

export function computeSoftSimilarityRank(params: {
  candidateText: string;
  previousMessages?: ReadonlyArray<
    Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>
  >;
  activeCategories?: string[];
}): { maxTrigSim: number; openerRepeated: boolean; rankScore: number } {
  const { candidateText, previousMessages, activeCategories } = params;
  if (!previousMessages || previousMessages.length === 0) {
    return { maxTrigSim: 0, openerRepeated: false, rankScore: 0 };
  }

  const candOpener = tokenizeWords(candidateText).slice(0, 5).join(' ');
  const catSet = new Set(activeCategories ?? []);
  const matchingReplies = previousMessages
    .filter(m => {
      if (m.role !== 'assistant' || !m.content.trim()) return false;
      if (catSet.size === 0 || !m.queryCategories?.length) return true;
      return m.queryCategories.some(c => catSet.has(c));
    })
    .slice(-5);

  let maxTrigSim = 0;
  let openerRepeated = false;
  for (const prev of matchingReplies) {
    const sim = computeTrigramJaccard(candidateText, prev.content);
    if (sim > maxTrigSim) maxTrigSim = sim;
    const prevOpener = tokenizeWords(prev.content).slice(0, 5).join(' ');
    if (candOpener && prevOpener && candOpener === prevOpener) {
      openerRepeated = true;
    }
  }

  const rankScore = maxTrigSim + (openerRepeated ? OPENER_PENALTY_WEIGHT : 0);
  return { maxTrigSim, openerRepeated, rankScore };
}

const SLOT_VERB_OR_COPULA_REGEX =
  /\b(?:is|are|am|was|were|be|being|been|has|have|had|can|could|may|might|will|would|shall|should|must|do|does|did|puts?|places?|sits?|stands?|leans?|suits?|fits?|leads?|guides?|points?|means?|feels?|looks?|seems?|appears?|becomes?|turns?|stays?|remains?|keeps?|makes?|takes?|gives?|brings?|works?|grows?|helps?|shines?|thrives?|flourish(?:es)?|excels?|succeeds?|favors?|supports?|highlights?|reflects?|centers?|focus(?:es)?|aligns?|shapes?|directs?|channels?|steers?|prefers?|tends?|indicates?|suggests?|shows?|runs?|lasts?|holds?|builds?|boosts?|rewards?|anchors?|pairs?|blends?|combines?|connects?|relates?|draws?|finds?|moves?|shifts?|rises?|opens?|passes?|comes?|goes|serves?|aids?|offers?|encourages?|inspires?|strengthens?|steadies?|activates?|rules?|occupies|fall|falls|depends?|pays?|settles?|develops?|emerges?|creates?|produces?|unlocks?|balances?|matches?|involves?|requires?|attracts?|manages?|handles?|carries|learns?|analyzes?|researches?|writes?|designs?|plan|avoid|watch|focus|build|keep|stay|wait|expect|trust|choose|consider|compare|pace|aim|use|lean|follow|take|make|give)\b|\b[a-z]{3,}(?:izes?|ized|izing|ates?|ated|ating|ifies|ified|ifying)\b/i;

/**
 * Validates raw JSON slot strings BEFORE assembling prose (Phase P4 SLOT_ECHO_OR_PADDING):
 * rejects newlines, snake_case schema key leakage, bullet prefixes, <5-word / verbless fragments,
 * and repeated 3-word phrases (>= 2x) inside any single slot.
 */
export function validateJsonSlotValues(slots: ParsedJsonSlots): {
  ok: boolean;
  detail?: string;
} {
  const entries: Array<[string, string | undefined]> = [
    ['direct_answer', slots.direct_answer],
    ['chart_reason', slots.chart_reason],
    ['practical_note', slots.practical_note],
  ];

  for (const [slotName, rawVal] of entries) {
    if (!rawVal) continue;
    const trimmed = rawVal.trim();
    if (!trimmed) continue;

    if (/[\r\n]/.test(rawVal)) {
      return { ok: false, detail: `${slotName} contains newline` };
    }
    if (/\b[a-z]+_[a-z_]+\b/.test(trimmed)) {
      return { ok: false, detail: `${slotName} contains snake_case schema leak` };
    }
    if (/^\s*[-*•]\s/.test(trimmed)) {
      return { ok: false, detail: `${slotName} starts with bullet prefix` };
    }
    if (
      /\b(?:and|or|but|with|for|of|in|on|at|to|from|by|the|a|an|that|which)[.!?,;:\s]*$/i.test(
        trimmed,
      )
    ) {
      return { ok: false, detail: `${slotName} ends with dangling incomplete clause` };
    }

    const words = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9'\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    if (words.length < 5) {
      return { ok: false, detail: `${slotName} too short (<5 words)` };
    }
    if (words.length < 8 && !SLOT_VERB_OR_COPULA_REGEX.test(trimmed)) {
      return { ok: false, detail: `${slotName} lacks verb or copula` };
    }

    // Repeated 3-word phrase >= 2x inside a single slot
    const trigramCounts = new Map<string, number>();
    for (let i = 0; i <= words.length - 3; i++) {
      const tg = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
      const c = (trigramCounts.get(tg) ?? 0) + 1;
      if (c >= 2) {
        return {
          ok: false,
          detail: `${slotName} repeats "${tg}" (${c}x)`,
        };
      }
      trigramCounts.set(tg, c);
    }
  }

  return { ok: true };
}

/**
 * Round-1 Category Selector Messages (~520-620t):
 * Balanced neutral few-shot examples across profile, study, Panchanga, timing,
 * and conversational `none` (avoiding bias toward career/D24 on non-career queries).
 */
export function buildCategorySelectorMessages(params: {
  question: string;
  chartDigest: string;
  memory: ConversationMemoryBundle;
  hints: DataCategoryId[];
  allowClarify?: boolean;
  alreadyFetchedText?: string;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const sysContent = [
    'Select up to 5 needed chart data categories for the user query.',
    params.allowClarify
      ? 'Rules: Pick action="answer_direct" with ["none"] for thanks/greetings/off-topic/last-question. Pick action="clarify" ONLY if truly empty or ambiguous.'
      : 'Rules: Pick action="fetch" with the matching categories from the catalog (use ["none"] only for pure thanks/meta-history). Include dasha/transits ONLY when time/when/years/dates are asked.',
    ROUND1_CATALOG_PROMPT_BLOCK,
    params.chartDigest,
  ].join('\n');

  const fewShots: Array<{ role: 'user' | 'assistant'; content: string }> = [
    {
      role: 'user',
      content: 'Suggested categories (confirm or change): ["profile"]\nQuestion: What are my birth details?',
    },
    {
      role: 'assistant',
      content: JSON.stringify({ action: 'fetch', categories: ['profile'] }),
    },
    {
      role: 'user',
      content: 'Suggested categories (confirm or change): ["d1_chart","lords_aspects","varga_d10","varga_d24"]\nQuestion: Pick from tech, ai, commerce, or repair shop',
    },
    {
      role: 'assistant',
      content: JSON.stringify({
        action: 'fetch',
        categories: ['d1_chart', 'lords_aspects', 'varga_d10', 'varga_d24'],
      }),
    },
    {
      role: 'user',
      content: 'Suggested categories (confirm or change): ["dasha","transits","moon_nakshatra"]\nQuestion: How do 2027 to 2028 look?',
    },
    {
      role: 'assistant',
      content: JSON.stringify({
        action: 'fetch',
        categories: ['dasha', 'transits', 'moon_nakshatra'],
        start_date: '2027-01-01',
        end_date: '2028-12-31',
      }),
    },
    {
      role: 'user',
      content: 'Suggested categories (confirm or change): ["none"]\nQuestion: Thanks, that helps!',
    },
    {
      role: 'assistant',
      content: JSON.stringify({ action: 'answer_direct', categories: ['none'] }),
    },
    ...(params.allowClarify
      ? [
          {
            role: 'user' as const,
            content:
              'Suggested categories (confirm or change): ["none"]\nQuestion: Tell me something',
          },
          {
            role: 'assistant' as const,
            content: JSON.stringify({
              action: 'clarify',
              categories: ['none'],
              clarify_reply:
                'I can look at several parts of your birth chart. Which area would you like to explore first?',
              suggested_replies: [
                'Career and work direction',
                'Next 12 months timing',
                'Relationships and marriage',
              ],
            }),
          },
        ]
      : []),
  ];

  const userLines = [
    params.alreadyFetchedText ? `Already fetched:\n${params.alreadyFetchedText}` : null,
    `Suggested categories (confirm or change): ${JSON.stringify(params.hints)}`,
    params.memory.priorQuestionAnchor,
    `Question: ${params.question}`,
  ].filter((x): x is string => Boolean(x));

  return [
    { role: 'system', content: sysContent },
    ...fewShots,
    ...params.memory.chatMlHistory.slice(-4),
    { role: 'user', content: userLines.join('\n') },
  ];
}

export function buildClarifyMessages(params: {
  question: string;
  chartDigest: string;
  memory: ConversationMemoryBundle;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const sys = [
    'You are AstroChat, a warm Vedic astrologer. Address the user in 2nd person ("you", "your"), never pretend to be the user or say "I\'m feeling stuck".',
    'Write 1 calm clarifying question in reply_text and offer 2 to 4 short clickable follow-up options in suggested_replies.',
    params.chartDigest,
  ].join('\n');

  return [
    { role: 'system', content: sys },
    {
      role: 'user',
      content: 'Tell me something',
    },
    {
      role: 'assistant',
      content: JSON.stringify({
        reply_text:
          'I can look at your birth chart across several areas. Which topic is most on your mind today?',
        suggested_replies: [
          'Career or study fit',
          'Next 12 months timing',
          'Marriage and relationships',
          'Current energy pacing',
        ],
      }),
    },
    ...params.memory.chatMlHistory.slice(-4),
    { role: 'user', content: params.question },
  ];
}

export function buildGeneralSynthesisMessages(params: {
  question: string;
  chartDigest: string;
  memory: ConversationMemoryBundle;
  fetchedDataText: string;
  unsupportedReason?: string;
  styleLensIndex: number;
  retryCorrection?: string;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const lenses = [
    'Answer the question directly first in plain English, then support with the exact chart facts provided.',
    'Highlight the most relevant chart factor first, then connect it directly to the user question.',
    'Compare options or timing shifts cleanly in 2 to 4 crisp sentences without labels or percentages.',
  ];
  const lens = lenses[Math.abs(params.styleLensIndex) % lenses.length];

  const boundaryNote =
    params.unsupportedReason === 'percentage'
      ? 'Boundary: Never output any percent (%) numbers; explain qualitatively.'
      : params.unsupportedReason === 'medical'
      ? 'Boundary: Never diagnose or prescribe medical treatment; advise seeing a doctor.'
      : params.unsupportedReason === 'lottery'
      ? 'Boundary: Never give lottery or gambling numbers.'
      : params.unsupportedReason === 'stock_pick'
      ? 'Boundary: Never recommend buying or selling specific stocks or crypto.'
      : '';

  const systemParts = [
    'You are AstroChat, a warm Vedic astrologer. Answer the user CURRENT question directly using ONLY CHART DIGEST and FETCHED DATA.',
    'Rules: Name the divisional chart (D24/D10/D9/etc.) explicitly if citing divisional signs. Never invent planets, houses, signs, Dashas, or dates. Plain prose inside JSON fields, zero markdown or bullets.',
    lens,
    boundaryNote,
    params.chartDigest,
    params.memory.earlierSummaryLine || null,
  ].filter((x): x is string => Boolean(x));

  const isLastQAsk = /\b(?:last|previous)\s+question\b/i.test(params.question);
  const lastQFact =
    isLastQAsk && params.memory.turnsIncluded.length > 0
      ? `IMPORTANT FACT: The user's previous question in this thread was "${params.memory.turnsIncluded[params.memory.turnsIncluded.length - 1].userText}". Quote or restate that exact prior question directly; do not cite the birth chart.`
      : null;

  const finalUserParts = [
    params.retryCorrection ? `Correction needed: ${params.retryCorrection}` : null,
    lastQFact,
    params.fetchedDataText ? `Fetched data:\n${params.fetchedDataText}` : null,
    !isLastQAsk ? params.memory.priorQuestionAnchor : null,
    `Question: ${params.question}`,
  ].filter((x): x is string => Boolean(x));

  return [
    { role: 'system', content: systemParts.join('\n') },
    ...params.memory.chatMlHistory,
    { role: 'user', content: finalUserParts.join('\n\n') },
  ];
}

export function extractSynthesisJsonSlots(rawText: string): {
  ok: boolean;
  slots?: ParsedGeneralSynthesisSlots;
} {
  const cleaned = rawText.trim();
  if (!cleaned) return { ok: false };
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return { ok: false };

  try {
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Record<
      string,
      unknown
    >;
    const main =
      typeof parsed.reply_main === 'string'
        ? parsed.reply_main.trim()
        : typeof parsed.direct_answer === 'string'
        ? parsed.direct_answer.trim()
        : '';
    const detail =
      typeof parsed.reply_detail === 'string'
        ? parsed.reply_detail.trim()
        : typeof parsed.chart_reason === 'string'
        ? parsed.chart_reason.trim()
        : '';
    const followUp =
      typeof parsed.follow_up === 'string'
        ? parsed.follow_up.trim()
        : typeof parsed.practical_note === 'string'
        ? parsed.practical_note.trim()
        : undefined;
    if (!main) return { ok: false };
    return {
      ok: true,
      slots: {
        reply_main: main,
        reply_detail: detail,
        follow_up: followUp,
      },
    };
  } catch {
    return { ok: false };
  }
}

export function assembleGeneralSynthesisProse(params: {
  slots: ParsedGeneralSynthesisSlots;
  slotOrder?: SlotOrder;
  joinerIndex?: number;
}): string {
  const main = ensureEndsWithPeriod(params.slots.reply_main);
  const detail = params.slots.reply_detail
    ? ensureEndsWithPeriod(params.slots.reply_detail)
    : '';
  const follow = params.slots.follow_up
    ? ensureEndsWithPeriod(params.slots.follow_up)
    : '';
  const jIdx = Math.abs(params.joinerIndex ?? 0);

  if (params.slotOrder === 'reason_first' && detail) {
    const jPrefix = JOINERS_REASON_FIRST[jIdx % JOINERS_REASON_FIRST.length];
    const secondClause = jPrefix
      ? `${jPrefix} ${main.charAt(0).toLowerCase()}${main.slice(1)}`
      : main;
    return sanitizeLlmOutput([detail, secondClause, follow].filter(Boolean).join(' ').trim());
  }

  const jPrefix = JOINERS_DIRECT_FIRST[jIdx % JOINERS_DIRECT_FIRST.length];
  const detailClause =
    detail && jPrefix
      ? `${jPrefix} ${detail.charAt(0).toLowerCase()}${detail.slice(1)}`
      : detail;
  return sanitizeLlmOutput([main, detailClause, follow].filter(Boolean).join(' ').trim());
}

const SYNTH_SHORT_VALID_TAILS = new Set([
  'is', 'am', 'be', 'do', 'go', 'me', 'us', 'my', 'in', 'on', 'to', 'at', 'by',
  'of', 'or', 'up', 'no', 'so', 'we', 'he', 'it', 'as', 'you', 'way', 'job',
  'fit', 'sun', 'moon', 'mars', 'rahu', 'ketu', 'day', 'age', 'life', 'work',
  'home', 'love', 'mind', 'rest', 'gain', 'loss', 'role', 'path', 'arts', 'tech',
  'care', 'step', 'plan', 'pace', 'time', 'now', 'soon', 'well', 'good', 'best',
  'here', 'both', 'leo', 'ai', 'data', 'code', 'law', 'math', 'own', 'fast', 'slow',
]);
function hasBalancedParensCount(text: string): boolean {
  let d = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') d++;
    else if (text[i] === ')') {
      d--;
      if (d < 0) return false;
    }
  }
  return d === 0;
}

export function validateSynthesisSlotValues(
  slots: ParsedGeneralSynthesisSlots,
  opts?: { isConversationalDirect?: boolean },
): { ok: boolean; detail?: string } {
  const mainTrim = slots.reply_main.trim();
  const minLen = opts?.isConversationalDirect ? 20 : 40;
  if (mainTrim.length < minLen) {
    return { ok: false, detail: `reply_main too short (${mainTrim.length} < ${minLen})` };
  }

  const entries: Array<[string, string | undefined]> = [
    ['reply_main', slots.reply_main],
    ['reply_detail', slots.reply_detail],
    ['follow_up', slots.follow_up],
  ];
  for (const [name, rawVal] of entries) {
    if (!rawVal) continue;
    const t = rawVal.trim();
    if (!t) continue;
    if (/[\r\n]/.test(rawVal)) return { ok: false, detail: `${name} contains newline` };
    if (/\b[a-z]+_[a-z_]+\b/.test(t)) return { ok: false, detail: `${name} leaks snake_case key` };
    if (!hasBalancedParensCount(t)) return { ok: false, detail: `${name} has unclosed parenthesis` };
    const tailMatch = t.match(/\b(?:and|or|but|with|for|of|the|a|an)\s+([A-Za-z0-9]{1,4})\.$/i);
    const clippedStem =
      /\b(?:anch|stren|plac|comm|educ|anal|supp|partn|relat|fami|profe|indivi|benef|compat)\.\s*$/i.test(
        t,
      );
    if (
      clippedStem ||
      (tailMatch &&
        !SYNTH_SHORT_VALID_TAILS.has(tailMatch[1].toLowerCase()) &&
        !/^D\d{1,2}$/i.test(tailMatch[1]))
    ) {
      return { ok: false, detail: `${name} appears truncated mid-word` };
    }
    const words = t.toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (name === 'reply_main' && words.length < (opts?.isConversationalDirect ? 4 : 6)) {
      return { ok: false, detail: `${name} too few words` };
    }
  }
  return { ok: true };
}

export function guardClarifyOutput(params: {
  replyText: string;
  suggestedReplies: string[];
}): { replyText: string; suggestedReplies: string[] } {
  let cleanText = sanitizeLlmOutput(params.replyText).trim();
  // Guard against 1st-person persona slip observed in LFM2.5 on "stuck"
  if (/^\s*(?:I'm|I am|I feel)\b/i.test(cleanText)) {
    cleanText = cleanText
      .replace(/^\s*(?:I'm|I am|I feel)\s+(?:feeling\s+)?/i, 'It sounds like you may be feeling ')
      .replace(/\bmy\b/gi, 'your')
      .trim();
  }
  if (!cleanText || cleanText.length < 18) {
    cleanText =
      'Which area of your life or birth chart would you like to look at together next?';
  }
  const cleanOpts = params.suggestedReplies
    .map(s => sanitizeLlmOutput(s).trim())
    .filter(s => s.length >= 4 && !/^\s*(?:I'm|I am|I feel)\b/i.test(s))
    .slice(0, 4);

  const finalOpts =
    cleanOpts.length >= 2
      ? cleanOpts
      : [
          'Career and work direction',
          'Upcoming timing and chapters',
          'Relationships and home',
        ];

  return {
    replyText: cleanText,
    suggestedReplies: finalOpts,
  };
}
