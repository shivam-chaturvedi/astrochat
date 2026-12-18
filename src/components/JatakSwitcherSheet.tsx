import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { KundliProfile } from '../types/astro';
import { AppIcon } from './AppIcon';
import { GlassCard } from './GlassCard';
import { ListRow } from './ListRow';
import { ZodiacGlyph } from './ZodiacGlyph';

interface JatakSwitcherSheetProps {
  visible: boolean;
  profiles: KundliProfile[];
  activeProfileId: string | null;
  onSelect: (profileId: string) => void;
  onClose: () => void;
  title?: string;
  subtitle?: string;
}

export function JatakSwitcherSheet({
  visible,
  profiles,
  activeProfileId,
  onSelect,
  onClose,
  title = 'Switch Jatak Chart',
  subtitle = 'Select an active birth chart profile.',
}: JatakSwitcherSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityLabel="Close profile selector"
      >
        <View
          style={[
            styles.dropdownAnchor,
            { paddingTop: Math.max(insets.top, 12) + 54 },
          ]}
        >
          <Pressable
            onPress={() => {}}
            style={[
              styles.dropdownCard,
              {
                backgroundColor: colors.app,
                borderColor: colors.line,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <View style={styles.headerTextCol}>
                <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close dropdown"
              >
                <AppIcon name="close" size={16} color={colors.muted} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.listScroll}
              showsVerticalScrollIndicator={false}
            >
              {profiles.map(item => {
                const isSelected = item.id === activeProfileId;
                const subText = item.moonSign
                  ? `Moon ${item.moonSign} · Lagna ${item.lagnaSign || item.birthplace}`
                  : `${item.dateOfBirth} · ${item.birthplace}`;
                return (
                  <GlassCard key={item.id}>
                    <ListRow
                      lead={
                        <View
                          style={[
                            styles.medal,
                            {
                              borderColor: isSelected
                                ? colors.accent
                                : colors.line,
                              backgroundColor: isSelected
                                ? colors.accentSoft
                                : colors.glass2,
                            },
                          ]}
                        >
                          <ZodiacGlyph index={item.moonSignIndex} size={18} />
                        </View>
                      }
                      title={item.name}
                      sub={subText}
                      end={
                        isSelected ? (
                          <AppIcon name="check" size={16} color={colors.accent} />
                        ) : undefined
                      }
                      onPress={() => {
                        onSelect(item.id);
                        onClose();
                      }}
                      last
                    />
                  </GlassCard>
                );
              })}
            </ScrollView>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  dropdownAnchor: {
    paddingHorizontal: SPACING.lg,
  },
  dropdownCard: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    maxHeight: 420,
    elevation: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: SPACING.sm,
    paddingHorizontal: 4,
  },
  headerTextCol: {
    flex: 1,
  },
  listScroll: {
    maxHeight: 330,
  },
  medal: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
