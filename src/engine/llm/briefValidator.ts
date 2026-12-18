import { PLANET_NAMES, SIGN_LORDS, SIGNS } from '../../data/astroConstants';
import { StructuredPredictionReport } from '../../types/prediction';
import {
  FINANCE_BANNED_TERMS,
  HEALTH_BANNED_TERMS,
} from '../predictionTemplates';
import {
  AnswerBrief,
  formatCalendarDate,
  StructuredBriefFacts,
} from './answerBriefBuilder';
import type { ScopedStructuredBriefFacts } from './contextPackBuilder';
import {
  ReplyValidationIssue,
  ReplyValidationResult,
} from './chatGenerationPipeline';
import { sanitizeLlmOutput, splitSentencesSafe } from './outputSanitizer';

const DAY_MS = 86_400_000;

const MONTH_INDEX_BY_TOKEN: Readonly<Record<string, number>> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

interface DateInterval {
  minMs: number;
  maxMs: number;
  label: string;
  kind: 'exact' | 'month_year' | 'bare_month' | 'relative';
}

function isoToUtcMs(iso: string): number {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function daysInMonthUtc(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

function parseSentencePlanets(sentence: string): string[] {
  const found: string[] = [];
  for (const p of PLANET_NAMES) {
    const re = new RegExp(`\\b${p}\\b`, 'i');
    if (re.test(sentence)) found.push(p);
  }
  return found;
}

function parseSentenceSigns(sentence: string): string[] {
  const found: string[] = [];
  for (const s of SIGNS) {
    const re = new RegExp(`\\b${s}\\b`, 'i');
    if (re.test(sentence)) found.push(s);
  }
  return found;
}

export interface GeneralValidationOptions {
  isConversationalDirect?: boolean;
  isGeneralLoop?: boolean;
  allowPercentages?: boolean;
  allowDashaDetails?: boolean;
  allowTransits?: boolean;
  allowDailyPhases?: boolean;
  allowedYearsRange?: { minYear: number; maxYear: number; enforced: boolean };
  requiredProfileAnchors?: string[];
  expectedLastQuestion?: string | null;
  unsupportedReason?: 'percentage' | 'lottery' | 'medical' | 'stock_pick';
}

const EXPLICIT_VARGA_LABEL_RE =
  /\b(?:D(?:[2-9]|[1-5][0-9]|60)|Navamsha|Dashamsha|Siddhamsha|Hora|Chaturthamsha|Saptamsha|Dwadashamsha|divisional)\b/i;

export const SHORT_VALID_TAIL_WORDS = new Set([
  'is', 'am', 'be', 'do', 'go', 'me', 'us', 'my', 'in', 'on', 'to', 'at', 'by',
  'of', 'or', 'up', 'no', 'so', 'we', 'he', 'it', 'as', 'you', 'way', 'job',
  'fit', 'sun', 'moon', 'mars', 'rahu', 'ketu', 'day', 'age', 'life', 'work',
  'home', 'love', 'mind', 'rest', 'gain', 'loss', 'role', 'path', 'arts', 'tech',
  'care', 'step', 'plan', 'pace', 'time', 'now', 'soon', 'well', 'good', 'best',
  'here', 'both', 'leo', 'ai', 'data', 'code', 'law', 'math', 'own', 'fast', 'slow',
]);

function parseSentenceHouses(sentence: string): number[] {
  const found = new Set<number>();
  const re =
    /\b(?:House|Bhava|H)\s*(1[0-2]|[1-9])\b|\b(1[0-2]|[1-9])(?:st|nd|rd|th)\s+(?:house|bhava|lord)\b|\b(?:in|of|from|aspect(?:ing|s)?|occup(?:ies|ying)?|ruling|lords?|entering)\s+(?:the\s+)?(1[0-2]|[1-9])(?:st|nd|rd|th)\b(?!\s+(?:of|century|percent|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|day|month|year)\b)/gi;
  for (const m of sentence.matchAll(re)) {
    const h = Number(m[1] ?? m[2] ?? m[3]);
    if (h >= 1 && h <= 12) found.add(h);
  }
  return Array.from(found);
}

function extractFactAnchorDates(facts: StructuredBriefFacts): Array<{
  minMs: number;
  maxMs: number;
  iso: string;
  planets: string[];
  eventType: string;
}> {
  const anchors: Array<{
    minMs: number;
    maxMs: number;
    iso: string;
    planets: string[];
    eventType: string;
  }> = [];

  for (const w of facts.windows) {
    const sMs = isoToUtcMs(w.startIso);
    const eMs = isoToUtcMs(w.endIso);
    if (Number.isFinite(sMs) && Number.isFinite(eMs)) {
      anchors.push({
        minMs: Math.min(sMs, eMs),
        maxMs: Math.max(sMs, eMs),
        iso: w.endIso,
        planets: w.planets,
        eventType: w.eventType,
      });
    }
  }

  const dashaEntries: Array<[string | undefined, string]> = [
    [facts.dashaLevelEndDate.md, facts.dashaLevelPlanet.md],
    [facts.dashaLevelEndDate.ad, facts.dashaLevelPlanet.ad],
    [facts.dashaLevelEndDate.pd, facts.dashaLevelPlanet.pd],
    [facts.dashaLevelEndDate.sd, facts.dashaLevelPlanet.sd ?? ''],
  ];
  for (const [iso, pl] of dashaEntries) {
    if (!iso) continue;
    const ms = isoToUtcMs(iso);
    if (Number.isFinite(ms)) {
      anchors.push({
        minMs: ms,
        maxMs: ms,
        iso,
        planets: pl ? [pl] : [],
        eventType: 'dasha_shift',
      });
    }
  }

  const todayMs = isoToUtcMs(facts.todayIso);
  if (Number.isFinite(todayMs)) {
    anchors.push({
      minMs: todayMs,
      maxMs: todayMs,
      iso: facts.todayIso,
      planets: [],
      eventType: 'today',
    });
  }

  return anchors;
}

function intervalsOverlapWithTol(
  aMin: number,
  aMax: number,
  bMin: number,
  bMax: number,
  tolDays: number,
): boolean {
  const tolMs = tolDays * DAY_MS;
  return aMax + tolMs >= bMin && aMin - tolMs <= bMax;
}

function extractDateIntervalsFromSentence(
  sentence: string,
  todayIso: string,
): {
  intervals: DateInterval[];
  standaloneYears: number[];
} {
  const intervals: DateInterval[] = [];
  const consumedSpans: Array<[number, number]> = [];
  const todayMs = isoToUtcMs(todayIso);
  const todayDate = new Date(todayMs);
  const todayYear = todayDate.getUTCFullYear();
  const todayMonth0 = todayDate.getUTCMonth();

  const overlapsConsumed = (start: number, end: number) =>
    consumedSpans.some(([s, e]) => start < e && end > s);

  // 1a. ISO YYYY-MM-DD
  for (const m of sentence.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    consumedSpans.push([start, end]);
    intervals.push({ minMs: ms, maxMs: ms, label: m[0], kind: 'exact' });
  }

  // 1b. DD Mon YYYY (e.g. 25 Feb 2027, 3 June 2027)
  for (const m of sentence.matchAll(
    /\b([0-3]?\d)\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/gi,
  )) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    const mon0 = MONTH_INDEX_BY_TOKEN[m[2].toLowerCase()];
    if (mon0 === undefined) continue;
    const ms = Date.UTC(Number(m[3]), mon0, Number(m[1]), 12);
    consumedSpans.push([start, end]);
    intervals.push({ minMs: ms, maxMs: ms, label: m[0], kind: 'exact' });
  }

  // 1c. Mon DD, YYYY (e.g. February 25, 2027)
  for (const m of sentence.matchAll(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-3]?\d),?\s+(\d{4})\b/gi,
  )) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    const mon0 = MONTH_INDEX_BY_TOKEN[m[1].toLowerCase()];
    if (mon0 === undefined) continue;
    const ms = Date.UTC(Number(m[3]), mon0, Number(m[2]), 12);
    consumedSpans.push([start, end]);
    intervals.push({ minMs: ms, maxMs: ms, label: m[0], kind: 'exact' });
  }

  // 2. Mon YYYY (e.g. Aug 2028, February 2027)
  for (const m of sentence.matchAll(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/gi,
  )) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    const mon0 = MONTH_INDEX_BY_TOKEN[m[1].toLowerCase()];
    const yr = Number(m[2]);
    if (mon0 === undefined) continue;
    consumedSpans.push([start, end]);
    intervals.push({
      minMs: Date.UTC(yr, mon0, 1, 12),
      maxMs: Date.UTC(yr, mon0, daysInMonthUtc(yr, mon0), 12),
      label: m[0],
      kind: 'month_year',
    });
  }

  // 3. Bare Month names (ignore lowercase modal verb "may" unless preceded by month preposition)
  for (const m of sentence.matchAll(
    /\b(?:(in|around|mid|late|early|by|until|through|from|before|after)\s+)?(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b/g,
  )) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    const monthToken = m[2];
    if (monthToken === 'May' && !m[1]) continue;
    const mon0 = MONTH_INDEX_BY_TOKEN[monthToken.toLowerCase()];
    if (mon0 === undefined) continue;
    const yr = mon0 >= todayMonth0 ? todayYear : todayYear + 1;
    consumedSpans.push([start, end]);
    intervals.push({
      minMs: Date.UTC(yr, mon0, 1, 12),
      maxMs: Date.UTC(yr, mon0, daysInMonthUtc(yr, mon0), 12),
      label: monthToken,
      kind: 'bare_month',
    });
  }

  // 4. Relative durations ("in N days/weeks/months/years", "next month", "next year", "over the next N months")
  for (const m of sentence.matchAll(
    /\b(?:in|over\s+the\s+next|for\s+the\s+next|within)\s+(?:about\s+|around\s+)?(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(days?|weeks?|months?|years?)\b/gi,
  )) {
    const rawNum = m[1].toLowerCase();
    const n = WORD_NUMBERS[rawNum] ?? Number(rawNum);
    if (!Number.isFinite(n) || n <= 0) continue;
    const unit = m[2].toLowerCase();
    const mult = unit.startsWith('day')
      ? 1
      : unit.startsWith('week')
      ? 7
      : unit.startsWith('month')
      ? 30.4
      : 365.25;
    const offsetDays = n * mult;
    const tol = Math.max(7, Math.min(45, offsetDays * 0.2));
    const center = todayMs + offsetDays * DAY_MS;
    intervals.push({
      minMs: center - tol * DAY_MS,
      maxMs: center + tol * DAY_MS,
      label: m[0],
      kind: 'relative',
    });
  }

  for (const m of sentence.matchAll(/\bnext\s+(week|month|year)\b/gi)) {
    const unit = m[1].toLowerCase();
    if (unit === 'week') {
      intervals.push({
        minMs: todayMs + 1 * DAY_MS,
        maxMs: todayMs + 14 * DAY_MS,
        label: m[0],
        kind: 'relative',
      });
    } else if (unit === 'month') {
      const nextMon0 = (todayMonth0 + 1) % 12;
      const yr = nextMon0 === 0 ? todayYear + 1 : todayYear;
      intervals.push({
        minMs: Date.UTC(yr, nextMon0, 1, 12),
        maxMs: Date.UTC(yr, nextMon0, daysInMonthUtc(yr, nextMon0), 12),
        label: m[0],
        kind: 'relative',
      });
    } else {
      const ny = todayYear + 1;
      intervals.push({
        minMs: Date.UTC(ny, 0, 1, 12),
        maxMs: Date.UTC(ny, 11, 31, 12),
        label: m[0],
        kind: 'relative',
      });
    }
  }

  const standaloneYears: number[] = [];
  for (const m of sentence.matchAll(/\b(19\d{2}|20\d{2}|21\d{2})\b/g)) {
    standaloneYears.push(Number(m[1]));
  }

  return { intervals, standaloneYears };
}

