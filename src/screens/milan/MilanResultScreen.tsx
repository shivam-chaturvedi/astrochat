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
  const { milanResult } = useAppState();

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

  const pct = (milanResult.totalScore / milanResult.maxScore) * 100;

  return (
    <ScreenBackground>
      <AppBar title="Report" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard padded>
          <View style={styles.heroCenter}>
            <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
              {`${milanResult.person1Name} and ${milanResult.person2Name}`}
            </Text>
            <View style={styles.scoreRow}>
              <Text style={[styles.scoreBig, { color: colors.text }]}>
                {String(milanResult.totalScore)}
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
            <ProgressMeter percent={pct} />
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
            last
          />
        </GlassCard>

        <SectionLabel title="Ashtakoota" />
        <GlassCard>
          {milanResult.ashtakoota.map((k, idx) => (
            <Pressable
              key={k.id}
              onPress={() =>
                navigation.navigate('KootaDetail', { kootaId: k.id })
              }
              android_ripple={{ color: colors.ripple }}
              style={({ pressed }) => [
                styles.kootaRow,
                idx < milanResult.ashtakoota.length - 1
                  ? { borderBottomWidth: 1, borderBottomColor: colors.line }
                  : null,
                pressed ? { backgroundColor: colors.glass2 } : null,
              ]}
            >
              <View style={styles.kootaTextCol}>
                <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                  {k.name}
                </Text>
                <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                  {k.summary}
                </Text>
                <ProgressMeter percent={(k.score / k.max) * 100} />
              </View>
              <Text style={[TYPOGRAPHY.val, { color: colors.text }]}>
                {`${k.score} / ${k.max}`}
              </Text>
              <AppIcon
                name="chevron-right"
                size={14}
                color={colors.muted}
              />
            </Pressable>
          ))}
        </GlassCard>

        <SectionLabel title="Key checks" />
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
});
