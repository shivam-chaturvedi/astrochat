import { SIGN_MODALITY } from '../../data/astroConstants';
import { ComputedYogaItem } from '../../types/astro';
import { PredictionInputPayload } from '../../types/prediction';
import { SubTopicId } from '../predictionIntentRouter';

export const INTERPRETIVE_RULES_VERSION = '1.0.0' as const;
export const ASTRO_INTERPRETIVE_RELEASE_STATUS =
  'internal only, release blocked pending Jyotish reviewer sign-off (plan section 3.3)' as const;

export interface RuleTableEvaluation {
  ruleId: string;
  ruleVersion: typeof INTERPRETIVE_RULES_VERSION;
  releaseStatus: typeof ASTRO_INTERPRETIVE_RELEASE_STATUS;
  outcomeCode: string;
  hedgedSummary: string;
  isTieOrNeutral: boolean;
  weightsVerification: 'mixed_verified_houses_unverified_weights' | 'verified_classical';
  evidenceLines: string[];
}

function getHouseFrameAllowed(payload: PredictionInputPayload): boolean {
  return (
    payload.timeUncertainty.confidence !== 'unknown' &&
    payload.houses.natalHouseFrameReliable &&
    Boolean(payload.houses.wholeSignHouseLords?.length)
  );
}

function hasStrongDignity(dignity: string | null | undefined): boolean {
  return (
    dignity === 'Exalted' ||
    dignity === 'Moolatrikona' ||
    dignity === 'Own Sign'
  );
}

function savTierScore(sav: number[] | null, house: number): number {
  if (!sav || house < 1 || house > 12) return 0;
  const val = sav[house - 1];
  if (!Number.isFinite(val)) return 0;
  if (val >= 32) return 2;
  if (val >= 28) return 1;
  return 0;
}

function shadbalaBonus(payload: PredictionInputPayload, planetName: string): number {
  const entry = (payload.planetaryStrengths ?? []).find(
    s => s.planet === planetName,
  );
  if (!entry) return 0;
  if (entry.percentOfRequired >= 95) return 2;
  if (entry.percentOfRequired >= 80) return 1;
  return 0;
}

function addScore(map: Record<string, number>, key: string, pts: number): void {
  map[key] = (map[key] ?? 0) + pts;
}

// ============================================================================
// Table 1: Education / Field-of-Study Clusters
// Houses & D24 [Verified from source: BPHS Ch. 6, 15-16 via predictionRules.ts:1497-1612]
// Modern career/study cluster weights: [Unverified] -> hedged tendency wording & neutral ties
// ============================================================================
const EDU_CLUSTER_LABELS: Record<string, string> = {
  research_law_policy: 'higher research, law, policy, or teaching',
  analytics_computing_finance: 'analytics, computing, commerce, or quantitative study',
  engineering_technical: 'engineering or structured technical sciences',
  arts_design_media: 'creative arts, design, or communication',
  medicine_life_sciences: 'life sciences or healthcare-related study',
};