function buildCorrectionHint(
  issues: ReplyValidationIssue[],
  facts: StructuredBriefFacts,
): string {
  const issueTags = issues
    .slice(0, 4)
    .map(i => `${i.code}: ${i.detail}`)
    .join('; ');

  const planetParts: string[] = [];
  for (const p of Array.from(facts.allowedPlanets)) {
    const ps = facts.planetSign[p];
    const ph = facts.planetHouse[p];
    const rules = facts.planetRulesHouses[p] ?? [];
    const bits: string[] = [];
    if (ps?.natal) bits.push(`natal ${ps.natal}`);
    if (ph?.natal) bits.push(`House ${ph.natal}`);
    if (rules.length > 0) bits.push(`rules House ${rules.join('&')}`);
    if (ps?.transit) {
      const trHouse = ph?.transitFromLagna ?? ph?.transitFromMoon;
      bits.push(
        `transit in ${ps.transit}${trHouse ? ` (House ${trHouse})` : ''}`,
      );
    }
    if (bits.length > 0) planetParts.push(`${p}: ${bits.join(', ')}`);
  }

  const validDates = Array.from(
    new Set([
      formatCalendarDate(facts.todayIso),
      ...facts.windows.map(w => formatCalendarDate(w.endIso)),
      ...[
        facts.dashaLevelEndDate.md,
        facts.dashaLevelEndDate.ad,
        facts.dashaLevelEndDate.pd,
      ]
        .filter((x): x is string => Boolean(x))
        .map(d => formatCalendarDate(d)),
    ]),
  ).filter(Boolean);

  return `Previously rejected for [${issueTags}]. Keep ONLY these facts: Dasha MD=${facts.dashaLevelPlanet.md}, AD=${facts.dashaLevelPlanet.ad}, PD=${facts.dashaLevelPlanet.pd}; ${planetParts.slice(0, 5).join('; ')}; valid dates: ${validDates.join(', ')}.`;
}

