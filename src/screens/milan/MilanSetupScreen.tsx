import React, { useMemo, useState } from 'react';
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
import { searchPlaces } from '../../services/nativeEngine';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { BirthPlace, KundliProfile, MilanPersonInput } from '../../types/astro';
import { MilanStackParamList } from '../../types/navigation';
import {
  computeInitials,
  formatCoordsDisplay,
} from '../../utils/timeNormalization';

type Props = NativeStackScreenProps<MilanStackParamList, 'MilanSetup'>;

export function MilanSetupScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    profiles,
    milanPerson1,
    milanPerson2,
    updateMilanPerson,
    selectMilanSavedProfile,
    applyLocationSelection,
    isComparingMilan,
    compareMilan,
    showToast,
  } = useAppState();
  const { openDatePicker, openTimePicker, PickerModal } =
    useNativeDateTimePicker();

  const [pickingSavedFor, setPickingSavedFor] = useState<1 | 2 | null>(null);
  const [pickingPlaceFor, setPickingPlaceFor] = useState<1 | 2 | null>(null);
  const [locQuery, setLocQuery] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const filteredPlaces = useMemo<BirthPlace[]>(() => {
    const q = locQuery.trim() || 'New Delhi';
    return searchPlaces(q, 'IN', 35).map(h => {
      const regionParts = [
        h.district !== h.name ? h.district : '',
        h.state !== h.name ? h.state : '',
        h.countryName,
      ]
        .map(s => (s || '').trim())
        .filter(Boolean);
      return {
        geonameId: h.geonameId,
        city: h.name,
        region: Array.from(new Set(regionParts)).join(', ') || h.countryCode,
        countryCode: h.countryCode,
        coords: formatCoordsDisplay(h.latitude, h.longitude),
        latitude: h.latitude,
        longitude: h.longitude,
        timezone: h.timezone || 'UTC',
      };
    });
  }, [locQuery]);

  const validatePerson = (label: string, p: MilanPersonInput): string | null => {
    if (!p.name.trim()) return `${label}: please enter a name.`;
    if (!p.dateOfBirth.trim()) return `${label}: please select date of birth.`;
    if (!p.timeOfBirth.trim()) return `${label}: please select time of birth.`;
    if (!p.birthplace.trim()) return `${label}: please select birthplace.`;
    return null;
  };

  const handleCompare = async () => {
    const err1 = validatePerson('Person 1', milanPerson1);
    const err2 = validatePerson('Person 2', milanPerson2);
    const err = err1 || err2;
    if (err) {
      setValidationError(err);
      showToast(err);
      return;
    }

    setValidationError(null);
    await compareMilan();
    navigation.navigate('MilanResult');
  };

  const renderPersonSection = (
    personNum: 1 | 2,
    data: MilanPersonInput,
  ) => {
    const title = personNum === 1 ? 'Person 1' : 'Person 2';
    const hasPlace = Boolean(data.birthplace.trim());
    const placeDisplay = hasPlace
      ? [data.birthplace, data.region].filter(Boolean).join(', ')
      : '';

    return (
      <View>
        <SectionLabel title={title} />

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
                    openDatePicker(
                      data.dateOfBirth || '14 Aug 1996',
                      d => {
                        setValidationError(null);
                        updateMilanPerson(personNum, { dateOfBirth: d });
                      },
                    )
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
                    openTimePicker(
                      data.timeOfBirth || '06:42',
                      t => {
                        setValidationError(null);
                        updateMilanPerson(personNum, { timeOfBirth: t });
                      },
                    )
                  }
                />
              </View>
            </View>

            <FormField
              label="Birthplace"
              value={placeDisplay}
              placeholder="Search city or town"
              icon="map-pin"
              onPress={() => {
                setLocQuery('');
                setPickingPlaceFor(personNum);
              }}
              style={styles.mb0}
            />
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
            { paddingBottom: Math.max(insets.bottom, 16) + 20 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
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
            {`Select Person ${pickingSavedFor ?? 1} Kundli`}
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

      {/* Birthplace picker modal */}
      <BottomSheetModal
        visible={pickingPlaceFor !== null}
        onClose={() => setPickingPlaceFor(null)}
      >
        <Text
          style={[
            TYPOGRAPHY.rowTitle,
            styles.sheetTitle,
            { color: colors.text },
          ]}
        >
          {`Person ${pickingPlaceFor ?? 1} birthplace`}
        </Text>
        <FormField
          label="Birthplace"
          value={locQuery}
          placeholder="Search city or town"
          icon="search"
          onChangeText={setLocQuery}
          defaultFocusedStyle
        />
        <GlassCard style={styles.locList}>
          <FlatList
            data={filteredPlaces}
            keyExtractor={item => `${item.city}-${item.coords}`}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item, index }) => (
              <ListRow
                lead={
                  <AppIcon name="map-pin" size={16} color={colors.text} />
                }
                title={item.city}
                sub={`${item.region}\n${item.coords}`}
                onPress={() => {
                  const target = pickingPlaceFor;
                  setPickingPlaceFor(null);
                  setValidationError(null);
                  if (target) {
                    applyLocationSelection(
                      item,
                      target === 1 ? 'milan1' : 'milan2',
                    );
                  }
                  showToast(`Birthplace set to ${item.city}`);
                }}
                last={index === filteredPlaces.length - 1}
              />
            )}
          />
        </GlassCard>
        <ActionButton
          title="Cancel"
          variant="ghost"
          onPress={() => setPickingPlaceFor(null)}
        />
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
  twoCol: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  col: {
    flex: 1,
  },
  mb0: {
    marginBottom: 0,
  },
  loadingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 48,
    marginTop: SPACING.sm,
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
  sheetTitle: {
    marginBottom: 10,
  },
  locList: {
    maxHeight: 240,
  },
});
