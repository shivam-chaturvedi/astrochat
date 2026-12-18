import { BirthTimeConfidence, PlanetPosition, TagTone } from '../types/astro';
import {
  ConfidenceTier,
  HoroscopeCategoryId,
  HoroscopeCategoryReport,
  HoroscopeFactor,
  HoroscopeHorizon,
  HoroscopeSlotId,
  HoroscopeStatusLabel,
} from '../types/horoscope';
import { buildCategoryNarrative, CATEGORY_TITLES } from './horoscopeNarrative';

// Experimental unapproved heuristic constants accepted under Q-HeuristicDefaults for tuning in H6
export const SLOT_WEIGHTS: Record<
  HoroscopeHorizon,
  Record<HoroscopeSlotId, number>
> = {
  day: { A: 0.3, B: 0.25, C: 0.3, D: 0.15 },
  week: { A: 0.3, B: 0.25, C: 0.35, D: 0.1 },
  month: { A: 0.3, B: 0.25, C: 0.45, D: 0 },
  year: { A: 0.3, B: 0.3, C: 0.4, D: 0 },
};

export const ALPHA_WEEK_FAST = 0.4;
export const BASE_GOCHARA_MAG = 0.65;
export const FUNCTIONAL_TILT_MAX = 0.15;
export const CONFLICT_MASS_THRESHOLD = 0.25;
export const CONFLICT_BALANCE_RATIO = 0.65;
export const CATEGORY_SUPPORTIVE_BAND = 0.2;
export const CATEGORY_MINDFUL_BAND = -0.2;
export const OVERALL_SUPPORTIVE_BAND = 0.15;
export const OVERALL_MINDFUL_BAND = -0.15;

export function getBavMultiplier(effectSign: -1 | 0 | 1, bavBindus?: number): number {
  if (effectSign === 0 || bavBindus === undefined || !Number.isFinite(bavBindus)) {
    return 1.0;
  }
  if (effectSign > 0) {
    if (bavBindus >= 5) return 1.25;
    if (bavBindus <= 3) return 0.75;
    return 1.0;
  }
  // Adverse transit: low BAV amplifies friction (1.25x), high BAV softens friction (0.75x)
  if (bavBindus <= 3) return 1.25;
  if (bavBindus >= 5) return 0.75;
  return 1.0;
}

export function getFunctionalTilt(
  effectSign: -1 | 0 | 1,
  functionalNature?: PlanetPosition['functionalNature'],
): number {
  if (effectSign === 0 || !functionalNature || functionalNature === 'Neutral') {
    return 0;
  }
  if (functionalNature === 'Yogakaraka' || functionalNature === 'Benefic') {
    // Boosts supportive transits (+15%), softens adverse transits (-15%)
    return effectSign > 0 ? FUNCTIONAL_TILT_MAX : -FUNCTIONAL_TILT_MAX;
  }
  // Functional malefic mildly dampens supportive (+ -> -10%) or sharpens adverse (- -> +10%)
  return effectSign > 0 ? -0.1 : 0.1;
}

/**
 * Computes bounded Gochara factor effect e_f in [-1, +1] using BAV multiplier and Lagna functional tilt.
 * Max amplitude = 0.65 * 1.25 * 1.15 = 0.934 <= 1.0 (zero saturation distortion).
 */
export function computeBavTransitEffect(
  netEffect: -1 | 0 | 1,
  bavBindus?: number,
  functionalNature?: PlanetPosition['functionalNature'],
): number {
  if (netEffect === 0) return 0;
  const mult = getBavMultiplier(netEffect, bavBindus);
  const tilt = getFunctionalTilt(netEffect, functionalNature);
  const raw = netEffect * BASE_GOCHARA_MAG * mult * (1 + tilt);
  return Math.max(-1, Math.min(1, raw));
}

interface SlotAggregationResult {
  uFull: number;
  uAvail: number;
  sHat: number;
  mPlus: number;
  mMinus: number;
}

function aggregateLinearFactors(factors: HoroscopeFactor[]): SlotAggregationResult {
  let uFull = 0;
  let uAvail = 0;
  let numS = 0;
  let numPos = 0;
  let numNeg = 0;

  for (const f of factors) {
    const wt = Math.max(0, f.weight) * Math.max(0, f.tau);
    if (wt === 0) continue;
    uFull += wt;
    if (!f.available) continue;
    uAvail += wt;
    const clamped = Math.max(-1, Math.min(1, f.effect));
    numS += wt * clamped;
    if (clamped > 0) numPos += wt * clamped;
    else if (clamped < 0) numNeg += wt * Math.abs(clamped);
  }

  if (uAvail <= 0) {
    return { uFull, uAvail: 0, sHat: 0, mPlus: 0, mMinus: 0 };
  }
  return {
    uFull,
    uAvail,
    sHat: numS / uAvail,
    mPlus: numPos / uAvail,
    mMinus: numNeg / uAvail,
  };
}

