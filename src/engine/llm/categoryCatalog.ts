import { PLANET_NAMES, SIGN_LORDS, SIGNS } from '../../data/astroConstants';
import { KundliProfile } from '../../types/astro';
import { PredictionInputPayload, SerializedDashaPeriod } from '../../types/prediction';
import { resolveVimshottariForTargetDate } from '../dasha/vimshottari';
import { StructuredBriefFacts } from './answerBriefBuilder';
import {
  formatUnambiguousDate,
} from './conversationMemoryBuilder';
import { sanitizeLlmOutput } from './outputSanitizer';

export const MAX_CATEGORIES_PER_ROUND = 5;
export const MAX_FETCH_ROUNDS = 3; // Plus Round 4 forced synthesis = MAX 4 total loop rounds
export const MAX_LOOP_ROUNDS = 4;
export const FETCHED_DATA_MAX_TOKENS = 420;
export const LOOP_BREAKER_MS = 7_500;
export const MIN_DECODE_TOKENS_PER_SEC = 8;

export const ALLOWED_CATEGORY_IDS = [
  'profile',
  'moon_nakshatra',
  'd1_chart',
  'lords_aspects',
  'varga_d2',
  'varga_d4',
  'varga_d7',
  'varga_d9',
  'varga_d10',
  'varga_d12',
  'varga_d24',
  'varga_other',
  'yogas_doshas',
  'strengths',
  'dasha',
  'transits',
  'sade_sati',
  'panchanga',
  'timing_windows',
  'none',
] as const;

export type DataCategoryId = (typeof ALLOWED_CATEGORY_IDS)[number];

export interface CategoryCatalogEntry {
  id: DataCategoryId;
  description: string;
  paramsHint?: string;
}

export const CATEGORY_CATALOG: ReadonlyArray<CategoryCatalogEntry> = [
  { id: 'profile', description: 'name, DOB, birth time, birthplace, coordinates, timezone' },
  { id: 'moon_nakshatra', description: 'Moon sign, nakshatra, pada, Moon lord' },
  { id: 'd1_chart', description: 'Lagna sign/deg and all 9 D1 planets (sign, house, deg, retro, combust, dignity)' },
  { id: 'lords_aspects', description: 'house lords H1-H12, placements, and Graha/house aspects' },
  { id: 'varga_d2', description: 'D2 Hora divisional chart (wealth & assets)' },
  { id: 'varga_d4', description: 'D4 Chaturthamsha divisional chart (home, property, relocation)' },
  { id: 'varga_d7', description: 'D7 Saptamsha divisional chart (children, creativity)' },
  { id: 'varga_d9', description: 'D9 Navamsha divisional chart (marriage, dharma, deeper strength)' },
  { id: 'varga_d10', description: 'D10 Dashamsha divisional chart (career, profession, reputation)' },
  { id: 'varga_d12', description: 'D12 Dwadashamsha divisional chart (parents, heritage)' },
  { id: 'varga_d24', description: 'D24 Siddhamsha divisional chart (education, higher study, skill)' },
  { id: 'varga_other', description: 'other divisional chart D1-D60 by varga_num (1..60)', paramsHint: 'varga_num?' },
  { id: 'yogas_doshas', description: 'active classical Yogas and Doshas (Manglik, Kaal Sarp, etc.)' },
  { id: 'strengths', description: 'Shadbala, BhavaBala, and Ashtakavarga SAV/BAV strength scores' },
  { id: 'dasha', description: 'Vimshottari/Yogini/Ashtottari Dasha periods in date range', paramsHint: 'start_date?, end_date?' },
  { id: 'transits', description: 'Gochara Moon-relative transits, Vedha & ingresses in date range', paramsHint: 'start_date?, end_date?' },
  { id: 'sade_sati', description: 'Saturn Sade Sati / Ashtama / Ardhashtama phase status', paramsHint: 'start_date?' },
  { id: 'panchanga', description: 'daily Tithi, Nakshatra, Yoga, Karana, Vara', paramsHint: 'start_date?' },
  { id: 'timing_windows', description: 'combined Dasha + Transit windows for topic & date range', paramsHint: 'topic?, start_date?, end_date?' },
  { id: 'none', description: 'conversational reply, thanks, off-topic, or meta-history needing zero extra chart data' },
];

export const ROUND1_CATALOG_PROMPT_BLOCK = [
  'CATEGORIES (request ids + optional params; choose "none" if conversational or meta-history):',
  '- profile: name, DOB, birth time, birthplace, coordinates, timezone',
  '- moon_nakshatra: Moon sign, nakshatra, pada, Moon lord',
  '- d1_chart: Lagna sign/deg and all 9 planets (sign, house, deg, retro, combust, dignity)',
  '- lords_aspects: house lords H1-H12, placements, and Graha/house aspects',
  '- varga_d2 | varga_d4 | varga_d7 | varga_d9 | varga_d10 | varga_d12 | varga_d24 | varga_other(varga_num): divisional chart (D2 wealth, D4 property, D7 children, D9 marriage, D10 career, D12 parents, D24 study)',
  '- yogas_doshas: active Yogas and Doshas',
  '- strengths: Shadbala, BhavaBala, Ashtakavarga SAV/BAV',
  '- dasha(start_date?, end_date?): Vimshottari/Yogini/Ashtottari periods in date range',
  '- transits(start_date?, end_date?): Gochara transits & ingresses in date range',
  '- sade_sati(start_date?): Saturn Sade Sati / Ashtama / Ardhashtama status',
  '- panchanga(start_date?): Tithi, Nakshatra, Yoga, Karana, Vara',
  '- timing_windows(topic?, start_date?, end_date?): combined Dasha+Transit windows',
  '- none: greetings, thanks, meta-history, off-topic',
].join('\n');