export function evaluateEducationClusters(
  payload: PredictionInputPayload,
): RuleTableEvaluation {
  const houseFrameAllowed = getHouseFrameAllowed(payload);
  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));

  if (!houseFrameAllowed) {
    // OQ-1 unknown birth time fallback: inspect planet dignities/yogas cleanly without houses
    const mercury = planetByName.get('Mercury');
    const jupiter = planetByName.get('Jupiter');
    const hasBudhaditya = payload.yogas.some(
      y => y.id === 'budhaditya' && y.present,
    );
    const note = hasBudhaditya
      ? 'With birth time uncertain, your Mercury and Sun alignment still points tentatively toward analytical, writing, or structured subjects.'
      : jupiter && hasStrongDignity(jupiter.dignity)
      ? 'With birth time uncertain, your well-placed Jupiter leans tentatively toward advisory, teaching, or deeper academic study.'
      : mercury
      ? 'With birth time uncertain, the chart leans evenly across analytical, communication, and practical subjects.'
      : 'With birth time uncertain, study tendencies remain balanced across general fields.';
    return {
      ruleId: 'RULE_EDU_CLUSTERS',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'balanced_uncertain_tob',
      hedgedSummary: note,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [note],
    };
  }

  const lordOfHouse = new Map<number, string>(
    (payload.houses.wholeSignHouseLords ?? []).map(hl => [hl.house, hl.lordPlanet]),
  );
  const eduHouses = new Set([2, 4, 5, 9]);
  const isEduPlanet = (name: string): boolean => {
    const pos = planetByName.get(name);
    if (!pos) return false;
    if (pos.wholeSignHouse !== null && eduHouses.has(pos.wholeSignHouse)) {
      return true;
    }
    return [2, 4, 5, 9].some(h => lordOfHouse.get(h) === name);
  };

  const scores: Record<string, number> = {
    research_law_policy: 0,
    analytics_computing_finance: 0,
    engineering_technical: 0,
    arts_design_media: 0,
    medicine_life_sciences: 0,
  };

  const jupiter = planetByName.get('Jupiter');
  const mercury = planetByName.get('Mercury');
  const sun = planetByName.get('Sun');
  const mars = planetByName.get('Mars');
  const venus = planetByName.get('Venus');
  const saturn = planetByName.get('Saturn');
  const rahu = planetByName.get('Rahu');
  const ketu = planetByName.get('Ketu');
  const moon = planetByName.get('Moon');

  // Research, Law & Policy
  if (jupiter && (isEduPlanet('Jupiter') || jupiter.wholeSignHouse === 5 || jupiter.wholeSignHouse === 9)) {
    addScore(scores, 'research_law_policy', 3);
    if (hasStrongDignity(jupiter.dignity)) addScore(scores, 'research_law_policy', 1);
  }
  if (sun?.wholeSignHouse === 9) addScore(scores, 'research_law_policy', 2);

  // Analytics, Computing & Finance
  if (mercury && isEduPlanet('Mercury')) addScore(scores, 'analytics_computing_finance', 3);
  if (payload.yogas.some(y => y.id === 'budhaditya' && y.present)) {
    addScore(scores, 'analytics_computing_finance', 2);
  }
  if (rahu?.wholeSignHouse === 5) addScore(scores, 'analytics_computing_finance', 1);

  // Engineering & Technical
  if (mars && isEduPlanet('Mars')) addScore(scores, 'engineering_technical', 3);
  if (saturn && (saturn.wholeSignHouse === 5 || lordOfHouse.get(5) === 'Saturn')) {
    addScore(scores, 'engineering_technical', 2);
  }
  if (ketu?.wholeSignHouse === 5) addScore(scores, 'engineering_technical', 1);

  // Arts, Design & Media
  if (venus && isEduPlanet('Venus')) addScore(scores, 'arts_design_media', 3);
  if (moon?.wholeSignHouse === 5) addScore(scores, 'arts_design_media', 2);

  // Medicine & Life Sciences
  const healCount = [sun, moon, mars].filter(
    p => p && p.wholeSignHouse !== null && [5, 6, 8].includes(p.wholeSignHouse),
  ).length;
  if (healCount >= 2) addScore(scores, 'medicine_life_sciences', healCount * 2);
  if (
    jupiter &&
    jupiter.signIndex !== null &&
    [3, 7, 11].includes(jupiter.signIndex) &&
    (jupiter.wholeSignHouse === 5 || jupiter.wholeSignHouse === 9)
  ) {
    addScore(scores, 'medicine_life_sciences', 2);
  }

  // D24 Siddhamsha reinforcements
  const d24 = payload.divisionalCharts.D24;
  if (d24 && !d24.ascendantUncertaintyGate.suppressed) {
    const d24ByName = new Map(d24.planets.map(p => [p.name, p]));
    const d24Asc = d24.ascendant?.signIndex;
    if (d24Asc !== undefined && d24Asc % 4 <= 1) {
      addScore(scores, 'engineering_technical', 1);
    }
    const d24Jup = d24ByName.get('Jupiter');
    const d24Mer = d24ByName.get('Mercury');
    const d24Ven = d24ByName.get('Venus');
    const d24Sat = d24ByName.get('Saturn');
    const d24Rah = d24ByName.get('Rahu');

    if (d24Mer?.house === 9 || d24Mer?.house === 1) {
      addScore(scores, 'analytics_computing_finance', 2);
      if (d24Mer.house === 9) addScore(scores, 'research_law_policy', 2);
    }
    if (d24Jup?.house === 9 || d24Jup?.house === 11) {
      addScore(scores, 'research_law_policy', 2);
    }
    if (d24Ven?.house && [1, 5, 9].includes(d24Ven.house)) {
      addScore(scores, 'arts_design_media', 2);
    }
    if (d24Sat?.house === 10 || d24Sat?.house === 6) {
      addScore(scores, 'engineering_technical', 2);
    }
    if (d24Rah?.house && [1, 5].includes(d24Rah.house)) {
      addScore(scores, 'analytics_computing_finance', 1);
    }
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [topKey, topScore] = ranked[0];
  const [secondKey, secondScore] = ranked[1];
  const tiedCount = ranked.filter(([, sc]) => sc >= topScore - 1 && sc >= 3).length;

  if (topScore < 3 || tiedCount >= 3) {
    const neutral =
      'Overall chart placements suggest balanced aptitude across structured analytical study and practical or creative communication fields rather than one narrow track.';
    return {
      ruleId: 'RULE_EDU_CLUSTERS',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'balanced_interdisciplinary',
      hedgedSummary: neutral,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [neutral],
    };
  }

  const includeSecond = secondScore >= topScore - 1 && secondScore >= 3;
  const hedgedSummary = includeSecond
    ? `Chart tendencies lean toward ${EDU_CLUSTER_LABELS[topKey]}, with complementary inclination toward ${EDU_CLUSTER_LABELS[secondKey]}.`
    : `Chart tendencies lean toward ${EDU_CLUSTER_LABELS[topKey]}.`;

  return {
    ruleId: 'RULE_EDU_CLUSTERS',
    ruleVersion: INTERPRETIVE_RULES_VERSION,
    releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
    outcomeCode: includeSecond ? `${topKey}+${secondKey}` : topKey,
    hedgedSummary,
    isTieOrNeutral: false,
    weightsVerification: 'mixed_verified_houses_unverified_weights',
    evidenceLines: [hedgedSummary],
  };
}

