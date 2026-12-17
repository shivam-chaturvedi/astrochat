import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';

interface ToggleSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel?: string;
}

export const ToggleSwitch = React.memo(function ToggleSwitch({
  value,
  onValueChange,
  accessibilityLabel,
}: ToggleSwitchProps) {
  const { colors } = useTheme();
  const translateX = useSharedValue(value ? 18 : 0);

  useEffect(() => {
    translateX.value = withTiming(value ? 18 : 0, { duration: 160 });
  }, [value, translateX]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      hitSlop={10}
      style={[
        styles.track,
        { backgroundColor: value ? colors.accent : colors.line },
      ]}
    >
      <Animated.View
        style={[
          styles.thumb,
          { backgroundColor: colors.switchThumb },
          thumbStyle,
        ]}
      />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  track: {
    width: 40,
    height: 22,
    borderRadius: RADII.sm,
    padding: 3,
    justifyContent: 'center',
  },
  thumb: {
    width: 16,
    height: 16,
    borderRadius: 2,
  },
});
