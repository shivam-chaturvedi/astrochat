import React, { useState } from 'react';
import {
  ActivityIndicator,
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
import { MilanStackParamList } from '../../types/navigation';
import {
  computeInitials,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
} from '../../utils/timeNormalization';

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
    swapMilanRoles,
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
  >({ 1: '', 2: '' });
  const [validationError, setValidationError] = useState<string | null>(null);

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
      const parsedOff = parseInt(offStr, 10);
      if (!Number.isFinite(parsedOff) || parsedOff < -720 || parsedOff > 840) {
        return `${label}: manual UTC offset must be minutes between -720 and +840.`;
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
                  placeholder="HH : MM"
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
              placeholder="Search offline GeoNames atlas"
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
                  label="Manual UTC offset (min, optional — e.g. 330)"
                  value={manualOffsetInputs[personNum]}
                  placeholder={data.timezone || 'Auto via pinned tzdata'}
                  icon="globe"
                  onChangeText={v => {
                    setManualOffsetInputs(prev => ({ ...prev, [personNum]: v }));
                    const trimmed = v.trim();
                    if (trimmed === '') {
                      updateMilanPerson(personNum, {
                        manualUtcOffsetMinutes: null,
                      });
                    } else {
                      const num = parseInt(trimmed, 10);
                      if (Number.isFinite(num)) {
                        updateMilanPerson(personNum, {
                          manualUtcOffsetMinutes: num,
                        });
                      }
                    }
                  }}
                />

                <Text style={[TYPOGRAPHY.sub, styles.advLabel, { color: colors.muted }]}>
                  DST fold disambiguation
                </Text>
                <SegmentedControl<'0' | '1'>
                  value={String(data.dstFold ?? 0) as '0' | '1'}
                  onChange={v =>
                    updateMilanPerson(personNum, {
                      dstFold: v === '1' ? 1 : 0,
                    })
                  }
                  options={[
                    { label: 'Standard / 1st pass', value: '0' },
                    { label: 'Repeated DST pass', value: '1' },
                  ]}
                />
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
          {/* Role & Symmetry Bar */}
          <GlassCard style={styles.modeCard}>
            <ListRow
              title="Gender-neutral / Symmetric mode"
              sub="Ignores directional rank & table asymmetry in Varna, Vashya, and Gana"
              end={
                <ToggleSwitch
                  value={milanSettings.symmetricMode}
                  onValueChange={val => updateMilanSettings({ symmetricMode: val })}
                  accessibilityLabel="Toggle symmetric compatibility scoring"
                />
              }
            />
            {!milanSettings.symmetricMode ? (
              <ListRow
                lead={<AppIcon name="refresh-cw" size={16} color={colors.accent} />}
                title="Swap Bride / Groom Roles"
                sub={`Currently P1: ${milanPerson1.role === 'bride' ? 'Bride' : 'Groom'} · P2: ${milanPerson2.role === 'groom' ? 'Groom' : 'Bride'}`}
                onPress={swapMilanRoles}
                accessibilityLabel="Swap partner 1 and partner 2 roles"
                last
              />
            ) : null}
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
            <View style={styles.loadingBtn}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                Calculating Ashtakoota compatibility...
              </Text>
            </View>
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
                {milanHistory.map((entry, idx) => (
                  <ListRow
                    key={entry.cacheKey}
                    title={`${entry.result.person1Name} & ${entry.result.person2Name}`}
                    sub={`Adjusted ${entry.result.adjustedTotalScore}/36 (Raw ${entry.result.rawTotalScore}) · ${entry.result.ayanamsa.toUpperCase()}`}
                    end={
                      <View style={styles.historyEnd}>
                        <TagBadge
                          label={`${entry.result.adjustedTotalScore}`}
                          tone={entry.result.verdictTone}
                        />
                        <Pressable
                          onPress={() => deleteMilanHistoryEntry(entry.cacheKey)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete comparison ${entry.result.person1Name} and ${entry.result.person2Name}`}
                        >
                          <AppIcon name="trash-2" size={14} color={colors.bad} />
                        </Pressable>
                      </View>
                    }
                    onPress={() => {
                      selectMilanHistoryEntry(entry);
                      navigation.navigate('MilanResult');
                    }}
                    last={idx === milanHistory.length - 1}
                  />
                ))}
              </GlassCard>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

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
                end={
                  <AppIcon
                    name="chevron-right"
                    size={14}
                    color={colors.muted}
                  />
                }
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
