import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, TYPOGRAPHY } from '../theme/tokens';
import { TagTone } from '../types/astro';
import { normalizeDisplayText } from '../utils/textNormalizer';

interface TagBadgeProps {
  label: string;
  tone?: TagTone;
  style?: StyleProp<ViewStyle>;
}

export const TagBadge = React.memo(function TagBadge({
  label,
  tone = 'default',
  style,
}: TagBadgeProps) {
  const { colors } = useTheme();

  const bg =
    tone === 'good'
      ? colors.goodSoft
      : tone === 'warn'
        ? colors.warnSoft
        : tone === 'bad'
          ? colors.badSoft
          : colors.accentSoft;

  const fg =
    tone === 'good'
      ? colors.good
      : tone === 'warn'
        ? colors.warn
        : tone === 'bad'
          ? colors.bad
          : colors.accent;

  return (
    <View style={[styles.tag, { backgroundColor: bg }, style]}>
      <Text style={[TYPOGRAPHY.tag, { color: fg }]}>
        {normalizeDisplayText(label)}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  tag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    alignSelf: 'flex-start',
  },
});