// ============================================================================
// Table 2: Career Suitability — Job vs Business
// Houses & D10 [Verified from source: BPHS Ch. 6 & 21 via predictionRules.ts:589-772]
// Balance score thresholds: [Unverified] -> hedged tendency wording & neutral ties
// ============================================================================
export function evaluateJobVsBusiness(
  payload: PredictionInputPayload,
): RuleTableEvaluation {
  const houseFrameAllowed = getHouseFrameAllowed(payload);
  if (!houseFrameAllowed) {
    const neutral =
      'With birth time uncertain, career aptitude appears evenly balanced between structured employment and independent consulting or trade.';
    return {
      ruleId: 'RULE_JOB_VS_BIZ',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'balanced_uncertain_tob',
      hedgedSummary: neutral,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [neutral],
    };
  }

  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));
  const lordOfHouse = new Map<number, string>(
    (payload.houses.wholeSignHouseLords ?? []).map(hl => [hl.house, hl.lordPlanet]),
  );
  const sav = payload.ashtakavarga?.savByHouse ?? null;

  let jobScore = savTierScore(sav, 6);
  let bizScore = savTierScore(sav, 7) + Math.min(1, savTierScore(sav, 11));

  const saturn = planetByName.get('Saturn');
  const sun = planetByName.get('Sun');
  const mercury = planetByName.get('Mercury');
  const venus = planetByName.get('Venus');
  const rahu = planetByName.get('Rahu');

  if (
    saturn &&
    (hasStrongDignity(saturn.dignity) ||
      (saturn.wholeSignHouse !== null && [6, 10, 11].includes(saturn.wholeSignHouse)))
  ) {
    jobScore += 2;
  }
  if (sun && (sun.wholeSignHouse === 1 || sun.wholeSignHouse === 10)) {
    jobScore += 1;
  }
  const l10 = lordOfHouse.get(10);
  const l10Pos = l10 ? planetByName.get(l10) : undefined;
  if (l10Pos?.wholeSignHouse === 6) jobScore += 2;
  if (rahu?.wholeSignHouse === 6) jobScore += 1;

  const l7 = lordOfHouse.get(7);
  const l7Pos = l7 ? planetByName.get(l7) : undefined;
  if (l7Pos?.wholeSignHouse && [10, 11, 2].includes(l7Pos.wholeSignHouse)) {
    bizScore += 2;
  }
  if (l10Pos?.wholeSignHouse && [7, 11].includes(l10Pos.wholeSignHouse)) {
    bizScore += 2;
  }
  if (
    mercury?.wholeSignHouse &&
    [1, 7, 10, 11].includes(mercury.wholeSignHouse) &&
    shadbalaBonus(payload, 'Mercury') >= 1
  ) {
    bizScore += 2;
  }
  if (
    venus?.wholeSignHouse &&
    [1, 7, 10, 11].includes(venus.wholeSignHouse)
  ) {
    bizScore += 2;
  }
  const l3 = lordOfHouse.get(3);
  if (l3 && shadbalaBonus(payload, l3) >= 1) bizScore += 1;

  const d10 = payload.divisionalCharts.D10;
  if (d10 && !d10.ascendantUncertaintyGate.suppressed) {
    const d10Map = new Map(d10.planets.map(p => [p.name, p]));
    if ([1, 6, 10].includes(d10Map.get('Saturn')?.house ?? -1)) jobScore += 1;
    if (d10Map.get('Rahu')?.house === 10) jobScore += 1;
    if ([1, 7, 10, 11].includes(d10Map.get('Mercury')?.house ?? -1)) bizScore += 1;
    if ([1, 7, 10, 11].includes(d10Map.get('Venus')?.house ?? -1)) bizScore += 1;
  }

  const diff = jobScore - bizScore;
  if (Math.abs(diff) <= 2) {
    const summary =
      'Job and business indicators sit closely balanced, often favoring structured corporate or consulting roles alongside partner-led or independent ventures.';
    return {
      ruleId: 'RULE_JOB_VS_BIZ',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'balanced_structured_and_independent',
      hedgedSummary: summary,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [summary],
    };
  }

  if (diff >= 3) {
    const summary =
      'Indicators lean modestly toward structured employment, institutional roles, or steady organizational leadership.';
    return {
      ruleId: 'RULE_JOB_VS_BIZ',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'service_or_structured_lean',
      hedgedSummary: summary,
      isTieOrNeutral: false,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [summary],
    };
  }

  const summary =
    'Indicators lean modestly toward independent business, trade, client partnerships, or self-directed enterprise.';
  return {
    ruleId: 'RULE_JOB_VS_BIZ',
    ruleVersion: INTERPRETIVE_RULES_VERSION,
    releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
    outcomeCode: 'business_or_trade_lean',
    hedgedSummary: summary,
    isTieOrNeutral: false,
    weightsVerification: 'mixed_verified_houses_unverified_weights',
    evidenceLines: [summary],
  };
}

