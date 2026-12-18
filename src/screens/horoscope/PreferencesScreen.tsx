import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { BottomSheetModal } from '../../components/BottomSheetModal';
import { GlassCard } from '../../components/GlassCard';
import { ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { ToggleSwitch } from '../../components/ToggleSwitch';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { NON_ADVISORY_DISCLAIMER } from '../../engine/predictionTemplates';
import { ThemePreference } from '../../theme/tokens';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AyanamsaSystem, NodeMode } from '../../types/astro';
import { HoroscopeWeekMode } from '../../types/horoscope';
import { HoroscopeStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'Preferences'>;

const QUIET_PRESETS = [
  { label: '22:00 to 07:00', start: 22 * 60, end: 7 * 60 },
  { label: '23:00 to 06:30', start: 23 * 60, end: 6 * 60 + 30 },
  { label: '00:00 to 08:00', start: 0, end: 8 * 60 },
] as const;

export function PreferencesScreen({ navigation }: Props) {
  const { colors, preference, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    activeProfile,
    profiles,
    engineMeta,
    calcSettings,
    updateCalcSettings,
    horoscopePrefs,
    updateHoroscopePrefs,
    notificationSettings,
    toggleNotificationSetting,
    updateQuietHours,
    exportUserData,
    deleteAllUserData,
  } = useAppState();

  const [exportedPreview, setExportedPreview] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [showCredits, setShowCredits] = useState(false);

  return (
    <ScreenBackground>
      <AppBar title="Preferences" onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SectionLabel title="Astronomical Defaults" />
        <Text style={[TYPOGRAPHY.sub, styles.subLabel, { color: colors.muted }]}>
          Ayanamsa
        </Text>
        <SegmentedControl<AyanamsaSystem>
          value={calcSettings.ayanamsa}
          onChange={v => updateCalcSettings({ ayanamsa: v })}
          options={[
            { label: 'Lahiri', value: 'lahiri' },
            { label: 'Raman', value: 'raman' },
            { label: 'KP', value: 'kp' },
          ]}
        />
        <Text style={[TYPOGRAPHY.sub, styles.subLabel, { color: colors.muted }]}>
          Rahu / Ketu Node Mode
        </Text>
        <SegmentedControl<NodeMode>
          value={calcSettings.nodeMode}
          onChange={v => updateCalcSettings({ nodeMode: v })}
          options={[
            { label: 'Mean Node', value: 'mean' },
            { label: 'True Node', value: 'true' },
          ]}
        />

        <SectionLabel title="Horoscope & Panchanga Defaults" />
        <Text style={[TYPOGRAPHY.sub, styles.subLabel, { color: colors.muted }]}>
          Sunrise Convention
        </Text>
        <SegmentedControl<'astro' | 'refrac'>
          value={horoscopePrefs.sunriseFlags === 0 ? 'refrac' : 'astro'}
          onChange={v =>
            updateHoroscopePrefs({ sunriseFlags: v === 'refrac' ? 0 : 768 })
          }
          options={[
            { label: 'Solar Disk Center', value: 'astro' },
            { label: 'Apparent Sunrise', value: 'refrac' },
          ]}
        />
        <Text style={[TYPOGRAPHY.sub, styles.subLabel, { color: colors.muted }]}>
          Weekly Window Mode
        </Text>
        <SegmentedControl<HoroscopeWeekMode>
          value={horoscopePrefs.weekMode}
          onChange={v => updateHoroscopePrefs({ weekMode: v })}
          options={[
            { label: 'ISO Mon-Sun', value: 'iso_mon' },
            { label: 'Next 7 Days', value: 'rolling_7d' },
          ]}
        />
        <Text style={[TYPOGRAPHY.sub, styles.subLabel, { color: colors.muted }]}>
          Panchanga Daytime Caution Filter
        </Text>
        <SegmentedControl<'60' | '0'>
          value={horoscopePrefs.minPanchangaOverlapMinutes === 0 ? '0' : '60'}
          onChange={v =>
            updateHoroscopePrefs({
              minPanchangaOverlapMinutes: v === '0' ? 0 : 60,
            })
          }
          options={[
            { label: '>= 60 min (Default)', value: '60' },
            { label: 'Show All Overlaps', value: '0' },
          ]}
        />

        <SectionLabel title="Notifications & Period Alerts" />
        <GlassCard>
          <ListRow
            title="Daily Horoscope Summary"
            sub="Dynamic daily alert based on active Dasha & Moon transit"
            end={
              <ToggleSwitch
                value={notificationSettings.dailyHoroscope}
                onValueChange={() => toggleNotificationSetting('dailyHoroscope')}
                accessibilityLabel="Toggle daily horoscope alerts"
              />
            }
          />
          <ListRow
            title="Dasha Transitions"
            sub="Notify when an upcoming Mahadasha or Antardasha shift nears"
            end={
              <ToggleSwitch
                value={notificationSettings.dashaTransitions}
                onValueChange={() =>
                  toggleNotificationSetting('dashaTransitions')
                }
                accessibilityLabel="Toggle dasha transition alerts"
              />
            }
          />
          <ListRow
            title="Planetary Transits"
            sub="Track slow planet sign ingresses against your Moon sign"
            end={
              <ToggleSwitch
                value={notificationSettings.planetaryTransits}
                onValueChange={() =>
                  toggleNotificationSetting('planetaryTransits')
                }
                accessibilityLabel="Toggle planetary transit alerts"
              />
            }
          />
          <ListRow
            title="Significant Chart Periods"
            sub="Include active Sade Sati and Ashtama Saturn phases"
            end={
              <ToggleSwitch
                value={notificationSettings.significantPeriods}
                onValueChange={() =>
                  toggleNotificationSetting('significantPeriods')
                }
                accessibilityLabel="Toggle significant chart periods"
              />
            }
          />
          <ListRow
            title="Quiet Hours Window"
            sub={`${notificationSettings.quietHours} · Suppresses OS notifications during rest hours`}
            end={
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                {activeProfile?.name ?? 'All'}
              </Text>
            }
            last
          />
        </GlassCard>
        <View style={styles.quietPresetRow}>
          <SegmentedControl<string>
            value={notificationSettings.quietHours}
            onChange={label => {
              const found = QUIET_PRESETS.find(p => p.label === label);
              if (found) updateQuietHours(found.start, found.end);
            }}
            options={QUIET_PRESETS.map(p => ({ label: p.label, value: p.label }))}
          />
        </View>

        <SectionLabel title="Appearance" />
        <SegmentedControl<ThemePreference>
          value={preference}
          onChange={setPreference}
          options={[
            { label: 'Dark', value: 'dark' },
            { label: 'Light', value: 'light' },
            { label: 'System', value: 'system' },
          ]}
        />

        <SectionLabel title="Data, Privacy & Open-Source Credits" />
        <GlassCard>
          {false ? (
            <ListRow
              title="Export My Data (JSON)"
              sub={`${profiles.length} saved profiles & consultation threads`}
              end={<AppIcon name="chevron-right" size={14} color={colors.muted} />}
              onPress={() => {
                void exportUserData().then(json => setExportedPreview(json));
              }}
            />
          ) : null}
          <ListRow
            title="Delete All My Data"
            titleColor={colors.bad}
            sub="Permanently erase local profiles, consultations, comparisons, & database files"
            end={<AppIcon name="trash-2" size={15} color={colors.bad} />}
            onPress={() => setConfirmPurge(true)}
          />
          <ListRow
            title="About & Open-Source Credits"
            sub={`Swiss Ephemeris ${engineMeta.swephVersion} (AGPL-3.0) · GeoNames Atlas (${engineMeta.placesCount.toLocaleString()} places, CC-BY 4.0) · LFM2.5-350M (LFM v1.0) · llama.rn · React Native & Navigation · SQLite`}
            end={<AppIcon name="chevron-right" size={14} color={colors.muted} />}
            onPress={() => setShowCredits(true)}
          />
          <ListRow
            title="Reflective Reading Disclaimer"
            sub={NON_ADVISORY_DISCLAIMER}
            last
          />
        </GlassCard>
      </ScrollView>

      <BottomSheetModal
        visible={exportedPreview !== null}
        onClose={() => setExportedPreview(null)}
        variant="dialog"
      >
        <Text
          style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}
        >
          User Data Export
        </Text>
        <ScrollView style={styles.exportScroll}>
          <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
            {exportedPreview ?? ''}
          </Text>
        </ScrollView>
        <ActionButton
          title="Close"
          icon="check"
          onPress={() => {
            setExportedPreview(null);
          }}
        />
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmPurge}
        onClose={() => setConfirmPurge(false)}
        variant="dialog"
      >
        <Text
          style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}
        >
          Delete all saved data?
        </Text>
        <Text
          style={[TYPOGRAPHY.bodySm, styles.sheetDesc, { color: colors.muted }]}
        >
          This permanently deletes all saved birth profiles, AI conversations,
          Kundli Milan history, notification alerts, and local database files on this device.
        </Text>
        <View style={styles.dialogActions}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setConfirmPurge(false)}
          />
          <ActionButton
            title="Delete Everything"
            icon="trash-2"
            variant="danger"
            onPress={() => {
              setConfirmPurge(false);
              void deleteAllUserData();
            }}
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={showCredits}
        onClose={() => setShowCredits(false)}
        variant="dialog"
      >
        <Text
          style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}
        >
          Licenses & Source Repository
        </Text>
        <ScrollView style={styles.exportScroll}>
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, lineHeight: 20 }]}>
            {`AstroChat Application License\nReleased under GNU AGPL-3.0. Complete corresponding source code and build instructions are published in the AstroChat repository.\n\nSwiss Ephemeris (${engineMeta.swephVersion})\nGNU AGPL-3.0 / Astrodienst AG. Offline ephemeris computations run natively via C++.\n\nGeoNames Gazetteer Atlas (${engineMeta.placesCount.toLocaleString()} places)\nCreative Commons Attribution 4.0 (CC BY 4.0).\n\nLFM2.5-350M GGUF\nLiquid AI LFM Open License v1.0 (local on-device inference).\n\nNative & AI Runtimes\nllama.rn (MIT), llama.cpp (MIT), SQLite (Public Domain), Howard Hinnant date/tz (MIT), Google Play AI Delivery SDK (Google Play Core Terms).\n\nMobile UI & Navigation Frameworks\nReact & React Native (MIT), React Navigation (MIT), react-native-reanimated (MIT), react-native-worklets (MIT), react-native-gesture-handler (MIT), react-native-safe-area-context (MIT), react-native-screens (MIT), react-native-svg (MIT), @react-native-community/datetimepicker (MIT), react-native-vector-icons & FontAwesome / Material Icons (MIT / OFL-1.1 / CC BY 4.0).`}
          </Text>
        </ScrollView>
        <ActionButton
          title="Close"
          icon="check"
          onPress={() => setShowCredits(false)}
        />
      </BottomSheetModal>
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
  subLabel: {
    marginBottom: 6,
  },
  quietPresetRow: {
    marginTop: 8,
    marginBottom: 4,
  },
  sheetTitle: {
    marginBottom: 6,
  },
  sheetDesc: {
    marginBottom: 14,
  },
  exportScroll: {
    maxHeight: 240,
    marginBottom: 12,
  },
  dialogActions: {
    gap: 8,
  },
});