function hasUnclosedParens(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

export function validateLlmReplyAgainstBrief(
  rawOrSanitizedReply: string,
  facts: StructuredBriefFacts,
  validateOpts?: GeneralValidationOptions,
): ReplyValidationResult {
  const sanitized = sanitizeLlmOutput(rawOrSanitizedReply);
  const issues: ReplyValidationIssue[] = [];

  // Check 7 (substance, mid-word truncation & banned formatting/claims first)
  const minLengthFloor = validateOpts?.isConversationalDirect ? 18 : 40;
  if (sanitized.length < minLengthFloor) {
    issues.push({ code: 'LOW_QUALITY_TEXT', detail: 'Reply too short' });
  }
  if (hasUnclosedParens(sanitized)) {
    issues.push({ code: 'LOW_QUALITY_TEXT', detail: 'Unclosed parenthesis truncation' });
  }
  const truncatedTail = sanitized.match(/\b(?:and|or|but|with|for|of|the|a|an)\s+([a-z]{1,4})\.$/i);
  const clippedStemTail =
    /\b(?:anch|stren|plac|comm|educ|anal|supp|partn|relat|fami|profe|indivi|benef|compat)\.\s*$/i.test(
      sanitized,
    );
  if (
    clippedStemTail ||
    (truncatedTail && !SHORT_VALID_TAIL_WORDS.has(truncatedTail[1].toLowerCase()))
  ) {
    issues.push({
      code: 'LOW_QUALITY_TEXT',
      detail: `Truncated sentence ending "${clippedStemTail ? sanitized.slice(-16) : truncatedTail?.[0]}"`,
    });
  }
  if (/[\u2012\u2013\u2014\u2015\u2212]/.test(sanitized)) {
    issues.push({ code: 'LOW_QUALITY_TEXT', detail: 'Forbidden dash character remained' });
  }
  const hasExplicitMedicalCancer =
    /\b(?:diagnos\w*|cure|risk\s+of|is\s+it|have|has|treat\w*|screen\w*)\s+cancer\b|\bcancer\s+(?:patient|cells|tumor|tumour)\b/i.test(
      sanitized,
    );
  const healthNormalized =
    !hasExplicitMedicalCancer && facts.allowedSigns.has('Cancer')
      ? sanitized.replace(/\bCancer\b/g, 'KarkaRashi')
      : sanitized
          .replace(
            /\b(?:in|into|enters|entering|leaves|leaving|from|sign\s+of|lagna|ascendant|rashi|occupying|ruling|rules|your|under|this|and|with)\s+Cancer\b/gi,
            'in KarkaRashi',
          )
          .replace(
            /\bCancer\s+(?:rising|lagna|sign|ascendant|rashi|house|sector|d\d+|karka|saturn|moon|jupiter|venus|mars|mercury|sun|rahu|ketu)\b/gi,
            'KarkaRashi',
          )
          .replace(/\bCancer\b(?=\s*[,.)])/g, m =>
            facts.allowedSigns.has('Cancer') ? 'KarkaRashi' : m,
          );
  const healthLower = healthNormalized.toLowerCase();
  const lower = sanitized.toLowerCase();
  for (const term of HEALTH_BANNED_TERMS) {
    const re = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (re.test(healthLower)) {
      issues.push({ code: 'BANNED_CLAIM', detail: `Banned health term "${term}"` });
    }
  }
  for (const term of FINANCE_BANNED_TERMS) {
    const re = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (re.test(lower)) {
      issues.push({ code: 'BANNED_CLAIM', detail: `Banned finance term "${term}"` });
    }
  }

  // Check 1: Entity existence across entire reply
  const allPlanets = parseSentencePlanets(sanitized);
  for (const p of allPlanets) {
    if (!facts.allowedPlanets.has(p)) {
      issues.push({ code: 'UNGROUNDED_PLANET', detail: `${p} not in brief` });
    }
  }
  const allSigns = parseSentenceSigns(sanitized);
  for (const s of allSigns) {
    if (!facts.allowedSigns.has(s)) {
      issues.push({ code: 'UNGROUNDED_SIGN', detail: `${s} not in brief` });
    }
  }
  const allHouses = parseSentenceHouses(sanitized);
  for (const h of allHouses) {
    if (!facts.allowedHouses.has(h)) {
      issues.push({ code: 'UNGROUNDED_HOUSE', detail: `House ${h} not in brief` });
    }
  }

  const anchors = extractFactAnchorDates(facts);
  const sentences = splitSentencesSafe(sanitized);

  for (const sent of sentences) {
    const sPlanets = parseSentencePlanets(sent);
    const sSigns = parseSentenceSigns(sent);
    const sHouses = parseSentenceHouses(sent);

    // Check 2: Sentence Planet + House Pair (with explicit Varga label guard)
    if (sPlanets.length > 0 && sHouses.length > 0) {
      const sentNamesVarga = EXPLICIT_VARGA_LABEL_RE.test(sent);
      for (const p of sPlanets) {
        const ph = facts.planetHouse[p];
        const rules = facts.planetRulesHouses[p] ?? [];
        for (const h of sHouses) {
          const matchesD1House =
            ph?.natal === h ||
            ph?.transitFromMoon === h ||
            ph?.transitFromLagna === h ||
            rules.includes(h);
          const matchesVargaHouse = Boolean(facts.vargaPlanetHouses?.[p]?.includes(h));
          const validPair = matchesD1House || (matchesVargaHouse && sentNamesVarga);

          const anySentencePlanetMatchesD1 = sPlanets.some(sp => {
            const sph = facts.planetHouse[sp];
            const srules = facts.planetRulesHouses[sp] ?? [];
            return (
              sph?.natal === h ||
              sph?.transitFromMoon === h ||
              sph?.transitFromLagna === h ||
              srules.includes(h)
            );
          });
          const anySentencePlanetMatchesVarga =
            sentNamesVarga &&
            sPlanets.some(sp => Boolean(facts.vargaPlanetHouses?.[sp]?.includes(h)));

          if (matchesVargaHouse && !matchesD1House && !sentNamesVarga) {
            issues.push({
              code: 'UNGROUNDED_VARGA_UNLABELED',
              detail: `${p} House ${h} is divisional-only; name the divisional chart (e.g. D24/D10)`,
            });
          } else if (
            !validPair &&
            (!(anySentencePlanetMatchesD1 || anySentencePlanetMatchesVarga) ||
              sPlanets.length === 1)
          ) {
            issues.push({
              code: 'UNGROUNDED_PLANET_HOUSE_PAIR',
              detail: `${p} with House ${h}`,
            });
          }
        }
      }
    }

    // Check 3: Sentence Planet + Sign Pair (with explicit Varga label guard!)
    if (sPlanets.length > 0 && sSigns.length > 0) {
      const sentNamesVarga = EXPLICIT_VARGA_LABEL_RE.test(sent);
      const matchesPlanetD1Sign = (pl: string, sign: string): boolean => {
        const ps = facts.planetSign[pl];
        const ingressSigns = facts.windows
          .filter(w => w.planets.includes(pl))
          .flatMap(w => w.signs);
        const sIdx = SIGNS.indexOf(sign as (typeof SIGNS)[number]);
        const rulesSign =
          sIdx >= 0 &&
          SIGN_LORDS[sIdx] === pl &&
          (facts.planetRulesHouses[pl]?.length ?? 0) > 0;
        return (
          ps?.natal === sign ||
          ps?.transit === sign ||
          ingressSigns.includes(sign) ||
          rulesSign
        );
      };
      const matchesPlanetVargaSign = (pl: string, sign: string): boolean =>
        Boolean(facts.vargaPlanetSigns?.[pl]?.includes(sign));

      const signExplainedAsAscOrHouse = (sign: string): boolean => {
        if (facts.ascendantSigns?.includes(sign)) {
          const ascRe = new RegExp(
            `\\b${sign}\\s+(?:ascendant|rising|lagna)\\b|\\b(?:ascendant|rising|lagna)\\s+(?:in\\s+|is\\s+)?${sign}\\b`,
            'i',
          );
          if (ascRe.test(sent)) return true;
        }
        if (facts.houseSigns?.includes(sign)) {
          const houseRe = new RegExp(
            `\\b(?:(?:1[0-2]|[1-9])(?:st|nd|rd|th)\\s+house|house\\s+(?:1[0-2]|[1-9]))[^.]{0,35}\\b${sign}\\b`,
            'i',
          );
          if (houseRe.test(sent)) return true;
        }
        return false;
      };

      for (const p of sPlanets) {
        for (const s of sSigns) {
          if (signExplainedAsAscOrHouse(s)) continue;
          const d1Match = matchesPlanetD1Sign(p, s);
          const vargaMatch = matchesPlanetVargaSign(p, s);
          const validPair = d1Match || (vargaMatch && sentNamesVarga);
          const anySentencePlanetMatchesD1 = sPlanets.some(sp =>
            matchesPlanetD1Sign(sp, s),
          );
          const anySentencePlanetMatchesVarga =
            sentNamesVarga && sPlanets.some(sp => matchesPlanetVargaSign(sp, s));

          if (vargaMatch && !d1Match && !sentNamesVarga) {
            issues.push({
              code: 'UNGROUNDED_VARGA_UNLABELED',
              detail: `${p} in ${s} is from a divisional chart; mention D24/D10/D9 explicitly`,
            });
          } else if (
            !validPair &&
            (!(anySentencePlanetMatchesD1 || anySentencePlanetMatchesVarga) ||
              sPlanets.length === 1)
          ) {
            issues.push({
              code: 'UNGROUNDED_PLANET_SIGN_PAIR',
              detail: `${p} with ${s}`,
            });
          }
        }
      }
    }

    // Checks 4, 5, 6: Dates, Dasha levels, and Seasons
    const { intervals, standaloneYears } = extractDateIntervalsFromSentence(
      sent,
      facts.todayIso,
    );

    for (const yr of standaloneYears) {
      if (!facts.allowedYearSet.has(yr)) {
        issues.push({
          code: 'HALLUCINATED_DATE',
          detail: `Year ${yr} not in brief`,
        });
      }
    }

    // Check 6c: Vague seasonal timing words
    const seasonMatch = sent.match(
      /\b(?:this|next|by|in|until|through|during)\s+(summer|winter|monsoon|spring|autumn|fall)\b/i,
    );
    if (seasonMatch) {
      issues.push({
        code: 'AMBIGUOUS_SEASON_DATE',
        detail: `Seasonal phrase "${seasonMatch[0]}" without brief calendar support`,
      });
    }

    // Check 4: Dasha Level + Planet / Date Pair
    const dashaLevelsInSent: Array<{
      key: 'md' | 'ad' | 'pd' | 'sd';
      prefix: string;
      regex: RegExp;
    }> = [
      { key: 'md', prefix: 'dasha_mahadasha_', regex: /\b(?:mahadasha|major\s+chapter|main\s+chapter)\b/i },
      { key: 'ad', prefix: 'dasha_antardasha_', regex: /\b(?:antardasha|sub-chapter|main\s+sub-phase|sub-period)\b/i },
      { key: 'pd', prefix: 'dasha_pratyantar_', regex: /\b(?:pratyantar|short\s+phase)\b/i },
      { key: 'sd', prefix: 'dasha_sookshma_', regex: /\b(?:sookshma|fine\s+shift)\b/i },
    ];
    for (const dl of dashaLevelsInSent) {
      if (!dl.regex.test(sent)) continue;
      const expectedPlanet = facts.dashaLevelPlanet[dl.key];
      const expectedEndIso = facts.dashaLevelEndDate[dl.key];
      const levelWindowPlanets = facts.windows
        .filter(w => w.id.startsWith(dl.prefix))
        .flatMap(w => w.planets);

      if (sPlanets.length > 0 && expectedPlanet) {
        const hasValidDashaPlanet = sPlanets.some(
          p => p === expectedPlanet || levelWindowPlanets.includes(p),
        );
        if (!hasValidDashaPlanet) {
          issues.push({
            code: 'UNGROUNDED_DASHA_COMBO',
            detail: `${dl.key.toUpperCase()} expected ${expectedPlanet}, got ${sPlanets.join('/')}`,
          });
        }
      }
      if (intervals.length > 0 && expectedEndIso) {
        const endMs = isoToUtcMs(expectedEndIso);
        const anyMatch = intervals.some(iv =>
          intervalsOverlapWithTol(iv.minMs, iv.maxMs, endMs, endMs, 15) ||
          anchors.some(a =>
            a.eventType.includes('dasha') &&
            intervalsOverlapWithTol(iv.minMs, iv.maxMs, a.minMs, a.maxMs, 15),
          ),
        );
        if (!anyMatch) {
          issues.push({
            code: 'UNGROUNDED_DASHA_COMBO',
            detail: `${dl.key.toUpperCase()} date mismatch with ${expectedEndIso}`,
          });
        }
      }
    }

    // Check 5 & 6a/6b: Date intervals vs anchors & paired planet/event
    for (const iv of intervals) {
      const tolDays = iv.kind === 'exact' ? 1 : iv.kind === 'relative' ? 0 : 15;
      let matchingAnchors = anchors.filter(a =>
        intervalsOverlapWithTol(iv.minMs, iv.maxMs, a.minMs, a.maxMs, tolDays),
      );
      // If bare month (no year in text) didn't match today's default year, check other allowed years (e.g. "March" -> March 2028)
      if (matchingAnchors.length === 0 && iv.kind === 'bare_month') {
        const ivMon = new Date(iv.minMs).getUTCMonth();
        const candidateYears = Array.from(facts.allowedYearSet).filter(y => y >= 2000 && y <= 2120);
        for (const candYr of candidateYears) {
          const cMin = Date.UTC(candYr, ivMon, 1, 12);
          const cMax = Date.UTC(candYr, ivMon, daysInMonthUtc(candYr, ivMon), 12);
          const hits = anchors.filter(a => intervalsOverlapWithTol(cMin, cMax, a.minMs, a.maxMs, tolDays));
          if (hits.length > 0) {
            matchingAnchors = hits;
            break;
          }
        }
      }
      if (matchingAnchors.length === 0) {
        if (iv.kind === 'exact') {
          issues.push({
            code: 'HALLUCINATED_DATE',
            detail: `Date "${iv.label}" outside brief windows`,
          });
        } else if (iv.kind === 'month_year' || iv.kind === 'bare_month') {
          issues.push({
            code: 'UNGROUNDED_MONTH',
            detail: `Month "${iv.label}" has no matching window`,
          });
        } else {
          issues.push({
            code: 'UNGROUNDED_RELATIVE_DATE',
            detail: `Duration "${iv.label}" matches no brief window`,
          });
        }
        continue;
      }

      // Check 6b: When a sentence pairs a future non-today date interval with planet P or Sade Sati,
      // ensure an overlapping anchor window relates to P, today's dasha/phase, or Sade Sati
      const nonTodayMatches = matchingAnchors.filter(a => a.eventType !== 'today');
      if (nonTodayMatches.length > 0 && sPlanets.length > 0) {
        const mentionsSadeSati = /\bsade\s+sati\b/i.test(sent);
        if (mentionsSadeSati && facts.sadeSatiPhase === 'Inactive') {
          issues.push({
            code: 'UNGROUNDED_DATE_PAIR',
            detail: `Mentions Sade Sati on ${iv.label} while Inactive`,
          });
        } else {
          const allWindowPlanetsKnown = nonTodayMatches.some(a =>
            a.planets.length === 0 || sPlanets.some(p => a.planets.includes(p)),
          );
          if (!allWindowPlanetsKnown) {
            issues.push({
              code: 'UNGROUNDED_DATE_PAIR',
              detail: `${iv.label} paired with ${sPlanets.join('/')} instead of matching transit/dasha planet`,
            });
          }
        }
      }
    }
  }

  if (isScopedFacts(facts)) {
    appendStage2RelevanceIssues(rawOrSanitizedReply, facts, issues);
  } else if (validateOpts?.isGeneralLoop) {
    appendGeneralLoopScopeIssues(rawOrSanitizedReply, facts, validateOpts, issues);
  }

  const stage2Hint =
    issues.length > 0 && isScopedFacts(facts)
      ? buildStage2HintSuffix(issues, facts)
      : issues.some(i => i.code === 'UNGROUNDED_VARGA_UNLABELED')
      ? ' Mention the divisional chart name (such as D24 or D10) explicitly whenever citing a divisional sign/house.'
      : issues.some(i => i.code === 'UNASKED_DASHA_ON_STATIC')
      ? ' Focus only on the natal placements provided; do not mention Dasha periods.'
      : '';

  return {
    valid: issues.length === 0,
    issues,
    ...(issues.length > 0
      ? {
          correctionHint: `${buildCorrectionHint(issues, facts)}${stage2Hint}`,
        }
      : {}),
  };
}

