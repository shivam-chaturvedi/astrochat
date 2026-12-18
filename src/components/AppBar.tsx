import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';
import { normalizeDisplayText } from '../utils/textNormalizer';
import { IconButton } from './IconButton';

interface AppBarProps {
  title: string;
  sub?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export const AppBar = React.memo(function AppBar({
  title,
  sub,
  onBack,
  right,
}: AppBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      {onBack ? (
        <IconButton
          icon="chevron-left"
          onPress={onBack}
          accessibilityLabel="Back"
        />
      ) : null}
      <View style={styles.titleCol}>
        <Text
          style={[TYPOGRAPHY.appBarTitle, { color: colors.text }]}
          numberOfLines={1}
        >
          {normalizeDisplayText(title)}
        </Text>
        {sub ? (
          <Text
            style={[TYPOGRAPHY.sub, { color: colors.muted, marginTop: 1 }]}
            numberOfLines={1}
          >
            {normalizeDisplayText(sub)}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
    minHeight: 62,
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
});
