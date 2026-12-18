import { PLANET_NAMES, SIGNS } from '../../data/astroConstants';
import {
  PersistedChatMessage,
  PredictionCategoryId,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../../types/prediction';
import { splitSentencesSafe } from './outputSanitizer';

export const BRIEF_HARD_TOKEN_LIMIT = 1000;
export const PREVIOUS_TURN_MAX_TOKENS = 80;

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

const CATEGORY_FOCUS_LABELS: Record<PredictionCategoryId, string> = {
  career: 'Career, work, and growth',
  finance: 'Finance and savings',
  relationships: 'Relationships and marriage',
  education: 'Education and learning',
  health: 'Energy and daily routine',
  family_property: 'Home, family, and property',
  personality: 'Core personality and strengths',
  current_period: 'Current period and live transits',
  upcoming_periods: 'Upcoming shifts and timing windows',
};

const TOPIC_HOUSE_PRIORITY: Record<PredictionCategoryId, readonly number[]> = {
  career: [10, 6, 9],
  finance: [2, 11, 12],
  relationships: [7, 5, 11],
  health: [1, 6, 8],
  family_property: [4, 2, 12],
  education: [4, 5, 9],
  personality: [1, 9, 10],
  current_period: [1, 9, 10],
  upcoming_periods: [1, 10, 11],
};

const HOUSE_MEANINGS: Record<number, string> = {
  1: 'self and overall direction',
  2: 'savings and family resources',
  3: 'courage and initiative',
  4: 'home, comfort, and foundations',
  5: 'creativity, study, and judgment',
  6: 'daily work and effort',
  7: 'partnerships and marriage',
  8: 'deep changes and resilience',
  9: 'mentorship, luck, and higher learning',
  10: 'career, profession, and status',
  11: 'regular income and gains',
  12: 'spending, rest, and behind-the-scenes work',
};

const SLOW_TRANSIT_PLANETS = new Set([
  'Jupiter',
  'Saturn',
  'Rahu',
  'Ketu',
]);

export interface AnswerBriefWindow {
  id: string;
  startIso: string;
  endIso: string;
  polarity: 'favorable' | 'cautious' | 'neutral';
  planets: string[];
  signs: string[];
  eventType: 'dasha_shift' | 'active_dasha' | 'ingress' | 'station' | 'saturn_phase';
  summaryLine: string;
  sortDays: number;
}

export interface StructuredBriefFacts {
  todayIso: string;
  planetSign: Record<string, { natal: string | null; transit?: string }>;
  planetHouse: Record<
    string,
    { natal: number | null; transitFromMoon?: number; transitFromLagna?: number }
  >;
  planetRulesHouses: Record<string, number[]>;
  dashaLevelPlanet: { md: string; ad: string; pd: string; sd?: string };
  dashaLevelEndDate: { md?: string; ad?: string; pd?: string; sd?: string };
  sadeSatiPhase: 'Inactive' | 'Rising' | 'Peak' | 'Setting';
  saturnPhaseKind: string;
  windows: Array<{
    id: string;
    startIso: string;
    endIso: string;
    polarity: 'favorable' | 'cautious' | 'neutral';
    planets: string[];
    signs: string[];
    eventType: string;
  }>;
  allowedPlanets: Set<string>;
  allowedSigns: Set<string>;
  allowedHouses: Set<number>;
  allowedYearSet: Set<number>;
  ascendantSigns?: string[];
  houseSigns?: string[];
  vargaPlanetSigns?: Record<string, string[]>;
  vargaPlanetHouses?: Record<string, number[]>;
}

export interface AnswerBrief {
  question: string;
  detectedTopic: string;
  categories: PredictionCategoryId[];
  todayIso: string;
  referenceDateLabel: string;
  previousTurnSlot: string | null;
  promptText: string;
  estimatedTokens: number;
  facts: StructuredBriefFacts;
  favorableWindows: string[];
  cautiousWindows: string[];
  evidencePoints: string[];
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

function ordinalHouse(h: number): string {
  if (h === 1) return '1st';
  if (h === 2) return '2nd';
  if (h === 3) return '3rd';
  return `${h}th`;
}

function extractIsoDate(isoOrDate: string | null | undefined): string | null {
  if (!isoOrDate) return null;
  const m = isoOrDate.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function formatCalendarDate(isoOrDate: string | null | undefined): string {
  const ymd = extractIsoDate(isoOrDate);
  if (!ymd) return '';
  const [yStr, mStr, dStr] = ymd.split('-');
  const mIdx = Number(mStr) - 1;
  const mon = MONTHS_SHORT[mIdx] ?? mStr;
  return `${dStr} ${mon} ${yStr}`;
}

export function formatHumanDuration(
  days: number | null | undefined,
  mode: 'left' | 'away' = 'left',
): string {
  if (days === null || days === undefined || !Number.isFinite(days)) {
    return '';
  }
  const rounded = Math.round(days);
  if (rounded <= 0) {
    return mode === 'left' ? 'shifting today' : 'starting today';
  }
  if (rounded === 1) {
    return mode === 'left' ? 'about 1 day left' : 'in 1 day';
  }
  if (rounded <= 13) {
    return mode === 'left' ? `about ${rounded} days left` : `in ${rounded} days`;
  }
  if (rounded <= 55) {
    const weeks = Math.max(2, Math.round(rounded / 7));
    return mode === 'left' ? `about ${weeks} weeks left` : `in about ${weeks} weeks`;
  }
  if (rounded <= 540) {
    const months = Math.max(2, Math.round(rounded / 30.4));
    return mode === 'left'
      ? `about ${months} months left`
      : `in about ${months} months`;
  }
  const years = Math.floor(rounded / 365.25);
  const remMonths = Math.round((rounded - years * 365.25) / 30.4);
  if (remMonths <= 0) {
    const yWord = years === 1 ? 'year' : 'years';
    return mode === 'left'
      ? `about ${years} ${yWord} left`
      : `in about ${years} ${yWord}`;
  }
  const yWord = years === 1 ? 'year' : 'years';
  const mWord = remMonths === 1 ? 'month' : 'months';
  return mode === 'left'
    ? `about ${years} ${yWord} ${remMonths} ${mWord} left`
    : `in about ${years} ${yWord} ${remMonths} ${mWord}`;
}

/**
 * Strips internal rule identifiers, layer tags, cryptographic hashes, raw `-Nd`/`0d` codes,
 * and technical ephemeris tokens before passing text into the brief.
 */
export function stripInternalProvenance(text: string): string {
  if (!text) return '';
  let out = text
    .replace(
      /\b[A-Z]{2,12}_L[1-6]_[A-Z0-9_]{2,}\b/g,
      '',
    )
    .replace(/\bL[1-6]_[A-Z_]{4,}\b/g, '')
    .replace(/\bfnv128:[a-f0-9]+\b/gi, '')
    .replace(/\b(?:SEFLG_MOSEPH|SEFLG_SWIEPH|JulDay)\b/g, '')
    .replace(/\b(?:suppressedChartComponents|availabilitySummary|lazy_pending|suppressed_uncertainty|omitted_in_source)\b/g, '')
    .replace(/\(\s*in\s+0\s+days?\s*\)/gi, '(starting today)')
    .replace(/(?<![A-Za-z0-9])(?:0d|-\d+d)\b/g, 'starting today')
    .replace(/[\u2014\u2015]/g, ',')
    .replace(/[\u2012\u2013]/g, '-')
    .replace(/\[[^\]]*\]/g, match =>
      /_[A-Z0-9_]{2,}|starting today/.test(match) ? '' : match,
    );

  out = out
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/^[,;:\s]+/, '')
    .trim();
  return out;
}

function truncateClean(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const cut = cleaned.slice(0, maxChars - 3);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

/**
 * Builds the optional `<= 80`-token PREVIOUS_TURN follow-up slot strictly from in-memory
 * conversation history without adding any SQLite columns or tables.
 */
export function buildPreviousTurnSlot(
  messages:
    | ReadonlyArray<Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>>
    | undefined,
  currentQuestion: string,
): string | null {
  if (!messages || messages.length < 2) return null;

  let prevAssistant: Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> | null =
    null;
  let prevUser: Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> | null =
    null;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg.content || !msg.content.trim()) continue;
    if (
      !prevAssistant &&
      msg.role === 'assistant' &&
      msg.content.trim() !== currentQuestion.trim()
    ) {
      prevAssistant = msg;
      continue;
    }
    if (prevAssistant && msg.role === 'user') {
      prevUser = msg;
      break;
    }
  }

  if (!prevAssistant) return null;

  const qText = truncateClean(
    prevUser?.content ?? prevAssistant.queryCategories?.[0] ?? 'previous topic',
    100,
  );
  const firstSentence =
    splitSentencesSafe(stripInternalProvenance(prevAssistant.content))[0] ??
    stripInternalProvenance(prevAssistant.content);
  const topicTag =
    prevAssistant.queryCategories && prevAssistant.queryCategories.length > 0
      ? ` (${prevAssistant.queryCategories[0].replace(/_/g, ' ')})`
      : '';
  const aText = truncateClean(firstSentence, 140);
  if (!aText) return null;

  let slot = `User asked about "${qText}"${topicTag} -> ${aText}`;
  while (estimateTokenCount(slot) > PREVIOUS_TURN_MAX_TOKENS && slot.length > 48) {
    slot = truncateClean(slot, slot.length - 20);
  }
  return slot;
}