function aggregateSlot(
  slot: HoroscopeSlotId,
  horizon: HoroscopeHorizon,
  factors: HoroscopeFactor[],
): SlotAggregationResult {
  if (horizon === 'week' && slot === 'C') {
    const fast = factors.filter(f => f.subGroup === 'fast');
    const slow = factors.filter(f => f.subGroup === 'slow');
    if (fast.length > 0 && slow.length > 0) {
      const fAgg = aggregateLinearFactors(fast);
      const sAgg = aggregateLinearFactors(slow);
      const uFull = fAgg.uFull + sAgg.uFull;
      const uAvail = fAgg.uAvail + sAgg.uAvail;
      if (fAgg.uAvail > 0 && sAgg.uAvail > 0) {
        return {
          uFull,
          uAvail,
          sHat: ALPHA_WEEK_FAST * fAgg.sHat + (1 - ALPHA_WEEK_FAST) * sAgg.sHat,
          mPlus: ALPHA_WEEK_FAST * fAgg.mPlus + (1 - ALPHA_WEEK_FAST) * sAgg.mPlus,
          mMinus: ALPHA_WEEK_FAST * fAgg.mMinus + (1 - ALPHA_WEEK_FAST) * sAgg.mMinus,
        };
      }
      if (fAgg.uAvail > 0) return { ...fAgg, uFull };
      if (sAgg.uAvail > 0) return { ...sAgg, uFull };
      return { uFull, uAvail: 0, sHat: 0, mPlus: 0, mMinus: 0 };
    }
  }
  return aggregateLinearFactors(factors);
}

export function classifyScoreBand(params: {
  netScore: number | null;
  posMass: number;
  negMass: number;
  supportiveBand: number;
  mindfulBand: number;
  forceCapMixed?: boolean;
}): { label: HoroscopeStatusLabel; tone: TagTone } {
  const { netScore, posMass, negMass, supportiveBand, mindfulBand, forceCapMixed } = params;
  if (netScore === null) {
    return { label: 'Insufficient Data', tone: 'default' };
  }
  const hasBalancedConflict =
    posMass >= CONFLICT_MASS_THRESHOLD &&
    negMass >= CONFLICT_MASS_THRESHOLD &&
    Math.abs(netScore) < supportiveBand &&
    Math.max(posMass, negMass) > 0 &&
    Math.min(posMass, negMass) / Math.max(posMass, negMass) >=
      CONFLICT_BALANCE_RATIO;
  if (hasBalancedConflict) {
    return { label: 'Mixed', tone: 'warn' };
  }
  if (netScore >= supportiveBand) {
    if (forceCapMixed) {
      return { label: 'Mixed', tone: 'warn' };
    }
    return { label: 'Supportive', tone: 'good' };
  }
  if (netScore <= mindfulBand) {
    return { label: 'Mindful', tone: 'warn' };
  }
  return { label: 'Mixed', tone: 'default' };
}

export function deriveNonInflatingConfidence(params: {
  statusLabel: HoroscopeStatusLabel;
  coverageRatio: number;
  d1LagnaReliable: boolean;
  vargaReliable?: boolean;
  birthTimeConfidence: BirthTimeConfidence;
  isPolarDay?: boolean;
}): ConfidenceTier {
  const {
    statusLabel,
    coverageRatio,
    d1LagnaReliable,
    vargaReliable = true,
    birthTimeConfidence,
    isPolarDay = false,
  } = params;

  if (
    statusLabel === 'Insufficient Data' ||
    coverageRatio < 0.55 ||
    !d1LagnaReliable ||
    birthTimeConfidence === 'unknown'
  ) {
    return 'low';
  }
  if (coverageRatio < 0.9 || !vargaReliable || isPolarDay) {
    return 'moderate';
  }
  return 'high';
}

