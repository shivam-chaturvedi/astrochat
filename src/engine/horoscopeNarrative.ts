import { BirthTimeConfidence, TagTone } from '../types/astro';
import {
  ConfidenceTier,
  HoroscopeCategoryId,
  HoroscopeCategoryReport,
  HoroscopeFactor,
  HoroscopeHorizon,
  HoroscopeStatusLabel,
} from '../types/horoscope';

export const CATEGORY_TITLES: Record<HoroscopeCategoryId, string> = {
  career: 'Career & Work',
  finance: 'Finances & Resources',
  relationships: 'Love & Family',
  health: 'Health & Energy',
};

export const HOROSCOPE_DISCLAIMER =
  'Astronomical positions use offline Swiss Ephemeris calculations; category readings reflect traditional Jyotish heuristics for personal reflection and scheduling, not medical, legal, or financial advice.';

const HORIZON_NOUN: Record<HoroscopeHorizon, string> = {
  day: 'today',
  week: 'this week',
  month: 'this month',
  year: 'this year',
};

function topSignedFactors(
  factors: HoroscopeFactor[],
  positive: boolean,
  limit = 2,
): HoroscopeFactor[] {
  return factors
    .filter(f => f.available && (positive ? f.effect > 0.08 : f.effect < -0.08))
    .sort((a, b) => Math.abs(b.effect) * b.weight * b.tau - Math.abs(a.effect) * a.weight * a.tau)
    .slice(0, limit);
}

export function buildCategoryNarrative(params: {
  category: HoroscopeCategoryId;
  horizon: HoroscopeHorizon;
  statusLabel: HoroscopeStatusLabel;
  confidenceTier: ConfidenceTier;
  birthTimeConfidence: BirthTimeConfidence;
  factors: HoroscopeFactor[];
  isPolarDay?: boolean;
}): {
  summaryText: string;
  highlights: string[];
  cautions: string[];
} {
  const { category, horizon, statusLabel, confidenceTier, factors, isPolarDay } = params;
  const periodPhrase = HORIZON_NOUN[horizon];
  const positives = topSignedFactors(factors, true, 3);
  const negatives = topSignedFactors(factors, false, 3);

  const highlights = positives.map(f => `${f.label}: ${f.detail}`);
  const cautions = negatives.map(f => `${f.label}: ${f.detail}`);

  if (statusLabel === 'Insufficient Data') {
    return {
      summaryText:
        `Confirmed birth-time or ephemeris evidence for ${CATEGORY_TITLES[category]} is insufficient ${periodPhrase}. Refine birth time details for a deeper domain reading.`,
      highlights,
      cautions,
    };
  }

  const parts: string[] = [];
  if (statusLabel === 'Supportive') {
    if (category === 'career') {
      parts.push(`Supportive planetary alignment encourages steady progress and clear professional initiative ${periodPhrase}.`);
    } else if (category === 'finance') {
      parts.push(`Constructive resource indicators favor disciplined budgeting, steady income flow, and measured planning ${periodPhrase}.`);
    } else if (category === 'relationships') {
      parts.push(`Supportive Venus and household indicators favor warmth, clear communication, and shared harmony ${periodPhrase}.`);
    } else {
      parts.push(`Balanced vitality and recovery rhythms support consistent daily pacing, hydration, and restorative sleep ${periodPhrase}.`);
    }
  } else if (statusLabel === 'Mixed') {
    const posLead = positives[0]?.label ?? 'supportive Dasha influences';
    const negLead = negatives[0]?.label ?? 'measured planetary pacing';
    parts.push(
      `${posLead} lends momentum ${periodPhrase}, while ${negLead} calls for patience and deliberate preparation.`,
    );
  } else {
    if (category === 'career') {
      parts.push(`Current transits call for extra documentation, conservative timelines, and steady follow-through ${periodPhrase}.`);
    } else if (category === 'finance') {
      parts.push(`Prudent cash-flow buffers, deferred speculative commitments, and expense review suit ${periodPhrase}.`);
    } else if (category === 'relationships') {
      parts.push(`Patience, attentive listening, and unhurried conversations help navigate domestic or partnership sensitivities ${periodPhrase}.`);
    } else {
      parts.push(`Lower-key energy rhythms suggest prioritizing rest, hydration, regular meals, and moderated workload ${periodPhrase}.`);
    }
  }

  if (positives[0] && statusLabel !== 'Mixed') {
    parts.push(`Key support: ${positives[0].label}.`);
  }
  if (negatives[0] && statusLabel === 'Mindful') {
    parts.push(`Focus area: ${negatives[0].label}.`);
  }

  if (category === 'health') {
    parts.push('Focuses strictly on daily energy pacing and wellness habits, never clinical guidance.');
  } else if (category === 'finance') {
    parts.push('Intended for budgeting rhythm rather than speculative or investment guarantees.');
  }

  if (confidenceTier === 'low') {
    parts.push('Confidence is reduced because birth-time uncertainty gates house-level factors.');
  } else if (isPolarDay && horizon === 'day') {
    parts.push('High-latitude polar solar conditions apply civil midnight boundaries today.');
  }

  return {
    summaryText: parts.join(' '),
    highlights,
    cautions,
  };
}

export function buildOverallNarrative(params: {
  horizon: HoroscopeHorizon;
  status: HoroscopeStatusLabel;
  tone: TagTone;
  categories: Record<HoroscopeCategoryId, HoroscopeCategoryReport>;
  activeDashaLabel: string;
  saturnPhaseSummary?: string;
  chandrashtamaActive?: boolean;
}): string {
  const {
    horizon,
    status,
    categories,
    activeDashaLabel,
    saturnPhaseSummary,
    chandrashtamaActive,
  } = params;

  const periodWord =
    horizon === 'day'
      ? 'Today'
      : horizon === 'week'
        ? 'This week'
        : horizon === 'month'
          ? 'This month'
          : 'This year';

  const strongest = (Object.values(categories) as HoroscopeCategoryReport[])
    .filter(c => c.netScore !== null)
    .sort((a, b) => (b.netScore ?? -1) - (a.netScore ?? -1))[0];

  const base =
    status === 'Insufficient Data'
      ? `${periodWord} carries limited house-level certainty under current birth-time margins (Dasha: ${activeDashaLabel}).`
      : status === 'Supportive'
        ? `${periodWord} reflects constructive alignment under ${activeDashaLabel}${strongest ? `, led by ${strongest.title}` : ''}.`
        : status === 'Mixed'
          ? `${periodWord} blends supportive and cautious influences under ${activeDashaLabel}; steady pacing balances competing signals.`
          : `${periodWord} favors deliberate pacing and protective buffers under ${activeDashaLabel}.`;

  const extras: string[] = [];
  if (horizon === 'day' && chandrashtamaActive) {
    extras.push('Moon transits your 8th house (Chandrashtama); keep major commitments unhurried.');
  }
  if (saturnPhaseSummary && /Sade Sati|Ashtama|Ardhashtama/.test(saturnPhaseSummary)) {
    extras.push(saturnPhaseSummary);
  }
  return [base, ...extras].join(' ');
}
