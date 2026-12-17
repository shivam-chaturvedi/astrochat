import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';

interface SkeletonBoxProps {
  height?: number;
  style?: StyleProp<ViewStyle>;
}

export const SkeletonBox = React.memo(function SkeletonBox({
  height = 64,
  style,
}: SkeletonBoxProps) {
  const { colors } = useTheme();
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(1, {
        duration: 850,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      true,
    );
  }, [opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        styles.box,
        {
          height,
          backgroundColor: colors.glass2,
          borderColor: colors.line,
        },
        animStyle,
        style,
      ]}
    />
  );
});

const styles = StyleSheet.create({
  box: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    marginBottom: 12,
  },
});
