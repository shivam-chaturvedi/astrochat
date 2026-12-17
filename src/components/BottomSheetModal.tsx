import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING } from '../theme/tokens';

interface BottomSheetModalProps {
  visible: boolean;
  onClose: () => void;
  variant?: 'sheet' | 'dialog';
  children: React.ReactNode;
}

export function BottomSheetModal({
  visible,
  onClose,
  variant = 'sheet',
  children,
}: BottomSheetModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={variant === 'sheet' ? 'slide' : 'fade'}
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.scrim,
          { backgroundColor: colors.scrim },
          variant === 'dialog' ? styles.dialogScrim : styles.sheetScrim,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close modal"
        />
        {variant === 'sheet' ? (
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.app,
                borderTopColor: colors.line,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={[styles.handle, { backgroundColor: colors.line }]} />
            {children}
          </View>
        ) : (
          <View
            style={[
              styles.dialog,
              {
                backgroundColor: colors.app,
                borderColor: colors.line,
                boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
              },
            ]}
          >
            {children}
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
  },
  sheetScrim: {
    justifyContent: 'flex-end',
  },
  dialogScrim: {
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  sheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    paddingHorizontal: SPACING.lg,
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  dialog: {
    borderWidth: 1,
    borderRadius: 12,
    padding: SPACING.xl,
  },
});
