import React, { useState } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { AppIcon, AppIconName } from './AppIcon';

interface FormFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  icon?: AppIconName;
  onChangeText?: (text: string) => void;
  onPress?: () => void;
  autoFocus?: boolean;
  defaultFocusedStyle?: boolean;
  rightIcon?: AppIconName;
  style?: StyleProp<ViewStyle>;
}

export const FormField = React.memo(function FormField({
  label,
  value,
  placeholder,
  icon,
  onChangeText,
  onPress,
  autoFocus = false,
  defaultFocusedStyle = false,
  rightIcon,
  style,
}: FormFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(defaultFocusedStyle);

  const boxStyle = [
    styles.inputBox,
    {
      backgroundColor: colors.glass,
      borderColor: focused ? colors.accent : colors.line,
      boxShadow: focused ? `0 0 0 3px ${colors.accentSoft}` : undefined,
    },
  ];

  return (
    <View style={[styles.field, style]}>
      <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={label}
          android_ripple={{ color: colors.ripple }}
          style={({ pressed }) => [...boxStyle, pressed ? { opacity: 0.85 } : null]}
        >
          {icon ? <AppIcon name={icon} size={17} color={colors.muted} /> : null}
          <Text
            style={[
              TYPOGRAPHY.input,
              styles.textFlex,
              { color: value ? colors.text : colors.muted },
            ]}
            numberOfLines={1}
          >
            {value || placeholder}
          </Text>
          {rightIcon ? (
            <AppIcon name={rightIcon} size={14} color={colors.muted} />
          ) : null}
        </Pressable>
      ) : (
        <View style={boxStyle}>
          {icon ? <AppIcon name={icon} size={17} color={colors.muted} /> : null}
          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            autoFocus={autoFocus}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[TYPOGRAPHY.input, styles.textInput, { color: colors.text }]}
            selectionColor={colors.accent}
          />
          {rightIcon ? (
            <AppIcon name={rightIcon} size={14} color={colors.muted} />
          ) : null}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  field: {
    marginBottom: SPACING.base,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.lg,
    overflow: 'hidden',
  },
  textFlex: {
    flex: 1,
  },
  textInput: {
    flex: 1,
    paddingVertical: 0,
    height: '100%',
  },
});