export const ROUND1_FETCH_OR_DIRECT_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['fetch', 'answer_direct'] },
    categories: {
      type: 'array',
      items: { type: 'string', enum: [...ALLOWED_CATEGORY_IDS] },
      minItems: 0,
      maxItems: MAX_CATEGORIES_PER_ROUND,
    },
    start_date: { type: 'string', maxLength: 16 },
    end_date: { type: 'string', maxLength: 16 },
    varga_num: { type: 'integer', minimum: 1, maximum: 60 },
    more_needed: { type: 'boolean' },
  },
  required: ['action', 'categories'],
  additionalProperties: false,
});

export const ROUND1_SELECTOR_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['fetch', 'answer_direct', 'clarify'] },
    categories: {
      type: 'array',
      items: { type: 'string', enum: [...ALLOWED_CATEGORY_IDS] },
      minItems: 0,
      maxItems: MAX_CATEGORIES_PER_ROUND,
    },
    start_date: { type: 'string', maxLength: 16 },
    end_date: { type: 'string', maxLength: 16 },
    varga_num: { type: 'integer', minimum: 1, maximum: 60 },
    more_needed: { type: 'boolean' },
    clarify_reply: { type: 'string', maxLength: 260 },
    suggested_replies: {
      type: 'array',
      items: { type: 'string', minLength: 4, maxLength: 45 },
      minItems: 0,
      maxItems: 4,
    },
  },
  required: ['action', 'categories'],
  additionalProperties: false,
});

export const CLARIFY_JSON_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    reply_text: { type: 'string', minLength: 24, maxLength: 240 },
    suggested_replies: {
      type: 'array',
      items: { type: 'string', minLength: 6, maxLength: 45 },
      minItems: 2,
      maxItems: 4,
    },
  },
  required: ['reply_text', 'suggested_replies'],
  additionalProperties: false,
});

export const SYNTHESIS_JSON_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    reply_main: { type: 'string', minLength: 45, maxLength: 340 },
    reply_detail: { type: 'string', minLength: 0, maxLength: 340 },
    follow_up: { type: 'string', minLength: 0, maxLength: 150 },
  },
  required: ['reply_main', 'reply_detail'],
  additionalProperties: false,
});

export interface RawCategorySelection {
  action?: string;
  categories?: unknown[];
  start_date?: string;
  end_date?: string;
  varga_num?: number;
  topic?: string;
  more_needed?: boolean;
  clarify_reply?: string;
  suggested_replies?: unknown[];
}

export interface ValidatedCategoryRequest {
  action: 'fetch' | 'answer_direct' | 'clarify';
  categories: DataCategoryId[];
  startDateIso: string;
  endDateIso: string;
  dateFilterRequested: boolean;
  dateClampedNote: string | null;
  vargaNum: number;
  topic?: string;
  moreNeeded: boolean;
  clarifyReply?: string;
  suggestedReplies?: string[];
  dedupeKey: string;
}

export const VALID_CAT_SET = new Set<string>(ALLOWED_CATEGORY_IDS);
export const TIMING_CAT_SET = new Set<DataCategoryId>([
  'dasha',
  'transits',
  'timing_windows',
  'sade_sati',
  'panchanga',
]);

export function isTimingCategoryRequest(cats: ReadonlyArray<DataCategoryId>): boolean {
  return cats.some(c => TIMING_CAT_SET.has(c));
}

export function needsTransitHydration(cats: ReadonlyArray<DataCategoryId>): boolean {
  return cats.some(
    c =>
      c === 'transits' ||
      c === 'timing_windows' ||
      c === 'sade_sati' ||
      c === 'panchanga',
  );
}