// ============================================================================
// Table 3: Foreign Travel vs Settlement
// H1L in H7 -> foreign travel [Verified from source: VedAstro HoroscopeDataListStatic.cs:113]
// Permanent settlement scoring thresholds: [Unverified] -> hedged tendency wording
// ============================================================================
export function evaluateForeignContext(
  payload: PredictionInputPayload,
): RuleTableEvaluation {
  if (!getHouseFrameAllowed(payload)) {
    const neutral =
      'With birth time uncertain, foreign relocation cannot be distinguished reliably from general career or study travel.';
    return {
      ruleId: 'RULE_FOREIGN_TRAVEL',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'neutral_uncertain_tob',
      hedgedSummary: neutral,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [neutral],
    };
  }

  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));
  const lordOfHouse = new Map<number, string>(
    (payload.houses.wholeSignHouseLords ?? []).map(hl => [hl.house, hl.lordPlanet]),
  );

  let travelScore = 0;
  let settleScore = 0;

  const l1 = lordOfHouse.get(1);
  const l4 = lordOfHouse.get(4);
  const l9 = lordOfHouse.get(9);
  const l12 = lordOfHouse.get(12);
  const l1Pos = l1 ? planetByName.get(l1) : undefined;
  const l4Pos = l4 ? planetByName.get(l4) : undefined;
  const l9Pos = l9 ? planetByName.get(l9) : undefined;
  const l12Pos = l12 ? planetByName.get(l12) : undefined;
  const rahu = planetByName.get('Rahu');

  if (l1Pos?.wholeSignHouse && [7, 9].includes(l1Pos.wholeSignHouse)) travelScore += 2;
  if (l9Pos?.wholeSignHouse && [7, 9, 12].includes(l9Pos.wholeSignHouse)) travelScore += 2;
  if (rahu?.wholeSignHouse === 9 || rahu?.wholeSignHouse === 12) travelScore += 2;
  const lagnaIdx = payload.houses.ascendant?.signIndex;
  if (lagnaIdx !== undefined && SIGN_MODALITY[lagnaIdx] === 'Movable') travelScore += 1;

  if (l12Pos?.wholeSignHouse && [1, 4, 12].includes(l12Pos.wholeSignHouse)) settleScore += 2;
  if (l4Pos?.wholeSignHouse && [6, 9, 12].includes(l4Pos.wholeSignHouse)) settleScore += 2;
  if (rahu?.wholeSignHouse === 4 || rahu?.wholeSignHouse === 12) settleScore += 2;
  const d4 = payload.divisionalCharts.D4;
  if (d4 && !d4.ascendantUncertaintyGate.suppressed) {
    const d4Asc = d4.ascendant?.signIndex;
    if (d4Asc !== undefined && SIGN_MODALITY[d4Asc] === 'Movable') settleScore += 1;
  }

  if (travelScore < 3 && settleScore < 3) {
    const neutral =
      'The chart shows no strong standalone indicator for permanent overseas settlement, though occasional study or work travel remains open.';
    return {
      ruleId: 'RULE_FOREIGN_TRAVEL',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'neutral_travel_low',
      hedgedSummary: neutral,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [neutral],
    };
  }

  const summary =
    settleScore >= 4 && settleScore >= travelScore
      ? 'Chart placements suggest a noticeable inclination toward long-distance relocation or working away from your birth region.'
      : 'Chart placements lean more toward purposeful long-distance journeys, higher study, or work travel than clear permanent relocation.';

  return {
    ruleId: 'RULE_FOREIGN_TRAVEL',
    ruleVersion: INTERPRETIVE_RULES_VERSION,
    releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
    outcomeCode: settleScore >= 4 && settleScore >= travelScore ? 'settlement_lean' : 'travel_study_lean',
    hedgedSummary: summary,
    isTieOrNeutral: false,
    weightsVerification: 'mixed_verified_houses_unverified_weights',
    evidenceLines: [summary],
  };
}

