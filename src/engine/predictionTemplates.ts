import {
  AnalyticalLayer,
  PredictionCategoryId,
  PredictionCategoryOutput,
  PredictionItem,
  StructuredPredictionReport,
} from '../types/prediction';

export const NON_ADVISORY_DISCLAIMER =
  'Astrological insights are reflective interpretations from classical Parashari Jyotish texts and are never medical, diagnostic, legal, or financial advice.';

export const CATEGORY_TITLES: Record<PredictionCategoryId, string> = {
  personality: 'Personality & Temperament',
  career: 'Career & Work',
  finance: 'Finance & Resources',
  relationships: 'Relationships & Partnership',
  education: 'Education & Learning',
  health: 'Energy & Lifestyle Pacing',
  family_property: 'Family, Home & Property',
  current_period: 'Current Dasha & Gochara Synthesis',
  upcoming_periods: 'Upcoming Transitions & Timing Windows',
};

export const ALL_PREDICTION_CATEGORIES: PredictionCategoryId[] = [
  'personality',
  'career',
  'finance',
  'relationships',
  'education',
  'health',
  'family_property',
  'current_period',
  'upcoming_periods',
];

export const HEALTH_BANNED_TERMS = [
  'cancer',
  'tumor',
  'tumour',
  'diabetes',
  'diagnose',
  'diagnosis',
  'disease',
  'disorder',
  'heart attack',
  'stroke',
  'illness',
  'surgery',
  'hospital',
  'medication',
  'prescription',
  'cure',
  'terminal',
  'fracture',
  'depression',
  'anxiety disorder',
] as const;

export const FINANCE_BANNED_TERMS = [
  'guaranteed profit',
  'guaranteed return',
  'windfall',
  'jackpot',
  'lottery',
  'day trading',
  'crypto',
  'buy stocks',
  'sell stocks',
  'double your money',
  'get rich',
  '100% profit',
  'certain gain',
] as const;

export const EVIDENCE_LABELS: Record<
  PredictionCategoryOutput['overallEvidence'],
  string
> = {
  strong_confluence: 'Strong Confluence',
  moderate_support: 'Moderate Support',
  mixed_signals: 'Mixed Signals',
  weak_isolated: 'Weak / Isolated Signal',
  insufficient_data: 'Insufficient Data',
};

export const LAYER_LABELS: Record<AnalyticalLayer, string> = {
  L1_NATAL_PROMISE: 'Natal Promise (D1)',
  L2_STRENGTH_MODIFIER: 'Strength (Shadbala/SAV)',
  L3_VARGA_CONFIRMATION: 'Divisional Confirmation',
  L4_DASHA_ACTIVATION: 'Dasha Activation',
  L5_TRANSIT_ACTIVATION: 'Gochara Transit',
  L6_CONTRADICTION_CANCELLATION: 'Counter-Balance / Exemption',
};

export function renderToneLabel(
  tone: PredictionCategoryOutput['overallTone'],
): string {
  switch (tone) {
    case 'supportive':
      return 'Constructive';
    case 'mixed':
      return 'Mixed';
    case 'cautious':
      return 'Measured / Paced';
    case 'neutral':
    default:
      return 'Balanced';
  }
}

export function buildCategorySummaryLine(
  cat: PredictionCategoryOutput,
): string {
  if (cat.status === 'insufficient_data' || cat.predictions.length === 0) {
    const reasons = cat.missingInputs
      .slice(0, 2)
      .map(m => m.reason || m.path)
      .join('; ');
    return `Insufficient reliable chart data to evaluate ${cat.title}${reasons ? ` (${reasons})` : ''}.`;
  }

  const evidenceLabel = EVIDENCE_LABELS[cat.overallEvidence];
  const top = cat.predictions[0];
  const contradictionNote = cat.predictions.some(
    p => p.contradictingFactors.length > 0 || p.polarity === 'challenging',
  )
    ? ' Counter-factors are weighed alongside supportive indicators.'
    : '';
  return `${cat.title} (${evidenceLabel} across ${cat.independentLayersAligned.length} layer(s)): ${top.prediction}${contradictionNote}`;
}

export function buildAssistantNarrative(
  report: StructuredPredictionReport,
  queryCategories: PredictionCategoryId[],
): string {
  const targeted = report.categories.filter(c =>
    queryCategories.includes(c.category),
  );
  const shown = targeted.length > 0 ? targeted : report.categories;

  if (shown.length === 1) {
    return buildCategorySummaryLine(shown[0]);
  }

  const lines = shown.map(c => {
    const badge = EVIDENCE_LABELS[c.overallEvidence];
    const lead = c.predictions[0]?.title ?? 'Insufficient Data';
    return `• ${c.title} [${badge}]: ${lead}`;
  });
  return `${report.summaryBanner}\n\n${lines.join('\n')}`;
}

export function formatFactorsBullet(items: PredictionItem[]): string {
  return items
    .map(
      item =>
        `[${item.ruleId}] ${item.title} (${LAYER_LABELS[item.analyticalLayer]} · ${item.sourceReference})`,
    )
    .join('\n');
}
