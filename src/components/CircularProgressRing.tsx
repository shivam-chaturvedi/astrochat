import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';
import { TYPOGRAPHY } from '../theme/tokens';

interface CircularProgressRingProps {
  percent: number;
  totalMb: number;
}

export const CircularProgressRing = React.memo(function CircularProgressRing({
  percent,
  totalMb,
}: CircularProgressRingProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(100, percent));
  const size = 190;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const downloadedMb = Math.round((totalMb * clamped) / 100);

  return (
    <View style={styles.outer}>
      <Svg width={size} height={size} style={styles.svg}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.line}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.accent}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="butt"
          rotation={-90}
          origin={`${size / 2}, ${size / 2}`}
          fill="none"
        />
      </Svg>
      <View style={[styles.inner, { backgroundColor: colors.app }]}>
        <Text style={[styles.pct, { color: colors.text }]}>{`${clamped}%`}</Text>
        <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
          {`${downloadedMb} of ${totalMb} MB`}
        </Text>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  outer: {
    width: 190,
    height: 190,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 26,
    marginBottom: 18,
    alignSelf: 'center',
  },
  svg: {
    position: 'absolute',
  },
  inner: {
    width: 172,
    height: 172,
    borderRadius: 86,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pct: {
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
});
