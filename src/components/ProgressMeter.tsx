import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

interface ProgressMeterProps {
  percent: number; // 0 to 100
  style?: StyleProp<ViewStyle>;
}

export const ProgressMeter = React.memo(function ProgressMeter({
  percent,
  style,
}: ProgressMeterProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <View style={[styles.track, { backgroundColor: colors.line }, style]}>
      <View
        style={[
          styles.fill,
          { backgroundColor: colors.accent, width: `${clamped}%` },
        ]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  track: {
    height: 5,
    width: '100%',
    marginTop: 7,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
});
