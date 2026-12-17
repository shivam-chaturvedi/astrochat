import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING } from '../theme/tokens';

interface GlassCardProps {
  children: React.ReactNode;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const GlassCard = React.memo(function GlassCard({
  children,
  padded = false,
  style,
}: GlassCardProps) {
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.glass,
          borderColor: colors.line,
          boxShadow: `inset 0 1px 0 ${colors.cardHighlight}`,
        },
        padded ? styles.pad : null,
        style,
      ]}
    >
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    marginBottom: SPACING.md,
    overflow: 'hidden',
  },
  pad: {
    padding: SPACING.base,
  },
});
