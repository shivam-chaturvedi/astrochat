import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { HoroscopeFactor, HoroscopeSlotId } from '../../types/horoscope';
import { HoroscopeStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<
  HoroscopeStackParamList,
  'HoroscopeCategoryDetail'
>;

const SLOT_LABELS: Record<HoroscopeSlotId, string> = {
  A: 'Natal Domain Baseline',
  B: 'Active Dasha & Bhukti',
  C: 'Gochara, BAV & Vedha Transits',
  D: 'Daily Moon (Tarabala & Chandrabala)',
};

function effectToneOf(f: HoroscopeFactor): 'good' | 'warn' | 'default' {
  if (!f.available) return 'default';
  if (f.effect >= 0.15) return 'good';
  if (f.effect <= -0.15) return 'warn';
  return 'default';
}

function effectLabelOf(f: HoroscopeFactor): string {
  if (!f.available) return 'Omitted';
  if (f.effect >= 0.15) return `+${f.effect.toFixed(2)}`;
  if (f.effect <= -0.15) return f.effect.toFixed(2);
  return 'Neutral';
}

export function HoroscopeCategoryDetailScreen({ navigation, route }: Props) {
  const { category, horizon } = route.params;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { horoscopeReports, activeHoroscopeReport } = useAppState();

  const report = horoscopeReports[horizon] ?? activeHoroscopeReport;
  const cat = report?.categories[category];

  if (!report || !cat) {
    return (
      <ScreenBackground>
        <AppBar title="Domain Breakdown" onBack={() => navigation.goBack()} />
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="info"
            title="Horoscope Details Unavailable"
            description="Return to the Horoscope screen to compute the selected horizon first."
          />
        </View>
      </ScreenBackground>
    );
  }

  const slots: HoroscopeSlotId[] = ['A', 'B', 'C', 'D'];

  return (
    <ScreenBackground>
      <AppBar title={cat.title} onBack={() => navigation.goBack()} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
              {report.periodLabel}
            </Text>
            <TagBadge label={cat.statusLabel} tone={cat.statusTone} />
          </View>
          <Text style={[TYPOGRAPHY.readingBody, styles.heroSummary, { color: colors.text }]}>
            {cat.summaryText}
          </Text>
          <View style={styles.metaRow}>
            <TagBadge
              label={`Confidence: ${cat.confidenceTier}`}
              tone={cat.confidenceTier === 'high' ? 'good' : cat.confidenceTier === 'moderate' ? 'default' : 'warn'}
            />
            <TagBadge
              label={`Coverage: ${Math.round(cat.coverageRatio * 100)}%`}
              tone="default"
            />
            {cat.netScore !== null ? (
              <TagBadge
                label={`Balance: +${cat.positiveMass.toFixed(2)} / -${cat.negativeMass.toFixed(2)}`}
                tone="default"
              />
            ) : null}
          </View>
        </GlassCard>

        {slots.map(slot => {
          const items = cat.factors.filter(f => f.slot === slot);
          if (items.length === 0) return null;
          return (
            <View key={slot}>
              <SectionLabel title={`Slot ${slot}: ${SLOT_LABELS[slot]}`} />
              <GlassCard>
                {items.map((factor, idx) => (
                  <ListRow
                    key={factor.id}
                    lead={
                      <IconBox
                        name={
                          !factor.available
                            ? 'ban'
                            : factor.effect >= 0.15
                              ? 'check'
                              : factor.effect <= -0.15
                                ? 'triangle-alert'
                                : 'info'
                        }
                      />
                    }
                    title={factor.label}
                    sub={`${factor.detail}${factor.periodSpanLabel ? ` (${factor.periodSpanLabel})` : ''}`}
                    end={
                      <TagBadge
                        label={effectLabelOf(factor)}
                        tone={effectToneOf(factor)}
                      />
                    }
                    last={idx === items.length - 1}
                  />
                ))}
              </GlassCard>
            </View>
          );
        })}

        <GlassCard style={styles.disclaimerCard}>
          <View style={styles.disclaimerRow}>
            <AppIcon name="info" size={14} color={colors.muted} />
            <Text style={[TYPOGRAPHY.sub, styles.disclaimerText, { color: colors.muted }]}>
              {report.disclaimer}
            </Text>
          </View>
        </GlassCard>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 6,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  heroCard: {
    marginBottom: SPACING.sm,
  },
  heroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  heroSummary: {
    marginBottom: 10,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  disclaimerCard: {
    marginTop: SPACING.md,
  },
  disclaimerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  disclaimerText: {
    flex: 1,
  },
});