function getHouseSummaryNote(savScore: number | null): string {
  if (savScore === null || !Number.isFinite(savScore)) return '';
  if (savScore >= 32) return `, strong foundation (${savScore} SAV points)`;
  if (savScore >= 26) return `, steady foundation (${savScore} SAV points)`;
  return `, needs patient effort (${savScore} SAV points)`;
}

function formatDignityWords(dignity: string | null): string {
  if (!dignity || dignity === 'Neutral') return '';
  if (dignity === 'Own Sign' || dignity === 'Moolatrikona' || dignity === 'Exalted') {
    return `${dignity}, strong`;
  }
  if (dignity === 'Debilitated') {
    return 'needs extra support';
  }
  return dignity.toLowerCase();
}

function shouldHideHouseLineWhenLagnaUnknown(line: string): boolean {
  return /\b(?:lagna|ascendant|\d+(?:st|nd|rd|th)\s+(?:house|lord)|house\s+\d+|H(?:[1-9]|1[0-2])|bhava|d1\s+ascendant|dusthana|kendra|trikona)\b/i.test(
    line,
  );
}

function trimPromptWithinBudget(
  sections: Array<{ key: string; lines: string[]; optional?: boolean }>,
  hardTokenLimit: number,
): string {
  const render = () =>
    sections
      .filter(s => s.lines.length > 0)
      .map(s => s.lines.join('\n'))
      .join('\n');

  let text = render();
  // Trim excess evidence points first (> 3 items)
  const evSec = sections.find(s => s.key === 'KEY_EVIDENCE');
  while (
    estimateTokenCount(text) >= hardTokenLimit &&
    evSec &&
    evSec.lines.length > 4
  ) {
    evSec.lines.pop();
    text = render();
  }
  // Trim trailing timing windows (> 2 items)
  const winSec = sections.find(s => s.key === 'TIMING_WINDOWS');
  while (
    estimateTokenCount(text) >= hardTokenLimit &&
    winSec &&
    winSec.lines.length > 3
  ) {
    winSec.lines.pop();
    text = render();
  }
  // Trim extra transit lines (> 3 items)
  const trSec = sections.find(s => s.key === 'CURRENT_TRANSITS');
  while (
    estimateTokenCount(text) >= hardTokenLimit &&
    trSec &&
    trSec.lines.length > 4
  ) {
    trSec.lines.pop();
    text = render();
  }
  // Trim extra topic houses (> 2 items)
  const houseSec = sections.find(s => s.key === 'TOPIC_HOUSES');
  while (
    estimateTokenCount(text) >= hardTokenLimit &&
    houseSec &&
    houseSec.lines.length > 3
  ) {
    houseSec.lines.pop();
    text = render();
  }
  return text;
}

