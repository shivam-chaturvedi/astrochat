import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { EmptyState } from '../../components/EmptyState';
import { IconButton } from '../../components/IconButton';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SPACING } from '../../theme/tokens';
import {
  HoroscopeStackParamList,
  RootTabParamList,
} from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'HoroscopeHome'>;

export function HoroscopeScreen({ navigation }: Props) {
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();

  return (
    <ScreenBackground>
      <AppBar
        title="Horoscope"
        right={
          <IconButton
            icon="bell"
            onPress={() => navigation.navigate('Notifications')}
            accessibilityLabel="Notifications"
          />
        }
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <EmptyState
          icon="sun"
          title="Horoscopes Coming Soon"
          description={
            'Templated daily, weekly, monthly, and yearly horoscope forecasts have been removed so the app never shows invented predictions or lucky-number prose.\n\nUse Kundli Details for live Gochara transits, Dasha periods, and Today Panchang.'
          }
          action={
            <ActionButton
              title="Open Kundli & Live Panchang"
              icon="compass"
              onPress={() => tabNav.navigate('KundliTab')}
            />
          }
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
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: 24,
  },
});