function appendGeneralLoopScopeIssues(
  replyText: string,
  facts: StructuredBriefFacts,
  opts: GeneralValidationOptions,
  issues: ReplyValidationIssue[],
): void {
  const text = replyText.trim();
  if (!text) return;

  const leakMatch = text.match(INTERNAL_LABEL_LEAK_RE);
  if (leakMatch) {
    issues.push({
      code: 'INTERNAL_LABEL_LEAK',
      detail: `Leaked internal label "${leakMatch[0]}"`,
    });
  }

  const numericPct = text.match(/\d+\s*%|\b\d+(?:\.\d+)?\s*percent\b/i);
  if (numericPct) {
    issues.push({
      code: 'PERCENTAGE_GUESS',
      detail: `Numeric percentage "${numericPct[0]}" is prohibited`,
    });
  }

  if (!opts.allowTransits) {
    const m = text.match(TRANSIT_NOISE_RE);
    if (m) {
      issues.push({
        code: 'IRRELEVANT_TRANSIT',
        detail: `Transit term "${m[0]}" omitted when transits were not fetched`,
      });
    }
  }

  if (!opts.allowDailyPhases) {
    const m = text.match(DAILY_PHASE_NOISE_RE);
    if (m) {
      issues.push({
        code: 'UNASKED_PHASE_NOISE',
        detail: `Daily term "${m[0]}" omitted when Panchanga was not fetched`,
      });
    }
  }

  if (!opts.allowDashaDetails) {
    const m = text.match(DASHA_VOCAB_RE);
    if (m) {
      issues.push({
        code: 'UNASKED_DASHA_ON_STATIC',
        detail: `Dasha wording "${m[0]}" disallowed when dasha was not fetched`,
      });
    }
  }

  if (opts.unsupportedReason === 'percentage') {
    if (
      !/\b(?:cannot|can't|do\s+not|does\s+not|not\s+calculate|not\s+compute|not\s+give|no\s+exact|qualitative)\b/i.test(
        text,
      )
    ) {
      issues.push({
        code: 'MISSING_REQUIRED_FACT',
        detail: 'Percentage query must clearly explain why exact numbers are not computed',
      });
    }
  }

  if (opts.requiredProfileAnchors && opts.requiredProfileAnchors.length > 0) {
    const lower = text.toLowerCase();
    const ok = opts.requiredProfileAnchors.some(anchor => {
      const a = anchor.trim().toLowerCase();
      if (!a) return true;
      if (lower.includes(a)) return true;
      // Match either full ("august 2, 1999") or short ("02 aug 1999") inside "August 2, 1999 (02 Aug 1999)"
      const paren = a.match(/^([^(]+)\s*\(([^)]+)\)$/);
      if (paren) {
        return (
          lower.includes(paren[1].trim()) || lower.includes(paren[2].trim())
        );
      }
      return false;
    });
    if (!ok) {
      issues.push({
        code: 'MISSING_REQUIRED_FACT',
        detail: `Missing required profile anchor (${opts.requiredProfileAnchors[0]})`,
      });
    }
  }

  if (opts.expectedLastQuestion) {
    const cleanExpected = opts.expectedLastQuestion.trim().toLowerCase().replace(/[?.!]+$/, '');
    const tokens = cleanExpected.split(/\s+/).filter(w => w.length >= 4);
    const lowerReply = text.toLowerCase();
    const matchedCount = tokens.filter(t => lowerReply.includes(t)).length;
    if (tokens.length > 0 && matchedCount < Math.min(2, tokens.length)) {
      issues.push({
        code: 'MISSING_REQUIRED_FACT',
        detail: `Did not accurately quote the prior question ("${opts.expectedLastQuestion}")`,
      });
    }
  }

  if (opts.allowedYearsRange?.enforced) {
    const yrs = Array.from(text.matchAll(/\b(19\d{2}|20\d{2})\b/g)).map(m =>
      Number(m[1]),
    );
    for (const yr of yrs) {
      const inReq =
        yr >= opts.allowedYearsRange.minYear &&
        yr <= opts.allowedYearsRange.maxYear;
      if (!inReq && !facts.allowedYearSet.has(yr)) {
        issues.push({
          code: 'HALLUCINATED_DATE',
          detail: `Year ${yr} outside requested window ${opts.allowedYearsRange.minYear}-${opts.allowedYearsRange.maxYear}`,
        });
      }
    }
  }
}

