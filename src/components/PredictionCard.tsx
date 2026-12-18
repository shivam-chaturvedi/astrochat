import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { TagTone } from '../types/astro';
import type { AiTurnDebugTrace } from '../engine/llm/aiPipelineDebugLogger';
import {
  AiEvidenceUiMeta,
  PredictionCategoryOutput,
  StructuredPredictionReport,
} from '../types/prediction';
import {
  EVIDENCE_LABELS,
  LAYER_LABELS,
  renderToneLabel,
} from '../engine/predictionTemplates';
import { AppIcon } from './AppIcon';
import { GlassCard } from './GlassCard';
import { TagBadge } from './TagBadge';
import { normalizeDisplayText } from '../utils/textNormalizer';

interface PredictionCardProps {
  report: StructuredPredictionReport;
  proseText?: string;
  evidenceMeta?: AiEvidenceUiMeta;
  debugTrace?: AiTurnDebugTrace;
}

const DAILY_NOISE_RULE_RE = /\b(?:tarabala|chandrabala|tithi|varshaphal|solar\s+return|muhurta)\b/i;
const TRANSIT_OR_DASHA_RULE_RE =
  /\b(?:transit|gochara|tarabala|chandrabala|solar\s+return|varshaphal|dasha|sade\s+sati|vedha)\b/i;

function scopeCategoriesForEvidence(
  categories: PredictionCategoryOutput[],
  evidenceMeta?: AiEvidenceUiMeta,
): PredictionCategoryOutput[] {
  if (!evidenceMeta) return categories;

  if (evidenceMeta.resolvedType === 'B') {
    const scoped: PredictionCategoryOutput[] = [];
    for (const cat of categories) {
      const natalPreds = cat.predictions.filter(
        p =>
          (p.analyticalLayer === 'L1_NATAL_PROMISE' ||
            p.analyticalLayer === 'L2_STRENGTH_MODIFIER' ||
            p.analyticalLayer === 'L3_VARGA_CONFIRMATION' ||
            p.analyticalLayer === 'L6_CONTRADICTION_CANCELLATION') &&
          !TRANSIT_OR_DASHA_RULE_RE.test(p.title) &&
          !TRANSIT_OR_DASHA_RULE_RE.test(p.prediction),
      );
      if (natalPreds.length > 0) {
        scoped.push({ ...cat, predictions: natalPreds });
      }
    }
    return scoped.slice(0, 2);
  }

  if (evidenceMeta.resolvedType === 'C') {
    const allowLunar = (evidenceMeta.horizonDays ?? 365) <= 7;
    const scoped: PredictionCategoryOutput[] = [];
    for (const cat of categories) {
      const timedPreds = cat.predictions.filter(p => {
        if (allowLunar) return true;
        return (
          !DAILY_NOISE_RULE_RE.test(p.title) &&
          !DAILY_NOISE_RULE_RE.test(p.prediction)
        );
      });
      if (timedPreds.length > 0) {
        scoped.push({ ...cat, predictions: timedPreds });
      }
    }
    return scoped;
  }

  return categories;
}

