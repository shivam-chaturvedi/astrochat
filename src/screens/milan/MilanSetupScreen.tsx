import React, { useEffect, useState } from 'react';
import {
  FlatList,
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
import { BottomSheetModal } from '../../components/BottomSheetModal';
import { FormField } from '../../components/FormField';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { useNativeDateTimePicker } from '../../components/NativeDateTimePicker';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { MilanSkeleton } from '../../components/skeletons/ScreenSkeletons';
import { TagBadge } from '../../components/TagBadge';
import { ToggleSwitch } from '../../components/ToggleSwitch';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  BirthTimeConfidence,
  KundliProfile,
  MilanPartnerRole,
  MilanPersonInput,
} from '../../types/astro';
import { PersistedMilanComparison } from '../../types/persistence';
import { MilanStackParamList } from '../../types/navigation';
import {
  computeInitials,
  formatHmOffset,
  parseHmOrMinutes,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
} from '../../utils/timeNormalization';
import { resolveTimePreview } from '../../services/nativeEngine';

type Props = NativeStackScreenProps<MilanStackParamList, 'MilanSetup'>;

export function MilanSetupScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    profiles,
    milanPerson1,
    milanPerson2,
    milanSettings,
    updateMilanSettings,
    updateMilanPerson,
    selectMilanSavedProfile,
    milanHistory,
    deleteMilanHistoryEntry,
    selectMilanHistoryEntry,
    isComparingMilan,
    compareMilan,
    showToast,
  } = useAppState();
  const { openDatePicker, openTimePicker, PickerModal } =
    useNativeDateTimePicker();

  const [pickingSavedFor, setPickingSavedFor] = useState<1 | 2 | null>(null);
  const [advancedOpenFor, setAdvancedOpenFor] = useState<Record<1 | 2, boolean>>({
    1: false,
    2: false,
  });
  const [manualOffsetInputs, setManualOffsetInputs] = useState<
    Record<1 | 2, string>
  >({
    1:
      typeof milanPerson1.manualUtcOffsetMinutes === 'number'
        ? formatHmOffset(milanPerson1.manualUtcOffsetMinutes)
        : '',
    2:
      typeof milanPerson2.manualUtcOffsetMinutes === 'number'
        ? formatHmOffset(milanPerson2.manualUtcOffsetMinutes)
        : '',
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pendingDeleteComp, setPendingDeleteComp] =
    useState<PersistedMilanComparison | null>(null);

  useEffect(() => {
    setManualOffsetInputs(prev => ({
      1:
        milanPerson1.manualUtcOffsetMinutes !== null &&
        milanPerson1.manualUtcOffsetMinutes !== undefined
          ? parseHmOrMinutes(prev[1]) === milanPerson1.manualUtcOffsetMinutes
            ? prev[1]
            : formatHmOffset(milanPerson1.manualUtcOffsetMinutes)
          : parseHmOrMinutes(prev[1]) !== null
            ? ''
            : prev[1],
      2:
        milanPerson2.manualUtcOffsetMinutes !== null &&
        milanPerson2.manualUtcOffsetMinutes !== undefined
          ? parseHmOrMinutes(prev[2]) === milanPerson2.manualUtcOffsetMinutes
            ? prev[2]
            : formatHmOffset(milanPerson2.manualUtcOffsetMinutes)
          : parseHmOrMinutes(prev[2]) !== null
            ? ''
            : prev[2],
    }));
  }, [milanPerson1.manualUtcOffsetMinutes, milanPerson2.manualUtcOffsetMinutes]);

  const validatePerson = (
    label: string,
    personNum: 1 | 2,
    p: MilanPersonInput,
  ): string | null => {
    if (!p.name.trim()) return `${label}: please enter a name.`;
    const dCheck = parseStrictBirthDate(p.dateOfBirth);
    if (!dCheck.ok) return `${label}: ${dCheck.error}`;
    const tCheck = parseStrictBirthTime(p.timeOfBirth);
    if (!tCheck.ok) return `${label}: ${tCheck.error}`;
    if (!p.birthplace.trim()) return `${label}: please select a birthplace.`;
    const cCheck = parseStrictCoords(p.coords, p.latitude, p.longitude);
    if (!cCheck.ok) return `${label}: ${cCheck.error}`;

    const offStr = manualOffsetInputs[personNum].trim();
    if (offStr !== '') {
      const parsedOff = parseHmOrMinutes(offStr);
      if (parsedOff === null || parsedOff < -720 || parsedOff > 840) {
        return `${label}: manual UTC offset must be UTC±HH:MM between -12:00 and +14:00 (or minutes -720 to +840).`;
      }
      if (p.manualUtcOffsetMinutes !== parsedOff) {
        updateMilanPerson(personNum, { manualUtcOffsetMinutes: parsedOff });
      }
    }
    return null;
  };

  const handleCompare = async () => {
    const err1 = validatePerson('Partner 1', 1, milanPerson1);
    const err2 = validatePerson('Partner 2', 2, milanPerson2);
    const err = err1 || err2;
    if (err) {
      setValidationError(err);
      showToast(err);
      return;
    }

    setValidationError(null);
    try {
      await compareMilan();
      navigation.navigate('MilanResult');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to compute Kundli Milan';
      setValidationError(msg);
      showToast(msg);
    }
  };

  const handleRoleChange = (personNum: 1 | 2, nextRole: MilanPartnerRole) => {
    const otherRole: MilanPartnerRole = nextRole === 'groom' ? 'bride' : 'groom';
    updateMilanPerson(personNum, { role: nextRole });
    updateMilanPerson(personNum === 1 ? 2 : 1, { role: otherRole });
  };

  const renderPersonSection = (
    personNum: 1 | 2,
    data: MilanPersonInput,
  ) => {
    const title = personNum === 1 ? 'Partner 1' : 'Partner 2';
    const role: MilanPartnerRole =
      data.role ?? (personNum === 1 ? 'groom' : 'bride');
    const roleLabel = milanSettings.symmetricMode
      ? 'Symmetric'
      : role === 'groom'
        ? 'Groom'
        : 'Bride';
    const hasPlace = Boolean(data.birthplace.trim());
    const placeDisplay = hasPlace
      ? [data.birthplace, data.region].filter(Boolean).join(', ')
      : '';
    const isAdvOpen = advancedOpenFor[personNum];

    return (
      <View>
        <View style={styles.sectionHeaderRow}>
          <SectionLabel title={`${title} (${roleLabel})`} />
          {!milanSettings.symmetricMode ? (
            <View style={styles.rolePillGroup}>
              {(['groom', 'bride'] as MilanPartnerRole[]).map(r => {
                const selected = role === r;
                return (
                  <Pressable
                    key={r}
                    onPress={() => handleRoleChange(personNum, r)}
                    accessibilityRole="button"
                    accessibilityLabel={`Set Partner ${personNum} role to ${r}`}
                    accessibilityState={{ selected }}
                    style={[
                      styles.rolePill,
                      {
                        backgroundColor: selected
                          ? colors.accent
                          : colors.glass,
                        borderColor: selected ? colors.accent : colors.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.rolePillText,
                        { color: selected ? colors.on : colors.muted },
                      ]}
                    >
                      {r === 'groom' ? 'Groom' : 'Bride'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        <SegmentedControl<'saved' | 'enter'>
          value={data.mode}
          onChange={mode => {
            setValidationError(null);
            if (mode === 'saved') {
              if (profiles.length === 0) {
                showToast('No saved Kundli profiles available');
                return;
              }
              updateMilanPerson(personNum, { mode: 'saved' });
              setPickingSavedFor(personNum);
            } else {
              updateMilanPerson(personNum, {
                mode: 'enter',
                savedProfileId: null,
              });
            }
          }}
          options={[
            { label: 'Saved profile', value: 'saved' },
            { label: 'Enter details', value: 'enter' },
          ]}
        />

        {data.mode === 'saved' ? (
          <GlassCard>
            <ListRow
              lead={
                <IconBox
                  text={data.name ? computeInitials(data.name) : `P${personNum}`}
                />
              }
              title={data.name || `Choose ${title} Kundli`}
              sub={
                data.name
                  ? `${data.dateOfBirth}, ${data.timeOfBirth} · ${data.birthplace}`
                  : 'Tap to select from saved Kundlis'
              }
              end={
                <AppIcon
                  name="chevron-down"
                  size={15}
                  color={colors.muted}
                />
              }
              onPress={() => setPickingSavedFor(personNum)}
            />
            <ListRow
              lead={<AppIcon name="pencil" size={16} color={colors.accent} />}
              title="Edit selected details"
              onPress={() =>
                updateMilanPerson(personNum, { mode: 'enter' })
              }
              last
            />
          </GlassCard>
        ) : (
          <GlassCard padded>
            <FormField
              label="Name"
              value={data.name}
              placeholder="Full name"
              icon="user-round"
              onChangeText={v => {
                setValidationError(null);
                updateMilanPerson(personNum, { name: v });
              }}
            />

            <View style={styles.twoCol}>
              <View style={styles.col}>
                <FormField
                  label="Date of birth"
                  value={data.dateOfBirth}
                  placeholder="Select date"
                  icon="calendar"
                  onPress={() =>
                    openDatePicker(data.dateOfBirth, d => {
                      setValidationError(null);
                      updateMilanPerson(personNum, { dateOfBirth: d });
                    })
                  }
                />
              </View>
              <View style={styles.col}>
                <FormField
                  label="Time of birth"
                  value={data.timeOfBirth}
                  placeholder="HH:MM"
                  icon="clock"
                  onPress={() =>
                    openTimePicker(data.timeOfBirth, t => {
                      setValidationError(null);
                      updateMilanPerson(personNum, { timeOfBirth: t });
                    })
                  }
                />
              </View>
            </View>

            <FormField
              label="Birthplace"
              value={placeDisplay}
              placeholder="Search birthplace city"
              icon="map-pin"
              onPress={() => {
                setValidationError(null);
                navigation.navigate('MilanLocationSearch', {
                  target: personNum === 1 ? 'milan1' : 'milan2',
                });
              }}
            />

            <Pressable
              onPress={() =>
                setAdvancedOpenFor(prev => ({
                  ...prev,
                  [personNum]: !prev[personNum],
                }))
              }
              accessibilityRole="button"
              accessibilityLabel={`Toggle birth time uncertainty and timezone options for Partner ${personNum}`}
              style={styles.advToggle}
            >
              <AppIcon
                name={isAdvOpen ? 'chevron-down' : 'chevron-right'}
                size={13}
                color={colors.accent}
              />
              <Text style={[TYPOGRAPHY.sub, { color: colors.accent }]}>
                Time precision & UTC offset options
              </Text>
            </Pressable>

            {isAdvOpen ? (
              <View style={styles.advDrawer}>
                <Text style={[TYPOGRAPHY.sub, styles.advLabel, { color: colors.muted }]}>
                  Birth-time precision
                </Text>
                <SegmentedControl<BirthTimeConfidence>
                  value={data.birthTimeConfidence ?? 'exact'}
                  onChange={conf =>
                    updateMilanPerson(personNum, { birthTimeConfidence: conf })
                  }
                  options={[
                    { label: 'Exact', value: 'exact' },
                    { label: '±5m', value: '5m' },
                    { label: '±15m', value: '15m' },
                    { label: 'Unknown', value: 'unknown' },
                  ]}
                />

                <FormField
                  label="Custom UTC offset (UTC ± HH:MM, optional, e.g. +05:30)"
                  value={manualOffsetInputs[personNum]}
                  placeholder={data.timezone || 'Automatic timezone'}
                  icon="globe"
                  onChangeText={v => {
                    setManualOffsetInputs(prev => ({ ...prev, [personNum]: v }));
                    const trimmed = v.trim();
                    if (trimmed === '') {
                      updateMilanPerson(personNum, {
                        manualUtcOffsetMinutes: null,
                      });
                    } else {
                      const parsed = parseHmOrMinutes(trimmed);
                      if (parsed !== null && parsed >= -720 && parsed <= 840) {
                        updateMilanPerson(personNum, {
                          manualUtcOffsetMinutes: parsed,
                        });
                      }
                    }
                  }}
                />

                {(() => {
                  const dOk = parseStrictBirthDate(data.dateOfBirth);
                  const tOk = parseStrictBirthTime(data.timeOfBirth);
                  const manOff = parseHmOrMinutes(manualOffsetInputs[personNum]);
                  if (!dOk.ok || !tOk.ok || !data.timezone) return null;
                  try {
                    const preview = resolveTimePreview({
                      year: dOk.value.year,
                      month: dOk.value.month,
                      day: dOk.value.day,
                      hour: tOk.value.hour,
                      minute: tOk.value.minute,
                      second: tOk.value.second,
                      ianaTimezone: data.timezone,
                      hasManualOffset: manOff !== null,
                      manualOffsetMinutes: manOff ?? 0,
                      dstFold: data.dstFold ?? 0,
                    });
                    const isAmbiguous =
                      preview.dstStatus === 2 || preview.dstStatus === 3;
                    if (!isAmbiguous) return null;
                    return (
                      <>
                        <Text
                          style={[
                            TYPOGRAPHY.sub,
                            styles.advLabel,
                            { color: colors.warn },
                          ]}
                        >
                          Repeated Clock Hour (Daylight Saving Change)
                        </Text>
                        <SegmentedControl<'0' | '1'>
                          value={String(data.dstFold ?? 0) as '0' | '1'}
                          onChange={v =>
                            updateMilanPerson(personNum, {
                              dstFold: v === '1' ? 1 : 0,
                            })
                          }
                          options={[
                            { label: 'Before clocks turned back', value: '0' },
                            { label: 'After clocks turned back', value: '1' },
                          ]}
                        />
                      </>
                    );
                  } catch {
                    return null;
                  }
                })()}
              </View>
            ) : null}
          </GlassCard>
        )}
      </View>
    );
  };

  return (
    <ScreenBackground>
      <AppBar title="Kundli Milan" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: Math.max(insets.bottom, 16) + 24 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Symmetry Bar */}
          <GlassCard style={styles.modeCard}>
            <ListRow
              title="Equal-partner matching (Neutral roles)"
              sub="Scores both partners equally without assigning traditional bride or groom order."
              end={
                <ToggleSwitch
                  value={milanSettings.symmetricMode}
                  onValueChange={val => updateMilanSettings({ symmetricMode: val })}
                  accessibilityLabel="Toggle equal-partner matching"
                />
              }
              last
            />
          </GlassCard>

          {renderPersonSection(1, milanPerson1)}
          {renderPersonSection(2, milanPerson2)}

          {validationError ? (
            <GlassCard padded style={{ borderColor: colors.bad }}>
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.bad }]}>
                {validationError}
              </Text>
            </GlassCard>
          ) : null}

          {isComparingMilan ? (
            <MilanSkeleton />
          ) : (
            <ActionButton
              title="Compare Kundlis"
              icon="heart-handshake"
              onPress={handleCompare}
            />
          )}

          {milanHistory.length > 0 ? (
            <>
              <SectionLabel title={`Recent Comparisons (${milanHistory.length}/50)`} />
              <GlassCard>
                {milanHistory.map((entry, idx) => {
                  const p1Name = entry.partners[0].name;
                  const p2Name = entry.partners[1].name;
                  return (
                    <ListRow
                      key={entry.id}
                      title={`${p1Name} & ${p2Name}`}
                      sub={`Adjusted ${entry.adjustedTotalScore}/36 (Raw ${entry.rawTotalScore}) · ${entry.ayanamsa.toUpperCase()}${entry.profileUpdated ? ' · Profile updated' : ''}`}
                      end={
                        <View style={styles.historyEnd}>
                          <TagBadge
                            label={`${entry.adjustedTotalScore}`}
                            tone={entry.verdictTone}
                          />
                          <Pressable
                            onPress={() => setPendingDeleteComp(entry)}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Delete comparison ${p1Name} and ${p2Name}`}
                          >
                            <AppIcon name="trash-2" size={14} color={colors.bad} />
                          </Pressable>
                        </View>
                      }
                      onPress={() => {
                        void selectMilanHistoryEntry(entry).then(res => {
                          if (res) navigation.navigate('MilanResult');
                        });
                      }}
                      last={idx === milanHistory.length - 1}
                    />
                  );
                })}
              </GlassCard>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheetModal
        visible={pendingDeleteComp !== null}
        onClose={() => setPendingDeleteComp(null)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, marginBottom: 6 }]}>
          Delete comparison?
        </Text>
        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginBottom: 14 }]}>
          {`Permanently delete saved comparison for ${pendingDeleteComp?.partners[0]?.name ?? ''} and ${pendingDeleteComp?.partners[1]?.name ?? ''} from this device?`}
        </Text>
        <View style={{ gap: 8 }}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setPendingDeleteComp(null)}
          />
          <ActionButton
            title="Delete Comparison"
            icon="trash-2"
            variant="danger"
            onPress={() => {
              const target = pendingDeleteComp;
              setPendingDeleteComp(null);
              if (target) void deleteMilanHistoryEntry(target.id);
            }}
          />
        </View>
      </BottomSheetModal>

      {/* Saved profile picker modal */}
      <BottomSheetModal
        visible={pickingSavedFor !== null}
        onClose={() => setPickingSavedFor(null)}
        variant="dialog"
      >
        <View style={styles.modalHeader}>
          <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
            {`Select Partner ${pickingSavedFor ?? 1} Kundli`}
          </Text>
          <Pressable
            onPress={() => setPickingSavedFor(null)}
            hitSlop={10}
            accessibilityLabel="Close"
          >
            <AppIcon name="close" size={17} color={colors.muted} />
          </Pressable>
        </View>
        <GlassCard style={styles.modalListCard}>
          <FlatList
            data={profiles}
            keyExtractor={item => item.id}
            renderItem={({ item, index }: { item: KundliProfile; index: number }) => (
              <ListRow
                lead={<IconBox text={item.initials} />}
                title={item.name}
                sub={`${item.dateOfBirth}, ${item.timeOfBirth} · ${item.birthplace}`}
                onPress={() => {
                  const target = pickingSavedFor;
                  setPickingSavedFor(null);
                  setValidationError(null);
                  if (target) selectMilanSavedProfile(target, item);
                }}
                last={index === profiles.length - 1}
              />
            )}
          />
        </GlassCard>
      </BottomSheetModal>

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
  },
  modeCard: {
    marginBottom: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rolePillGroup: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  rolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  rolePillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  twoCol: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  col: {
    flex: 1,
  },
  advToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  advDrawer: {
    marginTop: 12,
    gap: 6,
  },
  advLabel: {
    marginBottom: 2,
  },
  loadingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 48,
    marginTop: SPACING.sm,
  },
  historyEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  modalListCard: {
    maxHeight: 320,
    marginBottom: 0,
  },
});