// ============================================================================
// Table 4: Children / Progeny (Strictly non-fatalistic, no gender/childlessness)
// D7 Saptamsa formula [Verified from source: BPHS Ch. 6 via vargas.ts:70]
// Thresholds: [Unverified] -> supportive qualitative phrasing only
// ============================================================================
export function evaluateChildrenContext(
  payload: PredictionInputPayload,
): RuleTableEvaluation {
  if (!getHouseFrameAllowed(payload)) {
    const neutral =
      'With birth time uncertain, children-related themes center broadly on supportive Jupiter periods and family harmony rather than house-specific indicators.';
    return {
      ruleId: 'RULE_CHILDREN_D7',
      ruleVersion: INTERPRETIVE_RULES_VERSION,
      releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
      outcomeCode: 'neutral_uncertain_tob',
      hedgedSummary: neutral,
      isTieOrNeutral: true,
      weightsVerification: 'mixed_verified_houses_unverified_weights',
      evidenceLines: [neutral],
    };
  }

  const planetByName = new Map(payload.planetaryPositions.map(p => [p.name, p]));
  const lordOfHouse = new Map<number, string>(
    (payload.houses.wholeSignHouseLords ?? []).map(hl => [hl.house, hl.lordPlanet]),
  );
  const l5 = lordOfHouse.get(5);
  const l5Pos = l5 ? planetByName.get(l5) : undefined;
  const jupiter = planetByName.get('Jupiter');
  const d7 = payload.divisionalCharts.D7;

  const bits: string[] = [];
  if (l5Pos && l5Pos.wholeSignHouse !== null) {
    bits.push(
      `5th house lord ${l5Pos.name} sits in House ${l5Pos.wholeSignHouse} (${l5Pos.signName ?? 'chart sign'})`,
    );
  }
  if (jupiter?.signName && jupiter.wholeSignHouse !== null) {
    bits.push(
      `Jupiter sits in House ${jupiter.wholeSignHouse} (${jupiter.signName})`,
    );
  }
  if (d7 && !d7.ascendantUncertaintyGate.suppressed && d7.ascendant) {
    bits.push(`Saptamsa (D7) rises in ${d7.ascendant.signName}`);
  }

  const summary =
    bits.length > 0
      ? `In family and progeny analysis, ${bits.join(', ')}, pointing qualitatively toward nurturing family expression during supportive Jupiter or 5th-lord chapters.`
      : 'Family and progeny themes reflect gentle, supportive growth connected to your 5th-house and Jupiter placements.';

  return {
    ruleId: 'RULE_CHILDREN_D7',
    ruleVersion: INTERPRETIVE_RULES_VERSION,
    releaseStatus: ASTRO_INTERPRETIVE_RELEASE_STATUS,
    outcomeCode: 'supportive_progeny_qualitative',
    hedgedSummary: summary,
    isTieOrNeutral: false,
    weightsVerification: 'mixed_verified_houses_unverified_weights',
    evidenceLines: [summary],
  };
}