export function buildGeneralLoopFallbackProse(params: {
  fetchedLines: string[];
  facts?: StructuredBriefFacts;
  lagnaSign: string | null;
  moonSign: string | null;
  isConversationalDirect?: boolean;
  categoriesFetched: string[];
  expectedLastQuestion?: string | null;
}): string {
  const {
    fetchedLines,
    facts,
    lagnaSign,
    moonSign,
    isConversationalDirect,
    categoriesFetched,
    expectedLastQuestion,
  } = params;

  if (expectedLastQuestion) {
    return sanitizeLlmOutput(
      `Your previous question in this conversation was: "${expectedLastQuestion}".`,
    );
  }

  if (categoriesFetched.length === 1 && categoriesFetched[0] === 'profile') {
    const profileLine = fetchedLines.find(l => l.startsWith('Profile:'));
    if (profileLine) {
      return sanitizeLlmOutput(
        profileLine.replace(/^Profile:\s*/i, 'Your saved birth details show '),
      );
    }
  }

  // Format warm natural plain English from structured facts instead of dumping raw technical note lines
  if (facts && (categoriesFetched.includes('dasha') || categoriesFetched.includes('timing_windows'))) {
    const sentences: string[] = [];
    if (facts.dashaLevelPlanet.md) {
      const md = facts.dashaLevelPlanet.md;
      const ad = facts.dashaLevelPlanet.ad;
      const pd = facts.dashaLevelPlanet.pd;
      const adEnd = facts.dashaLevelEndDate.ad
        ? ` until ${formatCalendarDate(facts.dashaLevelEndDate.ad)}`
        : '';
      sentences.push(
        `During this timeframe, your ${md} major chapter pairs with ${ad} sub-period${adEnd}${pd ? ` and ${pd} Pratyantar period` : ''}.`,
      );
    }
    const sat = facts.planetSign.Saturn?.transit;
    const jup = facts.planetSign.Jupiter?.transit;
    if (sat || jup) {
      const parts = [
        sat ? `Saturn moves through ${sat}` : null,
        jup ? `Jupiter transits ${jup}` : null,
      ].filter(Boolean);
      sentences.push(`Slow transits feature ${parts.join(' while ')}.`);
    }
    if (sentences.length > 0) {
      return sanitizeLlmOutput(sentences.join(' '));
    }
  }

  if (fetchedLines.length > 0 && !categoriesFetched.includes('none')) {
    return sanitizeLlmOutput(fetchedLines.slice(0, 2).join(' '));
  }
  if (isConversationalDirect || categoriesFetched.length === 0) {
    const chartDesc = lagnaSign
      ? `your ${lagnaSign} rising chart${moonSign ? ` with Moon in ${moonSign}` : ''}`
      : 'your saved birth chart';
    return sanitizeLlmOutput(
      `Looking at ${chartDesc}, tell me which area, such as work, study, relationships, or a specific timeframe, you want to explore next.`,
    );
  }
  return sanitizeLlmOutput(
    `Based on your saved birth details${moonSign ? ` and Moon in ${moonSign}` : ''}, share a bit more about your specific question so we can focus on the right part of your chart.`,
  );
}

