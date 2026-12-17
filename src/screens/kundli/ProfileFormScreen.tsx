import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { FormField } from '../../components/FormField';
import { GlassCard } from '../../components/GlassCard';
import { ListRow, SectionLabel } from '../../components/ListRow';
import { useNativeDateTimePicker } from '../../components/NativeDateTimePicker';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { BirthTimeConfidence } from '../../types/astro';
import { KundliStackParamList } from '../../types/navigation';
import {
  formatCoordsDisplay,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
} from '../../utils/timeNormalization';

type Props = NativeStackScreenProps<KundliStackParamList, 'ProfileForm'>;

export function ProfileFormScreen({ navigation, route }: Props) {
  const { mode, profileId } = route.params;
  const isEdit = mode === 'edit';
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const {
    profiles,
    createProfile,
    updateProfile,
    selectedPlace,
    setSelectedLocationTarget,
    clearSelectedPlace,
    showToast,
  } = useAppState();
  const { openDatePicker, openTimePicker, PickerModal } =
    useNativeDateTimePicker();

  const existing = isEdit
    ? profiles.find(p => p.id === profileId) || profiles[0]
    : undefined;

  const [name, setName] = useState(existing?.name ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(
    existing?.dateOfBirth ?? '',
  );
  const [timeOfBirth, setTimeOfBirth] = useState(
    existing?.timeOfBirth ?? '',
  );
  const [birthplace, setBirthplace] = useState(
    existing ? `${existing.birthplace}, ${existing.region}` : '',
  );
  const [cityOnly, setCityOnly] = useState(existing?.birthplace ?? '');
  const [regionOnly, setRegionOnly] = useState(existing?.region ?? '');
  const [countryCode, setCountryCode] = useState(existing?.countryCode ?? '');
  const [coords, setCoords] = useState(existing?.coords ?? '');
  const [latitude, setLatitude] = useState<number | undefined>(
    existing?.latitude,
  );
  const [longitude, setLongitude] = useState<number | undefined>(
    existing?.longitude,
  );
  const [timezone, setTimezone] = useState(existing?.timezone ?? '');
  const [confidence, setConfidence] = useState<BirthTimeConfidence>(
    existing?.birthTimeConfidence ?? 'exact',
  );
  const [showAdvancedTz, setShowAdvancedTz] = useState(false);
  const [manualOffsetText, setManualOffsetText] = useState(
    typeof existing?.manualUtcOffsetMinutes === 'number'
      ? String(existing.manualUtcOffsetMinutes)
      : '',
  );
  const [dstFold, setDstFold] = useState<0 | 1>(existing?.dstFold ?? 0);
  const [isSaving, setIsSaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (selectedPlace) {
      setCityOnly(selectedPlace.city);
      setRegionOnly(selectedPlace.region);
      setCountryCode(selectedPlace.countryCode ?? '');
      setBirthplace(
        selectedPlace.region
          ? `${selectedPlace.city}, ${selectedPlace.region}`
          : selectedPlace.city,
      );
      setCoords(selectedPlace.coords);
      setLatitude(selectedPlace.latitude);
      setLongitude(selectedPlace.longitude);
      setTimezone(selectedPlace.timezone);
      clearSelectedPlace();
      setErrorText(null);
    }
  }, [selectedPlace, clearSelectedPlace]);

  const showPre1950IndiaHint = useMemo(() => {
    if (!dateOfBirth) return false;
    const parsed = parseStrictBirthDate(dateOfBirth);
    return (
      parsed.ok &&
      parsed.value.year < 1950 &&
      (countryCode === 'IN' || timezone === 'Asia/Kolkata')
    );
  }, [dateOfBirth, countryCode, timezone]);

  const handleSave = async () => {
    if (!name.trim()) {
      setErrorText('Please enter a full name.');
      showToast('Enter a full name');
      return;
    }
    const parsedDate = parseStrictBirthDate(dateOfBirth);
    if (!parsedDate.ok) {
      setErrorText(parsedDate.error);
      showToast(parsedDate.error);
      return;
    }
    const parsedTime = parseStrictBirthTime(timeOfBirth);
    if (!parsedTime.ok) {
      setErrorText(parsedTime.error);
      showToast(parsedTime.error);
      return;
    }
    if (!cityOnly.trim()) {
      setErrorText('Please select a birthplace.');
      showToast('Select birthplace');
      return;
    }

    const parsedCoords = parseStrictCoords(coords, latitude, longitude);
    if (!parsedCoords.ok) {
      setErrorText(parsedCoords.error);
      showToast(parsedCoords.error);
      return;
    }

    let manualUtcOffsetMinutes: number | null = null;
    if (manualOffsetText.trim() !== '') {
      const parsedOff = parseInt(manualOffsetText.trim(), 10);
      if (
        !Number.isFinite(parsedOff) ||
        parsedOff < -720 ||
        parsedOff > 840
      ) {
        setErrorText('Manual UTC offset must be minutes between -720 and +840.');
        return;
      }
      manualUtcOffsetMinutes = parsedOff;
    }

    setErrorText(null);
    setIsSaving(true);
    try {
      const { latitude: resolvedLat, longitude: resolvedLon } = parsedCoords.value;
      const payload = {
        name,
        dateOfBirth,
        timeOfBirth,
        birthplace: cityOnly,
        region: regionOnly,
        countryCode: countryCode || (timezone === 'Asia/Kolkata' ? 'IN' : ''),
        coords: coords.trim() || formatCoordsDisplay(resolvedLat, resolvedLon),
        latitude: resolvedLat,
        longitude: resolvedLon,
        timezone: timezone || 'UTC',
        birthTimeConfidence: confidence,
        manualUtcOffsetMinutes,
        dstFold,
      };
      const saved =
        isEdit && existing
          ? await updateProfile(existing.id, payload)
          : await createProfile(payload);
      if (!saved) return;
      showToast(isEdit ? 'Profile updated' : 'Kundli computed & saved');
      navigation.replace('KundliDetail', {
        profileId: saved.id,
        initialTab: 'chart',
      });
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Unable to compute birth chart',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ScreenBackground>
      <AppBar
        title={isEdit ? 'Edit profile' : 'New Kundli'}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <FormField
            label="Name"
            value={name}
            placeholder="Full name"
            icon="user-round"
            onChangeText={v => {
              setName(v);
              if (errorText) setErrorText(null);
            }}
            defaultFocusedStyle={!isEdit}
          />

          <View style={styles.twoCol}>
            <View style={styles.col}>
              <FormField
                label="Date of birth"
                value={dateOfBirth}
                placeholder="Select date"
                icon="calendar"
                onPress={() =>
                  openDatePicker(dateOfBirth, val => {
                    setDateOfBirth(val);
                    if (errorText) setErrorText(null);
                  })
                }
              />
            </View>
            <View style={styles.col}>
              <FormField
                label="Time of birth"
                value={timeOfBirth}
                placeholder="HH : MM"
                icon="clock"
                onPress={() =>
                  openTimePicker(timeOfBirth, val => {
                    setTimeOfBirth(val);
                    if (errorText) setErrorText(null);
                  })
                }
              />
            </View>
          </View>

          <FormField
            label="Birthplace"
            value={birthplace}
            placeholder="Search city, town, or village"
            icon="map-pin"
            onPress={() => {
              setSelectedLocationTarget('profileForm');
              navigation.navigate('LocationSearch', {
                target: 'profileForm',
              });
            }}
          />

          <SectionLabel title="Birth-time precision" />
          <SegmentedControl<BirthTimeConfidence>
            value={confidence}
            onChange={setConfidence}
            options={[
              { label: 'Exact', value: 'exact' },
              { label: '±5m', value: '5m' },
              { label: '±15m', value: '15m' },
              { label: 'Approx', value: 'unknown' },
            ]}
          />

          {showPre1950IndiaHint ? (
            <GlassCard padded style={{ borderColor: colors.warn }}>
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.warn }]}>
                Pre-1950 India date: Bombay (+291m) or Calcutta (+353m) local times may differ from IST. Tap below if overriding recorded UTC offset.
              </Text>
            </GlassCard>
          ) : null}

          {errorText ? (
            <Text
              style={[
                TYPOGRAPHY.bodySm,
                styles.errorText,
                { color: colors.bad },
              ]}
            >
              {errorText}
            </Text>
          ) : null}

          <GlassCard>
            <ListRow
              lead={<AppIcon name="compass" size={18} color={colors.text} />}
              title="Latitude, longitude"
              sub={coords || 'Filled from birthplace'}
            />
            <ListRow
              lead={<AppIcon name="clock" size={18} color={colors.text} />}
              title="Historical time zone (IANA)"
              sub={timezone || 'Resolved from coordinates'}
              end={
                <Pressable
                  onPress={() => setShowAdvancedTz(v => !v)}
                  hitSlop={8}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.sub,
                      { color: colors.accent, fontWeight: '600' },
                    ]}
                  >
                    {showAdvancedTz ? 'Hide override' : 'Offset override'}
                  </Text>
                </Pressable>
              }
              last={!showAdvancedTz}
            />
            {showAdvancedTz ? (
              <View style={styles.overrideBox}>
                <FormField
                  label="Manual UTC offset (minutes, e.g. 330 for +05:30)"
                  value={manualOffsetText}
                  placeholder="Leave blank for automatic IANA resolution"
                  icon="settings"
                  onChangeText={setManualOffsetText}
                />
                <Text
                  style={[
                    TYPOGRAPHY.sub,
                    { color: colors.muted, marginBottom: 6 },
                  ]}
                >
                  DST Ambiguous Hour Fold
                </Text>
                <SegmentedControl<'0' | '1'>
                  value={dstFold === 1 ? '1' : '0'}
                  onChange={v => setDstFold(v === '1' ? 1 : 0)}
                  options={[
                    { label: 'First occurrence (Fold 0)', value: '0' },
                    { label: 'Second occurrence (Fold 1)', value: '1' },
                  ]}
                />
              </View>
            ) : null}
          </GlassCard>
        </ScrollView>

        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 14) },
          ]}
        >
          {isSaving ? (
            <View style={styles.savingRow}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                Computing Swiss Ephemeris Kundli...
              </Text>
            </View>
          ) : (
            <ActionButton
              title={isEdit ? 'Save changes' : 'Save and open Kundli'}
              icon="check"
              onPress={handleSave}
            />
          )}
        </View>
      </KeyboardAvoidingView>

      {PickerModal}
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
    paddingBottom: 20,
  },
  twoCol: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  col: {
    flex: 1,
  },
  errorText: {
    marginBottom: SPACING.md,
  },
  overrideBox: {
    paddingHorizontal: SPACING.base,
    paddingBottom: SPACING.md,
  },
  savingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 48,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 6,
  },
});