export const DevTraceInlinePill = React.memo(function DevTraceInlinePill({
  trace,
}: {
  trace: AiTurnDebugTrace;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);

  if (typeof __DEV__ === 'undefined' || !__DEV__) {
    return null;
  }

  return (
    <View style={styles.traceWrap}>
      <Pressable
        onPress={() => setOpen(v => !v)}
        accessibilityRole="button"
        accessibilityLabel="Toggle developer pipeline trace"
        style={[
          styles.tracePill,
          { borderColor: colors.line, backgroundColor: colors.glass2 },
        ]}
      >
        <Text style={[styles.tracePillText, { color: colors.muted }]}>
          Dev Trace · {trace.resolvedType}/{trace.source} · {trace.totalTurnMs}ms
        </Text>
      </Pressable>
      {open ? (
        <View
          style={[
            styles.tracePanel,
            { borderColor: colors.line, backgroundColor: colors.glass2 },
          ]}
        >
          <Text style={[styles.traceDetail, { color: colors.muted }]}>
            Type: {trace.questionType}→{trace.resolvedType} ({trace.subTopic}) · Rule: {trace.routerRuleMatched}
          </Text>
          <Text style={[styles.traceDetail, { color: colors.muted }]}>
            Packs: {trace.packsUsed.join(', ') || 'none'} (~{trace.briefTokensApprox}t)
          </Text>
          <Text style={[styles.traceDetail, { color: colors.muted }]}>
            Gen: {trace.generationMs}ms · Retry/C2: {trace.retryMs}ms · Load: {trace.modelLoadMs ?? 0}ms · Sim: {trace.similarityScoreVsRecent}
          </Text>
          <Text style={[styles.traceDetail, { color: colors.muted }]}>
            Failures: {trace.validationFailures.join(' | ') || 'none'}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

function toneForEvidence(
  cat: PredictionCategoryOutput,
): TagTone {
  if (cat.overallEvidence === 'insufficient_data') return 'default';
  if (cat.overallEvidence === 'mixed_signals' || cat.overallTone === 'cautious') {
    return 'warn';
  }
  if (cat.overallEvidence === 'strong_confluence' || cat.overallTone === 'supportive') {
    return 'good';
  }
  return 'default';
}

export const PredictionCard = React.memo(function PredictionCard({
  report,
  proseText,
  evidenceMeta,
  debugTrace,
}: PredictionCardProps) {
  const { colors } = useTheme();
  const [expandedRules, setExpandedRules] = useState(false);

  const dateTag = report.targetDateIso.slice(0, 10);
  const isDevTraceAllowed = !evidenceMeta?.isSafetyTurn && Boolean(debugTrace);

  // Type A: simple birth-details attribution caption, no chart header, no drawer
  if (evidenceMeta?.showBirthDetailsCaption) {
    return (
      <GlassCard style={styles.card}>
        {proseText ? (
          <Text style={[TYPOGRAPHY.bodySm, styles.proseText, { color: colors.text }]}>
            {proseText}
          </Text>
        ) : null}
        <Text style={[styles.sourceCaption, { color: colors.muted }]}>
          Source: From your saved birth details
        </Text>
        {isDevTraceAllowed && debugTrace ? (
          <DevTraceInlinePill trace={debugTrace} />
        ) : null}
      </GlassCard>
    );
  }

  // SAFETY / clarifier / pure Type E refusal: hide drawer & chart headers completely
  if (
    evidenceMeta?.isSafetyTurn ||
    (evidenceMeta?.hideDrawer &&
      !evidenceMeta.showComparisonBasisOnly &&
      !evidenceMeta.legacyTopicChipOnly)
  ) {
    return (
      <GlassCard style={styles.card}>
        {proseText ? (
          <Text style={[TYPOGRAPHY.bodySm, styles.proseText, { color: colors.text }]}>
            {proseText}
          </Text>
        ) : null}
        {isDevTraceAllowed && debugTrace ? (
          <DevTraceInlinePill trace={debugTrace} />
        ) : null}
      </GlassCard>
    );
  }

  // Unresolved restarted legacy rows: compact read-only topic chip only, no Gochara/Tarabala/Solar Return
  if (evidenceMeta?.legacyTopicChipOnly) {
    const topicNames = report.categories.map(c => c.title).join(', ');
    return (
      <GlassCard style={styles.card}>
        {proseText ? (
          <Text style={[TYPOGRAPHY.bodySm, styles.proseText, { color: colors.text }]}>
            {proseText}
          </Text>
        ) : null}
        {topicNames ? (
          <Text style={[styles.sourceCaption, { color: colors.muted }]}>
            Topic focus: {topicNames}
          </Text>
        ) : null}
        {isDevTraceAllowed && debugTrace ? (
          <DevTraceInlinePill trace={debugTrace} />
        ) : null}
      </GlassCard>
    );
  }

  const scopedCategories = scopeCategoriesForEvidence(report.categories, evidenceMeta);

  // Type E comparison: compact qualitative comparison basis only (no Gochara/Tarabala drawer)
  if (evidenceMeta?.showComparisonBasisOnly) {
    const basisTitles = scopedCategories
      .flatMap(c => c.predictions)
      .slice(0, 2)
      .map(p => p.title)
      .join(' · ');
    return (
      <GlassCard style={styles.card}>
        {proseText ? (
          <Text style={[TYPOGRAPHY.bodySm, styles.proseText, { color: colors.text }]}>
            {proseText}
          </Text>
        ) : null}
        <View
          style={[
            styles.basisChip,
            { borderColor: colors.line, backgroundColor: colors.glass2 },
          ]}
        >
          <Text style={[styles.sourceCaption, { color: colors.muted }]}>
            Qualitative Comparison Basis{basisTitles ? `: ${basisTitles}` : ''}
          </Text>
        </View>
        {isDevTraceAllowed && debugTrace ? (
          <DevTraceInlinePill trace={debugTrace} />
        ) : null}
      </GlassCard>
    );
  }

  const isTypeB = evidenceMeta?.resolvedType === 'B';
  const headerText = isTypeB ? 'NATAL BASIS · D1 & VARGA' : `CHART READING · ${dateTag}`;

  return (
    <GlassCard style={styles.card}>
      {/* Report Header */}
      <View style={styles.topRow}>
        <View style={styles.headerMeta}>
          <AppIcon name="orbit" size={14} color={colors.accent} />
          <Text style={[TYPOGRAPHY.tag, { color: colors.accent }]}>
            {headerText}
          </Text>
        </View>
      </View>

      {proseText ? (
        <Text style={[TYPOGRAPHY.bodySm, styles.proseText, { color: colors.text }]}>
          {normalizeDisplayText(proseText)}
        </Text>
      ) : (
        scopedCategories.map((cat, idx) => {
        const lead = cat.predictions[0];
        const activePeriodLabel = isTypeB
          ? null
          : cat.predictions.find(p => p.activePeriod)?.activePeriod?.label ?? null;

        return (
          <View
            key={cat.category}
            style={[
              styles.categoryBlock,
              idx > 0 ? [styles.catDivider, { borderTopColor: colors.line }] : null,
            ]}
          >
            {!isTypeB ? (
              <View style={styles.catHeader}>
                <View style={styles.catTitleCol}>
                  <Text style={[TYPOGRAPHY.label, { color: colors.text }]}>
                    {cat.title}
                  </Text>
                  <Text style={[styles.subMeta, { color: colors.muted }]}>
                    {renderToneLabel(cat.overallTone)} · {cat.independentLayersAligned.length} layer(s)
                  </Text>
                </View>
                <TagBadge
                  label={EVIDENCE_LABELS[cat.overallEvidence]}
                  tone={toneForEvidence(cat)}
                />
              </View>
            ) : null}

            {activePeriodLabel ? (
              <View
                style={[
                  styles.periodPill,
                  { backgroundColor: colors.glass2, borderColor: colors.line },
                ]}
              >
                <AppIcon name="clock" size={11} color={colors.muted} />
                <Text style={[styles.periodText, { color: colors.text }]}>
                  {activePeriodLabel}
                </Text>
              </View>
            ) : null}

            {cat.status === 'insufficient_data' || !lead ? (
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, lineHeight: 19 }]}>
                Additional birth chart details are needed for {cat.title}.
              </Text>
            ) : (
              <View style={styles.predList}>
                {cat.predictions.slice(0, 3).map(pred => (
                  <View key={pred.ruleId} style={styles.predItem}>
                    <Text style={[styles.predTitle, { color: colors.text }]}>
                      {normalizeDisplayText(pred.title)}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.bodySm,
                        { color: colors.muted, lineHeight: 19 },
                      ]}
                    >
                      {normalizeDisplayText(pred.prediction)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })
      )}

      {/* Collapsible Rules & Factors Breakdown */}
      {scopedCategories.length > 0 ? (
        <Pressable
          onPress={() => setExpandedRules(v => !v)}
          accessibilityRole="button"
          accessibilityLabel="Toggle rules and factors breakdown"
          style={[
            styles.expandBtn,
            { borderColor: colors.line, backgroundColor: colors.glass2 },
          ]}
        >
          <View style={styles.expandLeft}>
            <AppIcon name="info" size={14} color={colors.accent} />
            <Text style={[TYPOGRAPHY.sub, { color: colors.text, fontWeight: '600' }]}>
              Why this reading? (Rules & Factors)
            </Text>
          </View>
          <AppIcon
            name={expandedRules ? 'chevron-down' : 'chevron-right'}
            size={14}
            color={colors.muted}
          />
        </Pressable>
      ) : null}

      {expandedRules && scopedCategories.length > 0 ? (
        <View
          style={[
            styles.rulesDrawer,
            { backgroundColor: colors.glass2, borderColor: colors.line },
          ]}
        >
          {scopedCategories.map(cat => (
            <View key={`dbg-${cat.category}`} style={styles.drawerSection}>
              <Text style={[TYPOGRAPHY.tag, { color: colors.accent }]}>
                {cat.title.toUpperCase()}
              </Text>
              {cat.predictions.map(p => (
                <View key={`r-${p.ruleId}`} style={styles.ruleEntry}>
                  <Text style={[styles.ruleHeader, { color: colors.text }]}>
                    {p.title} · {LAYER_LABELS[p.analyticalLayer]}
                  </Text>
                  <Text style={[styles.ruleRef, { color: colors.muted }]}>
                    Source: {p.sourceReference}
                  </Text>
                  {p.supportingFactors.map((s, i) => (
                    <Text key={`s-${i}`} style={[styles.factorLine, { color: colors.good }]}>
                      + {s}
                    </Text>
                  ))}
                  {p.modifyingFactors.map((m, i) => (
                    <Text key={`m-${i}`} style={[styles.factorLine, { color: colors.muted }]}>
                      • {m}
                    </Text>
                  ))}
                  {p.contradictingFactors.map((c, i) => (
                    <Text key={`c-${i}`} style={[styles.factorLine, { color: colors.warn }]}>
                      ! {c}
                    </Text>
                  ))}
                  {p.exceptionsEvaluated.length > 0 ? (
                    <Text style={[styles.ruleRef, { color: colors.muted }]}>
                      Checked: {p.exceptionsEvaluated.join('; ')}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}

      {isDevTraceAllowed && debugTrace ? (
        <DevTraceInlinePill trace={debugTrace} />
      ) : null}
    </GlassCard>
  );
});

const styles = StyleSheet.create({
  proseText: {
    lineHeight: 21,
  },
  card: {
    padding: SPACING.base,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  categoryBlock: {
    gap: 6,
    paddingTop: 4,
  },
  catDivider: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 4,
  },
  catHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  catTitleCol: {
    flex: 1,
    gap: 1,
  },
  subMeta: {
    fontSize: 11.5,
  },
  periodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  periodText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  predList: {
    gap: 8,
  },
  predItem: {
    gap: 2,
  },
  predTitle: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginTop: 4,
  },
  expandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rulesDrawer: {
    padding: 11,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 10,
  },
  drawerSection: {
    gap: 6,
  },
  ruleEntry: {
    gap: 2,
    paddingLeft: 4,
  },
  ruleHeader: {
    fontSize: 12,
    fontWeight: '700',
  },
  ruleRef: {
    fontSize: 11,
    lineHeight: 15,
  },
  factorLine: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  sourceCaption: {
    fontSize: 11.5,
    marginTop: 2,
  },
  basisChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  traceWrap: {
    marginTop: 4,
    gap: 4,
  },
  tracePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  tracePillText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  tracePanel: {
    padding: 8,
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 2,
  },
  traceDetail: {
    fontSize: 10.5,
    lineHeight: 14,
  },
});