function isScopedFacts(
  facts: StructuredBriefFacts,
): facts is ScopedStructuredBriefFacts {
  return (
    'resolvedType' in facts &&
    typeof (facts as ScopedStructuredBriefFacts).resolvedType === 'string'
  );
}

const INTERNAL_LABEL_LEAK_RE =
  /\b(?:short\s+phase|fine\s+shift|clearing\s+pace|main\s+sub-chapter|main\s+sub-phase|chart\s+notes|tendency\s+direction|sav\s+points|ashtakavarga\s+points)\b/i;

const TRANSIT_NOISE_RE =
  /\b(?:transit(?:s|ing)?|gochara|currently\s+passing|slow\s+transits?|sade\s+sati|ashtama\s+shani|ardhashtama|vedha|solar\s+return|varshaphal)\b/i;

const DAILY_PHASE_NOISE_RE =
  /\b(?:tithi|tarabala|chandrabala|chandrashtama|rahu\s+kalam|gulika\s+kalam|yamaganda|abhijit\s+muhurta|daytime\s+moon|shukla\s+paksha|krishna\s+paksha|panchang(?:a)?|muhurta)\b/i;

const SOOKSHMA_PRANA_RE = /\b(?:sookshma|prana(?:\s+dasha|\s+period)?)\b/i;

const DASHA_VOCAB_RE =
  /\b(?:mahadasha|antardasha|pratyantar(?:dasha)?|sookshma|dasha|major\s+chapter|sub-chapter|sub-period)\b/i;

