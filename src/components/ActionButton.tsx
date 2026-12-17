import React from 'react';
import { Pressable, StyleProp, StyleSheet, Text, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { AppIcon, AppIconName } from './AppIcon';

interface ActionButtonProps {
  title: string;
  onPress: () => void;
  icon?: AppIconName;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const ActionButton = React.memo(function ActionButton({
  title,
  onPress,
  icon,
  variant = 'primary',
  disabled = false,
  style,
}: ActionButtonProps) {
  const { colors } = useTheme();

  const bg =
    variant === 'primary'
      ? colors.accent
      : variant === 'danger'
        ? colors.bad
        : colors.glass;
  const border =
    variant === 'primary'
      ? colors.accent
      : variant === 'danger'
        ? colors.bad
        : colors.line;
  const fg =
    variant === 'ghost' ? colors.text : colors.on;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      android_ripple={{ color: colors.ripple }}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: bg,
          borderColor: border,
          opacity: disabled ? 0.48 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={16} color={fg} /> : null}
      <Text style={[TYPOGRAPHY.button, { color: fg }]}>{title}</Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    width: '100%',
    height: 48,
    borderRadius: RADII.lg,
    borderWidth: 1,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    overflow: 'hidden',
  },
});
