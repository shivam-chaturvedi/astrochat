import { PLANET_NAMES, SIGNS } from '../../data/astroConstants';
import { KundliProfile } from '../../types/astro';
import {
  AiEvidenceUiMeta,
  PersistedChatMessage,
  PredictionCategoryId,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../../types/prediction';
import {
  ContextPackId,
  ResolvedQuestionType,
  routeChatIntent,
  RoutedIntent,
  RoutedTurnHistoryEntry,
  SubTopicId,
} from '../predictionIntentRouter';
import { isSafetyAssistantContent } from './safetyResponder';
import { AnswerBrief, StructuredBriefFacts } from './answerBriefBuilder';
import {
  ASTRO_INTERPRETIVE_RELEASE_STATUS,
  evaluateChildrenContext,
  evaluateDoshaVisibility,
  evaluateEducationClusters,
  evaluateForeignContext,
  evaluateJobVsBusiness,
  INTERPRETIVE_RULES_VERSION,
  RuleTableEvaluation,
} from './interpretiveRuleTables';
import { splitSentencesSafe } from './outputSanitizer';

export const PACK_HARD_TOKEN_LIMIT = 265;
export const PREV_ANSWER_CTX_MAX_TOKENS = 45;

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

const SLOW_TRANSIT_PLANETS = new Set(['Jupiter', 'Saturn', 'Rahu', 'Ketu']);

const SUBTOPIC_HOUSES: Record<SubTopicId, readonly number[]> = {
  safety_distress: [],
  safety_death_lifespan: [],
  profile_dob_tob_place: [],
  profile_chart_basics: [1],
  profile_dasha_fact: [],
  education_choice: [4, 5, 9],
  career_suitability: [10, 6, 7, 11],
  career_timing: [10, 6, 11],
  finance_wealth: [2, 11, 12],
  marriage_relationships: [7, 2, 5, 12],
  children_progeny: [5, 9, 11],
  foreign_travel_settlement: [12, 9, 4, 7],
  health_vitality: [1, 6, 8],
  family_property: [4, 2, 12],
  personality_yogas: [1, 9, 10],
  sade_sati: [1, 4, 8, 12],
  daily_panchanga: [],
  overview_natal: [1, 10, 7, 2],
  overview_period: [1, 10, 9],
  boundary_refusal: [],
  low_confidence_clarify: [],
};

const SUBTOPIC_VARGA: Partial<Record<SubTopicId, 'D24' | 'D10' | 'D9' | 'D2' | 'D7' | 'D4' | 'D6'>> = {
  education_choice: 'D24',
  career_suitability: 'D10',
  career_timing: 'D10',
  finance_wealth: 'D2',
  marriage_relationships: 'D9',
  children_progeny: 'D7',
  foreign_travel_settlement: 'D4',
  health_vitality: 'D6',
  family_property: 'D4',
  personality_yogas: 'D9',
  overview_natal: 'D9',
};

const HOUSE_PLAIN_MEANING: Record<number, string> = {
  1: 'self and personality',
  2: 'savings and family wealth',
  3: 'effort and initiative',
  4: 'home and emotional foundations',
  5: 'learning and creativity',
  6: 'daily work and service',
  7: 'partnerships and marriage',
  8: 'resilience and shared finances',
  9: 'higher learning and fortune',
  10: 'career and public role',
  11: 'income and long-term gains',
  12: 'distant travel and expenses',
};

export interface ScopedStructuredBriefFacts extends StructuredBriefFacts {
  questionType: RoutedIntent['questionType'];
  resolvedType: ResolvedQuestionType;
  subTopic: SubTopicId;
  packsUsed: ContextPackId[];
  packsDropped: ContextPackId[];
  allowTransits: boolean;
  allowDashaDetails: boolean;
  allowDailyPhases: boolean;
  allowPercentages: false;
  requiredProfileAnchors: string[];
  allowedFields: string[];
}

export interface ScopedContextPackBundle extends AnswerBrief {
  facts: ScopedStructuredBriefFacts;
  packTexts: Partial<Record<ContextPackId, string>>;
  packsUsed: ContextPackId[];
  packsDropped: ContextPackId[];
  interpretiveEvaluations: RuleTableEvaluation[];
  uiEvidenceScope: AiEvidenceUiMeta;
}

function approxTokens(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return Math.ceil(clean.length / 3.5);
}

function formatCalendarDate(ymd: string | null | undefined): string {
  if (!ymd) return '';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  const mon = MONTHS_SHORT[Number(m[2]) - 1] ?? m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

function extractIsoDate(isoRaw: string | null | undefined): string | null {
  if (!isoRaw) return null;
  const m = isoRaw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function truncateClean(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const sliced = text.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,:;.\-\s]+$/, '')}.`;
}

function savStrengthTierWord(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return 'steady';
  }
  if (score >= 34) return 'very strong';
  if (score >= 29) return 'strong';
  if (score >= 25) return 'steady';
  return 'moderate';
}

function shadbalaTierWord(
  payload: PredictionInputPayload,
  planetName: string,
): string {
  const s = (payload.planetaryStrengths ?? []).find(
    e => e.planet === planetName,
  );
  if (!s) return '';
  if (s.percentOfRequired >= 95) return 'very strong';
  if (s.percentOfRequired >= 82) return 'strong';
  if (s.percentOfRequired >= 68) return 'steady';
  return 'modest';
}

function formatDisplayDob(profile: KundliProfile, isoDob: string): string {
  if (profile.dateOfBirth?.trim()) return profile.dateOfBirth.trim();
  return formatCalendarDate(isoDob);
}

function buildPreviousAnswerContext(
  previousMessages:
    | ReadonlyArray<Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>>
    | undefined,
  currentQuestion: string,
): string | null {
  if (!previousMessages || previousMessages.length === 0) return null;
  const normCur = currentQuestion.trim().toLowerCase();
  let prevAssistant: Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> | null =
    null;
  let prevUser: Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'> | null =
    null;

  for (let i = previousMessages.length - 1; i >= 0; i--) {
    const msg = previousMessages[i];
    if (!prevAssistant && msg.role === 'assistant' && msg.content.trim()) {
      prevAssistant = msg;
    } else if (
      prevAssistant &&
      msg.role === 'user' &&
      msg.content.trim().toLowerCase() !== normCur
    ) {
      prevUser = msg;
      break;
    }
  }
  if (!prevAssistant) return null;
  const firstSent =
    splitSentencesSafe(prevAssistant.content)[0] ?? prevAssistant.content.trim();
  const qPart = prevUser ? truncateClean(prevUser.content.trim(), 48) : 'earlier point';
  let text = `Earlier answer on "${qPart}": ${truncateClean(firstSent, 110)}`;
  while (approxTokens(text) > PREV_ANSWER_CTX_MAX_TOKENS && text.length > 40) {
    text = truncateClean(text, text.length - 16);
  }
  return text;
}

export function buildScopedContextPacks(params: {
  question: string;
  routedIntent: RoutedIntent;
  profile?: KundliProfile | null;
  payload: PredictionInputPayload;
  report: StructuredPredictionReport;
  previousMessages?: ReadonlyArray<
    Pick<PersistedChatMessage, 'role' | 'content' | 'queryCategories'>
  >;
  todayDate?: Date;
}): ScopedContextPackBundle {
  const { question, routedIntent, profile, payload, previousMessages } =
    params;
  const resolvedType = routedIntent.resolvedType;
  const subTopic = routedIntent.subTopic;
  const packsUsed = [...routedIntent.packsRequired];
  const packsDropped = [...routedIntent.packsDropped];

  const todayIso =
    extractIsoDate((params.todayDate ?? new Date()).toISOString()) ??
    extractIsoDate(payload.calculationMeta.targetQueryUtcIso) ??
    new Date().toISOString().slice(0, 10);
  const todayLabel = formatCalendarDate(todayIso);

  const unknownBirthTime = payload.timeUncertainty.confidence === 'unknown';
  const houseFrameAllowed =
    !unknownBirthTime && payload.houses.natalHouseFrameReliable;

  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));
  const gocharaByPlanet = new Map(
    (payload.gochara?.transits ?? []).map(t => [t.planet, t]),
  );

  const planetSign: StructuredBriefFacts['planetSign'] = {};
  const planetHouse: StructuredBriefFacts['planetHouse'] = {};
  const planetRulesHouses: StructuredBriefFacts['planetRulesHouses'] = {};
  const allowedPlanets = new Set<string>();
  const allowedSigns = new Set<string>();
  const allowedHouses = new Set<number>();
  const ascendantSigns = new Set<string>();
  const houseSigns = new Set<string>();
  const vargaPlanetSigns: Record<string, Set<string>> = {};
  const vargaPlanetHouses: Record<string, Set<number>> = {};
  const allowedYearSet = new Set<number>([
    Number(todayIso.slice(0, 4)),
    routedIntent.targetDate.getUTCFullYear(),
  ]);

  const allowTransits = packsUsed.includes('transit_pack');
  const allowDashaDetails = packsUsed.includes('dasha_pack');
  const allowDailyPhases = packsUsed.includes('daily_phase_pack');

  for (const name of PLANET_NAMES) {
    const pos = planetByName.get(name);
    const transit = allowTransits ? gocharaByPlanet.get(name) : undefined;
    const natalSign =
      pos && pos.uncertainty.signReliable ? pos.signName : null;
    const natalHouse =
      houseFrameAllowed && pos && pos.uncertainty.wholeSignHouseReliable
        ? pos.wholeSignHouse
        : null;
    const rules =
      houseFrameAllowed && pos?.lordOfHouses ? [...pos.lordOfHouses] : [];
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

  const packTexts: Partial<Record<ContextPackId, string>> = {};
  const interpretiveEvaluations: RuleTableEvaluation[] = [];
  const requiredProfileAnchors: string[] = [];
  const allowedFields: string[] = [];
  const evidencePoints: string[] = [];
  const favorableWindows: string[] = [];
  const cautiousWindows: string[] = [];

  // =========================================================================
  // PACK 1: profile_fact_pack
  // =========================================================================
  if (packsUsed.includes('profile_fact_pack')) {
    const asc = houseFrameAllowed ? payload.houses.ascendant : null;
    const moon = planetByName.get('Moon');
    const sun = planetByName.get('Sun');
    const displayDob = formatDisplayDob(
      profile ?? ({} as KundliProfile),
      payload.birthData.dateNormalizedIso,
    );
    const displayTob = profile?.timeOfBirth?.trim() || payload.birthData.timeNormalizedIso;
    const displayPlace = profile?.birthplace
      ? `${profile.birthplace}${profile.region ? `, ${profile.region}` : ''}`
      : 'Saved location';

    if (resolvedType === 'A') {
      const qLower = routedIntent.normalizedQuery;
      if (/\b(?:dob|date of birth|birth date|janam tarikh|born)\b/.test(qLower)) {
        requiredProfileAnchors.push(displayDob);
      }
      if (/\b(?:birthplace|birth place|sthan)\b/.test(qLower) && profile?.birthplace) {
        requiredProfileAnchors.push(profile.birthplace);
      }
      if (asc?.signName) {
        allowedSigns.add(asc.signName);
        ascendantSigns.add(asc.signName);
        if (houseFrameAllowed) allowedHouses.add(1);
      }
      if (moon?.signName && moon.uncertainty.signReliable) {
        allowedSigns.add(moon.signName);
        allowedPlanets.add('Moon');
      }
      if (sun?.signName && sun.uncertainty.signReliable) {
        allowedSigns.add(sun.signName);
        allowedPlanets.add('Sun');
      }
      const birthYear = Number(payload.birthData.dateNormalizedIso.slice(0, 4));
      if (Number.isFinite(birthYear)) allowedYearSet.add(birthYear);

      const parts = [
        `Saved profile for ${profile?.name ?? 'User'}: born ${displayDob} at ${displayTob} (${payload.birthData.timezoneIana ?? 'local time'}) in ${displayPlace}.`,
      ];
      if (asc) {
        parts.push(
          `Rising sign is ${asc.signName} (${asc.nakshatraName}, Pada ${asc.pada}).`,
        );
      } else if (unknownBirthTime) {
        parts.push('Birth time is unknown so rising sign is omitted.');
      }
      if (moon?.signName && moon.uncertainty.signReliable) {
        parts.push(
          `Moon is in ${moon.signName}${moon.nakshatraName ? ` (${moon.nakshatraName})` : ''}.`,
        );
      }
      packTexts.profile_fact_pack = parts.join(' ');
    } else {
      // Lean 1-line chart anchor for Types B/C/D/E
      const bits: string[] = [];
      if (asc?.signName) {
        bits.push(`${asc.signName} rising`);
        allowedSigns.add(asc.signName);
        ascendantSigns.add(asc.signName);
        if (houseFrameAllowed) allowedHouses.add(1);
      }
      if (moon?.signName && moon.uncertainty.signReliable) {
        allowedSigns.add(moon.signName);
        allowedPlanets.add('Moon');
        if (houseFrameAllowed && moon.wholeSignHouse) {
          bits.push(`Moon in ${moon.signName} in the ${moon.wholeSignHouse}th house`);
          allowedHouses.add(moon.wholeSignHouse);
        } else {
          bits.push(`Moon in ${moon.signName}`);
        }
      }
      packTexts.profile_fact_pack =
        bits.length > 0 ? bits.join(' with ') + '.' : 'Planetary chart placements ready.';
    }
  }

  // =========================================================================
  // PACK 2: natal_topic_pack
  // =========================================================================
  const topicHouses = SUBTOPIC_HOUSES[subTopic] ?? [1, 10, 7];
  if (packsUsed.includes('natal_topic_pack')) {
    const sentences: string[] = [];
    const sav = payload.ashtakavarga?.savByHouse ?? null;
    const isCompactTopic = resolvedType === 'C' || resolvedType === 'D';
    const maxHouses = isCompactTopic ? 2 : 4;

    if (houseFrameAllowed && payload.houses.wholeSignHouseLords) {
      const lordMap = new Map(
        payload.houses.wholeSignHouseLords.map(hl => [hl.house, hl]),
      );
      for (const h of topicHouses.slice(0, maxHouses)) {
        const hl = lordMap.get(h);
        if (!hl) continue;
        allowedHouses.add(h);
        allowedSigns.add(hl.signName);
        houseSigns.add(hl.signName);
        allowedPlanets.add(hl.lordPlanet);

        const lPos = planetByName.get(hl.lordPlanet);
        const occ = (payload.natalChart.houseOccupantsWholeSign?.[h] ?? []).filter(
          occName => planetByName.get(occName)?.uncertainty.signReliable !== false,
        );
        for (const o of occ) allowedPlanets.add(o);

        let lordDesc = `ruled by ${hl.lordPlanet}`;
        if (lPos && lPos.uncertainty.signReliable && lPos.signName) {
          allowedSigns.add(lPos.signName);
          if (lPos.wholeSignHouse && lPos.uncertainty.wholeSignHouseReliable) {
            allowedHouses.add(lPos.wholeSignHouse);
          }
          const tier = shadbalaTierWord(payload, lPos.name);
          const posHouse =
            lPos.wholeSignHouse && lPos.uncertainty.wholeSignHouseReliable
              ? ` in house ${lPos.wholeSignHouse} (${lPos.signName})`
              : ` in ${lPos.signName}`;
          lordDesc = `ruled by ${hl.lordPlanet}${posHouse}${tier ? `, ${tier} strength` : ''}`;
        }
        const occDesc = occ.length > 0 ? ` with ${occ.join(' and ')}` : '';
        const hTier = sav ? savStrengthTierWord(sav[h - 1]) : 'steady';
        const meaning = HOUSE_PLAIN_MEANING[h] ?? 'life area';
        sentences.push(
          `Your ${h}${h === 1 ? 'st' : h === 2 ? 'nd' : h === 3 ? 'rd' : 'th'} house of ${meaning} falls in ${hl.signName} with ${hTier} support, ${lordDesc}${occDesc}.`,
        );
      }
    } else if (unknownBirthTime) {
      // OQ-1: share reliable planetary signs without house numbers
      for (const name of ['Sun', 'Moon', 'Mercury', 'Jupiter', 'Venus', 'Saturn']) {
        const pos = planetByName.get(name);
        if (pos?.signName && pos.uncertainty.signReliable) {
          allowedPlanets.add(name);
          allowedSigns.add(pos.signName);
        }
      }
    }

    // Topic Varga slice (skip if house-level suppressed, preserve reliable planet signs)
    const vargaKey = SUBTOPIC_VARGA[subTopic];
    const varga = vargaKey ? payload.divisionalCharts[vargaKey] : undefined;
    if (varga && !isCompactTopic) {
      const reliablePlanets = varga.planets
        .filter(p => p.planetVargaSignReliable && p.signName)
        .filter(p => ['Jupiter', 'Mercury', 'Venus', 'Saturn', 'Sun', 'Moon'].includes(p.name))
        .slice(0, 3);
      for (const rp of reliablePlanets) {
        allowedPlanets.add(rp.name);
        if (rp.signName) {
          allowedSigns.add(rp.signName);
          if (!vargaPlanetSigns[rp.name]) vargaPlanetSigns[rp.name] = new Set<string>();
          vargaPlanetSigns[rp.name].add(rp.signName);
        }
        if (rp.house && !varga.ascendantUncertaintyGate.suppressed) {
          if (!vargaPlanetHouses[rp.name]) vargaPlanetHouses[rp.name] = new Set<number>();
          vargaPlanetHouses[rp.name].add(rp.house);
        }
      }
      if (!varga.ascendantUncertaintyGate.suppressed && varga.ascendant && reliablePlanets.length > 0) {
        allowedSigns.add(varga.ascendant.signName);
        ascendantSigns.add(varga.ascendant.signName);
        const pList = reliablePlanets
          .map(p => {
            if (p.house) allowedHouses.add(p.house);
            return `${p.name} in ${p.signName} (house ${p.house ?? '?'})`;
          })
          .join(' and ');
        sentences.push(
          `In your ${varga.id} chart rising in ${varga.ascendant.signName}, key placements are ${pList}.`,
        );
      } else if (reliablePlanets.length > 0) {
        const pList = reliablePlanets.map(p => `${p.name} in ${p.signName}`).join(', ');
        sentences.push(`In ${varga.id}, key planetary signs are ${pList}.`);
      }
    }

    // Interpretive Rule Table verdicts (Section 3.2, Tables 1-5)
    let evalResult: RuleTableEvaluation | null = null;
    if (subTopic === 'education_choice') {
      evalResult = evaluateEducationClusters(payload);
    } else if (subTopic === 'career_suitability') {
      evalResult = evaluateJobVsBusiness(payload);
    } else if (subTopic === 'foreign_travel_settlement') {
      evalResult = evaluateForeignContext(payload);
    } else if (subTopic === 'children_progeny') {
      evalResult = evaluateChildrenContext(payload);
    }
    if (evalResult) {
      interpretiveEvaluations.push(evalResult);
      sentences.push(evalResult.hedgedSummary);
      evidencePoints.push(evalResult.hedgedSummary);
    }

    const doshaNotes = evaluateDoshaVisibility(payload, subTopic);
    if (doshaNotes.kujaDoshaLine) {
      allowedPlanets.add('Mars');
      allowedPlanets.add('Jupiter');
      sentences.push(doshaNotes.kujaDoshaLine);
      evidencePoints.push(doshaNotes.kujaDoshaLine);
    }
    if (doshaNotes.kaalSarpLine) {
      allowedPlanets.add('Rahu');
      allowedPlanets.add('Ketu');
      sentences.push(doshaNotes.kaalSarpLine);
    }

    // Budhaditya mention ONLY for education/personality/career when present & non-compact
    if (
      !isCompactTopic &&
      ['education_choice', 'personality_yogas', 'overview_natal'].includes(subTopic) &&
      payload.yogas.some(y => y.id === 'budhaditya' && y.present)
    ) {
      allowedPlanets.add('Sun');
      allowedPlanets.add('Mercury');
      sentences.push('Sun and Mercury join cleanly to strengthen analytical expression.');
    }

    packTexts.natal_topic_pack = sentences.join(' ');
  }

  // =========================================================================
  // PACK 3: dasha_pack (Plain vocabulary; Sookshma ONLY if horizon <= 14d)
  // =========================================================================
  const activeChain = payload.dashaSystems.vimshottari.activeChainAtTarget;
  const dashaLevelPlanet: StructuredBriefFacts['dashaLevelPlanet'] = {
    md: allowDashaDetails && activeChain?.md ? activeChain.md : '',
    ad: allowDashaDetails && activeChain?.ad ? activeChain.ad : '',
    pd: allowDashaDetails && activeChain?.pd ? activeChain.pd : '',
    ...(allowDashaDetails && routedIntent.horizonDays <= 14 && activeChain?.sd
      ? { sd: activeChain.sd }
      : {}),
  };
  const dashaLevelEndDate: StructuredBriefFacts['dashaLevelEndDate'] = {};

  if (allowDashaDetails && activeChain) {
    const bits: string[] = [];
    const addEnd = (key: 'md' | 'ad' | 'pd' | 'sd', rawIso: string | null | undefined): string => {
      const ymd = extractIsoDate(rawIso);
      if (ymd) {
        dashaLevelEndDate[key] = ymd;
        allowedYearSet.add(Number(ymd.slice(0, 4)));
      }
      return formatCalendarDate(ymd);
    };

    if (activeChain.md) {
      allowedPlanets.add(activeChain.md);
      const d = addEnd('md', activeChain.mdEndUtcIso);
      bits.push(`${activeChain.md} major chapter${d ? ` until ${d}` : ''}`);
    }
    if (activeChain.ad) {
      allowedPlanets.add(activeChain.ad);
      const d = addEnd('ad', activeChain.adEndUtcIso);
      bits.push(`${activeChain.ad} sub-chapter${d ? ` until ${d}` : ''}`);
    }
    if (activeChain.pd) {
      allowedPlanets.add(activeChain.pd);
      const d = addEnd('pd', activeChain.pdEndUtcIso);
      bits.push(`${activeChain.pd} phase${d ? ` until ${d}` : ''}`);
    }
    if (routedIntent.horizonDays <= 14 && activeChain.sd) {
      allowedPlanets.add(activeChain.sd);
      const d = addEnd('sd', activeChain.sdEndUtcIso);
      bits.push(`a short focus under ${activeChain.sd}${d ? ` until ${d}` : ''}`);
    }

    packTexts.dasha_pack =
      bits.length > 0 ? `Your active timeline runs ${bits.join(', ')}.` : '';
  }

  // =========================================================================
  // PACK 4: transit_pack (Slow + topic lord for C; Slow + fast for D)
  // =========================================================================
  if (allowTransits && payload.gochara) {
    const includeFast = resolvedType === 'D' || routedIntent.horizonDays <= 14;
    const topicLordNames = new Set<string>();
    if (houseFrameAllowed && payload.houses.wholeSignHouseLords) {
      for (const hl of payload.houses.wholeSignHouseLords) {
        if (topicHouses.includes(hl.house)) topicLordNames.add(hl.lordPlanet);
      }
    }
    const filteredTransits = payload.gochara.transits
      .filter(t => {
        if (SLOW_TRANSIT_PLANETS.has(t.planet)) return true;
        if (topicLordNames.has(t.planet)) return true;
        return includeFast;
      })
      .slice(0, includeFast ? 5 : 3);

    const transitSentences: string[] = [];
    for (const t of filteredTransits) {
      allowedPlanets.add(t.planet);
      allowedSigns.add(t.currentSign);
      const frameBits: string[] = [];
      if (houseFrameAllowed) {
        frameBits.push(`house ${t.houseFromLagna} from rising sign`);
        allowedHouses.add(t.houseFromLagna);
      }
      if (payload.natalChart.moonSignIndex !== null) {
        frameBits.push(`house ${t.houseFromMoon} from Moon`);
        allowedHouses.add(t.houseFromMoon);
      }
      const toneWord = t.vedhaBlocked
        ? 'supportive impulse softened slightly'
        : t.netEffect === 1 || t.effectTone === 'good'
        ? 'supportive momentum'
        : t.netEffect === -1 || t.effectTone === 'bad' || t.effectTone === 'warn'
        ? 'calls for steady patience'
        : 'neutral movement';
      transitSentences.push(
        `Transiting ${t.planet}${t.isRetrograde ? ' (retrograde)' : ''} in ${t.currentSign} (${frameBits.join(' and ')}) brings ${toneWord}.`,
      );
    }
    packTexts.transit_pack = transitSentences.join(' ');
  }

  // =========================================================================
  // PACK 5: daily_phase_pack (HARD-EXCLUDED outside Type D / daily queries)
  // =========================================================================
  const sadeSatiPhase: StructuredBriefFacts['sadeSatiPhase'] =
    allowDailyPhases && payload.gochara ? payload.gochara.sadeSati.phase : 'Inactive';
  const saturnPhaseKind =
    allowDailyPhases && payload.gochara?.saturnPhase
      ? payload.gochara.saturnPhase.kind
      : 'none';

  if (allowDailyPhases && payload.gochara) {
    const g = payload.gochara;
    const phaseBits: string[] = [];
    allowedPlanets.add('Saturn');
    allowedSigns.add(g.sadeSati.saturnSign);

    if (g.sadeSati.active) {
      phaseBits.push(
        `Sade Sati ${g.sadeSati.phase} phase is active with Saturn in ${g.sadeSati.saturnSign}.`,
      );
    } else if (g.saturnPhase?.kind === 'ashtama_shani') {
      phaseBits.push(
        `Saturn transits your 8th sign from Moon in ${g.sadeSati.saturnSign}, favoring patient routines.`,
      );
    } else {
      phaseBits.push('You are clear of Sade Sati.');
    }

    if (g.chandrabala) {
      allowedPlanets.add('Moon');
      allowedSigns.add(g.chandrabala.transitMoonSign);
      allowedHouses.add(g.chandrabala.houseFromNatalMoon);
      phaseBits.push(
        g.chandrabala.isChandrashtama
          ? `Moon is in ${g.chandrabala.transitMoonSign} (8th from natal Moon), so avoid rushed commitments today.`
          : g.chandrabala.favorable
          ? `Daily Moon in ${g.chandrabala.transitMoonSign} offers supportive emotional pacing.`
          : `Daily Moon in ${g.chandrabala.transitMoonSign} brings quiet neutral pacing.`,
      );
    }

    if (g.tarabala) {
      phaseBits.push(
        `Tarabala is ${g.tarabala.favorable ? 'supportive' : 'mixed'} (${g.tarabala.taraName} star).`,
      );
    }

    const pCur = payload.panchanga?.observerCurrent;
    if (pCur && (subTopic === 'daily_panchanga' || subTopic === 'overview_period')) {
      phaseBits.push(
        `Today Panchanga shows ${pCur.vara}, ${pCur.tithi.name} tithi, ${pCur.nakshatra.name} nakshatra, and ${pCur.yoga.name} yoga.`,
      );
    }
    packTexts.daily_phase_pack = phaseBits.join(' ');
    if (phaseBits.length > 0 && evidencePoints.length < 3) {
      evidencePoints.push(phaseBits.slice(0, 2).join(' '));
    }
  }

  // =========================================================================
  // PACK 6: timing_windows_pack (Max 3, no Sookshma unless <= 14d)
  // =========================================================================
  const windows: StructuredBriefFacts['windows'] = [];
  if (
    resolvedType === 'A' &&
    /^\d{4}-\d{2}-\d{2}$/.test(payload.birthData.dateNormalizedIso)
  ) {
    windows.push({
      id: 'profile:dob',
      startIso: payload.birthData.dateNormalizedIso,
      endIso: payload.birthData.dateNormalizedIso,
      polarity: 'neutral',
      planets: [],
      signs: [],
      eventType: 'today',
    });
  }
  if (packsUsed.includes('timing_windows_pack')) {
    const horizonCap = Math.max(7, routedIntent.horizonDays || 540);
    const maxWins = resolvedType === 'D' ? 1 : 3;
    const winSentences: string[] = [];

    const dashaShifts = (payload.dashaSystems.vimshottari.upcomingTransitions ?? [])
      .filter(t => {
        if (t.daysUntilTarget <= 0 || t.daysUntilTarget > horizonCap) return false;
        if (t.level === 'Sookshma' || t.level === 'Prana') {
          return horizonCap <= 14;
        }
        return true;
      })
      .slice(0, maxWins);

    for (const dt of dashaShifts) {
      const ymd = extractIsoDate(dt.utcIso);
      if (!ymd) continue;
      allowedYearSet.add(Number(ymd.slice(0, 4)));
      const lvlLower = dt.level.toLowerCase();
      const levelKey = lvlLower.startsWith('maha')
        ? 'mahadasha'
        : lvlLower.startsWith('antar')
        ? 'antardasha'
        : lvlLower.startsWith('praty')
        ? 'pratyantar'
        : 'sookshma';
      const levelWord =
        levelKey === 'mahadasha'
          ? 'major chapter shift'
          : levelKey === 'antardasha'
          ? 'sub-chapter shift'
          : levelKey === 'pratyantar'
          ? 'phase shift'
          : 'next step';
      const shiftPlanets = dt.title
        .split(/[-\s/]+/)
        .filter(p => PLANET_NAMES.includes(p as (typeof PLANET_NAMES)[number]));
      for (const sp of shiftPlanets) allowedPlanets.add(sp);
      const cleanTitle = dt.title.replace(/\b(?:Pratyantardasha|Pratyantar|Antardasha|Mahadasha|Sookshma)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
      const line = `${cleanTitle} (${levelWord}) begins around ${formatCalendarDate(ymd)}.`;
      winSentences.push(line);
      favorableWindows.push(line);
      windows.push({
        id: `dasha_${levelKey}_${ymd}`,
        startIso: todayIso,
        endIso: ymd,
        polarity: 'neutral',
        planets: shiftPlanets,
        signs: [],
        eventType: 'dasha_shift',
      });
    }

    if (winSentences.length < maxWins && payload.transitEvents) {
      for (const ing of payload.transitEvents.ingresses) {
        if (!SLOW_TRANSIT_PLANETS.has(ing.planet)) continue;
        const ymd = extractIsoDate(ing.utcIso);
        if (!ymd) continue;
        const toSign = SIGNS[ing.toSignIndex] ?? '';
        if (!toSign) continue;
        allowedPlanets.add(ing.planet);
        allowedSigns.add(toSign);
        allowedYearSet.add(Number(ymd.slice(0, 4)));
        const line = `Transit shift: ${ing.planet} moves into ${toSign} on ${formatCalendarDate(ymd)}.`;
        winSentences.push(line);
        favorableWindows.push(line);
        windows.push({
          id: `ing:${ing.planet}:${ymd}`,
          startIso: todayIso,
          endIso: ymd,
          polarity: 'favorable',
          planets: [ing.planet],
          signs: [toSign],
          eventType: 'ingress',
        });
        if (winSentences.length >= maxWins) break;
      }
    }
    packTexts.timing_windows_pack = winSentences.join(' ');
  }

  // =========================================================================
  // PACK 7: unsupported_boundary_pack
  // =========================================================================
  if (packsUsed.includes('unsupported_boundary_pack')) {
    const reason = routedIntent.unsupportedReason;
    if (reason === 'percentage') {
      packTexts.unsupported_boundary_pack =
        'Limitation: Vedic astrology cannot compute an exact numerical percentage score for outcomes; compare only the qualitative chart strengths listed.';
    } else if (reason === 'lottery') {
      packTexts.unsupported_boundary_pack =
        'Limitation: AstroChat cannot predict lottery numbers, gambling wins, or lucky betting picks.';
    } else if (reason === 'medical') {
      packTexts.unsupported_boundary_pack =
        'Limitation: AstroChat cannot provide medical diagnoses, prescriptions, or clinical advice; encourage consulting a qualified doctor.';
    } else {
      packTexts.unsupported_boundary_pack =
        'Limitation: AstroChat cannot recommend specific stocks, crypto trades, or guaranteed financial returns.';
    }
  }

  // =========================================================================
  // FOLLOW-UP SLOT: previous_answer_context (<= 45 tokens)
  // =========================================================================
  let previousTurnSlot: string | null = null;
  if (packsUsed.includes('previous_answer_context')) {
    previousTurnSlot = buildPreviousAnswerContext(previousMessages, question);
    if (previousTurnSlot) {
      packTexts.previous_answer_context = previousTurnSlot;
    }
  }

  // Assemble clean natural-prose user prompt ("User asked: ... Notes: ...")
  const noteParts: string[] = [];
  if (resolvedType === 'C' || resolvedType === 'D') {
    noteParts.push(`Today is ${todayLabel}.`);
  }
  const orderedOrder: ContextPackId[] = [
    'unsupported_boundary_pack',
    'profile_fact_pack',
    'natal_topic_pack',
    'dasha_pack',
    'transit_pack',
    'daily_phase_pack',
    'timing_windows_pack',
    'previous_answer_context',
  ];
  for (const id of orderedOrder) {
    const t = packTexts[id]?.trim();
    if (t) noteParts.push(t);
  }

  let notesBody = noteParts.join(' ');
  let promptText = `User asked: ${question.trim()}\nNotes: ${notesBody}`;
  while (approxTokens(promptText) > PACK_HARD_TOKEN_LIMIT && notesBody.length > 120) {
    // Trim from lowest-priority end cleanly by dropping trailing sentence
    const sents = splitSentencesSafe(notesBody);
    if (sents.length <= 2) break;
    sents.pop();
    notesBody = sents.join(' ');
    promptText = `User asked: ${question.trim()}\nNotes: ${notesBody}`;
  }

  const facts: ScopedStructuredBriefFacts = {
    todayIso,
    planetSign,
    planetHouse,
    planetRulesHouses,
    dashaLevelPlanet,
    dashaLevelEndDate,
    sadeSatiPhase,
    saturnPhaseKind,
    windows,
    allowedPlanets,
    allowedSigns,
    allowedHouses,
    allowedYearSet,
    ascendantSigns: Array.from(ascendantSigns),
    houseSigns: Array.from(houseSigns),
    vargaPlanetSigns: Object.fromEntries(
      Object.entries(vargaPlanetSigns).map(([k, s]) => [k, Array.from(s)]),
    ),
    vargaPlanetHouses: Object.fromEntries(
      Object.entries(vargaPlanetHouses).map(([k, s]) => [k, Array.from(s)]),
    ),
    questionType: routedIntent.questionType,
    resolvedType,
    subTopic,
    packsUsed,
    packsDropped,
    allowTransits,
    allowDashaDetails,
    allowDailyPhases,
    allowPercentages: false,
    requiredProfileAnchors,
    allowedFields,
  };

  const activeCats: PredictionCategoryId[] =
    routedIntent.categories.length > 0 ? routedIntent.categories : ['career'];

  return {
    question,
    detectedTopic: subTopic.replace(/_/g, ' '),
    categories: activeCats,
    todayIso,
    referenceDateLabel:
      routedIntent.timeHorizonLabel || `Today (${todayLabel})`,
    previousTurnSlot,
    promptText,
    estimatedTokens: approxTokens(promptText),
    facts,
    evidencePoints,
    favorableWindows,
    cautiousWindows,
    packTexts,
    packsUsed,
    packsDropped,
    interpretiveEvaluations,
    uiEvidenceScope: {
      resolvedType,
      subTopic,
      packsUsed,
      hideDrawer:
        routedIntent.hideEvidenceDrawer ||
        (resolvedType === 'E' && !routedIntent.isComparison),
      showBirthDetailsCaption: resolvedType === 'A',
      showComparisonBasisOnly:
        resolvedType === 'E' && Boolean(routedIntent.isComparison),
      horizonDays: routedIntent.horizonDays,
      rulesVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
    },
  };
}

function toRoutedHistoryEntry(
  userText: string,
  intent: RoutedIntent,
): RoutedTurnHistoryEntry {
  return {
    userText,
    questionType: intent.questionType,
    resolvedType: intent.resolvedType,
    subTopic: intent.subTopic,
    categories: intent.categories,
    safetySubMode: intent.safetySubMode,
    isComparison: intent.isComparison,
  };
}

/**
 * Derives UI scoping metadata for persisted chat messages in memory after app restart
 * without modifying the SQLite schema or writing any JSON blobs.
 * Re-runs the deterministic router against each assistant message's preceding user message
 * and falls back safely to a compact read-only topic chip from ai_message_categories if unresolved.
 */
export function derivePersistedMessageUiMeta(
  messages: PersistedChatMessage[],
): PersistedChatMessage[] {
  const ordered = [...messages].sort((a, b) => a.seq - b.seq);
  let lastTurnEntry: RoutedTurnHistoryEntry | null = null;

  return ordered.map((msg, idx) => {
    if (msg.role === 'user') {
      const routed = routeChatIntent(msg.content, {
        lastTurn: lastTurnEntry,
        lastCategories: lastTurnEntry?.categories,
      });
      if (routed.questionType === 'SAFETY') {
        lastTurnEntry = toRoutedHistoryEntry(msg.content, routed);
      } else if (!routed.clarificationNeeded) {
        lastTurnEntry = toRoutedHistoryEntry(msg.content, routed);
      }
      return msg;
    }

    if (msg.role !== 'assistant') {
      return msg;
    }

    if (msg.evidenceMeta) {
      if (msg.evidenceMeta.isSafetyTurn && lastTurnEntry) {
        lastTurnEntry = {
          ...lastTurnEntry,
          questionType: 'SAFETY',
          resolvedType: 'SAFETY',
          safetySubMode: 'distress',
        };
      }
      return msg;
    }

    // Find immediate preceding user prompt for this assistant turn
    let prevUser: PersistedChatMessage | undefined;
    for (let j = idx - 1; j >= 0; j--) {
      if (ordered[j].role === 'user') {
        prevUser = ordered[j];
        break;
      }
    }

    if (msg.messageType !== 'prediction_report') {
      const routedUser = prevUser
        ? routeChatIntent(prevUser.content, {
            lastTurn: lastTurnEntry,
            lastCategories: lastTurnEntry?.categories,
          })
        : null;
      const isSafety =
        routedUser?.questionType === 'SAFETY' ||
        isSafetyAssistantContent(msg.content);
      const isBirthCaption =
        !isSafety &&
        Boolean(
          prevUser &&
            /\b(?:dob|date\s+of\s+birth|birth\s*(?:date|time|place|details)|born|janam\s*tarikh|remind\s+me\s+where)\b/i.test(
              prevUser.content,
            ),
        );
      return {
        ...msg,
        evidenceMeta: {
          resolvedType: isSafety ? 'SAFETY' : isBirthCaption ? 'A' : 'B',
          hideDrawer: true,
          showBirthDetailsCaption: isBirthCaption,
          isSafetyTurn: isSafety,
        },
      };
    }

    if (!prevUser) {
      return {
        ...msg,
        evidenceMeta: {
          resolvedType: 'B',
          hideDrawer: true,
          showBirthDetailsCaption: false,
          legacyTopicChipOnly: Boolean(msg.queryCategories?.length),
        },
      };
    }

    // Replay router strictly using prior context (excluding current turn side effects)
    let priorEntry: RoutedTurnHistoryEntry | null = null;
    for (let k = 0; k < idx; k++) {
      const cand = ordered[k];
      if (cand === prevUser) break;
      if (cand.role === 'user') {
        const r = routeChatIntent(cand.content, {
          lastTurn: priorEntry,
          lastCategories: priorEntry?.categories,
        });
        if (r.questionType === 'SAFETY' || !r.clarificationNeeded) {
          priorEntry = toRoutedHistoryEntry(cand.content, r);
        }
      }
    }

    const routed = routeChatIntent(prevUser.content, {
      lastTurn: priorEntry,
      lastCategories: priorEntry?.categories,
    });

    if (routed.questionType === 'SAFETY') {
      return {
        ...msg,
        evidenceMeta: {
          resolvedType: 'SAFETY',
          hideDrawer: true,
          showBirthDetailsCaption: false,
          isSafetyTurn: true,
        },
      };
    }

    if (routed.clarificationNeeded) {
      return {
        ...msg,
        evidenceMeta: {
          resolvedType: 'B',
          hideDrawer: true,
          showBirthDetailsCaption: false,
          legacyTopicChipOnly: Boolean(msg.queryCategories?.length),
        },
      };
    }

    const resolvedType = routed.resolvedType;
    return {
      ...msg,
      evidenceMeta: {
        resolvedType,
        subTopic: routed.subTopic,
        packsUsed: [...routed.packsRequired],
        hideDrawer:
          routed.hideEvidenceDrawer ||
          (resolvedType === 'E' && !routed.isComparison),
        showBirthDetailsCaption: resolvedType === 'A',
        showComparisonBasisOnly:
          resolvedType === 'E' && Boolean(routed.isComparison),
        horizonDays: routed.horizonDays,
        rulesVersion: INTERPRETIVE_RULES_VERSION,
        releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      },
    };
  });
}
