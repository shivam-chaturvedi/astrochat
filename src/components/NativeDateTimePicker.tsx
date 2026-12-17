import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';
import {
  formatDateToDisplay,
  formatTimeToDisplay,
  parseDisplayDate,
  parseDisplayTime,
} from '../utils/astroCalc';
import { ActionButton } from './ActionButton';
import { BottomSheetModal } from './BottomSheetModal';

interface NativePickerState {
  visible: boolean;
  mode: 'date' | 'time';
  value: Date;
  onConfirm: (formatted: string) => void;
}

/**
 * Cross-platform native Date/Time picker hook using @react-native-community/datetimepicker.
 * Android launches native Material DatePickerDialog / TimePickerDialog directly.
 * iOS renders the native UIDatePicker inside a themed BottomSheetModal.
 */
export function useNativeDateTimePicker() {
  const { mode: themeMode, colors } = useTheme();
  const [iosState, setIosState] = useState<NativePickerState>({
    visible: false,
    mode: 'date',
    value: new Date(),
    onConfirm: () => {},
  });

  const openDatePicker = useCallback(
    (initialDateStr: string, onConfirm: (formatted: string) => void) => {
      const initial = initialDateStr.trim()
        ? parseDisplayDate(initialDateStr)
        : new Date();
      if (Platform.OS === 'android') {
        DateTimePickerAndroid.open({
          value: initial,
          mode: 'date',
          maximumDate: new Date(2035, 11, 31),
          minimumDate: new Date(1900, 0, 1),
          onChange: (event: DateTimePickerEvent, selected?: Date) => {
            if (event.type === 'set' && selected) {
              onConfirm(formatDateToDisplay(selected));
            }
          },
        });
        return;
      }

      setIosState({
        visible: true,
        mode: 'date',
        value: initial,
        onConfirm,
      });
    },
    [],
  );

  const openTimePicker = useCallback(
    (initialTimeStr: string, onConfirm: (formatted: string) => void) => {
      const initial = initialTimeStr.trim()
        ? parseDisplayTime(initialTimeStr)
        : new Date();
      if (Platform.OS === 'android') {
        DateTimePickerAndroid.open({
          value: initial,
          mode: 'time',
          is24Hour: true,
          onChange: (event: DateTimePickerEvent, selected?: Date) => {
            if (event.type === 'set' && selected) {
              onConfirm(formatTimeToDisplay(selected));
            }
          },
        });
        return;
      }

      setIosState({
        visible: true,
        mode: 'time',
        value: initial,
        onConfirm,
      });
    },
    [],
  );

  const PickerModal = Platform.OS === 'ios' ? (
    <BottomSheetModal
      visible={iosState.visible}
      onClose={() => setIosState(prev => ({ ...prev, visible: false }))}
    >
      <Text style={[TYPOGRAPHY.rowTitle, styles.title, { color: colors.text }]}>
        {iosState.mode === 'date' ? 'Select date of birth' : 'Select time of birth'}
      </Text>
      <View style={styles.pickerWrap}>
        <DateTimePicker
          value={iosState.value}
          mode={iosState.mode}
          display="spinner"
          is24Hour
          themeVariant={themeMode}
          maximumDate={iosState.mode === 'date' ? new Date(2035, 11, 31) : undefined}
          minimumDate={iosState.mode === 'date' ? new Date(1900, 0, 1) : undefined}
          onChange={(_event, selected) => {
            if (selected) {
              setIosState(prev => ({ ...prev, value: selected }));
            }
          }}
        />
      </View>
      <ActionButton
        title={iosState.mode === 'date' ? 'Confirm date' : 'Confirm time'}
        icon="check"
        onPress={() => {
          const formatted =
            iosState.mode === 'date'
              ? formatDateToDisplay(iosState.value)
              : formatTimeToDisplay(iosState.value);
          iosState.onConfirm(formatted);
          setIosState(prev => ({ ...prev, visible: false }));
        }}
      />
      <ActionButton
        title="Cancel"
        variant="ghost"
        onPress={() => setIosState(prev => ({ ...prev, visible: false }))}
      />
    </BottomSheetModal>
  ) : null;

  return { openDatePicker, openTimePicker, PickerModal };
}

const styles = StyleSheet.create({
  title: {
    marginBottom: SPACING.sm,
  },
  pickerWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
});