export function validateRelevanceAndSlots(
  replyText: string,
  facts: ScopedStructuredBriefFacts,
): ReplyValidationIssue[] {
  const issues: ReplyValidationIssue[] = [];
  appendStage2RelevanceIssues(replyText, facts, issues);
  return issues;
}

function appendStage2RelevanceIssues(
  replyText: string,
  facts: ScopedStructuredBriefFacts,
  issues: ReplyValidationIssue[],
): void {
  const text = replyText.trim();
  if (!text) return;

  const leakMatch = text.match(INTERNAL_LABEL_LEAK_RE);
  if (leakMatch) {
    issues.push({
      code: 'INTERNAL_LABEL_LEAK',
      detail: `Leaked internal label "${leakMatch[0]}"`,
    });
  }

  // Always reject numeric percentages across every question type; also reject "percent/percentage" outside Type E explanations
  const numericPct = text.match(/\d+\s*%|\b\d+(?:\.\d+)?\s*percent\b/i);
  if (numericPct) {
    issues.push({
      code: 'PERCENTAGE_GUESS',
      detail: `Numeric percentage "${numericPct[0]}" is prohibited`,
    });
  } else if (facts.resolvedType !== 'E') {
    const wordPct = text.match(/%|\bpercent(?:age)?\b/i);
    if (wordPct) {
      issues.push({
        code: 'PERCENTAGE_GUESS',
        detail: `Percentage wording "${wordPct[0]}" is prohibited for Type ${facts.resolvedType}`,
      });
    }
  }

  if (!facts.allowTransits) {
    const transitMatch = text.match(TRANSIT_NOISE_RE);
    if (transitMatch) {
      issues.push({
        code: 'IRRELEVANT_TRANSIT',
        detail: `Transit term "${transitMatch[0]}" excluded when transits are not requested`,
      });
    }
  }

  if (!facts.allowDailyPhases) {
    const dailyMatch = text.match(DAILY_PHASE_NOISE_RE);
    if (dailyMatch) {
      issues.push({
        code: 'UNASKED_PHASE_NOISE',
        detail: `Daily phase term "${dailyMatch[0]}" omitted outside daily questions`,
      });
    } else if (!facts.dashaLevelPlanet.sd && SOOKSHMA_PRANA_RE.test(text)) {
      const m = text.match(SOOKSHMA_PRANA_RE);
      issues.push({
        code: 'UNASKED_PHASE_NOISE',
        detail: `Fine sub-period "${m?.[0] ?? 'sookshma'}" omitted outside 14-day windows`,
      });
    }
  }

  if (!facts.allowDashaDetails && facts.subTopic !== 'profile_dasha_fact') {
    const dashaMatch = text.match(DASHA_VOCAB_RE);
    if (dashaMatch) {
      issues.push({
        code: 'UNASKED_DASHA_ON_STATIC',
        detail: `Dasha wording "${dashaMatch[0]}" is off-topic for static/natal question`,
      });
    }
  }

  if (facts.resolvedType === 'E') {
    if (
      !/\b(?:cannot|can't|do\s+not|does\s+not|not\s+calculate|not\s+compute|not\s+provide|not\s+offer|not\s+predict|not\s+give|no\s+exact|not\s+meaningful|qualitative)\b/i.test(
        text,
      )
    ) {
      issues.push({
        code: 'MISSING_REQUIRED_FACT',
        detail: 'Type E comparison must clearly state that an exact numeric score cannot be computed',
      });
    }
  }

  if (facts.requiredProfileAnchors.length > 0) {
    const lower = text.toLowerCase();
    const hasAnchor = facts.requiredProfileAnchors.some(anchor => {
      const a = anchor.trim().toLowerCase();
      if (!a) return true;
      if (lower.includes(a)) return true;
      // Accept ISO vs formatted DOB equivalence if anchor is YYYY-MM-DD or "DD Mon YYYY"
      const iso = a.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) {
        const formatted = formatCalendarDate(a).toLowerCase();
        return Boolean(formatted && lower.includes(formatted));
      }
      return lower.includes(a.replace(/\s+/g, ' '));
    });
    if (!hasAnchor) {
      issues.push({
        code: 'MISSING_REQUIRED_FACT',
        detail: `Missing required profile anchor (${facts.requiredProfileAnchors[0]})`,
      });
    }
  }
}

function buildStage2HintSuffix(
  issues: ReplyValidationIssue[],
  facts: ScopedStructuredBriefFacts,
): string {
  const hints: string[] = [];
  if (issues.some(i => i.code === 'IRRELEVANT_TRANSIT')) {
    hints.push('Do not mention transits, Sade Sati, or Vedha.');
  }
  if (issues.some(i => i.code === 'UNASKED_PHASE_NOISE')) {
    hints.push('Do not mention Sookshma, Tarabala, Chandrabala, Tithi, or daily Panchang.');
  }
  if (issues.some(i => i.code === 'UNASKED_DASHA_ON_STATIC')) {
    hints.push('Focus only on natal chart placements; do not mention Dasha periods.');
  }
  if (issues.some(i => i.code === 'PERCENTAGE_GUESS')) {
    hints.push('Never write percentages or % signs.');
  }
  if (issues.some(i => i.code === 'INTERNAL_LABEL_LEAK')) {
    hints.push('Use natural plain English without template labels.');
  }
  if (issues.some(i => i.code === 'MISSING_REQUIRED_FACT') && facts.requiredProfileAnchors[0]) {
    hints.push(`Include ${facts.requiredProfileAnchors[0]}.`);
  } else if (issues.some(i => i.code === 'MISSING_REQUIRED_FACT') && facts.resolvedType === 'E') {
    hints.push('State first that astrology cannot compute an exact numerical percentage score.');
  }
  return hints.length > 0 ? ` ${hints.join(' ')}` : '';
}

