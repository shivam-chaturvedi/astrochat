import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { BottomSheetModal } from '../../components/BottomSheetModal';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  HoroscopeStackParamList,
  RootTabParamList,
} from '../../types/navigation';
import { NotificationRecord } from '../../types/persistence';
import { normalizeDisplayText } from '../../utils/textNormalizer';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'Notifications'>;

export function NotificationsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();
  const {
    activeProfile,
    setActiveProfileId,
    activeBundle,
    activeGochara,
    notificationsFeed,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotificationItem,
    clearReadNotifications,
  } = useAppState();

  const [pendingDelete, setPendingDelete] = useState<NotificationRecord | null>(
    null,
  );
  const [confirmClearRead, setConfirmClearRead] = useState(false);

  const dashaNext = activeBundle?.upcomingDashaTransitions.slice(0, 2) ?? [];
  const transitNext = activeGochara?.upcomingIngresses.slice(0, 2) ?? [];
  const hasReadItems = notificationsFeed.some(n => n.isRead);

  const handleOpenNotification = (item: NotificationRecord) => {
    void markNotificationRead(item.id);
    if (item.targetProfileId) {
      setActiveProfileId(item.targetProfileId);
    }
    if (item.targetTab) {
      tabNav.navigate(item.targetTab);
    }
  };

  return (
    <ScreenBackground>
      <AppBar
        title="Notifications"
        onBack={() => navigation.goBack()}
        right={
          <IconButton
            icon="settings"
            onPress={() => navigation.navigate('Preferences')}
            accessibilityLabel="Notification preferences"
          />
        }
      />

      {notificationsFeed.length === 0 && (!activeProfile || !activeBundle) ? (
        <EmptyState
          icon="bell"
          title="No alerts yet"
          description="Add a birth profile to track Dasha shifts, planetary transits, and daily horoscope updates."
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: Math.max(insets.bottom, 16) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {notificationsFeed.length > 0 ? (
            <>
              <View style={styles.sectionHeader}>
                <SectionLabel
                  title={`Recent Period Alerts (${unreadNotificationCount} unread)`}
                />
                <View style={styles.actionLinks}>
                  {unreadNotificationCount > 0 ? (
                    <Pressable
                      onPress={() => void markAllNotificationsRead()}
                      hitSlop={8}
                    >
                      <Text style={[TYPOGRAPHY.sub, { color: colors.accent }]}>
                        Mark all read
                      </Text>
                    </Pressable>
                  ) : null}
                  {hasReadItems ? (
                    <Pressable
                      onPress={() => setConfirmClearRead(true)}
                      hitSlop={8}
                    >
                      <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                        Clear read
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
              <GlassCard>
                {notificationsFeed.map((item, idx) => (
                  <ListRow
                    key={item.id}
                    lead={
                      <IconBox
                        name={
                          item.notificationType === 'dasha_transition'
                            ? 'clock'
                            : item.notificationType === 'planetary_transit'
                              ? 'orbit'
                              : item.notificationType === 'daily_horoscope'
                                ? 'sun'
                                : 'bell'
                        }
                      />
                    }
                    title={normalizeDisplayText(item.title)}
                    sub={normalizeDisplayText(
                      `${item.body}${item.targetDateIso ? ` · ${item.targetDateIso}` : ''}`,
                    )}
                    end={
                      <View style={styles.rowEnd}>
                        {!item.isRead ? (
                          <TagBadge label="New" tone="good" />
                        ) : null}
                        <Pressable
                          onPress={() => setPendingDelete(item)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete alert ${item.title}`}
                        >
                          <AppIcon
                            name="trash-2"
                            size={14}
                            color={colors.muted}
                          />
                        </Pressable>
                      </View>
                    }
                    onPress={() => handleOpenNotification(item)}
                    last={idx === notificationsFeed.length - 1}
                  />
                ))}
              </GlassCard>
            </>
          ) : null}

          {activeProfile && activeBundle ? (
            <>
              <SectionLabel title="Upcoming Chart Shifts" />
              {dashaNext.length === 0 && transitNext.length === 0 ? (
                <GlassCard>
                  <ListRow
                    title="No imminent shifts calculated"
                    sub="Upcoming Dasha transitions and planetary transits appear here automatically."
                    last
                  />
                </GlassCard>
              ) : (
                <GlassCard>
                  {dashaNext.map((d, idx) => (
                    <ListRow
                      key={d.id}
                      lead={<IconBox name="clock" />}
                      title={normalizeDisplayText(d.title)}
                      sub={normalizeDisplayText(`${d.dateLabel} · ${d.subtitle}`)}
                      end={<TagBadge label={`in ${d.daysUntil}d`} />}
                      onPress={() => tabNav.navigate('KundliTab')}
                      last={
                        transitNext.length === 0 && idx === dashaNext.length - 1
                      }
                    />
                  ))}
                  {transitNext.map((t, idx) => (
                    <ListRow
                      key={t.id}
                      lead={<IconBox name="orbit" />}
                      title={normalizeDisplayText(t.title)}
                      sub={normalizeDisplayText(`${t.dateLabel} · ${t.subtitle}`)}
                      end={<TagBadge label={`in ${t.daysUntil}d`} />}
                      onPress={() => tabNav.navigate('HoroscopeTab')}
                      last={idx === transitNext.length - 1}
                    />
                  ))}
                </GlassCard>
              )}
            </>
          ) : null}
        </ScrollView>
      )}

      <BottomSheetModal
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        variant="dialog"
      >
        <Text
          style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}
        >
          Delete notification?
        </Text>
        <Text
          style={[TYPOGRAPHY.bodySm, styles.sheetDesc, { color: colors.muted }]}
        >
          {`Permanently remove "${pendingDelete?.title ?? ''}" from your notifications feed?`}
        </Text>
        <View style={styles.dialogActions}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setPendingDelete(null)}
          />
          <ActionButton
            title="Delete Alert"
            icon="trash-2"
            variant="danger"
            onPress={() => {
              const target = pendingDelete;
              setPendingDelete(null);
              if (target) void deleteNotificationItem(target.id);
            }}
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmClearRead}
        onClose={() => setConfirmClearRead(false)}
        variant="dialog"
      >
        <Text
          style={[TYPOGRAPHY.rowTitle, styles.sheetTitle, { color: colors.text }]}
        >
          Clear read notifications?
        </Text>
        <Text
          style={[TYPOGRAPHY.bodySm, styles.sheetDesc, { color: colors.muted }]}
        >
          Permanently remove all read notifications from this feed?
        </Text>
        <View style={styles.dialogActions}>
          <ActionButton
            title="Cancel"
            variant="ghost"
            onPress={() => setConfirmClearRead(false)}
          />
          <ActionButton
            title="Clear Read"
            icon="trash-2"
            variant="danger"
            onPress={() => {
              setConfirmClearRead(false);
              void clearReadNotifications();
            }}
          />
        </View>
      </BottomSheetModal>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetTitle: {
    marginBottom: 6,
  },
  sheetDesc: {
    marginBottom: 14,
  },
  dialogActions: {
    gap: 8,
  },
});
