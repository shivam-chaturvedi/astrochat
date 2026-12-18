import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ProgressMeter } from '../../components/ProgressMeter';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { MilanStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<MilanStackParamList, 'MilanResult'>;

export function MilanResultScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    milanResult,
    activeComparisonProfileUpdated,
    recalculateActiveMilanWithUpdatedProfiles,
  } = useAppState();

  if (!milanResult) {
    return (
      <ScreenBackground>
        <AppBar title="Report" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="heart-handshake"
          title="No comparison yet"
          description="Select or enter both birth profiles to compute Ashtakoota compatibility."
          action={
            <ActionButton
              title="Back to setup"
              onPress={() => navigation.goBack()}
            />
          }
        />
      </ScreenBackground>
    );
  }

  const pct = (milanResult.adjustedTotalScore / milanResult.maxScore) * 100;
  const hasRawDiff = milanResult.rawTotalScore !== milanResult.adjustedTotalScore;
  const range = milanResult.scoreRange;
  const hasRangeSpread =
    range !== undefined && range.sensitiveKootas.length > 0;

  return (
    <ScreenBackground>
      <AppBar title="Report" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard padded>
          <View style={styles.heroCenter}>
            <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
              {`${milanResult.person1Name} (${milanResult.symmetricMode ? 'Equal partner' : milanResult.person1Role}) · ${milanResult.person2Name} (${milanResult.symmetricMode ? 'Equal partner' : milanResult.person2Role})`}
            </Text>
            <View style={styles.scoreRow}>
              <Text style={[styles.scoreBig, { color: colors.text }]}>
                {String(milanResult.adjustedTotalScore)}
              </Text>
              <Text style={[styles.scoreMax, { color: colors.muted }]}>
                {` / ${milanResult.maxScore}`}
              </Text>
            </View>
            <TagBadge
              label={milanResult.verdictLabel}
              tone={milanResult.verdictTone}
              style={styles.centerBadge}
            />
            {hasRawDiff ? (
              <TagBadge
                label={`Raw Score: ${milanResult.rawTotalScore} · Adjusted: ${milanResult.adjustedTotalScore} (${milanResult.firedExceptions.length} exemption)`}
                tone="warn"
                style={styles.centerBadge}
              />
            ) : (
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                {`Raw score: ${milanResult.rawTotalScore} / ${milanResult.maxScore}`}
              </Text>
            )}
            {hasRangeSpread && range ? (
              <View style={styles.rangeBox}>
                <TagBadge
                  label={`Uncertainty range: ${range.minAdjusted} to ${range.maxAdjusted} / 36 (${range.sensitiveKootas.join(', ')})`}
                  tone="warn"
                />
              </View>
            ) : null}
            <ProgressMeter percent={pct} />
            <Text style={[TYPOGRAPHY.sub, styles.conventionNote, { color: colors.muted }]}>
              {milanResult.bandConventionNote}
            </Text>
          </View>
        </GlassCard>

        <GlassCard>
          <ListRow
            lead={<AppIcon name="moon" size={16} color={colors.accent} />}
            title={milanResult.person1Name}
            sub={milanResult.person1Summary}
          />
          <ListRow
            lead={<AppIcon name="moon" size={16} color={colors.accent} />}
            title={milanResult.person2Name}
            sub={milanResult.person2Summary}
          />
          <ListRow
            lead={<IconBox name="compass" />}
            title="Calculation Setup"
            sub={`Ayanamsa: ${milanResult.ayanamsa.toUpperCase()} · Rahu/Ketu: ${milanResult.nodeMode === 'true' ? 'True' : 'Mean'} node`}
            last
          />
        </GlassCard>

        {activeComparisonProfileUpdated ? (
          <GlassCard padded>
            <ListRow
              lead={<IconBox name="info" />}
              title="Profile updated"
              sub="This saved comparison reflects the birth details stored when it was run. Recalculate to use updated profile details."
              last
            />
            <ActionButton
              title="Recalculate with Updated Profile"
              icon="refresh-cw"
              onPress={() => {
                void recalculateActiveMilanWithUpdatedProfiles();
              }}
            />
          </GlassCard>
        ) : null}

        <SectionLabel title="Ashtakoota (36-Point System)" />
        <GlassCard>
          {milanResult.ashtakoota.map((k, idx) => (
            <Pressable
              key={k.id}
              onPress={() =>
                navigation.navigate('KootaDetail', { kootaId: k.id })
              }
              android_ripple={{ color: colors.ripple }}
              accessibilityRole="button"
              accessibilityLabel={`${k.name} ${k.adjustedScore} of ${k.max}`}
              style={({ pressed }) => [
                styles.kootaRow,
                idx < milanResult.ashtakoota.length - 1
                  ? { borderBottomWidth: 1, borderBottomColor: colors.line }
                  : null,
                pressed ? { backgroundColor: colors.glass2 } : null,
              ]}
            >
              <View style={styles.kootaTextCol}>
                <View style={styles.kootaTitleLine}>
                  <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                    {k.name}
                  </Text>
                  {k.rawScore !== k.adjustedScore ? (
                    <TagBadge
                      label={`Raw ${k.rawScore} → ${k.adjustedScore}`}
                      tone="warn"
                    />
                  ) : null}
                </View>
                <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                  {k.summary}
                </Text>
                <ProgressMeter percent={(k.adjustedScore / k.max) * 100} />
              </View>
              <Text style={[TYPOGRAPHY.val, { color: colors.text }]}>
                {`${k.adjustedScore} / ${k.max}`}
              </Text>
              <AppIcon
                name="chevron-right"
                size={14}
                color={colors.muted}
              />
            </Pressable>
          ))}
        </GlassCard>

        <SectionLabel title="Key Classical Checks" />
        <GlassCard>
          <ListRow
            lead={<IconBox name="shield-check" />}
            title="Manglik compatibility"
            sub={milanResult.manglik.subtitle}
            end={
              <TagBadge
                label={milanResult.manglik.tagLabel}
                tone={milanResult.manglik.tagTone}
              />
            }
            onPress={() => navigation.navigate('Observations')}
          />
          <ListRow
            lead={<IconBox name="check" />}
            title="Bhakoot"
            sub={milanResult.bhakootCheck.subtitle}
            end={
              <TagBadge
                label={milanResult.bhakootCheck.tagLabel}
                tone={milanResult.bhakootCheck.tagTone}
              />
            }
            onPress={() => navigation.navigate('Observations')}
          />
          <ListRow
            lead={<IconBox name="triangle-alert" />}
            title="Nadi"
            sub={milanResult.nadiCheck.subtitle}
            end={
              <TagBadge
                label={milanResult.nadiCheck.tagLabel}
                tone={milanResult.nadiCheck.tagTone}
              />
            }
            onPress={() => navigation.navigate('Observations')}
            last
          />
        </GlassCard>

        <SectionLabel title="Manglik 3-Chart Reference Breakdown" />
        <GlassCard>
          {milanResult.manglikDetail.person1Refs.map(ref => (
            <ListRow
              key={`p1-${ref.reference}`}
              title={`${milanResult.person1Name} · From ${ref.reference}`}
              sub={ref.statusText}
              end={
                <TagBadge
                  label={
                    ref.unreliableDueToUncertainty
                      ? 'Unreliable'
                      : ref.active
                        ? 'Active'
                        : ref.exempted
                          ? 'Exempted'
                          : 'Clear'
                  }
                  tone={
                    ref.unreliableDueToUncertainty
                      ? 'warn'
                      : ref.active
                        ? 'warn'
                        : 'good'
                  }
                />
              }
            />
          ))}
          {milanResult.manglikDetail.person2Refs.map((ref, idx) => (
            <ListRow
              key={`p2-${ref.reference}`}
              title={`${milanResult.person2Name} · From ${ref.reference}`}
              sub={ref.statusText}
              end={
                <TagBadge
                  label={
                    ref.unreliableDueToUncertainty
                      ? 'Unreliable'
                      : ref.active
                        ? 'Active'
                        : ref.exempted
                          ? 'Exempted'
                          : 'Clear'
                  }
                  tone={
                    ref.unreliableDueToUncertainty
                      ? 'warn'
                      : ref.active
                        ? 'warn'
                        : 'good'
                  }
                />
              }
              last={idx === milanResult.manglikDetail.person2Refs.length - 1}
            />
          ))}
        </GlassCard>

        <GlassCard>
          <ListRow
            lead={<IconBox name="clock" />}
            title="Dasha Sandhi"
            sub={milanResult.dashaSandhiNote}
            last={!milanResult.timeUncertaintyNote}
          />
          {milanResult.timeUncertaintyNote ? (
            <ListRow
              lead={<IconBox name="info" />}
              title="Birth-time precision notice"
              sub={milanResult.timeUncertaintyNote}
              last
            />
          ) : null}
        </GlassCard>

        <ActionButton
          title="Read observations"
          icon="info"
          onPress={() => navigation.navigate('Observations')}
        />

        <Text style={[TYPOGRAPHY.sub, styles.disclaimerText, { color: colors.muted }]}>
          {milanResult.disclaimer}
        </Text>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  heroCenter: {
    alignItems: 'center',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
    marginBottom: 6,
  },
  scoreBig: {
    fontSize: 52,
    fontWeight: '700',
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
  },
  scoreMax: {
    fontSize: 18,
    fontWeight: '500',
  },
  centerBadge: {
    alignSelf: 'center',
    marginBottom: 6,
  },
  rangeBox: {
    marginTop: 4,
    marginBottom: 6,
  },
  conventionNote: {
    marginTop: 8,
    textAlign: 'center',
  },
  kootaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.base,
    paddingVertical: 13,
  },
  kootaTextCol: {
    flex: 1,
    minWidth: 0,
  },
  kootaTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  disclaimerText: {
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
