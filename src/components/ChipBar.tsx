import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

export interface ChipItem<T extends string | number> {
  label: string;
  value: T;
}

interface ChipBarProps<T extends string | number> {
  items: ChipItem<T>[];
  selectedValue?: T;
  onSelect: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

export function ChipBar<T extends string | number>({
  items,
  selectedValue,
  onSelect,
  style,
}: ChipBarProps<T>) {
  const { colors } = useTheme();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      style={[styles.scroll, style]}
    >
      {items.map(item => {
        const active = selectedValue !== undefined && item.value === selectedValue;
        return (
          <Pressable
            key={String(item.value)}
            onPress={() => onSelect(item.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: active ? colors.accent : colors.glass,
                borderColor: active ? colors.accent : colors.line,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.chip,
                { color: active ? colors.on : colors.muted },
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
    marginBottom: SPACING.md,
  },
  content: {
    gap: SPACING.xs,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADII.sm,
  },
});