export function scoreHoroscopeCategory(params: {
  category: HoroscopeCategoryId;
  horizon: HoroscopeHorizon;
  factors: HoroscopeFactor[];
  birthTimeConfidence: BirthTimeConfidence;
  d1LagnaReliable: boolean;
  vargaReliable?: boolean;
  isPolarDay?: boolean;
  chandrashtamaMajorityCap?: boolean;
}): HoroscopeCategoryReport {
  const {
    category,
    horizon,
    factors,
    birthTimeConfidence,
    d1LagnaReliable,
    vargaReliable = true,
    isPolarDay = false,
    chandrashtamaMajorityCap = false,
  } = params;

  const weights = SLOT_WEIGHTS[horizon];
  const slots: HoroscopeSlotId[] = ['A', 'B', 'C', 'D'];
  let wAvail = 0;
  let coverageRatio = 0;
  let numS = 0;
  let numPos = 0;
  let numNeg = 0;

  for (const s of slots) {
    const w = weights[s];
    if (w <= 0) continue;
    const slotFactors = factors.filter(f => f.slot === s);
    const agg = aggregateSlot(s, horizon, slotFactors);
    if (agg.uFull > 0) {
      coverageRatio += w * (agg.uAvail / agg.uFull);
    }
    if (agg.uAvail > 0) {
      wAvail += w;
      numS += w * agg.sHat;
      numPos += w * agg.mPlus;
      numNeg += w * agg.mMinus;
    }
  }

  coverageRatio = Math.max(0, Math.min(1, Number(coverageRatio.toFixed(6))));

  let netScore: number | null = null;
  let positiveMass = 0;
  let negativeMass = 0;

  if (wAvail > 0 && coverageRatio >= 0.25) {
    netScore = Number((numS / wAvail).toFixed(4));
    positiveMass = Number((numPos / wAvail).toFixed(4));
    negativeMass = Number((numNeg / wAvail).toFixed(4));
  }

  const band = classifyScoreBand({
    netScore,
    posMass: positiveMass,
    negMass: negativeMass,
    supportiveBand: CATEGORY_SUPPORTIVE_BAND,
    mindfulBand: CATEGORY_MINDFUL_BAND,
    forceCapMixed: chandrashtamaMajorityCap && horizon === 'day',
  });

  const confidenceTier = deriveNonInflatingConfidence({
    statusLabel: band.label,
    coverageRatio,
    d1LagnaReliable,
    vargaReliable,
    birthTimeConfidence,
    isPolarDay,
  });

  const narrative = buildCategoryNarrative({
    category,
    horizon,
    statusLabel: band.label,
    confidenceTier,
    birthTimeConfidence,
    factors,
    isPolarDay,
  });

  return {
    id: category,
    title: CATEGORY_TITLES[category],
    netScore,
    positiveMass,
    negativeMass,
    coverageRatio,
    statusLabel: band.label,
    statusTone: band.tone,
    confidenceTier,
    summaryText: narrative.summaryText,
    factors,
    highlights: narrative.highlights,
    cautions: narrative.cautions,
  };
}

export function computeOverallHorizonScore(params: {
  categories: Record<HoroscopeCategoryId, HoroscopeCategoryReport>;
  horizon: HoroscopeHorizon;
  chandrashtamaMajorityCap?: boolean;
}): {
  overallScore: number | null;
  overallStatus: HoroscopeStatusLabel;
  overallTone: TagTone;
  overallConfidence: ConfidenceTier;
} {
  const { categories, horizon, chandrashtamaMajorityCap = false } = params;
  const list = Object.values(categories);
  const valid = list.filter(c => c.netScore !== null);

  if (valid.length === 0) {
    return {
      overallScore: null,
      overallStatus: 'Insufficient Data',
      overallTone: 'default',
      overallConfidence: 'low',
    };
  }

  const overallScore = Number(
    (valid.reduce((s, c) => s + (c.netScore ?? 0), 0) / valid.length).toFixed(4),
  );
  const posMass = valid.reduce((s, c) => s + c.positiveMass, 0) / valid.length;
  const negMass = valid.reduce((s, c) => s + c.negativeMass, 0) / valid.length;

  const band = classifyScoreBand({
    netScore: overallScore,
    posMass,
    negMass,
    supportiveBand: OVERALL_SUPPORTIVE_BAND,
    mindfulBand: OVERALL_MINDFUL_BAND,
    forceCapMixed: chandrashtamaMajorityCap && horizon === 'day',
  });

  const tiers: ConfidenceTier[] = valid.map(c => c.confidenceTier);
  const overallConfidence: ConfidenceTier = tiers.includes('low')
    ? 'low'
    : tiers.includes('moderate')
      ? 'moderate'
      : 'high';

  return {
    overallScore,
    overallStatus: band.label,
    overallTone: band.tone,
    overallConfidence,
  };
}
