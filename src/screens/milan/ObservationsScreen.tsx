import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { MilanStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<MilanStackParamList, 'Observations'>;

export function ObservationsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { milanResult } = useAppState();

  const strengths = milanResult?.strengths ?? [
    { title: 'Easy friendship', sub: 'Moon sign lords are well disposed.' },
  ];
  const attentions = milanResult?.attentions ?? [];

  return (
    <ScreenBackground>
      <AppBar title="Observations" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SectionLabel title="Strengths" />
        <GlassCard>
          {strengths.map((s, idx) => (
            <ListRow
              key={s.title}
              lead={<IconBox name="check" />}
              title={s.title}
              sub={s.sub}
              last={idx === strengths.length - 1}
            />
          ))}
        </GlassCard>

        {attentions.length > 0 ? (
          <>
            <SectionLabel title="Needs attention" />
            <GlassCard>
              {attentions.map((a, idx) => (
                <ListRow
                  key={a.title}
                  lead={<IconBox name={a.icon} />}
                  title={a.title}
                  sub={a.sub}
                  last={idx === attentions.length - 1}
                />
              ))}
            </GlassCard>
          </>
        ) : null}

        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
          A score is one input. It does not decide how a relationship will go.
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
});