// ============================================================================
// Table 5: Kaal Sarp & Kuja Dosha Visibility Policy
// ============================================================================
export function evaluateDoshaVisibility(
  payload: PredictionInputPayload,
  subTopic: SubTopicId,
): {
  kaalSarpLine: string | null;
  kujaDoshaLine: string | null;
} {
  const showKaalSarp =
    subTopic === 'personality_yogas' || subTopic === 'overview_natal';
  const showKuja =
    subTopic === 'marriage_relationships' || subTopic === 'personality_yogas';

  const doshas: ComputedYogaItem[] = payload.doshas ?? [];
  const ks = doshas.find(d => d.id === 'kaal-sarp');
  const kd = doshas.find(d => d.id === 'mangal-dosha');

  let kaalSarpLine: string | null = null;
  if (showKaalSarp && ks?.present) {
    kaalSarpLine =
      'All seven classical planets fall on one side of the Rahu-Ketu axis (commonly called Kaal Sarp; note that classical Parashari texts do not define this as a standalone dosha).';
  }

  let kujaDoshaLine: string | null = null;
  if (showKuja && kd) {
    const cleanSummary = kd.summary.trim().replace(/\.+$/, '');
    if (kd.present) {
      kujaDoshaLine = `Kuja (Mangal) Dosha: present (${cleanSummary}).`;
    } else if (kd.cancelled) {
      kujaDoshaLine = `Kuja (Mangal) Dosha: cancelled (${cleanSummary}).`;
    } else if (kd.statusLabel?.startsWith('Mild')) {
      kujaDoshaLine =
        'No Kuja Dosha from Lagna; only mild positional consideration from Moon or Venus.';
    } else {
      kujaDoshaLine = 'No Kuja (Mangal) Dosha from Lagna.';
    }
  }

  return { kaalSarpLine, kujaDoshaLine };
}
