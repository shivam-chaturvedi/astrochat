import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { normalizeDisplayText } from '../utils/textNormalizer';
import { AppIcon, AppIconName } from './AppIcon';

interface ListRowProps {
  lead?: React.ReactNode;
  title: string;
  titleColor?: string;
  sub?: string;
  end?: React.ReactNode;
  onPress?: () => void;
  last?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export const ListRow = React.memo(function ListRow({
  lead,
  title,
  titleColor,
  sub,
  end,
  onPress,
  last = false,
  compact = false,
  accessibilityLabel,
  style,
}: ListRowProps) {
  const { colors } = useTheme();

  const content = (
    <>
      {lead ? <View style={styles.lead}>{lead}</View> : null}
      <View style={styles.textCol}>
        <Text
          style={[
            TYPOGRAPHY.rowTitle,
            { color: titleColor ?? colors.text },
          ]}
        >
          {normalizeDisplayText(title)}
        </Text>
        {sub ? (
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
            {normalizeDisplayText(sub)}
          </Text>
        ) : null}
      </View>
      {end ? <View style={styles.end}>{end}</View> : null}
    </>
  );

  const rowStyle = [
    styles.row,
    compact ? styles.compact : null,
    !last ? { borderBottomWidth: 1, borderBottomColor: colors.line } : null,
    style,
  ];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        android_ripple={{ color: colors.ripple }}
        style={({ pressed }) => [
          ...rowStyle,
          pressed ? { backgroundColor: colors.glass2 } : null,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={rowStyle}>{content}</View>;
});

export const IconBox = React.memo(function IconBox({
  name,
  text,
}: {
  name?: AppIconName;
  text?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.av, { backgroundColor: colors.accentSoft }]}>
      {name ? (
        <AppIcon name={name} size={17} color={colors.accent} />
      ) : (
        <Text style={[styles.avText, { color: colors.accent }]}>{text}</Text>
      )}
    </View>
  );
});

export const SectionLabel = React.memo(function SectionLabel({
  title,
}: {
  title: string;
}) {
  const { colors } = useTheme();
  return (
    <Text style={[TYPOGRAPHY.label, styles.sectionLabel, { color: colors.accent }]}>
      {normalizeDisplayText(title)}
    </Text>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.base,
    paddingVertical: 13,
    minHeight: 48,
  },
  compact: {
    paddingVertical: 9,
    minHeight: 44,
  },
  lead: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  end: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  av: {
    width: 42,
    height: 42,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sectionLabel: {
    marginTop: SPACING.xl,
    marginBottom: 9,
    marginHorizontal: 2,
  },
});
