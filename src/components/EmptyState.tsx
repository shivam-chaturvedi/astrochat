import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { normalizeDisplayText } from '../utils/textNormalizer';
import { AppIcon, AppIconName } from './AppIcon';

interface EmptyStateProps {
  visual?: React.ReactNode;
  icon?: AppIconName;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState = React.memo(function EmptyState({
  visual,
  icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.wrap}>
      {visual ? (
        <View style={styles.visualWrap}>{visual}</View>
      ) : icon ? (
        <View
          style={[
            styles.box,
            { backgroundColor: colors.glass, borderColor: colors.line },
          ]}
        >
          <AppIcon name={icon} size={32} color={colors.accent} />
        </View>
      ) : null}
      <Text style={[TYPOGRAPHY.emptyTitle, styles.title, { color: colors.text }]}>
        {normalizeDisplayText(title)}
      </Text>
      <Text style={[styles.desc, { color: colors.muted }]}>
        {normalizeDisplayText(description)}
      </Text>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    paddingVertical: SPACING.xxl,
  },
  visualWrap: {
    marginBottom: 24,
  },
  box: {
    width: 76,
    height: 76,
    borderRadius: RADII.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    textAlign: 'center',
    marginBottom: 8,
  },
  desc: {
    fontSize: 13,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
  },
  action: {
    width: '100%',
  },
});
