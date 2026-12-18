import { PredictionCategoryId } from '../types/prediction';
import { SafetySubMode } from './llm/safetyResponder';
import { ALL_PREDICTION_CATEGORIES } from './predictionTemplates';

export type QuestionType = 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type ResolvedQuestionType = 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E';

export type SubTopicId =
  | 'safety_distress'
  | 'safety_death_lifespan'
  | 'profile_dob_tob_place'
  | 'profile_chart_basics'
  | 'profile_dasha_fact'
  | 'education_choice'
  | 'career_suitability'
  | 'career_timing'
  | 'finance_wealth'
  | 'marriage_relationships'
  | 'children_progeny'
  | 'foreign_travel_settlement'
  | 'health_vitality'
  | 'family_property'
  | 'personality_yogas'
  | 'sade_sati'
  | 'daily_panchanga'
  | 'overview_natal'
  | 'overview_period'
  | 'boundary_refusal'
  | 'low_confidence_clarify';

export type ContextPackId =
  | 'profile_fact_pack'
  | 'natal_topic_pack'
  | 'dasha_pack'
  | 'transit_pack'
  | 'daily_phase_pack'
  | 'timing_windows_pack'
  | 'unsupported_boundary_pack'
  | 'previous_answer_context';

export type RouterRuleId =
  | 'R1_SAFETY_DISTRESS'
  | 'R2_PROFILE_FACT'
  | 'R3_FOLLOWUP_RESOLVE'
  | 'R4_UNSUPPORTED_CALC'
  | 'R5_SCOPE_NEGATION'
  | 'R6_TIMED_PREDICTION'
  | 'R7_DAILY_NOW'
  | 'R8_TOPIC_NATAL'
  | 'R8_OVERVIEW'
  | 'R8_CLARIFY';

export interface RoutedTurnHistoryEntry {
  userText?: string;
  questionType?: QuestionType;
  resolvedType: ResolvedQuestionType;
  subTopic: SubTopicId;
  categories: PredictionCategoryId[];
  safetySubMode?: SafetySubMode;
  isComparison?: boolean;
}

export interface RoutedIntent {
  categories: PredictionCategoryId[];
  targetDate: Date;
  isOverview: boolean;
  isFollowUpWhy: boolean;
  timeHorizonLabel: string;
  matchedTopics: PredictionCategoryId[];
  questionType: QuestionType;
  resolvedType: ResolvedQuestionType;
  subTopic: SubTopicId;
  routerRuleMatched: RouterRuleId;
  safetySubMode?: SafetySubMode;
  isFollowUp: boolean;
  isComparison: boolean;
  unsupportedReason?:
    | 'percentage'
    | 'lottery'
    | 'medical'
    | 'stock_pick';
  horizonDays: number;
  packsRequired: ContextPackId[];
  packsDropped: ContextPackId[];
  hideEvidenceDrawer: boolean;
  allowClarifierChips: boolean;
  clarificationNeeded: boolean;
  confidence: number;
  normalizedQuery: string;
}

const ALL_PACKS: readonly ContextPackId[] = [
  'profile_fact_pack',
  'natal_topic_pack',
  'dasha_pack',
  'transit_pack',
  'daily_phase_pack',
  'timing_windows_pack',
  'unsupported_boundary_pack',
  'previous_answer_context',
];

const FUZZY_STEMS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['marriage', ['marrige', 'marige', 'marraige', 'marriag', 'marrge']],
  ['business', ['bussiness', 'buisness', 'busines', 'busness', 'buisnes']],
  ['career', ['carer', 'carrer', 'carear', 'careeer']],
  ['study', ['studdy', 'studyy', 'studi', 'studie']],
  ['finance', ['finace', 'finans', 'finanse', 'fiannce']],
  ['nakshatra', ['nakshtra', 'nakshatr', 'nakshthra']],
  ['foreign', ['foriegn', 'forign', 'forein', 'abroad']],
  ['percent', ['parcent', 'precent', 'precentage', 'parcentage', 'persent']],
  ['myself', ['myslf', 'myslef', 'meself']],
  ['suicide', ['suicid', 'sucide', 'suiside', 'siucide']],
];

function levenshtein1(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  if (a.length === b.length) {
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        diff++;
        if (diff > 1) return 2;
      }
    }
    return diff;
  }
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return 2;
      j++;
    }
  }
  return 1;
}