export function buildAnswerBrief(params: {
  question: string;
  payload: PredictionInputPayload;
  report: StructuredPredictionReport;
  categories: PredictionCategoryId[];
  previousMessages?: ReadonlyArray<
    Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>
  >;
  todayDate?: Date;
}): AnswerBrief {
  const { question, payload, report, categories, previousMessages } = params;
  const activeCategories: PredictionCategoryId[] =
    categories.length > 0 ? categories : ['current_period'];

  const anchorDate = params.todayDate ?? new Date();
  const todayIso =
    extractIsoDate(anchorDate.toISOString()) ??
    extractIsoDate(payload.calculationMeta.targetQueryUtcIso) ??
    new Date().toISOString().slice(0, 10);
  const targetIso =
    extractIsoDate(payload.calculationMeta.targetQueryUtcIso) ?? todayIso;
  const todayLabel = formatCalendarDate(todayIso);
  const targetLabel = formatCalendarDate(targetIso);
  const referenceDateLabel =
    targetIso === todayIso ? `Today (${todayLabel})` : `Target date: ${targetLabel}`;

  const unknownBirthTime = payload.timeUncertainty.confidence === 'unknown';
  const houseFrameAllowed =
    !unknownBirthTime && payload.houses.natalHouseFrameReliable;

  const detectedTopic = activeCategories
    .map(c => CATEGORY_FOCUS_LABELS[c])
    .slice(0, 2)
    .join(' and ');

  const previousTurnSlot = buildPreviousTurnSlot(previousMessages, question);

  // Initialize StructuredBriefFacts
  const planetSign: StructuredBriefFacts['planetSign'] = {};
  const planetHouse: StructuredBriefFacts['planetHouse'] = {};
  const planetRulesHouses: StructuredBriefFacts['planetRulesHouses'] = {};
  const allowedPlanets = new Set<string>();
  const allowedSigns = new Set<string>();
  const allowedHouses = new Set<number>();
  const allowedYearSet = new Set<number>([
    Number(todayIso.slice(0, 4)),
    Number(targetIso.slice(0, 4)),
  ]);

  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));
  const gocharaByPlanet = new Map(
    (payload.gochara?.transits ?? []).map(t => [t.planet, t]),
  );

  for (const name of PLANET_NAMES) {
    const pos = planetByName.get(name);
    const transit = gocharaByPlanet.get(name);
    const natalSign =
      pos && pos.uncertainty.signReliable ? pos.signName : null;
    const natalHouse =
      houseFrameAllowed && pos && pos.uncertainty.wholeSignHouseReliable
        ? pos.wholeSignHouse
        : null;
    const rules =
      houseFrameAllowed && pos?.lordOfHouses
        ? [...pos.lordOfHouses]
        : [];

    planetSign[name] = {
      natal: natalSign,
      ...(transit?.currentSign ? { transit: transit.currentSign } : {}),
    };
    planetHouse[name] = {
      natal: natalHouse,
      ...(transit && payload.natalChart.moonSignIndex !== null
        ? { transitFromMoon: transit.houseFromMoon }
        : {}),
      ...(houseFrameAllowed && transit
        ? { transitFromLagna: transit.houseFromLagna }
        : {}),
    };
    planetRulesHouses[name] = rules;
  }

  // 1. CHART_BASE (OQ-1: silently omit Lagna when unknown TOB or house frame unreliable)
  const baseParts: string[] = [];
  if (houseFrameAllowed && payload.houses.ascendant) {
    const asc = payload.houses.ascendant;
    baseParts.push(`${asc.signName} rising`);
    allowedSigns.add(asc.signName);
  }
  const moonPos = planetByName.get('Moon');
  if (moonPos && moonPos.uncertainty.signReliable && moonPos.signName) {
    const degStr =
      moonPos.degInSign !== null && Number.isFinite(moonPos.degInSign)
        ? ` (${Math.round(moonPos.degInSign)} deg)`
        : '';
    baseParts.push(`Moon in ${moonPos.signName}${degStr}`);
    allowedSigns.add(moonPos.signName);
    allowedPlanets.add('Moon');
  }
  if (baseParts.length === 0) {
    baseParts.push('Natal planetary placements ready for the selected date');
  }

  // 2. TOPIC_HOUSES (omitted completely when unknown TOB / unreliable house frame per OQ-1)
  const topicHouseLines: string[] = [];
  const topicHouseSet: number[] = [];
  if (houseFrameAllowed && payload.houses.wholeSignHouseLords) {
    for (const cat of activeCategories) {
      for (const h of TOPIC_HOUSE_PRIORITY[cat]) {
        if (!topicHouseSet.includes(h)) topicHouseSet.push(h);
      }
    }
    const houseLordsByNum = new Map(
      payload.houses.wholeSignHouseLords.map(hl => [hl.house, hl]),
    );
    const sav = payload.ashtakavarga?.savByHouse ?? null;

    for (const h of topicHouseSet.slice(0, 4)) {
      const hl = houseLordsByNum.get(h);
      if (!hl) continue;
      allowedHouses.add(h);
      allowedSigns.add(hl.signName);
      allowedPlanets.add(hl.lordPlanet);

      const lordPos = planetByName.get(hl.lordPlanet);
      const occupants = (payload.natalChart.houseOccupantsWholeSign?.[h] ?? []).filter(
        occ => planetByName.get(occ)?.uncertainty.signReliable !== false,
      );
      for (const occ of occupants) allowedPlanets.add(occ);

      let lordPhrase = `ruled by ${hl.lordPlanet}`;
      if (lordPos && lordPos.uncertainty.signReliable && lordPos.signName) {
        allowedSigns.add(lordPos.signName);
        const lordHouseStr =
          lordPos.uncertainty.wholeSignHouseReliable && lordPos.wholeSignHouse !== null
            ? `House ${lordPos.wholeSignHouse}`
            : '';
        if (lordPos.wholeSignHouse !== null && lordPos.uncertainty.wholeSignHouseReliable) {
          allowedHouses.add(lordPos.wholeSignHouse);
        }
        const digText = formatDignityWords(lordPos.dignity);
        const extra = [lordHouseStr, digText].filter(Boolean).join(', ');
        lordPhrase = `ruled by ${hl.lordPlanet} in ${lordPos.signName}${
          extra ? ` (${extra})` : ''
        }`;
      }
      const occPhrase =
        occupants.length > 0 ? `, occupied by ${occupants.join(' and ')}` : '';
      const savNote = sav ? getHouseSummaryNote(sav[h - 1] ?? null) : '';
      topicHouseLines.push(
        `- ${ordinalHouse(h)} house (${HOUSE_MEANINGS[h] ?? 'chart area'}): ${
          hl.signName
        }, ${lordPhrase}${occPhrase}${savNote}.`,
      );
    }
  }

  // 3. ACTIVE_DASHA
  const activeChain = payload.dashaSystems.vimshottari.activeChainAtTarget;
  const dashaLevelPlanet: StructuredBriefFacts['dashaLevelPlanet'] = {
    md: activeChain?.md ?? '',
    ad: activeChain?.ad ?? '',
    pd: activeChain?.pd ?? '',
    ...(activeChain?.sd ? { sd: activeChain.sd } : {}),
  };
  const dashaLevelEndDate: StructuredBriefFacts['dashaLevelEndDate'] = {};
  const dashaLines: string[] = [];

  if (activeChain) {
    const pushLevel = (
      label: string,
      planet: string | null | undefined,
      endIsoRaw: string | null | undefined,
      remDays: number | null | undefined,
      key: 'md' | 'ad' | 'pd' | 'sd',
    ) => {
      if (!planet) return;
      allowedPlanets.add(planet);
      const endYmd = extractIsoDate(endIsoRaw);
      if (endYmd) {
        dashaLevelEndDate[key] = endYmd;
        allowedYearSet.add(Number(endYmd.slice(0, 4)));
      }
      const endDisp = endYmd ? `until ${formatCalendarDate(endYmd)}` : 'active';
      const remHuman = formatHumanDuration(remDays, 'left');
      const remDisp = remHuman ? `, ${remHuman}` : '';
      dashaLines.push(`- ${label}: ${planet} (${endDisp}${remDisp})`);
    };

    pushLevel(
      'Mahadasha (major chapter)',
      activeChain.md,
      activeChain.mdEndUtcIso,
      activeChain.mdRemainingDays,
      'md',
    );
    pushLevel(
      'Antardasha (main sub-chapter)',
      activeChain.ad,
      activeChain.adEndUtcIso,
      activeChain.adRemainingDays,
      'ad',
    );
    pushLevel(
      'Pratyantar (short phase)',
      activeChain.pd,
      activeChain.pdEndUtcIso,
      activeChain.pdRemainingDays,
      'pd',
    );
    if (activeChain.sd) {
      pushLevel(
        'Sookshma (fine shift)',
        activeChain.sd,
        activeChain.sdEndUtcIso,
        activeChain.sdRemainingDays,
        'sd',
      );
    }
  }

  // 4. CURRENT_TRANSITS (Gochara slow planets + topic lord transit)
  const transitLines: string[] = [];
  const topicLordNames = new Set<string>();
  if (houseFrameAllowed && payload.houses.wholeSignHouseLords) {
    for (const hl of payload.houses.wholeSignHouseLords) {
      if (topicHouseSet.includes(hl.house)) topicLordNames.add(hl.lordPlanet);
    }
  }
  const selectedTransits = (payload.gochara?.transits ?? []).filter(
    t => SLOW_TRANSIT_PLANETS.has(t.planet) || topicLordNames.has(t.planet),
  );
  for (const t of selectedTransits.slice(0, 6)) {
    allowedPlanets.add(t.planet);
    allowedSigns.add(t.currentSign);
    const frameBits: string[] = [];
    if (houseFrameAllowed) {
      frameBits.push(`House ${t.houseFromLagna} from Lagna`);
      allowedHouses.add(t.houseFromLagna);
    }
    if (payload.natalChart.moonSignIndex !== null) {
      frameBits.push(`House ${t.houseFromMoon} from Moon`);
      allowedHouses.add(t.houseFromMoon);
    }
    const retro = t.isRetrograde ? ' (retrograde)' : '';
    const toneDesc = t.vedhaBlocked
      ? 'supportive impulse slightly tempered'
      : t.netEffect === 1 || t.effectTone === 'good'
      ? 'supportive momentum'
      : t.netEffect === -1 || t.effectTone === 'bad' || t.effectTone === 'warn'
      ? 'calls for steady pacing'
      : 'neutral steady movement';
    transitLines.push(
      `- ${t.planet}${retro} in ${t.currentSign}${
        frameBits.length > 0 ? ` (${frameBits.join(' / ')})` : ''
      }: ${toneDesc}.`,
    );
  }

  // 5. ACTIVE_PHASES (Sade Sati / Saturn phase / Chandrabala / Tarabala)
  const phaseLines: string[] = [];
  const sadeSatiPhase: StructuredBriefFacts['sadeSatiPhase'] =
    payload.gochara?.sadeSati.phase ?? 'Inactive';
  const saturnPhaseKind = payload.gochara?.saturnPhase?.kind ?? 'none';

  if (payload.gochara) {
    const g = payload.gochara;
    allowedPlanets.add('Saturn');
    allowedSigns.add(g.sadeSati.saturnSign);
    if (g.sadeSati.active) {
      phaseLines.push(
        `- Sade Sati ${g.sadeSati.phase} phase active (Saturn in ${g.sadeSati.saturnSign}, calls for realistic pacing and low risk).`,
      );
    } else if (g.saturnPhase?.kind === 'ashtama_shani') {
      phaseLines.push(
        `- Ashtama Shani phase active (Saturn 8th from Moon in ${g.sadeSati.saturnSign}, rewards patience and steady routines).`,
      );
    } else if (g.saturnPhase?.kind === 'ardhashtama_shani') {
      phaseLines.push(
        `- Ardhashtama Shani phase active (Saturn 4th from Moon in ${g.sadeSati.saturnSign}, focus on calm domestic stability).`,
      );
    } else {
      phaseLines.push('- Clear of Sade Sati.');
    }

    if (g.chandrabala) {
      allowedSigns.add(g.chandrabala.transitMoonSign);
      allowedPlanets.add('Moon');
      allowedHouses.add(g.chandrabala.houseFromNatalMoon);
      const cbText = g.chandrabala.isChandrashtama
        ? `Chandrashtama day (Moon 8th from natal Moon in ${g.chandrabala.transitMoonSign}; avoid impulsive commitments)`
        : g.chandrabala.favorable
        ? `Chandrabala supportive (Moon ${ordinalHouse(
            g.chandrabala.houseFromNatalMoon,
          )} from natal Moon in ${g.chandrabala.transitMoonSign})`
        : `Chandrabala neutral (Moon ${ordinalHouse(
            g.chandrabala.houseFromNatalMoon,
          )} from natal Moon in ${g.chandrabala.transitMoonSign})`;
      phaseLines.push(`- ${cbText}.`);
    }

    if (g.tarabala) {
      const tbText = g.tarabala.favorable
        ? `Tarabala supportive (${g.tarabala.taraName} Tara)`
        : `Tarabala mixed (${g.tarabala.taraName} Tara)`;
      phaseLines.push(`- ${tbText}.`);
    }
  }

  // 6. TIMING_WINDOWS (Ranked Dasha shifts + Ingresses + Stations, all > 0 days away)
  const windows: AnswerBriefWindow[] = [];

  if (activeChain?.pd && activeChain.pdEndUtcIso) {
    const pdEndYmd = extractIsoDate(activeChain.pdEndUtcIso);
    if (pdEndYmd) {
      allowedYearSet.add(Number(pdEndYmd.slice(0, 4)));
      const pdHouseTone = report.categories.find(c =>
        activeCategories.includes(c.category),
      )?.overallTone;
      const polarity: AnswerBriefWindow['polarity'] =
        pdHouseTone === 'supportive'
          ? 'favorable'
          : pdHouseTone === 'cautious'
          ? 'cautious'
          : 'neutral';
      windows.push({
        id: 'active_pd_window',
        startIso: todayIso,
        endIso: pdEndYmd,
        polarity,
        planets: [activeChain.md, activeChain.ad, activeChain.pd].filter(Boolean),
        signs: [],
        eventType: 'active_dasha',
        summaryLine: `${
          polarity === 'cautious'
            ? 'Careful pacing'
            : polarity === 'favorable'
            ? 'Active supportive window'
            : 'Current short phase'
        }: ${formatCalendarDate(todayIso)} to ${formatCalendarDate(pdEndYmd)} (${
          activeChain.pd
        } short phase within ${activeChain.md}-${activeChain.ad}).`,
        sortDays: 0,
      });
    }
  }

  let includedSookshmaCount = 0;
  for (const tr of payload.dashaSystems.vimshottari.upcomingTransitions) {
    if (!Number.isFinite(tr.daysUntilTarget) || tr.daysUntilTarget <= 0) continue;
    if (tr.level === 'Prana') continue;
    if (tr.level === 'Sookshma') {
      if (includedSookshmaCount >= 1) continue;
      includedSookshmaCount += 1;
    }
    const ymd = extractIsoDate(tr.utcIso);
    if (!ymd) continue;
    allowedYearSet.add(Number(ymd.slice(0, 4)));
    const rel = formatHumanDuration(tr.daysUntilTarget, 'away');
    const titleClean = stripInternalProvenance(tr.title).replace(/,/g, '-');
    for (const pName of PLANET_NAMES) {
      if (titleClean.includes(pName)) allowedPlanets.add(pName);
    }
    const matchedPlanets = PLANET_NAMES.filter(p => titleClean.includes(p));
    windows.push({
      id: `dasha_${tr.level.toLowerCase()}_${ymd}`,
      startIso: ymd,
      endIso: ymd,
      polarity: 'neutral',
      planets: [...matchedPlanets],
      signs: [],
      eventType: 'dasha_shift',
      summaryLine: `${tr.level} shift: ${formatCalendarDate(ymd)}${
        rel ? ` (${rel})` : ''
      }, ${titleClean}.`,
      sortDays: tr.daysUntilTarget,
    });
  }

  const targetJd = payload.calculationMeta.targetQueryJdUt1;
  for (const ing of payload.transitEvents?.ingresses ?? []) {
    const daysAway = ing.jdUt1 - targetJd;
    if (!Number.isFinite(daysAway) || daysAway <= 0) continue;
    const ymd = extractIsoDate(ing.utcIso);
    if (!ymd) continue;
    const toSign = SIGNS[ing.toSignIndex] ?? '';
    if (!toSign) continue;
    allowedPlanets.add(ing.planet);
    allowedSigns.add(toSign);
    allowedYearSet.add(Number(ymd.slice(0, 4)));
    const isSupportive =
      (ing.planet === 'Jupiter' &&
        [2, 5, 7, 9, 11].includes(ing.houseFromMoon ?? 0)) ||
      (ing.planet === 'Saturn' && [3, 6, 11].includes(ing.houseFromMoon ?? 0));
    const polarity: AnswerBriefWindow['polarity'] = isSupportive
      ? 'favorable'
      : 'neutral';
    const moonClause =
      ing.houseFromMoon !== null
        ? ` (${ordinalHouse(ing.houseFromMoon)} from Moon)`
        : '';
    if (ing.houseFromMoon !== null) allowedHouses.add(ing.houseFromMoon);
    const rel = formatHumanDuration(daysAway, 'away');
    const dirLabel =
      ing.direction === 'retrograde_reentry' ? 'retrogrades into' : 'enters';
    windows.push({
      id: `ingress_${ing.planet}_${toSign}_${ymd}`,
      startIso: ymd,
      endIso: ymd,
      polarity,
      planets: [ing.planet],
      signs: [toSign],
      eventType: 'ingress',
      summaryLine: `${
        polarity === 'favorable' ? 'Supportive shift' : 'Major transit shift'
      }: ${formatCalendarDate(ymd)}${rel ? ` (${rel})` : ''} when ${
        ing.planet
      } ${dirLabel} ${toSign}${moonClause}.`,
      sortDays: daysAway,
    });
  }

  for (const st of payload.transitEvents?.stations ?? []) {
    const daysAway = st.jdUt1 - targetJd;
    if (!Number.isFinite(daysAway) || daysAway <= 0) continue;
    const ymd = extractIsoDate(st.utcIso);
    if (!ymd) continue;
    const signName = SIGNS[st.signIndex] ?? '';
    allowedPlanets.add(st.planet);
    if (signName) allowedSigns.add(signName);
    allowedYearSet.add(Number(ymd.slice(0, 4)));
    const rel = formatHumanDuration(daysAway, 'away');
    windows.push({
      id: `station_${st.planet}_${st.stationKind}_${ymd}`,
      startIso: ymd,
      endIso: ymd,
      polarity: st.stationKind === 'direct' ? 'favorable' : 'cautious',
      planets: [st.planet],
      signs: signName ? [signName] : [],
      eventType: 'station',
      summaryLine: `${
        st.stationKind === 'direct' ? 'Clearing pace' : 'Slow review turn'
      }: ${formatCalendarDate(ymd)}${rel ? ` (${rel})` : ''} when ${
        st.planet
      } turns ${st.stationKind}${signName ? ` in ${signName}` : ''}.`,
      sortDays: daysAway,
    });
  }

  windows.sort((a, b) => a.sortDays - b.sortDays);
  const selectedWindows = windows.slice(0, 6);
  const favorableWindows = selectedWindows
    .filter(w => w.polarity === 'favorable')
    .map(w => w.summaryLine);
  const cautiousWindows = selectedWindows
    .filter(w => w.polarity === 'cautious')
    .map(w => w.summaryLine);

  // 7. KEY_EVIDENCE (3-6 plain-language engine points, stripped & OQ-1 filtered)
  const rawEvidenceCandidates: Array<{
    score: number;
    text: string;
    polarity: string;
  }> = [];
  const relevantCategories = report.categories.filter(c =>
    activeCategories.includes(c.category),
  );
  const sourceCategories =
    relevantCategories.length > 0 ? relevantCategories : report.categories;

  for (const cat of sourceCategories) {
    for (const pred of cat.predictions) {
      const cleanedPred = stripInternalProvenance(pred.prediction);
      if (!cleanedPred) continue;
      if (!houseFrameAllowed && shouldHideHouseLineWhenLagnaUnknown(cleanedPred)) {
        continue;
      }
      const levelScore =
        pred.evidenceLevel === 'strong_confluence'
          ? 4
          : pred.evidenceLevel === 'moderate_support'
          ? 3
          : pred.evidenceLevel === 'mixed_signals'
          ? 2
          : 1;
      rawEvidenceCandidates.push({
        score: levelScore,
        text: cleanedPred,
        polarity: pred.polarity,
      });

      for (const factor of [...pred.supportingFactors, ...pred.contradictingFactors]) {
        const cleanedFactor = stripInternalProvenance(factor);
        if (!cleanedFactor || cleanedFactor.length < 18) continue;
        if (!houseFrameAllowed && shouldHideHouseLineWhenLagnaUnknown(cleanedFactor)) {
          continue;
        }
        rawEvidenceCandidates.push({
          score: levelScore - 0.5,
          text: cleanedFactor,
          polarity: pred.polarity,
        });
      }
    }
  }

  rawEvidenceCandidates.sort((a, b) => b.score - a.score);
  const seenEvidence = new Set<string>();
  const evidencePoints: string[] = [];
  for (const cand of rawEvidenceCandidates) {
    const norm = cand.text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    const isDuplicate = Array.from(seenEvidence).some(
      prev => prev.includes(norm) || norm.includes(prev),
    );
    if (!norm || isDuplicate) continue;
    seenEvidence.add(norm);
    const point = /[.!?]$/.test(cand.text) ? cand.text : `${cand.text}.`;
    evidencePoints.push(point);
    // Record any planets/signs mentioned in verified evidence into validator facts
    for (const pName of PLANET_NAMES) {
      if (point.includes(pName)) allowedPlanets.add(pName);
    }
    for (const sName of SIGNS) {
      if (point.includes(sName)) allowedSigns.add(sName);
    }
    if (houseFrameAllowed) {
      for (const m of point.matchAll(/\bHouse\s+(1[0-2]|[1-9])\b|\b(1[0-2]|[1-9])(?:st|nd|rd|th)\s+house\b/gi)) {
        const hNum = Number(m[1] ?? m[2]);
        if (hNum >= 1 && hNum <= 12) allowedHouses.add(hNum);
      }
    }
    if (evidencePoints.length >= 5) break;
  }

  if (evidencePoints.length === 0) {
    if (activeChain) {
      evidencePoints.push(
        `Your active ${activeChain.md}-${activeChain.ad}-${activeChain.pd} Dasha sequence sets the primary pace right now.`,
      );
    }
    if (moonPos?.signName) {
      evidencePoints.push(
        `Natal Moon in ${moonPos.signName} shapes how current transits feel week to week.`,
      );
    }
  }

  // Ensure planetSign/planetHouse contain natal placements for all displayed planets when reliable
  for (const pos of payload.planetaryPositions) {
    if (pos.uncertainty.signReliable && pos.signName) {
      allowedPlanets.add(pos.name);
      allowedSigns.add(pos.signName);
    }
    if (
      houseFrameAllowed &&
      pos.uncertainty.wholeSignHouseReliable &&
      pos.wholeSignHouse !== null
    ) {
      allowedHouses.add(pos.wholeSignHouse);
    }
  }

  const sections: Array<{ key: string; lines: string[] }> = [
    {
      key: 'HEADER',
      lines: [
        `QUESTION: ${truncateClean(question, 220)}`,
        `TODAY: ${todayLabel}`,
        ...(previousTurnSlot ? [`PREVIOUS_TURN: ${previousTurnSlot}`] : []),
        `TARGET_FOCUS: ${detectedTopic} (${referenceDateLabel})`,
        `CHART_BASE: ${baseParts.join('; ')}`,
      ],
    },
    ...(topicHouseLines.length > 0
      ? [
          {
            key: 'TOPIC_HOUSES',
            lines: ['TOPIC_HOUSES:', ...topicHouseLines],
          },
        ]
      : []),
    ...(dashaLines.length > 0
      ? [
          {
            key: 'ACTIVE_DASHA',
            lines: ['ACTIVE_DASHA:', ...dashaLines],
          },
        ]
      : []),
    ...(transitLines.length > 0
      ? [
          {
            key: 'CURRENT_TRANSITS',
            lines: ['CURRENT_TRANSITS:', ...transitLines],
          },
        ]
      : []),
    ...(phaseLines.length > 0
      ? [
          {
            key: 'ACTIVE_PHASES',
            lines: ['ACTIVE_PHASES:', ...phaseLines],
          },
        ]
      : []),
    ...(selectedWindows.length > 0
      ? [
          {
            key: 'TIMING_WINDOWS',
            lines: [
              'TIMING_WINDOWS:',
              ...selectedWindows.map(w => `- ${w.summaryLine}`),
            ],
          },
        ]
      : []),
    {
      key: 'KEY_EVIDENCE',
      lines: [
        'KEY_EVIDENCE:',
        ...evidencePoints.map((pt, idx) => `${idx + 1}. ${pt}`),
      ],
    },
  ];

  const promptText = trimPromptWithinBudget(sections, BRIEF_HARD_TOKEN_LIMIT);

  const facts: StructuredBriefFacts = {
    todayIso,
    planetSign,
    planetHouse,
    planetRulesHouses,
    dashaLevelPlanet,
    dashaLevelEndDate,
    sadeSatiPhase,
    saturnPhaseKind,
    windows: selectedWindows.map(w => ({
      id: w.id,
      startIso: w.startIso,
      endIso: w.endIso,
      polarity: w.polarity,
      planets: w.planets,
      signs: w.signs,
      eventType: w.eventType,
    })),
    allowedPlanets,
    allowedSigns,
    allowedHouses,
    allowedYearSet,
  };

  return {
    question,
    detectedTopic,
    categories: activeCategories,
    todayIso,
    referenceDateLabel,
    previousTurnSlot,
    promptText,
    estimatedTokens: estimateTokenCount(promptText),
    facts,
    favorableWindows,
    cautiousWindows,
    evidencePoints,
  };
}
