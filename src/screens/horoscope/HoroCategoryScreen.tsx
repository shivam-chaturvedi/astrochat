import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { AppIcon, AppIconName } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { HoroscopeStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'HoroCategory'>;

export function HoroCategoryScreen({ navigation, route }: Props) {
  const { categoryId, period } = route.params;
  const { colors } = useTheme();
  const { horoscopeBundle } = useAppState();
  const category =
    horoscopeBundle?.categories.find(c => c.id === categoryId) ??
    horoscopeBundle?.categories[0];

  if (!category) {
    return (
      <ScreenBackground>
        <AppBar title="Forecast" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="orbit"
          title="Forecast unavailable"
          description="Return to the Horoscope home screen to load live transit calculations."
        />
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <AppBar
        title={category.title}
        sub={`${period} forecast`}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard padded>
          <TagBadge label={category.tagLabel} tone={category.tagTone} />
          <Text
            style={[
              TYPOGRAPHY.rowTitle,
              styles.headline,
              { color: colors.text },
            ]}
          >
            {category.headline}
          </Text>
          <Text style={[styles.para, { color: colors.muted }]}>
            {category.summary}
          </Text>
        </GlassCard>

        <SectionLabel title="Why this forecast" />
        <GlassCard>
          {category.factors.map((f, idx) => (
            <ListRow
              key={f.label}
              lead={
                <AppIcon
                  name={f.icon as AppIconName}
                  size={17}
                  color={colors.text}
                />
              }
              title={f.label}
              sub={f.value}
              last={idx === category.factors.length - 1}
            />
          ))}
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
    paddingBottom: 24,
  },
  headline: {
    marginTop: 10,
    marginBottom: 6,
  },
  para: {
    fontSize: 13,
    lineHeight: 20,
  },
});