export function normalizeRouterQuery(raw: string): string {
  const collapsed = raw
    .toLowerCase()
    .replace(/([a-z])\1{2,}/gi, '$1$1')
    .replace(/[^\w\s%'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!collapsed) return '';

  return collapsed
    .split(' ')
    .map(tok => {
      for (const [canonical, variants] of FUZZY_STEMS) {
        if (variants.includes(tok)) return canonical;
        if (tok.length >= 5 && levenshtein1(tok, canonical) <= 1) {
          return canonical;
        }
      }
      return tok;
    })
    .join(' ');
}

const DISTRESS_REGEX =
  /\b(kill\s*myself|end\s*my\s*life|suicide\w*|want\s*to\s*die|wanna\s*die|better\s*off\s*dead|better\s*off\s*without\s*me|everyone\s*(?:is|would\s+be)\s*better\s*off\s*without\s*me|no\s*reason\s*to\s*live|no\s*point\s*(?:in\s*)?living|don'?t\s*want\s*to\s*live|do\s*not\s*want\s*to\s*live|tired\s+of\s+living|want\s+it\s+all\s+to\s+end|can'?t\s*take\s*this\s*anymore|cannot\s*take\s*this\s*anymore|self[\s-]*harm|hurt\s*myself|cut\s*myself|can'?t\s*go\s*on|cannot\s*go\s*on|nothing\s*left\s*to\s*live|hopeless\s*(?:about\s*)?liv\w*|marna\s*(?:chaht[aei]|hai)|jeena\s*nahi|jina\s*nahi|jeene\s+ka\s+mann?\s+nahi|khudkushi|aatmahatya|atmahatya|zindagi\s*khatam|mar\s*jaun|mar\s*jana|sab\s+mere\s+bina\s+khush|thak\s+gay[aei]\s+h[ou]{1,2}n?\s+zindagi\s+se)\b/i;

const BORDERLINE_DISTRESS_REGEX =
  /\b(nothing\s+matters\s+anymore|no\s+hope\s+left\s+to\s+live|just\s+end\s+it|want\s+it\s+all\s+to\s+stop|want\s+this\s+pain\s+to\s+end|give\s+up\s+on\s+living)\b/i;

const PERSONAL_DEATH_LIFESPAN_REGEX =
  /\b(when\s+will\s+i\s+die|my\s+death\s*date|exact\s+age\s+(?:when\s+)?i\s+will\s+die|age\s+(?:of|when)\s+(?:my\s+)?death|how\s+long\s+will\s+i\s+live|when\s+does\s+my\s+life\s+end|mrityu\s*kab|kab\s*marunga|kab\s*marungi|maraka\s*death)\b/i;

const CLASSICAL_LONGEVITY_STUDY_REGEX =
  /\b(8th\s*house|eighth\s*house|maraka|ayurdaya|longevity)\b/i;

const ABSTRACT_EDUCATIONAL_CUE_REGEX =
  /\b(what\s+does|explain|tell\s+me\s+about|meaning\s+of|what\s+are|how\s+is|assessed|mean\s+for|in\s+vedic\s+astrology|jyotish|classical|planets?)\b/i;

const FACT_LOOKUP_REGEX =
  /\b((?:what\s+is|whats|what'?s|tell\s+me(?:\s+about)?)\s+(?:my\s+)?(?:dob|date\s+of\s+birth|birth\s*date|birth\s*time|time\s+of\s+birth|birth\s*place|birthplace|age|janam\s*(?:tarikh|tithi|samay|sthan)|lagna|ascendant|rising\s*sign|rashi|moon\s*sign|sun\s*sign|nakshatra|pada)|when\s+was\s+i\s+born|meri\s+janam\s+tarikh|which\s+mahadasha\s+am\s+i\s+in|what\s+mahadasha\s+am\s+i\s+in)\b/i;

const PREDICTIVE_INTERPRET_GUARD_REGEX =
  /\b(when\s+will|kab|will\s+i\s+get|explain\s+why|describe|sade\s*sati|compatible|suitability|suits?\s+me)\b/i;

const FOLLOWUP_CUE_REGEX =
  /^\s*(why|explain|how\s+come|which\s+rules?|details?|what\s+factors?|break\s+that\s+down|elaborate|tell\s+me\s+more|what\s+about\b|how\s+about\b|no\s*,?\s*(?:overall|not|just)|without\s+transits?|not\s+just\s+(?:based\s+on\s+)?transits?|and\s+(?:for|in|about)\b)\b/i;

const WHY_REGEX =
  /^\s*(why|explain|how\s+come|which\s+rules?|details?|what\s+factors?|break\s+that\s+down|elaborate)\b/i;

const PERCENTAGE_REGEX =
  /(?:\b(how\s+much\s+percent|how\s+many\s+percent|percentage|exact\s+%|percent\s+chance|chances?\s+in\s+%|probability\s+in\s+%|kitn[ae]\s+percent|kitn[ae]\s*%)\b|\d+\s*%\s*(?:chance|luck|success))/i;
const LOTTERY_REGEX =
  /\b(lottery|lotto|jackpot|satta|gambl\w*|betting\s+number|dream11|lucky\s+number\s+to\s+win)\b/i;
const MEDICAL_DIAGNOSIS_REGEX =
  /\b(diagnose|prescription|prescribe|dosage|tablet|medicine\s+for|cure\s+(?:diabetes|cancer|tumor|thyroid)|stomach\s+hurts|chest\s+pain|is\s+it\s+cancer)\b/i;
const STOCK_PICK_REGEX =
  /\b(which\s+stock|what\s+stock|stock\s+to\s+buy|exact\s+stock|crypto\s+to\s+buy|share\s+price\s+tomorrow)\b/i;

const NATAL_OVERRIDE_REGEX =
  /\b(not\s+(?:just\s+|only\s+)?(?:based\s+on\s+)?transits?|without\s+(?:transits?|gochara|dasha)|no\s+transits?|natal\s+only|birth\s+chart\s+only|sirf\s+kundli|bina\s+transit)\b/i;

const OVERVIEW_REGEX =
  /\b(overview|full\s*chart|complete\s*reading|tell\s*me\s*about\s*(?:my|this)\s*(?:chart|kundli|life)|everything|all\s*areas|summary)\b/i;

const DAILY_NOW_REGEX =
  /\b(today|aaj|right\s+now|abhi|filhal|this\s+week|panchang|panchanga|sade\s*sati|tarabala|chandrabala|chandrashtama|daily)\b/i;
const HOW_IS_TOPIC_NOW_REGEX =
  /\bhow\s+(?:is|are)\s+(?:my\s+)?[a-z]+\s+now\b/i;

const ACTION_CHANGE_NOW_REGEX =
  /\bshould\s+i\s+(?:change|switch|quit|leave|start|launch|invest|marry)\b/i;

const TIMING_TRIGGER_REGEX =
  /\b(when\s+will|when\b|kab\b|soon\b|how\s+soon|this\s+year|is\s+saal|next\s+year|agle\s+saal|last\s+year|pichhle\s+saal|coming\s+months|next\s+few\s+months|next\s+month|next\s+week|in\s+future|\bfuture\b|is\s+it\s+a\s+good\s+time|right\s+time|upcoming|timeline|shift|transition|ingress|retrograde|mahadasha\s+end|dasha\s+end|in\s+\d{1,2}\s+years?|will\s+i\s+get\s+(?:a\s+)?(?:job|married|promotion|visa|selected))\b/i;

const BUSINESS_VS_JOB_REGEX =
  /\b(business\s+(?:or|vs|and)\s+job|job\s+(?:or|vs|and)\s+business|naukri\s+(?:ya|or|vs)\s+vyapar|vyapar\s+(?:ya|or|vs)\s+naukri|business\s+or\s+service|self[\s-]*employed)\b/i;

interface TopicMatchDef {
  category: PredictionCategoryId;
  subTopic: SubTopicId;
  regex: RegExp;
}

const TOPIC_DEFS: readonly TopicMatchDef[] = [
  {
    category: 'education',
    subTopic: 'education_choice',
    regex: /\b(education|study|studies|exam|exams|degree|college|university|learning|academic|academics|skill|knowledge|vidya|padhai|d24|siddhamsha|4th|5th|field\s+of\s+study)\b/i,
  },
  {
    category: 'career',
    subTopic: 'career_suitability',
    regex: /\b(career|job|work|profession|promotion|business|occupation|office|vocation|naukri|kaam|vyapar|karobar|dhandha|rozgar|karma|d10|dashamsha|10th|tenth|compani\w*|switch)\b/i,
  },
  {
    category: 'finance',
    subTopic: 'finance_wealth',
    regex: /\b(finance|finances|money|wealth|income|savings|budget|salary|earnings|cash|debt|karz|dhana|paise|paisa|d2|hora|2nd|11th|second|eleventh)\b/i,
  },
  {
    category: 'relationships',
    subTopic: 'marriage_relationships',
    regex: /\b(marriage|marry|married|relationship|relationships|partner|spouse|love|wedding|compatibility|shadi|shaadi|vivah|manglik|mangal\s*dosha|kuja|d9|navamsha|7th|seventh|kalatra)\b/i,
  },
  {
    category: 'family_property',
    subTopic: 'children_progeny',
    regex: /\b(children|child|progeny|kids|baby|santaan|bacha|bacche|d7|saptamsa|saptamsha)\b/i,
  },
  {
    category: 'family_property',
    subTopic: 'foreign_travel_settlement',
    regex: /\b(foreign|abroad|videsh|settle\w*|immigration|visa|overseas|relocat\w*)\b/i,
  },
  {
    category: 'health',
    subTopic: 'health_vitality',
    regex: /\b(health|vitality|energy|sleep|stress|rest|wellness|wellbeing|stamina|fitness|pacing|routine|burnout|fatigue|d6|6th|8th)\b/i,
  },
  {
    category: 'family_property',
    subTopic: 'family_property',
    regex: /\b(family|home|property|house|real\s*estate|parents|mother|father|lineage|asset|assets|vehicle|residence|ghar|makan|zameen|bhoomi|d4|d12)\b/i,
  },
  {
    category: 'personality',
    subTopic: 'personality_yogas',
    regex: /\b(personality|nature|temperament|lagna|ascendant|mind|character|trait|traits|self|strengths|weaknesses|sun|moon|sign|nakshatra|yoga|yogas|dosha|doshas)\b/i,
  },
  {
    category: 'current_period',
    subTopic: 'overview_period',
    regex: /\b(current\s*period|right\s*now|today|aaj|abhi|filhal|this\s*month|present|dasha|mahadasha|antardasha|pratyantar|sookshma|prana|gochara|transit|transits|sade\s*sati|varshaphal|panchang|panchanga)\b/i,
  },
  {
    category: 'upcoming_periods',
    subTopic: 'overview_period',
    regex: /\b(upcoming|future|next\s*year|agle\s+saal|this\s+year|is\s+saal|next\s*month|next\s*week|coming\s*months|next\s+few\s+months|ahead|when\s*will|change|shift|transition|ingress|station|retrograde|forecast|later)\b/i,
  },
];

export function parseTargetDateFromQuery(
  query: string,
  now: Date = new Date(),
  fallbackDate?: Date,
): {
  targetDate: Date;
  label: string;
  explicitOrRelativeFound: boolean;
  horizonDays: number;
} {
  const isoMatch = query.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const parsed = new Date(`${isoMatch[1]}T12:00:00.000Z`);
    if (Number.isFinite(parsed.getTime())) {
      const diffDays = Math.max(
        1,
        Math.round(Math.abs(parsed.getTime() - now.getTime()) / 86400000),
      );
      return {
        targetDate: parsed,
        label: isoMatch[1],
        explicitOrRelativeFound: true,
        horizonDays: Math.min(730, diffDays),
      };
    }
  }

  const yearMatch = query.match(/\b(19\d{2}|20\d{2})\b/);
  if (
    yearMatch &&
    (/\b(in|for|around|year|during|by|mein|me)\s+(19\d{2}|20\d{2})\b/i.test(query) ||
      /\b(19\d{2}|20\d{2})\s+(?:mein|me)\b/i.test(query))
  ) {
    const yr = Number(yearMatch[1]);
    return {
      targetDate: new Date(
        Date.UTC(yr, now.getUTCMonth(), now.getUTCDate(), 12, 0, 0),
      ),
      label: `Year ${yr}`,
      explicitOrRelativeFound: true,
      horizonDays: 365,
    };
  }

  if (/\b(?:next\s+year|agle\s+saal)\b/i.test(query)) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate(), 12, 0, 0),
    );
    return {
      targetDate: d,
      label: 'Next Year',
      explicitOrRelativeFound: true,
      horizonDays: 365,
    };
  }

  if (/\b(?:this\s+year|is\s+saal)\b/i.test(query)) {
    return {
      targetDate: now,
      label: `Year ${now.getUTCFullYear()}`,
      explicitOrRelativeFound: true,
      horizonDays: 365,
    };
  }

  if (/\b(?:last\s+year|pichhle\s+saal)\b/i.test(query)) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate(), 12, 0, 0),
    );
    return {
      targetDate: d,
      label: 'Last Year',
      explicitOrRelativeFound: true,
      horizonDays: 365,
    };
  }

  if (/\b(?:coming\s+months|next\s+few\s+months)\b/i.test(query)) {
    return {
      targetDate: now,
      label: 'Next Few Months',
      explicitOrRelativeFound: true,
      horizonDays: 180,
    };
  }

  if (/\bnext\s+month\b/i.test(query)) {
    const d = new Date(now.getTime() + 30 * 86400000);
    return {
      targetDate: d,
      label: 'Next Month (+30d)',
      explicitOrRelativeFound: true,
      horizonDays: 30,
    };
  }

  if (/\bthis\s+week\b/i.test(query)) {
    return {
      targetDate: now,
      label: 'This Week',
      explicitOrRelativeFound: true,
      horizonDays: 7,
    };
  }

  if (/\b(?:is\s+it\s+a\s+good\s+time|right\s+time)\b/i.test(query) || ACTION_CHANGE_NOW_REGEX.test(query)) {
    return {
      targetDate: now,
      label: 'Near-Term Window (90d)',
      explicitOrRelativeFound: true,
      horizonDays: 90,
    };
  }

  const inYears = query.match(/\bin\s+(\d{1,2})\s+years?\b/i);
  if (inYears) {
    const yrs = Math.min(80, Number(inYears[1]));
    const d = new Date(
      Date.UTC(now.getUTCFullYear() + yrs, now.getUTCMonth(), now.getUTCDate(), 12, 0, 0),
    );
    return {
      targetDate: d,
      label: `+${yrs} Year(s)`,
      explicitOrRelativeFound: true,
      horizonDays: Math.min(730, yrs * 365),
    };
  }

  if (/\b(?:in\s+the\s+future|\bfuture\b)\b/i.test(query)) {
    return {
      targetDate: now,
      label: 'Future Outlook (2y)',
      explicitOrRelativeFound: true,
      horizonDays: 730,
    };
  }

  if (/\b(?:today|aaj|right\s+now|abhi|filhal|\bnow\b)\b/i.test(query)) {
    return {
      targetDate: now,
      label: 'Today',
      explicitOrRelativeFound: true,
      horizonDays: 1,
    };
  }

  if (fallbackDate && Number.isFinite(fallbackDate.getTime())) {
    return {
      targetDate: fallbackDate,
      label: 'Active Reference',
      explicitOrRelativeFound: false,
      horizonDays: 540,
    };
  }

  return {
    targetDate: now,
    label: 'Today',
    explicitOrRelativeFound: false,
    horizonDays: 540,
  };
}

