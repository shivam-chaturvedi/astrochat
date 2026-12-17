import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

export interface SegmentedOption<T extends string> {
  label: string;
  value: T;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.wrap,
        {
          borderColor: colors.line,
          backgroundColor: colors.glass,
        },
        style,
      ]}
    >
      {options.map(opt => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[
              styles.btn,
              active
                ? {
                    backgroundColor: colors.glass2,
                    boxShadow: '0 1px 6px rgba(0,0,0,0.18)',
                  }
                : null,
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.chip,
                { color: active ? colors.text : colors.muted },
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: RADII.lg,
    padding: SPACING.xxs,
    gap: SPACING.xxs,
    marginBottom: SPACING.md,
  },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: RADII.sm,
  },
});