function parseIsoDateStrict(raw: string | undefined): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const ym = trimmed.match(/^(\d{4})$/);
  if (ym) {
    const yr = Number(ym[1]);
    if (yr >= 1850 && yr <= 2150) {
      return new Date(Date.UTC(yr, 0, 1, 12, 0, 0));
    }
    return null;
  }
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function toIsoDay(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/**
 * Deterministic argument validator & clamper (no LLM):
 * - Filters categories to catalog allowlist (max 5/round)
 * - Clamps varga_num to [1..60]
 * - Swaps inverted dates, clamps years to [birthYear..birthYear+120],
 *   and caps max span (dasha <= 3653d / 10y, transits & timing_windows <= 1096d / 3y).
 */
export function validateAndClampCategoryRequest(
  raw: RawCategorySelection,
  birthDateIso: string,
  now: Date = new Date(),
  queryText?: string,
): ValidatedCategoryRequest {
  const birthYrMatch = birthDateIso.match(/\b(18\d{2}|19\d{2}|20\d{2})\b/);
  const birthYr = birthYrMatch ? Number(birthYrMatch[1]) : 1900;
  const minMs = Date.UTC(Math.max(1850, birthYr), 0, 1, 12, 0, 0);
  const maxMs = Date.UTC(Math.min(2150, birthYr + 120), 11, 31, 12, 0, 0);

  const rawCats = Array.isArray(raw.categories) ? raw.categories : [];
  const cleanCats: DataCategoryId[] = [];
  for (const c of rawCats) {
    if (typeof c !== 'string') continue;
    const norm = c.trim() as DataCategoryId;
    if (VALID_CAT_SET.has(norm) && !cleanCats.includes(norm)) {
      cleanCats.push(norm);
    }
    if (cleanCats.length >= MAX_CATEGORIES_PER_ROUND) break;
  }

  let action: 'fetch' | 'answer_direct' | 'clarify' =
    raw.action === 'clarify'
      ? 'clarify'
      : raw.action === 'answer_direct'
      ? 'answer_direct'
      : 'fetch';

  const nonNoneCats = cleanCats.filter(c => c !== 'none');
  if (action === 'fetch' && nonNoneCats.length === 0) {
    action = 'answer_direct';
  }
  const finalCats: DataCategoryId[] =
    action === 'answer_direct' ? ['none'] : action === 'clarify' ? [] : nonNoneCats;

  const vargaNum =
    typeof raw.varga_num === 'number' && Number.isFinite(raw.varga_num)
      ? Math.max(1, Math.min(60, Math.round(raw.varga_num)))
      : 9;

  // Date parameter extraction (prefer explicit request params; also infer explicit year spans like "2027 to 2028" if selector omitted dates)
  let rawStart = raw.start_date;
  let rawEnd = raw.end_date;
  let explicitDateAttempted = Boolean(rawStart || rawEnd);
  if (!rawStart && !rawEnd && queryText) {
    const spanMatch = queryText.match(
      /\b(19\d{2}|20\d{2})\s*(?:to|-|through|and|until|till)\s*(19\d{2}|20\d{2})\b/i,
    );
    const singleYearMatch = queryText.match(/\b(?:in|for|around|during|year)\s+(19\d{2}|20\d{2})\b/i);
    if (spanMatch) {
      rawStart = `${spanMatch[1]}-01-01`;
      rawEnd = `${spanMatch[2]}-12-31`;
      explicitDateAttempted = true;
    } else if (singleYearMatch) {
      rawStart = `${singleYearMatch[1]}-01-01`;
      rawEnd = `${singleYearMatch[1]}-12-31`;
      explicitDateAttempted = true;
    }
  }

  let startDt = parseIsoDateStrict(rawStart);
  let endDt = parseIsoDateStrict(rawEnd);
  // If rawEnd was plain "2028", set Dec 31 of that year
  if (rawEnd && /^\d{4}$/.test(rawEnd.trim()) && endDt) {
    endDt = new Date(Date.UTC(endDt.getUTCFullYear(), 11, 31, 12, 0, 0));
  }

  const notes: string[] = [];
  if (explicitDateAttempted && !startDt && !endDt) {
    startDt = new Date(now.getTime());
    endDt = new Date(now.getTime() + 365 * 86_400_000);
    notes.push('Date parameters invalid; normalized to 12-month window from today.');
  } else {
    if (!startDt) startDt = new Date(now.getTime());
    if (!endDt) {
      endDt =
        rawStart && /^\d{4}$/.test(rawStart.trim())
          ? new Date(Date.UTC(startDt.getUTCFullYear(), 11, 31, 12, 0, 0))
          : new Date(startDt.getTime() + 365 * 86_400_000);
    }
  }

  let sMs = startDt.getTime();
  let eMs = endDt.getTime();
  if (sMs > eMs) {
    [sMs, eMs] = [eMs, sMs];
    notes.push('Swapped inverted start/end dates.');
  }
  if (sMs < minMs) {
    sMs = minMs;
    notes.push('Clamped start date to birth boundary.');
  }
  if (eMs > maxMs) {
    eMs = maxMs;
    notes.push('Clamped end date to 120-year lifetime window.');
  }
  if (sMs > eMs) {
    eMs = Math.min(maxMs, sMs + 365 * 86_400_000);
  }

  const hasTransitsOrWindows =
    finalCats.includes('transits') || finalCats.includes('timing_windows');
  const maxSpanDays = hasTransitsOrWindows ? 1096 : 3653;
  const maxSpanMs = maxSpanDays * 86_400_000;
  if (eMs - sMs > maxSpanMs) {
    eMs = sMs + maxSpanMs;
    notes.push(
      `Capped query span to ${hasTransitsOrWindows ? '3 years (1096d)' : '10 years (3653d)'}.`,
    );
  }

  const startDateIso = toIsoDay(new Date(sMs));
  const endDateIso = toIsoDay(new Date(eMs));

  const cleanedReplies = Array.isArray(raw.suggested_replies)
    ? raw.suggested_replies
        .filter((x): x is string => typeof x === 'string' && x.trim().length >= 3)
        .map(x => sanitizeLlmOutput(x).trim().slice(0, 45))
        .slice(0, 4)
    : undefined;

  const sortedCats = [...finalCats].sort();
  const dedupeKey = `${action}:${sortedCats.join(',')}:${startDateIso}:${endDateIso}:${vargaNum}`;

  return {
    action,
    categories: finalCats,
    startDateIso,
    endDateIso,
    dateFilterRequested: explicitDateAttempted,
    dateClampedNote: notes.length > 0 ? notes.join(' ') : null,
    vargaNum,
    topic: raw.topic,
    moreNeeded: Boolean(raw.more_needed),
    clarifyReply: raw.clarify_reply ? sanitizeLlmOutput(raw.clarify_reply) : undefined,
    suggestedReplies: cleanedReplies,
    dedupeKey,
  };
}

/**
 * [UNVERIFIED] Optional advisory concept-to-category hints to boost 350M selector recall.
 * Computed strictly from the CURRENT user message unless referential cues exist
 * ("Pick from...", "what about then", "that idea") so meta/thanks turns never inherit stale hints.
 * Tagged [Unverified] and gated under Section 3.3 Jyotish reviewer checklist before public release.
 */
const HINT_RULES: ReadonlyArray<{
  re: RegExp;
  cats: DataCategoryId[];
}> = [
  { re: /\b(?:dob|date\s+of\s+birth|birth\s*(?:date|time|place|details)|born|janam\s*tarikh|remind\s+me\s+where)\b/i, cats: ['profile'] },
  { re: /\b(?:moon\s*sign|nakshatra|pada|janma\s*rashi)\b/i, cats: ['moon_nakshatra'] },
  { re: /\b(?:repair\s*shop|mechanic|business|job|career|naukri|vyapar|profession|work|engineering|software|ai\b|full\s*stack|product\s+management|cybersecurity|teaching|freelancing)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d10', 'strengths'] },
  { re: /\b(?:study|studies|education|college|degree|master'?s|padhai|vidya|ai|math|commerce|accounts|arts|learn|d24|siddhamsha)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d24'] },
  { re: /\b(?:marriage|marry|shadi|partner|spouse|relationship|love|d9|navamsha|mangal|manglik|kuja)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d9', 'yogas_doshas'] },
  { re: /\b(?:wealth|money|finance|finances|income|paise|savings|salary|d2|hora)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d2', 'strengths'] },
  { re: /\b(?:house|home|property|real\s*estate|relocat\w*|abroad|visa|overseas|settlement|settle|foreign|d4)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d4'] },
  { re: /\b(?:children|child|kids|family|parenting|d7)\b/i, cats: ['d1_chart', 'lords_aspects', 'varga_d7'] },
  { re: /\b(?:yoga|dosha|gajakesari|kaal\s*sarp|manglik)\b/i, cats: ['yogas_doshas', 'd1_chart'] },
  { re: /\b(?:shadbala|ashtakavarga|sav|bav|strongest\s*planet|strength)\b/i, cats: ['strengths', 'd1_chart'] },
  { re: /\b(?:panchang|panchanga|tithi|vara|today'?s\s+energy|lease)\b/i, cats: ['panchanga', 'moon_nakshatra'] },
  { re: /\b(?:sade\s*sati|dhaiya|ashtama\s*shani)\b/i, cats: ['sade_sati', 'moon_nakshatra'] },
  { re: /\b(?:when|kab|20\d{2}|19\d{2}|next\s+year|this\s+year|last\s+year|soon|timing|dasha|mahadasha|antardasha|transit|gochara|jupiter\s+moving|saturn\s+moving)\b/i, cats: ['dasha', 'transits', 'moon_nakshatra', 'timing_windows'] },
];

const NON_ASTRO_OR_META_RE =
  /^\s*(?:thanks|thank\s+you|ok|okay|what'?s\s+my\s+last\s+question|what\s+was\s+my\s+last\s+question|what\s+is\s+my\s+last\s+question|what\s+do\s+you\s+think\??|hmm\b|python|biryani|recipe|cricket)/i;

const REFERENTIAL_HINT_RE =
  /\b(?:pick\s+(?:from|form)|choose\s+from|which\s+of\s+(?:these|those)|that\s+idea|what\s+about\s+(?:then|jupiter|saturn|a\s+regular\s+job)|and\s+(?:20\d{2}|if\s+i))\b/i;

export function suggestCategoryHints(
  currentQuestion: string,
  priorUserQuestion?: string | null,
): DataCategoryId[] {
  const q = currentQuestion.trim();
  if (!q || NON_ASTRO_OR_META_RE.test(q) || /^whats?\s+my\s+last\s+question/i.test(q)) {
    return ['none'];
  }

  const hits = new Set<DataCategoryId>();
  const scan = (txt: string) => {
    for (const rule of HINT_RULES) {
      if (rule.re.test(txt)) {
        for (const c of rule.cats) hits.add(c);
      }
    }
  };
  scan(q);

  if (REFERENTIAL_HINT_RE.test(q) && priorUserQuestion) {
    scan(priorUserQuestion);
  }

  if (hits.size === 0) return ['none'];
  return Array.from(hits).slice(0, MAX_CATEGORIES_PER_ROUND);
}

export interface CategoryFetchOutput {
  fetchedLines: string[];
  fetchedText: string;
  factsDelta: StructuredBriefFacts & {
    allowedYearsRange?: { minYear: number; maxYear: number; enforced: boolean };
    allowDashaDetails: boolean;
    allowTransits: boolean;
    allowDailyPhases: boolean;
    allowPercentages: boolean;
    requiredProfileAnchors: string[];
  };
}

function isoToJdUt(isoDay: string): number {
  const ms = Date.parse(`${isoDay}T12:00:00.000Z`);
  return ms / 86_400_000 + 2440587.5;
}

function collectDashaPeriodsInRange(
  vim: PredictionInputPayload['dashaSystems']['vimshottari'],
  startJd: number,
  endJd: number,
): {
  mdLine: string | null;
  subLines: string[];
  planets: string[];
  years: number[];
  windows: StructuredBriefFacts['windows'];
} {
  const planets = new Set<string>();
  const years = new Set<number>();
  const windows: StructuredBriefFacts['windows'] = [];
  const mdSummaries: string[] = [];
  const adSummaries: string[] = [];
  const pdSummaries: string[] = [];

  const pushDates = (p: SerializedDashaPeriod, kind: string) => {
    planets.add(p.planet);
    if (p.startUtcIso) years.add(Number(p.startUtcIso.slice(0, 4)));
    if (p.endUtcIso) years.add(Number(p.endUtcIso.slice(0, 4)));
    if (p.startUtcIso && p.endUtcIso) {
      windows.push({
        id: `${kind}_${p.id}`,
        startIso: p.startUtcIso.slice(0, 10),
        endIso: p.endUtcIso.slice(0, 10),
        polarity: 'neutral',
        planets: [p.planet],
        signs: [],
        eventType: kind,
      });
    }
  };

  for (const md of vim.mahadashas) {
    if (md.endJd <= startJd || md.startJd >= endJd) continue;
    pushDates(md, 'dasha_mahadasha');
    const sDate = md.startUtcIso ? md.startUtcIso.slice(0, 10) : '';
    const eDate = md.endUtcIso ? md.endUtcIso.slice(0, 10) : '';
    mdSummaries.push(`${md.planet} MD (${sDate} to ${eDate})`);

    for (const ad of md.children ?? []) {
      if (ad.endJd <= startJd || ad.startJd >= endJd) continue;
      pushDates(ad, 'dasha_antardasha');
      adSummaries.push(
        `${md.planet}-${ad.planet} AD (${ad.startUtcIso?.slice(0, 10) ?? ''} to ${ad.endUtcIso?.slice(0, 10) ?? ''})`,
      );
      for (const pd of ad.children ?? []) {
        if (pd.endJd <= startJd || pd.startJd >= endJd) continue;
        pushDates(pd, 'dasha_pratyantar');
        if (pdSummaries.length < 6) {
          pdSummaries.push(
            `${pd.planet} PD (to ${formatUnambiguousDate(pd.endUtcIso?.slice(0, 10) ?? '')})`,
          );
        }
      }
    }
  }

  const subLines: string[] = [];
  if (adSummaries.length > 0) subLines.push(`Antardasha: ${adSummaries.slice(0, 3).join('; ')}`);
  if (pdSummaries.length > 0) subLines.push(`Pratyantar shifts: ${pdSummaries.join('; ')}`);

  return {
    mdLine: mdSummaries.length > 0 ? mdSummaries.slice(0, 2).join('; ') : null,
    subLines,
    planets: Array.from(planets),
    years: Array.from(years).filter(Number.isFinite),
    windows,
  };
}

/**
 * Authoritative deterministic engine executor for one validated CategoryRequest.
 * Reads strictly from PredictionInputPayload + pure TS engine helpers (0 LLM).
 */
export function executeCategoryFetch(params: {
  request: ValidatedCategoryRequest;
  profile: KundliProfile | null | undefined;
  payload: PredictionInputPayload;
  todayDate?: Date;
}): CategoryFetchOutput {
  const { request, profile, payload } = params;
  const todayIso = (params.todayDate ?? new Date()).toISOString().slice(0, 10);
  const tobUnknown =
    !payload.houses.natalHouseFrameReliable ||
    profile?.birthTimeConfidence === 'unknown';

  const allowedPlanets = new Set<string>();
  const allowedSigns = new Set<string>();
  const allowedHouses = new Set<number>();
  const allowedYearSet = new Set<number>();
  const planetSign: StructuredBriefFacts['planetSign'] = {};
  const planetHouse: StructuredBriefFacts['planetHouse'] = {};
  const planetRulesHouses: Record<string, number[]> = {};
  const vargaPlanetSigns: Record<string, string[]> = {};
  const vargaPlanetHouses: Record<string, number[]> = {};
  const ascendantSigns: string[] = [];
  const houseSigns: string[] = [];
  const windows: StructuredBriefFacts['windows'] = [];
  const requiredProfileAnchors: string[] = [];

  // Baseline Chart-Only Digest facts are ALWAYS grounded (DOB/place/Lagna/D1 planets — ZERO Dasha!)
  const dobIso = profile?.dateOfBirth || payload.birthData.dateNormalizedIso || '';
  const dobYearM = dobIso.match(/\b(19\d{2}|20\d{2})\b/);
  if (dobYearM) allowedYearSet.add(Number(dobYearM[1]));
  const baselineNormDob = payload.birthData.dateNormalizedIso;
  if (baselineNormDob && /^\d{4}-\d{2}-\d{2}$/.test(baselineNormDob)) {
    windows.push({
      id: 'birth_dob',
      startIso: baselineNormDob,
      endIso: baselineNormDob,
      polarity: 'neutral',
      planets: [],
      signs: [],
      eventType: 'birth',
    });
  }

  if (!tobUnknown && payload.houses.ascendant) {
    allowedSigns.add(payload.houses.ascendant.signName);
    ascendantSigns.push(payload.houses.ascendant.signName);
    for (let i = 1; i <= 12; i++) allowedHouses.add(i);
    for (const hl of payload.houses.wholeSignHouseLords ?? []) {
      houseSigns.push(hl.signName);
      if (!planetRulesHouses[hl.lordPlanet]) planetRulesHouses[hl.lordPlanet] = [];
      if (!planetRulesHouses[hl.lordPlanet].includes(hl.house)) {
        planetRulesHouses[hl.lordPlanet].push(hl.house);
      }
    }
  }

  for (const p of payload.planetaryPositions) {
    allowedPlanets.add(p.name);
    if (p.signName) allowedSigns.add(p.signName);
    planetSign[p.name] = { natal: p.signName };
    planetHouse[p.name] = { natal: tobUnknown ? null : p.wholeSignHouse };
    if (!tobUnknown && p.wholeSignHouse) allowedHouses.add(p.wholeSignHouse);
  }

  const fetchedLines: string[] = [];
  if (request.dateClampedNote) {
    fetchedLines.push(`Note: ${request.dateClampedNote}`);
  }

  let allowDashaDetails = false;
  let allowTransits = false;
  let allowDailyPhases = false;

  const dashaLevelPlanet = { md: '', ad: '', pd: '', sd: undefined as string | undefined };
  const dashaLevelEndDate = {
    md: undefined as string | undefined,
    ad: undefined as string | undefined,
    pd: undefined as string | undefined,
  };

  for (const cat of request.categories) {
    if (cat === 'profile') {
      const name = profile?.name?.trim() || 'Native';
      const formattedDob = formatUnambiguousDate(dobIso);
      const timeStr = tobUnknown
        ? 'Birth time unknown'
        : profile?.timeOfBirth || payload.birthData.timeNormalizedIso;
      const placeStr = profile?.birthplace || 'Unknown birthplace';
      const tz = profile?.timezone || payload.birthData.timezoneIana || 'UTC';
      fetchedLines.push(
        `Profile: Name ${name} | DOB ${formattedDob} | Time ${timeStr} (${tz}) | Birthplace ${placeStr}`,
      );
      if (formattedDob) requiredProfileAnchors.push(formattedDob);
      const normIso = payload.birthData.dateNormalizedIso;
      if (normIso && /^\d{4}-\d{2}-\d{2}$/.test(normIso)) {
        windows.push({
          id: 'birth_dob',
          startIso: normIso,
          endIso: normIso,
          polarity: 'neutral',
          planets: [],
          signs: [],
          eventType: 'birth',
        });
      }
      if (placeStr && placeStr !== 'Unknown birthplace') {
        requiredProfileAnchors.push(placeStr);
      }
    } else if (cat === 'moon_nakshatra') {
      const moon = payload.planetaryPositions.find(p => p.name === 'Moon');
      if (moon) {
        fetchedLines.push(
          `Natal Moon: ${moon.signName ?? 'Unknown'} sign, ${moon.nakshatraName ?? 'Unknown'} Nakshatra Pada ${moon.pada ?? '?'} (lord ${moon.nakshatraLord ?? '?'})`,
        );
      }
    } else if (cat === 'd1_chart') {
      const items = payload.planetaryPositions.map(p => {
        const housePart = !tobUnknown && p.wholeSignHouse ? ` House ${p.wholeSignHouse}` : '';
        const dignPart =
          p.dignity === 'Exalted'
            ? ', exalted'
            : p.dignity === 'Own Sign' || p.dignity === 'Moolatrikona'
            ? ', own sign'
            : p.dignity === 'Debilitated'
            ? ', challenging dignity'
            : '';
        const retroPart = p.isRetrograde ? ', retrograde' : '';
        return `${p.name} in ${p.signName ?? '?'}${housePart}${dignPart}${retroPart}`;
      });
      fetchedLines.push(`D1 Placements: ${items.join('; ')}.`);
    } else if (cat === 'lords_aspects') {
      if (tobUnknown) {
        fetchedLines.push(
          'Lords & Aspects: Birth time unknown, so Lagna-based house lords are omitted.',
        );
      } else {
        const lordSummary = (payload.houses.wholeSignHouseLords ?? [])
          .filter(h => [1, 2, 4, 5, 6, 7, 9, 10, 11].includes(h.house))
          .map(h => {
            const p = payload.planetaryPositions.find(x => x.name === h.lordPlanet);
            return `H${h.house} lord ${h.lordPlanet} in H${p?.wholeSignHouse ?? '?'} (${p?.signName ?? '?'})`;
          });
        const keyAspects = (payload.aspects?.grahaDrishti ?? [])
          .filter(a => ['Jupiter', 'Saturn', 'Mars', 'Venus', 'Mercury'].includes(a.fromPlanet))
          .slice(0, 6)
          .map(a => `${a.fromPlanet} aspects H${a.toHouse} (${a.toSign})`);
        fetchedLines.push(`House Lords: ${lordSummary.join('; ')}.`);
        if (keyAspects.length > 0) {
          fetchedLines.push(`Graha Aspects: ${keyAspects.join('; ')}.`);
        }
      }
    } else if (cat.startsWith('varga_')) {
      const vNum =
        cat === 'varga_other'
          ? request.vargaNum
          : Number(cat.replace('varga_d', ''));
      const vKey = `D${vNum}`;
      const varga = payload.divisionalCharts[vKey];
      if (varga) {
        const lagnaSafe =
          !tobUnknown &&
          varga.houseAssignmentsReliable &&
          !varga.ascendantUncertaintyGate.suppressed &&
          varga.ascendant;
        if (lagnaSafe && varga.ascendant) {
          ascendantSigns.push(varga.ascendant.signName);
          allowedSigns.add(varga.ascendant.signName);
        }
        const placements: string[] = [];
        for (const vp of varga.planets) {
          if (!vp.planetVargaSignReliable || !vp.signName) continue;
          allowedPlanets.add(vp.name);
          allowedSigns.add(vp.signName);
          if (!vargaPlanetSigns[vp.name]) vargaPlanetSigns[vp.name] = [];
          if (!vargaPlanetSigns[vp.name].includes(vp.signName)) {
            vargaPlanetSigns[vp.name].push(vp.signName);
          }
          if (lagnaSafe && vp.house) {
            allowedHouses.add(vp.house);
            if (!vargaPlanetHouses[vp.name]) vargaPlanetHouses[vp.name] = [];
            if (!vargaPlanetHouses[vp.name].includes(vp.house)) {
              vargaPlanetHouses[vp.name].push(vp.house);
            }
          }
          placements.push(
            `${vp.name} in ${vp.signName}${lagnaSafe && vp.house ? ` (H${vp.house})` : ''}`,
          );
        }
        const header = lagnaSafe && varga.ascendant
          ? `${vKey} (${varga.title}) rising in ${varga.ascendant.signName}`
          : `${vKey} (${varga.title}) planetary signs`;
        fetchedLines.push(`${header}: ${placements.slice(0, 7).join(', ')}.`);
      }
    } else if (cat === 'yogas_doshas') {
      const activeYogas = payload.yogas.filter(y => y.present).map(y => y.name);
      const doshas = payload.doshas.map(d => `${d.name}: ${d.statusLabel}`);
      fetchedLines.push(
        `Yogas: ${activeYogas.length > 0 ? activeYogas.slice(0, 5).join(', ') : 'None major active'}. Doshas: ${doshas.slice(0, 4).join('; ') || 'None noted'}.`,
      );
    } else if (cat === 'strengths') {
      const sb = [...(payload.planetaryStrengths ?? [])]
        .sort((a, b) => b.rupas - a.rupas)
        .slice(0, 4)
        .map(s => `${s.planet} ${s.rupas.toFixed(2)} rupas (${s.status})`);
      const sav = !tobUnknown && payload.ashtakavarga?.savByHouse
        ? [1, 2, 5, 7, 10, 11]
            .map(h => `H${h}=${payload.ashtakavarga!.savByHouse![h - 1]}`)
            .join(', ')
        : null;
      if (sb.length > 0) fetchedLines.push(`Shadbala Top: ${sb.join(', ')}.`);
      if (sav) fetchedLines.push(`Ashtakavarga SAV: ${sav}.`);
    } else if (cat === 'dasha' || cat === 'timing_windows') {
      allowDashaDetails = true;
      const startJd = isoToJdUt(request.startDateIso);
      const endJd = isoToJdUt(request.endDateIso);
      const midJd = (startJd + endJd) / 2;
      const moon = payload.planetaryPositions.find(p => p.name === 'Moon');
      const vim =
        moon &&
        Number.isFinite(moon.lonDeg) &&
        payload.birthData.jdUt1
          ? resolveVimshottariForTargetDate({
              moonLonSidereal: moon.lonDeg as number,
              birthJdUt: payload.birthData.jdUt1,
              targetJdUt: midJd,
            })
          : payload.dashaSystems.vimshottari;

      const chain = vim.activeChainAtTarget;
      if (chain) {
        dashaLevelPlanet.md = chain.md;
        dashaLevelPlanet.ad = chain.ad;
        dashaLevelPlanet.pd = chain.pd;
        dashaLevelEndDate.md = chain.mdEndUtcIso?.slice(0, 10);
        dashaLevelEndDate.ad = chain.adEndUtcIso?.slice(0, 10);
        dashaLevelEndDate.pd = chain.pdEndUtcIso?.slice(0, 10);
        for (const p of [chain.md, chain.ad, chain.pd]) {
          if (p) allowedPlanets.add(p);
        }
        for (const iso of [chain.mdEndUtcIso, chain.adEndUtcIso, chain.pdEndUtcIso]) {
          if (iso) allowedYearSet.add(Number(iso.slice(0, 4)));
        }
      }

      const ranged = collectDashaPeriodsInRange(vim, startJd, endJd);
      for (const p of ranged.planets) allowedPlanets.add(p);
      for (const y of ranged.years) allowedYearSet.add(y);
      windows.push(...ranged.windows);
      allowedYearSet.add(Number(request.startDateIso.slice(0, 4)));
      allowedYearSet.add(Number(request.endDateIso.slice(0, 4)));

      if (ranged.mdLine) {
        fetchedLines.push(
          `Vimshottari (${request.startDateIso} to ${request.endDateIso}): ${ranged.mdLine}. ${ranged.subLines.join(' ')}`,
        );
      } else if (chain) {
        fetchedLines.push(
          `Vimshottari at target: ${chain.md} MD -> ${chain.ad} AD -> ${chain.pd} PD (AD ends ${formatUnambiguousDate(chain.adEndUtcIso?.slice(0, 10) ?? '')}).`,
        );
      }
      const activeYogini = payload.dashaSystems.yogini.find(y => y.active);
      if (activeYogini && cat === 'dasha') {
        allowedPlanets.add(activeYogini.lord);
        fetchedLines.push(
          `Yogini Dasha active: ${activeYogini.yogini} (${activeYogini.lord}, ${activeYogini.rangeDisplay}).`,
        );
      }
    }
    if (cat === 'transits' || cat === 'timing_windows') {
      allowTransits = true;
      const startMsReq = Date.parse(`${request.startDateIso}T12:00:00.000Z`);
      const endMsReq = Date.parse(`${request.endDateIso}T12:00:00.000Z`);
      const todayMsReq = Date.parse(`${todayIso}T12:00:00.000Z`);
      const spanMsReq = Math.abs(endMsReq - startMsReq);
      const farRange =
        spanMsReq > 60 * 86_400_000 ||
        (request.dateFilterRequested && Math.abs(startMsReq - todayMsReq) > 14 * 86_400_000);
      if (payload.gochara) {
        const planetFilter = farRange
          ? ['Jupiter', 'Saturn', 'Rahu', 'Ketu']
          : ['Jupiter', 'Saturn', 'Rahu', 'Ketu', 'Sun', 'Mars', 'Venus', 'Mercury'];
        const keyTransits = payload.gochara.transits
          .filter(t => planetFilter.includes(t.planet))
          .slice(0, farRange ? 4 : 6);
        for (const t of keyTransits) {
          allowedPlanets.add(t.planet);
          allowedSigns.add(t.currentSign);
          allowedHouses.add(t.houseFromMoon);
          if (!planetSign[t.planet]) planetSign[t.planet] = { natal: null };
          planetSign[t.planet].transit = t.currentSign;
          if (!planetHouse[t.planet]) planetHouse[t.planet] = { natal: null };
          planetHouse[t.planet].transitFromMoon = t.houseFromMoon;
        }
        fetchedLines.push(
          `${farRange ? 'Slow Planet Positions in Range' : 'Gochara Transits'}: ${keyTransits
            .map(
              t =>
                `${t.planet} in ${t.currentSign} (${t.houseFromMoon}th from Moon${t.vedhaBlocked ? ', Vedha' : ''})`,
            )
            .join('; ')}.`,
        );
      }
      if (payload.transitEvents?.ingresses?.length) {
        const inWin = payload.transitEvents.ingresses.filter(ing => {
          const d = ing.utcIso.slice(0, 10);
          return d >= request.startDateIso && d <= request.endDateIso;
        });
        const useIng = inWin.length > 0 ? inWin.slice(0, 4) : payload.transitEvents.ingresses.slice(0, 3);
        for (const ing of useIng) {
          const toSign = SIGNS[ing.toSignIndex] ?? '';
          if (toSign) allowedSigns.add(toSign);
          const yr = Number(ing.utcIso.slice(0, 4));
          if (Number.isFinite(yr)) allowedYearSet.add(yr);
          windows.push({
            id: `ingress_${ing.planet}_${ing.utcIso.slice(0, 10)}`,
            startIso: ing.utcIso.slice(0, 10),
            endIso: ing.utcIso.slice(0, 10),
            polarity: 'neutral',
            planets: [ing.planet],
            signs: toSign ? [toSign] : [],
            eventType: 'ingress',
          });
        }
        if (useIng.length > 0) {
          fetchedLines.push(
            `Transit Shifts: ${useIng
              .map(i => `${i.planet} enters ${SIGNS[i.toSignIndex]} on ${formatUnambiguousDate(i.utcIso.slice(0, 10))}`)
              .join('; ')}.`,
          );
        }
      }
    } else if (cat === 'sade_sati') {
      allowTransits = true;
      const ss = payload.gochara?.sadeSati?.phase ?? 'Inactive';
      const satPhaseKind = payload.gochara?.saturnPhase?.kind ?? ss;
      const satTransit = payload.gochara?.transits.find(t => t.planet === 'Saturn');
      if (satTransit) {
        allowedSigns.add(satTransit.currentSign);
        if (planetSign.Saturn) planetSign.Saturn.transit = satTransit.currentSign;
      }
      fetchedLines.push(
        `Saturn Phase: Sade Sati is ${satPhaseKind}${satTransit ? ` (transiting ${satTransit.currentSign}, H${satTransit.houseFromMoon} from Moon)` : ''}.`,
      );
    } else if (cat === 'panchanga') {
      allowDailyPhases = true;
      const p = payload.panchanga?.observerCurrent ?? payload.panchanga?.birth;
      if (p) {
        fetchedLines.push(
          `Panchanga: Tithi ${p.tithi}, Nakshatra ${p.nakshatra}, Yoga ${p.yoga}, Karana ${p.karana}, Vara ${p.vara}.`,
        );
      }
      if (payload.gochara) {
        fetchedLines.push(
          `Lunar Rhythm: Tarabala ${payload.gochara.tarabala.taraName} (${payload.gochara.tarabala.favorable ? 'Favorable' : 'Caution'}), Chandrabala H${payload.gochara.chandrabala.houseFromNatalMoon}.`,
        );
      }
    }
  }

  for (const yr of [
    Number(todayIso.slice(0, 4)),
    Number(todayIso.slice(0, 4)) + 1,
  ]) {
    allowedYearSet.add(yr);
  }

  // Ensure standard sign lordships for allowed signs when lords_aspects requested
  if (request.categories.includes('lords_aspects')) {
    for (let i = 0; i < SIGNS.length; i++) {
      if (allowedSigns.has(SIGNS[i]) && !PLANET_NAMES.includes(SIGN_LORDS[i] as (typeof PLANET_NAMES)[number])) {
        // noop
      }
    }
  }

  return {
    fetchedLines,
    fetchedText: fetchedLines.join('\n'),
    factsDelta: {
      todayIso,
      planetSign,
      planetHouse,
      planetRulesHouses,
      dashaLevelPlanet,
      dashaLevelEndDate,
      sadeSatiPhase: payload.gochara?.sadeSati?.phase ?? 'Inactive',
      saturnPhaseKind: payload.gochara?.saturnPhase?.kind ?? 'Inactive',
      windows,
      allowedPlanets,
      allowedSigns,
      allowedHouses,
      allowedYearSet,
      ascendantSigns,
      houseSigns,
      vargaPlanetSigns,
      vargaPlanetHouses,
      allowedYearsRange: request.dateFilterRequested
        ? {
            minYear: Number(request.startDateIso.slice(0, 4)),
            maxYear: Number(request.endDateIso.slice(0, 4)),
            enforced: true,
          }
        : undefined,
      allowDashaDetails,
      allowTransits,
      allowDailyPhases,
      allowPercentages: false,
      requiredProfileAnchors,
    },
  };
}

/**
 * Dynamically derives PredictionCard "Why this reading?" scope strictly from
 * the exact categories fetched during the Category Loop (Section 4.9).
 */
export function computeDynamicEvidenceUiMeta(params: {
  categoriesFetched: ReadonlyArray<DataCategoryId>;
  isClarify?: boolean;
  isSafety?: boolean;
  spanDays?: number;
  isComparison?: boolean;
  unsupportedReason?: string;
}): {
  resolvedType: 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E';
  packsUsed: string[];
  hideDrawer: boolean;
  showBirthDetailsCaption: boolean;
  showComparisonBasisOnly?: boolean;
  isSafetyTurn?: boolean;
  horizonDays?: number;
} {
  const { categoriesFetched, isClarify, isSafety, spanDays, isComparison, unsupportedReason } =
    params;
  if (isSafety) {
    return {
      resolvedType: 'SAFETY',
      packsUsed: [],
      hideDrawer: true,
      showBirthDetailsCaption: false,
      isSafetyTurn: true,
      horizonDays: 0,
    };
  }
  const nonNone = categoriesFetched.filter(c => c !== 'none');
  if (isClarify || nonNone.length === 0) {
    return {
      resolvedType: 'B',
      packsUsed: [],
      hideDrawer: true,
      showBirthDetailsCaption: false,
      horizonDays: 0,
    };
  }
  const profileOnly = nonNone.every(c => c === 'profile');
  if (profileOnly) {
    return {
      resolvedType: 'A',
      packsUsed: ['profile'],
      hideDrawer: true,
      showBirthDetailsCaption: true,
      horizonDays: 0,
    };
  }
  if (unsupportedReason) {
    return {
      resolvedType: 'E',
      packsUsed: [...nonNone],
      hideDrawer: !isComparison,
      showBirthDetailsCaption: false,
      showComparisonBasisOnly: Boolean(isComparison),
      horizonDays: 0,
    };
  }
  const hasDaily =
    nonNone.includes('panchanga') || nonNone.includes('sade_sati');
  if (hasDaily) {
    return {
      resolvedType: 'D',
      packsUsed: [...nonNone],
      hideDrawer: false,
      showBirthDetailsCaption: false,
      horizonDays: Math.min(7, Math.max(1, spanDays ?? 1)),
    };
  }
  const hasTiming =
    nonNone.includes('dasha') ||
    nonNone.includes('transits') ||
    nonNone.includes('timing_windows');
  if (hasTiming) {
    return {
      resolvedType: 'C',
      packsUsed: [...nonNone],
      hideDrawer: false,
      showBirthDetailsCaption: false,
      horizonDays: Math.max(8, spanDays ?? 365),
    };
  }
  return {
    resolvedType: 'B',
    packsUsed: [...nonNone],
    hideDrawer: false,
    showBirthDetailsCaption: false,
    horizonDays: 0,
  };
}