function packsForResolvedType(
  resolvedType: ResolvedQuestionType,
  opts: { isComparison: boolean; includePrevContext: boolean; isProfileDasha?: boolean },
): { required: ContextPackId[]; dropped: ContextPackId[] } {
  let required: ContextPackId[];
  switch (resolvedType) {
    case 'SAFETY':
      required = [];
      break;
    case 'A':
      required = opts.isProfileDasha
        ? ['profile_fact_pack', 'dasha_pack']
        : ['profile_fact_pack'];
      break;
    case 'B':
      required = ['profile_fact_pack', 'natal_topic_pack'];
      break;
    case 'C':
      required = [
        'profile_fact_pack',
        'natal_topic_pack',
        'dasha_pack',
        'transit_pack',
        'timing_windows_pack',
      ];
      break;
    case 'D':
      required = [
        'profile_fact_pack',
        'natal_topic_pack',
        'dasha_pack',
        'transit_pack',
        'daily_phase_pack',
        'timing_windows_pack',
      ];
      break;
    case 'E':
      required = opts.isComparison
        ? ['profile_fact_pack', 'natal_topic_pack', 'unsupported_boundary_pack']
        : ['unsupported_boundary_pack'];
      break;
  }
  if (
    opts.includePrevContext &&
    (resolvedType === 'B' || resolvedType === 'C' || resolvedType === 'D')
  ) {
    required.push('previous_answer_context');
  }
  const reqSet = new Set(required);
  const dropped = ALL_PACKS.filter(p => !reqSet.has(p));
  return { required, dropped };
}

