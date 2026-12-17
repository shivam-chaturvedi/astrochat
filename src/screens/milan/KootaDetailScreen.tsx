import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { MilanStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<MilanStackParamList, 'KootaDetail'>;

export function KootaDetailScreen({ navigation, route }: Props) {
  const { kootaId } = route.params;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { milanResult } = useAppState();

  const koota =
    milanResult?.ashtakoota.find(k => k.id === kootaId) ??
    milanResult?.ashtakoota[0];

  if (!koota) {
    return (
      <ScreenBackground>
        <AppBar title="Explanation" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="heart-handshake"
          title="No comparison loaded"
          description="Compare two profiles first to inspect each Koota score."
        />
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <AppBar title="Explanation" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard padded>
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
            {koota.name}
          </Text>
          <Text style={[styles.bigScore, { color: colors.text }]}>
            {`${koota.adjustedScore} / ${koota.max}`}
          </Text>
          {koota.rawScore !== koota.adjustedScore ? (
            <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
              {`Raw score before exemption: ${koota.rawScore} / ${koota.max}`}
            </Text>
          ) : null}
          <TagBadge label={koota.tagLabel} tone={koota.tagTone} />
        </GlassCard>

        <GlassCard>
          <ListRow title={milanResult?.person1Name ?? 'Partner 1'} sub={koota.person1Attr} />
          <ListRow
            title={milanResult?.person2Name ?? 'Partner 2'}
            sub={koota.person2Attr}
            last={!koota.exceptionApplied && !koota.contestedNote}
          />
          {koota.exceptionApplied ? (
            <ListRow
              title="Classical Exemption Applied"
              sub={koota.exceptionApplied}
              last={!koota.contestedNote}
            />
          ) : null}
          {koota.contestedNote ? (
            <ListRow
              title="Regional Variation Notice"
              sub={koota.contestedNote}
              last
            />
          ) : null}
        </GlassCard>

        <SectionLabel title="What it means" />
        <GlassCard padded>
          <Text style={[styles.para, { color: colors.muted }]}>
            {koota.meaning}
          </Text>
        </GlassCard>

        <SectionLabel title="What to check next" />
        <GlassCard padded>
          <Text style={[styles.para, { color: colors.muted }]}>
            {koota.nextStep}
          </Text>
        </GlassCard>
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
  bigScore: {
    fontSize: 36,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginVertical: 4,
  },
  para: {
    fontSize: 13,
    lineHeight: 20,
  },
});
