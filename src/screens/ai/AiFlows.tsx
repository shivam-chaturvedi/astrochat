import React from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { ListRow } from '../../components/ListRow';
import { Orb } from '../../components/Orb';
import { ScreenBackground } from '../../components/ScreenBackground';
import { ZodiacGlyph } from '../../components/ZodiacGlyph';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AiStackParamList, RootTabParamList } from '../../types/navigation';
import { AiChatScreen } from './AiChatScreen';

export function AiEntryScreen({
  navigation,
}: NativeStackScreenProps<AiStackParamList, 'AiEntry'>) {
  const { profiles, activeProfile } = useAppState();
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();

  if (profiles.length === 0) {
    return (
      <ScreenBackground>
        <AppBar title="AI Astrologer" />
        <EmptyState
          icon="user-round"
          title="Create a Kundli first"
          description="Chart insights and chat answers are grounded in your saved Kundli profile."
          action={
            <ActionButton
              title="Create Kundli"
              icon="plus"
              onPress={() => tabNav.navigate('KundliTab')}
            />
          }
        />
      </ScreenBackground>
    );
  }

  // Option Q-AiEntry: Launch directly into active Jatak chat with inline header Jatak Switcher
  if (activeProfile) {
    return <AiChatScreen />;
  }

  return (
    <AiPickProfileContent onOpenChat={() => navigation.navigate('AiChat')} />
  );
}

export function AiPickProfileScreen({
  navigation,
}: NativeStackScreenProps<AiStackParamList, 'AiPickProfile'>) {
  return (
    <AiPickProfileContent onOpenChat={() => navigation.navigate('AiChat')} />
  );
}

function AiPickProfileContent({ onOpenChat }: { onOpenChat: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { profiles, setActiveProfileId } = useAppState();

  return (
    <ScreenBackground>
      <AppBar title="AI Astrologer" />
      <FlatList
        data={profiles}
        keyExtractor={item => item.id}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 12 },
        ]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.pickHeader}>
            <Orb size={56} />
            <Text style={[TYPOGRAPHY.h1, styles.mt12, { color: colors.text }]}>
              Choose chart to consult
            </Text>
            <Text style={[TYPOGRAPHY.sub, { color: colors.muted, marginTop: 4 }]}>
              Select a Kundli for offline Parashari prediction chat
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <GlassCard>
            <ListRow
              lead={
                <View
                  style={[
                    styles.medal,
                    {
                      borderColor: colors.accent,
                      boxShadow: `0 0 0 4px ${colors.accentSoft}`,
                    },
                  ]}
                >
                  <ZodiacGlyph index={item.moonSignIndex} size={24} />
                </View>
              }
              title={item.name}
              sub={`Moon ${item.moonSign} · Lagna ${item.lagnaSign}`}
              end={
                <AppIcon
                  name="chevron-right"
                  size={14}
                  color={colors.muted}
                />
              }
              onPress={() => {
                setActiveProfileId(item.id);
                onOpenChat();
              }}
              last
            />
          </GlassCard>
        )}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  pickHeader: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 18,
  },
  medal: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mt12: {
    marginTop: 12,
  },
});
