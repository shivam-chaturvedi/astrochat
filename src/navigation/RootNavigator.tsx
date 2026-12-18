import React, { useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  getFocusedRouteNameFromRoute,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, AppIconName } from '../components/AppIcon';
import { ActionButton } from '../components/ActionButton';
import { EmptyState } from '../components/EmptyState';
import { ScreenBackground } from '../components/ScreenBackground';
import { AiChatScreen } from '../screens/ai/AiChatScreen';
import {
  AiEntryScreen,
  AiPickProfileScreen,
} from '../screens/ai/AiFlows';
import { HoroscopeScreen } from '../screens/horoscope/HoroscopeScreen';
import { HoroscopeCategoryDetailScreen } from '../screens/horoscope/HoroscopeCategoryDetailScreen';
import { NotificationsScreen } from '../screens/horoscope/NotificationsScreen';
import { PreferencesScreen } from '../screens/horoscope/PreferencesScreen';
import { KundliDetailScreen } from '../screens/kundli/KundliDetailScreen';
import { LocationSearchScreen } from '../screens/kundli/LocationSearchScreen';
import { ProfileFormScreen } from '../screens/kundli/ProfileFormScreen';
import { ProfilesScreen } from '../screens/kundli/ProfilesScreen';
import { KootaDetailScreen } from '../screens/milan/KootaDetailScreen';
import { MilanResultScreen } from '../screens/milan/MilanResultScreen';
import { MilanSetupScreen } from '../screens/milan/MilanSetupScreen';
import { ObservationsScreen } from '../screens/milan/ObservationsScreen';
import { useAppState } from '../state/AppStateContext';
import { useTheme } from '../theme/ThemeContext';
import { TYPOGRAPHY } from '../theme/tokens';
import {
  AiStackParamList,
  HoroscopeStackParamList,
  KundliStackParamList,
  MilanStackParamList,
  RootTabParamList,
} from '../types/navigation';

const KundliStack = createNativeStackNavigator<KundliStackParamList>();
const AiStack = createNativeStackNavigator<AiStackParamList>();
const MilanStack = createNativeStackNavigator<MilanStackParamList>();
const HoroscopeStack = createNativeStackNavigator<HoroscopeStackParamList>();
const Tab = createBottomTabNavigator<RootTabParamList>();

const stackScreenOptions = {
  headerShown: false,
  animation: 'slide_from_right' as const,
};

function KundliNavigator() {
  return (
    <KundliStack.Navigator screenOptions={stackScreenOptions}>
      <KundliStack.Screen name="Profiles" component={ProfilesScreen} />
      <KundliStack.Screen name="ProfileForm" component={ProfileFormScreen} />
      <KundliStack.Screen
        name="LocationSearch"
        component={LocationSearchScreen}
      />
      <KundliStack.Screen name="KundliDetail" component={KundliDetailScreen} />
    </KundliStack.Navigator>
  );
}

function AiNavigator() {
  return (
    <AiStack.Navigator screenOptions={stackScreenOptions}>
      <AiStack.Screen name="AiEntry" component={AiEntryScreen} />
      <AiStack.Screen name="AiPickProfile" component={AiPickProfileScreen} />
      <AiStack.Screen name="AiChat" component={AiChatScreen} />
    </AiStack.Navigator>
  );
}

function MilanNavigator() {
  return (
    <MilanStack.Navigator screenOptions={stackScreenOptions}>
      <MilanStack.Screen name="MilanSetup" component={MilanSetupScreen} />
      <MilanStack.Screen
        name="MilanLocationSearch"
        component={LocationSearchScreen}
      />
      <MilanStack.Screen name="MilanResult" component={MilanResultScreen} />
      <MilanStack.Screen name="KootaDetail" component={KootaDetailScreen} />
      <MilanStack.Screen name="Observations" component={ObservationsScreen} />
    </MilanStack.Navigator>
  );
}

function HoroscopeNavigator() {
  return (
    <HoroscopeStack.Navigator screenOptions={stackScreenOptions}>
      <HoroscopeStack.Screen name="HoroscopeHome" component={HoroscopeScreen} />
      <HoroscopeStack.Screen
        name="HoroscopeCategoryDetail"
        component={HoroscopeCategoryDetailScreen}
      />
      <HoroscopeStack.Screen
        name="Notifications"
        component={NotificationsScreen}
      />
      <HoroscopeStack.Screen name="Preferences" component={PreferencesScreen} />
    </HoroscopeStack.Navigator>
  );
}

const TAB_META: Record<
  keyof RootTabParamList,
  { label: string; icon: AppIconName }
> = {
  KundliTab: { label: 'Kundli', icon: 'orbit' },
  AiTab: { label: 'AI Astrologer', icon: 'ai-chat' },
  MilanTab: { label: 'Kundli Milan', icon: 'heart-handshake' },
  HoroscopeTab: { label: 'Horoscope', icon: 'sun' },
};

function AstroTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const currentRoute = state.routes[state.index];
  const descriptor = descriptors[currentRoute.key];
  const tabBarStyle = descriptor.options.tabBarStyle as
    | { display?: string }
    | undefined;
  if (tabBarStyle?.display === 'none') {
    return null;
  }

  return (
    <View
      style={[
        styles.tabBar,
        {
          backgroundColor: colors.bar,
          borderTopColor: colors.line,
          paddingBottom: Math.max(insets.bottom, 6),
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const meta = TAB_META[route.name as keyof RootTabParamList];

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={meta.label}
            android_ripple={{ color: colors.ripple }}
            style={[
              styles.tabItem,
              {
                borderTopColor: focused ? colors.accent : 'transparent',
              },
            ]}
          >
            <AppIcon
              name={meta.icon}
              size={18}
              color={focused ? colors.accent : colors.muted}
            />
            <Text
              style={[
                TYPOGRAPHY.navLabel,
                { color: focused ? colors.accent : colors.muted },
              ]}
              numberOfLines={1}
            >
              {meta.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const renderAstroTabBar = (props: BottomTabBarProps) => (
  <AstroTabBar {...props} />
);

export function RootNavigator() {
  const { mode, colors } = useTheme();
  const {
    dbBootstrap,
    exportUserData,
    resetDatabaseFromRecovery,
  } = useAppState();
  const [isRecoveringDb, setIsRecoveringDb] = useState(false);

  if (dbBootstrap?.status === 'recovery_required') {
    const handleExportBackup = async () => {
      try {
        const json = await exportUserData();
        await Share.share({
          message: json,
          title: 'AstroChat Database Backup',
        });
      } catch (err) {
        Alert.alert(
          'Export Unavailable',
          err instanceof Error
            ? err.message
            : 'Could not read legacy tables from the incompatible database.',
        );
      }
    };

    const handleResetDatabase = () => {
      Alert.alert(
        'Reset Corrupted Database?',
        'This permanently deletes all saved birth profiles, AI Astrologer conversations, Kundli Milan history, and preferences on this device so AstroChat can start fresh.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Reset Database',
            style: 'destructive',
            onPress: () => {
              setIsRecoveringDb(true);
              void resetDatabaseFromRecovery()
                .catch(() => {})
                .finally(() => setIsRecoveringDb(false));
            },
          },
        ],
      );
    };

    return (
      <ScreenBackground>
        <EmptyState
          icon="triangle-alert"
          title="Database Recovery Required"
          description={
            dbBootstrap.recoveryDetail ||
            `Local database (${dbBootstrap.recoveryReason ?? 'SCHEMA_MISMATCH'}) cannot be opened with this version safely without wiping your saved profiles. Please update AstroChat to the latest release or export a backup before resetting.`
          }
          action={
            <View style={{ width: '100%', gap: 10 }}>
              <ActionButton
                title="Export JSON Backup"
                icon="share"
                variant="ghost"
                disabled={isRecoveringDb}
                onPress={() => {
                  void handleExportBackup();
                }}
              />
              <ActionButton
                title={isRecoveringDb ? 'Resetting...' : 'Reset Database'}
                icon="trash-2"
                variant="danger"
                disabled={isRecoveringDb}
                onPress={handleResetDatabase}
              />
            </View>
          }
        />
      </ScreenBackground>
    );
  }

  const navTheme = mode === 'dark'
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: colors.app,
          card: colors.bar,
          text: colors.text,
          border: colors.line,
          primary: colors.accent,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: colors.app,
          card: colors.bar,
          text: colors.text,
          border: colors.line,
          primary: colors.accent,
        },
      };

  return (
    <NavigationContainer theme={navTheme}>
      <Tab.Navigator
        tabBar={renderAstroTabBar}
        screenOptions={{ headerShown: false }}
      >
        <Tab.Screen
          name="KundliTab"
          component={KundliNavigator}
          options={({ route }) => {
            const focusedName =
              getFocusedRouteNameFromRoute(route) ?? 'Profiles';
            const hideTabs =
              focusedName === 'ProfileForm' ||
              focusedName === 'LocationSearch';
            return {
              tabBarStyle: hideTabs ? { display: 'none' } : undefined,
            };
          }}
        />
        <Tab.Screen name="AiTab" component={AiNavigator} />
        <Tab.Screen name="MilanTab" component={MilanNavigator} />
        <Tab.Screen name="HoroscopeTab" component={HoroscopeNavigator} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: 10,
    paddingBottom: 6,
    minHeight: 54,
    borderTopWidth: 2,
    marginTop: -1,
  },
});
