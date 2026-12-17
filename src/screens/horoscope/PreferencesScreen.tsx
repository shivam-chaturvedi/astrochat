import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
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
import { ThemePreference } from '../../theme/tokens';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AyanamsaSystem, NodeMode } from '../../types/astro';
import { HoroscopeStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'Preferences'>;

export function PreferencesScreen({ navigation }: Props) {
  const { colors, preference, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    activeProfile,
    profiles,
    engineMeta,
    calcSettings,
    updateCalcSettings,
    notificationSettings,
    toggleNotificationSetting,
    exportUserData,
    deleteAllUserData,
    showToast,
  } = useAppState();

  const [showQuietHours, setShowQuietHours] = useState(false);
  const [exportedPreview, setExportedPreview] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);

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
          Rahu / Ketu Node Calculation
        </Text>
        <SegmentedControl<NodeMode>
          value={calcSettings.nodeMode}
          onChange={v => updateCalcSettings({ nodeMode: v })}
          options={[
            { label: 'Mean Node', value: 'mean' },
            { label: 'True Node', value: 'true' },
          ]}
        />

        <SectionLabel title="Notifications" />
        <GlassCard>
          <ListRow
            title="Daily horoscope"
            sub="Every day at 07:30"
            end={
              <ToggleSwitch
                value={notificationSettings.dailyHoroscope}
                onValueChange={() => toggleNotificationSetting('dailyHoroscope')}
                accessibilityLabel="Daily horoscope"
              />
            }
          />
          <ListRow
            title="Dasha transitions"
            sub="7 days before"
            end={
              <ToggleSwitch
                value={notificationSettings.dashaTransitions}
                onValueChange={() => toggleNotificationSetting('dashaTransitions')}
                accessibilityLabel="Dasha transitions"
              />
            }
          />
          <ListRow
            title="Planetary transits"
            sub="Major ingresses"
            end={
              <ToggleSwitch
                value={notificationSettings.planetaryTransits}
                onValueChange={() => toggleNotificationSetting('planetaryTransits')}
                accessibilityLabel="Planetary transits"
              />
            }
          />
          <ListRow
            title="Profiles to notify"
            sub={activeProfile?.name ?? 'None selected'}
            end={
              <AppIcon name="chevron-right" size={14} color={colors.muted} />
            }
            onPress={() => navigation.navigate('HoroPickProfile')}
          />
          <ListRow
            title="Quiet hours"
            sub={notificationSettings.quietHours}
            end={
              <AppIcon name="chevron-right" size={14} color={colors.muted} />
            }
            onPress={() => setShowQuietHours(true)}
            last
          />
        </GlassCard>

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

        <SectionLabel title="Data, Privacy & Open-Source Attributions" />
        <GlassCard>
          <ListRow
            title="Export My Data (JSON)"
            sub={`${profiles.length} saved profiles & chat logs`}
            end={<AppIcon name="chevron-right" size={14} color={colors.muted} />}
            onPress={() => setExportedPreview(exportUserData())}
          />
          <ListRow
            title="Delete All My Data"
            titleColor={colors.bad}
            sub="Permanently wipe local SQLite profiles, charts, and chats"
            end={<AppIcon name="trash-2" size={15} color={colors.bad} />}
            onPress={() => setConfirmPurge(true)}
          />
          <ListRow
            title="Swiss Ephemeris & GeoNames Atlas"
            sub={`SwissEph ${engineMeta.swephVersion} (AGPL-3.0) · IANA tzdata ${engineMeta.tzdataVersion} · GeoNames (${engineMeta.placesCount.toLocaleString()} places, CC-BY 4.0)`}
            last
          />
        </GlassCard>
      </ScrollView>

      <BottomSheetModal
        visible={showQuietHours}
        onClose={() => setShowQuietHours(false)}
      >
        <Text style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}>
          Quiet hours
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, styles.sheetDesc, { color: colors.muted }]}>
          Notifications stay muted between 22:00 and 07:00 local time.
        </Text>
        <ActionButton
          title="Done"
          icon="check"
          onPress={() => setShowQuietHours(false)}
        />
      </BottomSheetModal>

      <BottomSheetModal
        visible={exportedPreview !== null}
        onClose={() => setExportedPreview(null)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}>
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
            showToast('Export generated cleanly');
          }}
        />
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmPurge}
        onClose={() => setConfirmPurge(false)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}>
          Delete all saved data?
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, styles.sheetDesc, { color: colors.muted }]}>
          This clears every Kundli profile, cached chart, and chat conversation from this device.
        </Text>
        <ActionButton
          title="Delete Everything"
          icon="trash-2"
          variant="danger"
          onPress={() => {
            setConfirmPurge(false);
            deleteAllUserData();
          }}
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
});