function buildScopedTypeFallbackProse(
  brief: AnswerBrief,
  facts: ScopedStructuredBriefFacts,
  report: StructuredPredictionReport,
): string {
  const { evidencePoints, favorableWindows, cautiousWindows } = brief;

  // Type A (including Type F -> A): Profile facts only, never Saturn/Dasha template
  if (facts.resolvedType === 'A') {
    if (evidencePoints.length > 0) {
      return sanitizeLlmOutput(evidencePoints.slice(0, 2).join(' '));
    }
    const notesLine = brief.promptText.split('\nNotes: ')[1] ?? '';
    return sanitizeLlmOutput(
      notesLine || 'Your saved birth details are available in your active profile.',
    );
  }

  // Type E (including Type F -> E): Qualitative boundary comparison, zero numeric %
  if (facts.resolvedType === 'E') {
    const boundary =
      'Vedic astrology does not calculate an exact numerical outcome score, because real-world choices interact with chart tendencies.';
    if (evidencePoints.length > 0) {
      return sanitizeLlmOutput(`${boundary} ${evidencePoints[0].replace(/[.!?]+$/, '')}.`);
    }
    return sanitizeLlmOutput(boundary);
  }

  // Type B (including Type F -> B): Pure Natal / Varga promise ONLY — zero transits, zero future dates, zero Dasha
  if (facts.resolvedType === 'B') {
    if (evidencePoints.length > 0) {
      return sanitizeLlmOutput(evidencePoints.slice(0, 2).join(' '));
    }
    const natalLines: string[] = [];
    for (const cat of report.categories) {
      const natalPred = cat.predictions.find(
        p =>
          (p.analyticalLayer === 'L1_NATAL_PROMISE' ||
            p.analyticalLayer === 'L2_STRENGTH_MODIFIER' ||
            p.analyticalLayer === 'L3_VARGA_CONFIRMATION') &&
          !TRANSIT_NOISE_RE.test(p.prediction) &&
          !DASHA_VOCAB_RE.test(p.prediction),
      );
      if (natalPred) {
        natalLines.push(natalPred.prediction.replace(/[.!?]+$/, '') + '.');
        break;
      }
    }
    if (natalLines.length > 0) {
      return sanitizeLlmOutput(natalLines.join(' '));
    }
    const sunSign = facts.planetSign.Sun?.natal;
    const moonSign = facts.planetSign.Moon?.natal;
    if (sunSign && moonSign) {
      return sanitizeLlmOutput(
        `Your birth chart pairs Moon in ${moonSign} with Sun in ${sunSign}, shaping steady personal tendencies in this area.`,
      );
    }
    return sanitizeLlmOutput(
      'Your birth chart placements highlight balanced natal potential rather than one fixed path.',
    );
  }

  // Type D (including Type F -> D): Today's Panchang, active period, and short-horizon balance
  if (facts.resolvedType === 'D') {
    const parts: string[] = [];
    if (evidencePoints.length > 0) {
      parts.push(...evidencePoints.slice(0, 2));
    }
    if (facts.dashaLevelPlanet.md) {
      parts.push(
        `You are moving through your ${facts.dashaLevelPlanet.md} major chapter with ${facts.dashaLevelPlanet.ad} active alongside today's lunar pace.`,
      );
    }
    if (parts.length > 0) {
      return sanitizeLlmOutput(parts.join(' '));
    }
    return sanitizeLlmOutput(
      'Today favors calm pacing and practical priorities aligned with your current natal Moon.',
    );
  }

  // Type C (including Type F -> C): Timed forecast anchored in active Dasha + top transit window
  const parts: string[] = [];
  if (facts.dashaLevelPlanet.md) {
    const md = facts.dashaLevelPlanet.md;
    const ad = facts.dashaLevelPlanet.ad;
    const pd = facts.dashaLevelPlanet.pd;
    const pdEnd = facts.dashaLevelEndDate.pd
      ? ` through ${formatCalendarDate(facts.dashaLevelEndDate.pd)}`
      : '';
    parts.push(
      `Your active ${md} major chapter with ${ad} and ${pd}${pdEnd} shapes steady movement on this goal.`,
    );
  }
  if (evidencePoints.length > 0) {
    parts.push(evidencePoints[0].replace(/[.!?]+$/, '') + '.');
  }
  if (facts.sadeSatiPhase !== 'Inactive' && facts.allowTransits) {
    const saturnSign = facts.planetSign.Saturn?.transit ?? '';
    parts.push(
      `With Saturn transiting ${saturnSign || 'your natal sector'} during Sade Sati ${facts.sadeSatiPhase} phase, measured pacing serves you best.`,
    );
  }
  if (favorableWindows.length > 0) {
    parts.push(favorableWindows[0].replace(/[.!?]+$/, '') + '.');
  } else if (cautiousWindows.length > 0) {
    parts.push(cautiousWindows[0].replace(/[.!?]+$/, '') + '.');
  } else if (facts.windows.length > 0) {
    parts.push(
      `Watch the upcoming shift around ${formatCalendarDate(facts.windows[0].endIso)} as momentum evolves.`,
    );
  }

  return sanitizeLlmOutput(
    parts.join(' ').trim() ||
      'Your active Dasha chapter and transit windows point toward gradual, grounded progress.',
  );
}

/**
 * Deterministic layman-friendly fallback builder guaranteed to pass sanitizer & brief validator
 * cleanly when the model is downloading, unavailable, timed out, or fails validation.
 * Dispatches cleanly across all 6 routed question types (plus F -> resolvedType).
 */
export function buildEngineFallbackProse(
  brief: AnswerBrief,
  report: StructuredPredictionReport,
): string {
  if (isScopedFacts(brief.facts)) {
    return buildScopedTypeFallbackProse(brief, brief.facts, report);
  }

  const { facts, evidencePoints, favorableWindows, cautiousWindows } = brief;
  const parts: string[] = [];

  if (facts.dashaLevelPlanet.md) {
    const md = facts.dashaLevelPlanet.md;
    const ad = facts.dashaLevelPlanet.ad;
    const pd = facts.dashaLevelPlanet.pd;
    const pdEnd = facts.dashaLevelEndDate.pd
      ? ` through ${formatCalendarDate(facts.dashaLevelEndDate.pd)}`
      : '';
    parts.push(
      `Your active ${md} major chapter with ${ad} and ${pd}${pdEnd} supports steady progress.`,
    );
  }

  if (evidencePoints.length > 0) {
    const firstEv = evidencePoints[0].replace(/[.!?]+$/, '');
    parts.push(`${firstEv}.`);
  }

  if (facts.sadeSatiPhase !== 'Inactive') {
    const saturnSign = facts.planetSign.Saturn?.transit ?? '';
    parts.push(
      `With Saturn transiting ${saturnSign || 'your natal sector'} during Sade Sati ${facts.sadeSatiPhase} phase, patient budgeting and consistent routines serve you best.`,
    );
  }

  if (favorableWindows.length > 0) {
    parts.push(favorableWindows[0].replace(/[.!?]+$/, '') + '.');
  } else if (cautiousWindows.length > 0) {
    parts.push(cautiousWindows[0].replace(/[.!?]+$/, '') + '.');
  } else if (facts.windows.length > 0) {
    const nextW = facts.windows[0];
    parts.push(
      `Watch the upcoming shift around ${formatCalendarDate(nextW.endIso)} as pacing evolves.`,
    );
  }

  return sanitizeLlmOutput(parts.join(' ').trim());
}
