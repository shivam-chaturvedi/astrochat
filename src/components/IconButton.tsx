import React from 'react';
import { Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';
import { AppIcon, AppIconName } from './AppIcon';

interface IconButtonProps {
  icon: AppIconName;
  onPress: () => void;
  variant?: 'glass' | 'fill';
  size?: number;
  iconSize?: number;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

export const IconButton = React.memo(function IconButton({
  icon,
  onPress,
  variant = 'glass',
  size = 42,
  iconSize = 17,
  accessibilityLabel,
  style,
}: IconButtonProps) {
  const { colors } = useTheme();
  const isFill = variant === 'fill';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
      android_ripple={{ color: colors.ripple, borderless: false }}
      style={({ pressed }) => [
        styles.btn,
        {
          width: size,
          height: size,
          backgroundColor: isFill ? colors.accent : colors.glass,
          borderColor: isFill ? colors.accent : colors.line,
          opacity: pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      <AppIcon
        name={icon}
        size={iconSize}
        color={isFill ? colors.on : colors.text}
      />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  btn: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
