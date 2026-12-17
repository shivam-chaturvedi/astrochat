import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  Pattern,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';

interface ScreenBackgroundProps {
  children: React.ReactNode;
}

export function ScreenBackground({ children }: ScreenBackgroundProps) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();

  return (
    <View style={[styles.root, { backgroundColor: colors.app }]}>
      <Svg
        width={width}
        height={height}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        <Defs>
          <RadialGradient
            id="glowTopRight"
            cx="100%"
            cy="0%"
            rx="90%"
            ry="42%"
            fx="100%"
            fy="0%"
          >
            <Stop offset="0%" stopColor={colors.glow1} stopOpacity="1" />
            <Stop offset="70%" stopColor={colors.glow1} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient
            id="glowBottomLeft"
            cx="0%"
            cy="75%"
            rx="85%"
            ry="40%"
            fx="0%"
            fy="75%"
          >
            <Stop offset="0%" stopColor={colors.glow2} stopOpacity="1" />
            <Stop offset="70%" stopColor={colors.glow2} stopOpacity="0" />
          </RadialGradient>
          <Pattern
            id="starfield"
            width={340}
            height={230}
            patternUnits="userSpaceOnUse"
          >
            <Circle cx={20} cy={30} r={1} fill={colors.star} fillOpacity={0.35} />
            <Circle cx={140} cy={90} r={1} fill={colors.star} fillOpacity={0.35} />
            <Circle cx={250} cy={40} r={1.4} fill={colors.star} fillOpacity={0.35} />
            <Circle cx={90} cy={170} r={1} fill={colors.star} fillOpacity={0.35} />
            <Circle cx={310} cy={150} r={1} fill={colors.star} fillOpacity={0.35} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill={colors.app} />
        <Ellipse
          cx={width}
          cy={0}
          rx={width * 1.05}
          ry={320}
          fill="url(#glowTopRight)"
        />
        <Ellipse
          cx={0}
          cy={height * 0.75}
          rx={width * 0.92}
          ry={320}
          fill="url(#glowBottomLeft)"
        />
        <Rect x={0} y={0} width={width} height={height} fill="url(#starfield)" />
      </Svg>
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
