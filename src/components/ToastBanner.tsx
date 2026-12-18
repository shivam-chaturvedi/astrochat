import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { normalizeDisplayText } from '../utils/textNormalizer';
import { AppIcon } from './AppIcon';

interface ToastBannerProps {
  message: string | null;
}

export function ToastBanner({ message }: ToastBannerProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  if (!message) return null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        { bottom: insets.bottom + 76 },
      ]}
    >
      <View
        style={[
          styles.toast,
          {
            backgroundColor: colors.glass2,
            borderColor: colors.accent,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          },
        ]}
      >
        <AppIcon name="check" size={14} color={colors.accent} />
        <Text style={[TYPOGRAPHY.sub, { color: colors.text, fontWeight: '600' }]}>
          {normalizeDisplayText(message)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    alignItems: 'center',
    zIndex: 100,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.base,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
});