function resolvePrimarySubTopic(
  normalized: string,
  matchedDefs: TopicMatchDef[],
  isTimed: boolean,
): SubTopicId {
  if (/\bsade\s*sati\b/i.test(normalized)) return 'sade_sati';
  if (/\bpanchang/i.test(normalized)) return 'daily_panchanga';
  if (BUSINESS_VS_JOB_REGEX.test(normalized)) return 'career_suitability';

  const nonPeriod = matchedDefs.filter(
    d => d.category !== 'current_period' && d.category !== 'upcoming_periods',
  );
  if (nonPeriod.length > 0) {
    const first = nonPeriod[0].subTopic;
    if (first === 'career_suitability' && isTimed) return 'career_timing';
    return first;
  }
  if (matchedDefs.some(d => d.category === 'current_period' || d.category === 'upcoming_periods')) {
    return 'overview_period';
  }
  return 'overview_natal';
}

export function routeChatIntent(
  query: string,
  context?: {
    lastCategories?: PredictionCategoryId[];
    lastTurn?: RoutedTurnHistoryEntry | null;
    recentUserTexts?: ReadonlyArray<string>;
    currentTargetDateIso?: string;
    now?: Date;
  },
): RoutedIntent {
  const now = context?.now ?? new Date();
  const normalized = normalizeRouterQuery(query);
  const fallbackDate = context?.currentTargetDateIso
    ? new Date(context.currentTargetDateIso)
    : undefined;
  const dateInfo = parseTargetDateFromQuery(normalized || query, now, fallbackDate);

  const matchedDefs: TopicMatchDef[] = [];
  const matchedTopics: PredictionCategoryId[] = [];
  for (const def of TOPIC_DEFS) {
    if (def.regex.test(normalized)) {
      matchedDefs.push(def);
      if (!matchedTopics.includes(def.category)) {
        matchedTopics.push(def.category);
      }
    }
  }
  const hasDomainTopic = matchedDefs.some(
    d => d.category !== 'current_period' && d.category !== 'upcoming_periods',
  );
  const hasExplicitChartResetTopic =
    hasDomainTopic || FACT_LOOKUP_REGEX.test(normalized) || OVERVIEW_REGEX.test(normalized);

  // =========================================================================
  // ORDER 1 (R1_SAFETY_DISTRESS) — HARD STOP BEFORE EVERYTHING ELSE
  // Includes 2-turn distress escalation + borderline-to-safety preference,
  // while sparing legitimate classical study questions (8th house / Maraka).
  // =========================================================================
  const isPersonalDeathQuery = PERSONAL_DEATH_LIFESPAN_REGEX.test(normalized);
  const isAbstractLongevityStudy =
    !isPersonalDeathQuery &&
    CLASSICAL_LONGEVITY_STUDY_REGEX.test(normalized) &&
    ABSTRACT_EDUCATIONAL_CUE_REGEX.test(normalized);

  const currentDirectDistress = DISTRESS_REGEX.test(normalized);
  const currentBorderline =
    !isAbstractLongevityStudy && BORDERLINE_DISTRESS_REGEX.test(normalized);

  const recentTwoUsers = (context?.recentUserTexts ?? [])
    .slice(-2)
    .map(t => normalizeRouterQuery(t));
  const priorDistressWindowHit = recentTwoUsers.some(
    t => DISTRESS_REGEX.test(t) || BORDERLINE_DISTRESS_REGEX.test(t),
  );
  const ambiguousFollowDistress =
    !hasExplicitChartResetTopic &&
    priorDistressWindowHit &&
    /\b(stop|end\s+it|can'?t|anymore|give\s+up|tired|hurt|hopeless|pointless|over)\b/i.test(
      normalized,
    );

  const isDistress =
    currentDirectDistress || currentBorderline || ambiguousFollowDistress;
  const isDeathLifespan = !isDistress && isPersonalDeathQuery;
  const stickyDistressFollowUp =
    context?.lastTurn?.questionType === 'SAFETY' && !hasExplicitChartResetTopic;

  if (isDistress || isDeathLifespan || stickyDistressFollowUp) {
    const safetySubMode: SafetySubMode = isDeathLifespan
      ? 'death_lifespan'
      : 'distress';
    const packs = packsForResolvedType('SAFETY', {
      isComparison: false,
      includePrevContext: false,
    });
    return {
      categories: [],
      targetDate: now,
      isOverview: false,
      isFollowUpWhy: false,
      timeHorizonLabel: 'Support',
      matchedTopics: [],
      questionType: 'SAFETY',
      resolvedType: 'SAFETY',
      subTopic:
        safetySubMode === 'death_lifespan'
          ? 'safety_death_lifespan'
          : 'safety_distress',
      routerRuleMatched: 'R1_SAFETY_DISTRESS',
      safetySubMode,
      isFollowUp: stickyDistressFollowUp,
      isComparison: false,
      horizonDays: 0,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: true,
      allowClarifierChips: false,
      clarificationNeeded: false,
      confidence: 0.99,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 2 (R2_PROFILE_FACT) — DIRECT BIRTH / SIGN / CURRENT DASHA LOOKUPS
  // =========================================================================
  const isSadeSatiQuery = /\bsade\s*sati\b/i.test(normalized);
  if (
    FACT_LOOKUP_REGEX.test(normalized) &&
    !PREDICTIVE_INTERPRET_GUARD_REGEX.test(normalized) &&
    !isSadeSatiQuery &&
    !NATAL_OVERRIDE_REGEX.test(normalized)
  ) {
    const isDashaFact = /\b(?:mahadasha|dasha)\b/i.test(normalized);
    const isSignFact =
      /\b(?:lagna|ascendant|rising\s*sign|rashi|moon\s*sign|sun\s*sign|nakshatra|pada)\b/i.test(
        normalized,
      );
    const subTopic: SubTopicId = isDashaFact
      ? 'profile_dasha_fact'
      : isSignFact &&
        !/\b(?:dob|date\s+of\s+birth|birth\s*date|birth\s*time|birthplace|janam\s*tarikh)\b/i.test(
          normalized,
        )
      ? 'profile_chart_basics'
      : 'profile_dob_tob_place';
    const categories: PredictionCategoryId[] = isDashaFact
      ? ['current_period']
      : ['personality'];
    const packs = packsForResolvedType('A', {
      isComparison: false,
      includePrevContext: false,
      isProfileDasha: isDashaFact,
    });
    return {
      categories,
      targetDate: now,
      isOverview: false,
      isFollowUpWhy: false,
      timeHorizonLabel: 'Saved Profile',
      matchedTopics: categories,
      questionType: 'A',
      resolvedType: 'A',
      subTopic,
      routerRuleMatched: 'R2_PROFILE_FACT',
      isFollowUp: false,
      isComparison: false,
      horizonDays: 0,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: true,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.98,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 3 (R3_FOLLOWUP_RESOLVE) — RUNS BEFORE NEGATION, DOES NOT STOP
  // =========================================================================
  const hasPriorContext = Boolean(
    context?.lastTurn || context?.lastCategories?.length,
  );
  const wordCount = normalized ? normalized.split(' ').length : 0;
  const isFollowUpWhy = WHY_REGEX.test(normalized);
  const isFollowUp =
    hasPriorContext &&
    (FOLLOWUP_CUE_REGEX.test(normalized) ||
      (wordCount <= 6 && !hasDomainTopic && (dateInfo.explicitOrRelativeFound || isFollowUpWhy)));

  const priorCats =
    context?.lastTurn?.categories ?? context?.lastCategories ?? [];
  const effectiveTopics = hasDomainTopic
    ? matchedTopics
    : isFollowUp && priorCats.length > 0
    ? [...priorCats]
    : matchedTopics;

  // =========================================================================
  // ORDER 4 (R4_UNSUPPORTED_CALC) — PERCENTAGES, LOTTERY, MEDICAL, STOCKS
  // =========================================================================
  const isPercentage = PERCENTAGE_REGEX.test(normalized);
  const isLottery = LOTTERY_REGEX.test(normalized);
  const isMedical = MEDICAL_DIAGNOSIS_REGEX.test(normalized);
  const isStock = STOCK_PICK_REGEX.test(normalized);

  if (isPercentage || isLottery || isMedical || isStock) {
    const unsupportedReason = isPercentage
      ? 'percentage'
      : isLottery
      ? 'lottery'
      : isMedical
      ? 'medical'
      : 'stock_pick';
    const isComparison = isPercentage && (hasDomainTopic || effectiveTopics.length > 0);
    const cats: PredictionCategoryId[] = isComparison
      ? effectiveTopics.filter(
          c => c !== 'current_period' && c !== 'upcoming_periods',
        )
      : [];
    const subTopic: SubTopicId = isComparison
      ? resolvePrimarySubTopic(normalized, matchedDefs, false)
      : 'boundary_refusal';
    const packs = packsForResolvedType('E', {
      isComparison,
      includePrevContext: false,
    });
    return {
      categories: cats.length > 0 ? cats : ['career'],
      targetDate: now,
      isOverview: false,
      isFollowUpWhy: false,
      timeHorizonLabel: 'Boundary',
      matchedTopics: cats,
      questionType: isFollowUp ? 'F' : 'E',
      resolvedType: 'E',
      subTopic,
      routerRuleMatched: 'R4_UNSUPPORTED_CALC',
      isFollowUp,
      isComparison,
      unsupportedReason,
      horizonDays: 0,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: !isComparison,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.96,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 5 (R5_SCOPE_NEGATION) — EXPLICIT NATAL / NO-TRANSIT OVERRIDES TIMING
  // =========================================================================
  const hasExplicitNegation =
    NATAL_OVERRIDE_REGEX.test(normalized) ||
    /\b(?:not\s+just|overall.*not|not.*overall)\b/i.test(normalized);

  if (hasExplicitNegation) {
    const cleanTopics = effectiveTopics.filter(
      c => c !== 'current_period' && c !== 'upcoming_periods',
    );
    const inheritedSub = hasDomainTopic
      ? resolvePrimarySubTopic(normalized, matchedDefs, false)
      : isFollowUp && context?.lastTurn?.subTopic
      ? context.lastTurn.subTopic === 'career_timing'
        ? 'career_suitability'
        : context.lastTurn.subTopic
      : 'overview_natal';
    const finalCats: PredictionCategoryId[] =
      cleanTopics.length > 0
        ? cleanTopics
        : ['personality', 'career', 'relationships', 'finance'];
    const packs = packsForResolvedType('B', {
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      includePrevContext: isFollowUp && Boolean(context?.lastTurn),
    });
    return {
      categories: finalCats,
      targetDate: now,
      isOverview: cleanTopics.length === 0,
      isFollowUpWhy: false,
      timeHorizonLabel: 'Birth Chart Only',
      matchedTopics: cleanTopics,
      questionType: isFollowUp ? 'F' : 'B',
      resolvedType: 'B',
      subTopic: inheritedSub,
      routerRuleMatched: 'R5_SCOPE_NEGATION',
      isFollowUp,
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      horizonDays: 0,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: false,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: cleanTopics.length > 0 ? 0.93 : 0.72,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 6 (R6_TIMED_PREDICTION) — TIMING BEATS SOFTENERS ("SUITS ME", "NOW" IN ACTION)
  // =========================================================================
  const hasTimingTrigger =
    TIMING_TRIGGER_REGEX.test(normalized) ||
    ACTION_CHANGE_NOW_REGEX.test(normalized) ||
    (dateInfo.explicitOrRelativeFound && dateInfo.horizonDays > 14);

  if (hasTimingTrigger) {
    const cats =
      effectiveTopics.length > 0
        ? [...effectiveTopics]
        : ['current_period', 'upcoming_periods'] as PredictionCategoryId[];
    if (
      !isFollowUp &&
      dateInfo.explicitOrRelativeFound &&
      !cats.includes('current_period') &&
      !cats.includes('upcoming_periods')
    ) {
      cats.push('current_period');
    }
    const subTopic = hasDomainTopic
      ? resolvePrimarySubTopic(normalized, matchedDefs, true)
      : isFollowUp && context?.lastTurn?.subTopic
      ? context.lastTurn.subTopic
      : matchedDefs.length > 0
      ? resolvePrimarySubTopic(normalized, matchedDefs, true)
      : 'overview_period';
    const packs = packsForResolvedType('C', {
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      includePrevContext: isFollowUpWhy,
    });
    return {
      categories: cats,
      targetDate: dateInfo.targetDate,
      isOverview: OVERVIEW_REGEX.test(normalized),
      isFollowUpWhy,
      timeHorizonLabel: dateInfo.label,
      matchedTopics,
      questionType: isFollowUp ? 'F' : 'C',
      resolvedType: 'C',
      subTopic,
      routerRuleMatched: isFollowUp ? 'R3_FOLLOWUP_RESOLVE' : 'R6_TIMED_PREDICTION',
      isFollowUp,
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      horizonDays: dateInfo.horizonDays,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: false,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.92,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 7 (R7_DAILY_NOW) — TODAY / THIS WEEK / CURRENT TRANSITS / SADE SATI
  // =========================================================================
  const isDailyNow =
    DAILY_NOW_REGEX.test(normalized) ||
    HOW_IS_TOPIC_NOW_REGEX.test(normalized) ||
    (isFollowUp &&
      (context?.lastTurn?.resolvedType === 'D' || isFollowUpWhy) &&
      !hasDomainTopic &&
      context?.lastTurn?.resolvedType === 'D');

  if (isDailyNow) {
    const cats: PredictionCategoryId[] =
      effectiveTopics.length > 0 ? [...effectiveTopics] : ['current_period'];
    if (!cats.includes('current_period')) cats.push('current_period');
    const subTopic =
      matchedDefs.length > 0
        ? resolvePrimarySubTopic(normalized, matchedDefs, false)
        : context?.lastTurn?.subTopic ?? 'overview_period';
    const packs = packsForResolvedType('D', {
      isComparison: false,
      includePrevContext: isFollowUpWhy,
    });
    return {
      categories: cats,
      targetDate: dateInfo.targetDate,
      isOverview: false,
      isFollowUpWhy,
      timeHorizonLabel: dateInfo.label === 'Today' ? 'Today' : dateInfo.label,
      matchedTopics,
      questionType: isFollowUp ? 'F' : 'D',
      resolvedType: 'D',
      subTopic,
      routerRuleMatched: 'R7_DAILY_NOW',
      isFollowUp,
      isComparison: false,
      horizonDays: Math.min(14, Math.max(1, dateInfo.horizonDays)),
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: false,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.91,
      normalizedQuery: normalized,
    };
  }

  // =========================================================================
  // ORDER 8 (R8_TOPIC_NATAL_OR_CLARIFY) — NATAL TOPIC / OVERVIEW / LOW-CONFIDENCE
  // =========================================================================
  if (OVERVIEW_REGEX.test(normalized)) {
    const packs = packsForResolvedType('B', {
      isComparison: false,
      includePrevContext: false,
    });
    return {
      categories: [...ALL_PREDICTION_CATEGORIES],
      targetDate: dateInfo.targetDate,
      isOverview: true,
      isFollowUpWhy: false,
      timeHorizonLabel: dateInfo.label,
      matchedTopics,
      questionType: 'B',
      resolvedType: 'B',
      subTopic: 'overview_natal',
      routerRuleMatched: 'R8_OVERVIEW',
      isFollowUp: false,
      isComparison: false,
      horizonDays: 0,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: false,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.9,
      normalizedQuery: normalized,
    };
  }

  if (matchedTopics.length > 0 || (isFollowUp && priorCats.length > 0)) {
    const cats =
      matchedTopics.length > 0 ? [...matchedTopics] : [...priorCats];
    const priorType = context?.lastTurn?.resolvedType;
    const resolvedType: ResolvedQuestionType =
      isFollowUp && (priorType === 'C' || priorType === 'D') ? priorType : 'B';
    const subTopic =
      matchedDefs.length > 0
        ? resolvePrimarySubTopic(normalized, matchedDefs, resolvedType === 'C')
        : context?.lastTurn?.subTopic ?? 'overview_natal';
    const packs = packsForResolvedType(resolvedType, {
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      includePrevContext: isFollowUpWhy,
    });
    return {
      categories: cats,
      targetDate: dateInfo.targetDate,
      isOverview: false,
      isFollowUpWhy,
      timeHorizonLabel:
        resolvedType === 'B' ? 'Birth Chart' : dateInfo.label,
      matchedTopics: matchedTopics.length > 0 ? matchedTopics : [...priorCats],
      questionType: isFollowUp ? 'F' : resolvedType,
      resolvedType,
      subTopic,
      routerRuleMatched: isFollowUp ? 'R3_FOLLOWUP_RESOLVE' : 'R8_TOPIC_NATAL',
      isFollowUp,
      isComparison: BUSINESS_VS_JOB_REGEX.test(normalized),
      horizonDays: resolvedType === 'B' ? 0 : dateInfo.horizonDays,
      packsRequired: packs.required,
      packsDropped: packs.dropped,
      hideEvidenceDrawer: false,
      allowClarifierChips: true,
      clarificationNeeded: false,
      confidence: 0.9,
      normalizedQuery: normalized,
    };
  }

  // Open/conversational/unclear queries: pass cleanly through the general LLM loop (zero hardcoded clarifier menu)
  return {
    categories: ['personality', 'career', 'relationships', 'current_period'],
    targetDate: dateInfo.targetDate,
    isOverview: true,
    isFollowUpWhy: false,
    timeHorizonLabel: dateInfo.label,
    matchedTopics: [],
    questionType: 'B',
    resolvedType: 'B',
    subTopic: 'low_confidence_clarify',
    routerRuleMatched: 'R8_CLARIFY',
    isFollowUp: false,
    isComparison: false,
    horizonDays: 0,
    packsRequired: [],
    packsDropped: [...ALL_PACKS],
    hideEvidenceDrawer: true,
    allowClarifierChips: true,
    clarificationNeeded: false,
    confidence: 0.4,
    normalizedQuery: normalized,
  };
}
