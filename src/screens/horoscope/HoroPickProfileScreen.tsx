import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING } from '../../theme/tokens';
import { HoroscopeStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'HoroPickProfile'>;

export function HoroPickProfileScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { profiles, activeProfile, setActiveProfileId } = useAppState();

  return (
    <ScreenBackground>
      <AppBar title="Choose a Kundli" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <GlassCard>
          {profiles.map((p, idx) => (
            <ListRow
              key={p.id}
              lead={<IconBox text={p.initials} />}
              title={p.name}
              sub={`${p.dateOfBirth}, ${p.timeOfBirth} · ${p.birthplace}`}
              end={
                <AppIcon
                  name={activeProfile?.id === p.id ? 'check' : 'chevron-right'}
                  size={15}
                  color={
                    activeProfile?.id === p.id ? colors.accent : colors.muted
                  }
                />
              }
              onPress={() => {
                setActiveProfileId(p.id);
                navigation.goBack();
              }}
              last={idx === profiles.length - 1}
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
});
