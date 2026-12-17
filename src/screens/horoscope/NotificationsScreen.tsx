import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppBar } from '../../components/AppBar';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { SPACING } from '../../theme/tokens';
import {
  HoroscopeStackParamList,
  RootTabParamList,
} from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'Notifications'>;

export function NotificationsScreen({ navigation }: Props) {
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();
  const { activeProfile, activeBundle, horoscopeBundle } = useAppState();

  const dashaNext = activeBundle?.upcomingDashaTransitions.slice(0, 2) ?? [];
  const transitNext = horoscopeBundle?.gochara.upcomingIngresses.slice(0, 2) ?? [];

  return (
    <ScreenBackground>
      <AppBar
        title="Notifications"
        onBack={() => navigation.goBack()}
        right={
          <IconButton
            icon="settings"
            onPress={() => navigation.navigate('Preferences')}
            accessibilityLabel="Notification preferences"
          />
        }
      />

      {!activeProfile || !activeBundle ? (
        <EmptyState
          icon="bell"
          title="No active Kundli"
          description="Add a birth profile to compute Dasha transitions and planetary transit alerts."
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
        >
          <SectionLabel title="Today" />
          <GlassCard>
            <ListRow
              lead={<IconBox name="sun" />}
              title={`${activeProfile.name}'s daily horoscope is ready`}
              sub={
                horoscopeBundle
                  ? `${horoscopeBundle.panchangaToday.vara} · ${horoscopeBundle.panchangaToday.tithi.name}`
                  : 'Computed offline on-device'
              }
              onPress={() => navigation.navigate('HoroscopeHome')}
              last
            />
          </GlassCard>

          <SectionLabel title="Upcoming Calculated Shifts" />
          <GlassCard>
            {dashaNext.map((d, idx) => (
              <ListRow
                key={d.id}
                lead={<IconBox name="clock" />}
                title={d.title}
                sub={`${d.dateLabel} · ${d.subtitle}`}
                end={<TagBadge label={`in ${d.daysUntil}d`} />}
                onPress={() => tabNav.navigate('KundliTab')}
                last={transitNext.length === 0 && idx === dashaNext.length - 1}
              />
            ))}
            {transitNext.map((t, idx) => (
              <ListRow
                key={t.id}
                lead={<IconBox name="orbit" />}
                title={t.title}
                sub={`${t.dateLabel} · ${t.subtitle}`}
                end={<TagBadge label={`in ${t.daysUntil}d`} />}
                onPress={() => navigation.navigate('HoroscopeHome')}
                last={idx === transitNext.length - 1}
              />
            ))}
          </GlassCard>
        </ScrollView>
      )}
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
