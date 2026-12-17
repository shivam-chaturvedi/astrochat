import React, { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { BottomSheetModal } from '../../components/BottomSheetModal';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { IconBox, ListRow } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { TagBadge } from '../../components/TagBadge';
import { ZodiacGlyph } from '../../components/ZodiacGlyph';
import { ZodiacWheel } from '../../components/ZodiacWheel';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { KundliProfile } from '../../types/astro';
import { KundliStackParamList } from '../../types/navigation';

type Props = NativeStackScreenProps<KundliStackParamList, 'Profiles'>;

interface ProfileCardProps {
  profile: KundliProfile;
  onOpen: (profile: KundliProfile) => void;
  onMore: (profile: KundliProfile) => void;
}

const ProfileCard = React.memo(function ProfileCard({
  profile,
  onOpen,
  onMore,
}: ProfileCardProps) {
  const { colors } = useTheme();

  return (
    <GlassCard>
      <View style={styles.cardRow}>
        <Pressable
          onPress={() => onOpen(profile)}
          android_ripple={{ color: colors.ripple }}
          style={({ pressed }) => [
            styles.cardMain,
            pressed ? { opacity: 0.8 } : null,
          ]}
        >
          <View
            style={[
              styles.medal,
              {
                borderColor: colors.accent,
                boxShadow: `0 0 0 4px ${colors.accentSoft}`,
              },
            ]}
          >
            <ZodiacGlyph index={profile.moonSignIndex} size={24} />
          </View>
          <View style={styles.cardText}>
            <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
              {profile.name}
            </Text>
            <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
              {`${profile.dateOfBirth}, ${profile.timeOfBirth} · ${profile.birthplace}`}
            </Text>
            <View style={styles.facts}>
              <TagBadge label={`Moon ${profile.moonSign}`} />
              <TagBadge label={`Lagna ${profile.lagnaSign}`} />
            </View>
          </View>
        </Pressable>
        <Pressable
          onPress={() => onMore(profile)}
          accessibilityRole="button"
          accessibilityLabel={`More options for ${profile.name}`}
          hitSlop={6}
          style={({ pressed }) => [
            styles.moreBtn,
            pressed ? { opacity: 0.65 } : null,
          ]}
        >
          <AppIcon name="ellipsis-vertical" size={18} color={colors.text} />
        </Pressable>
      </View>
    </GlassCard>
  );
});

export function ProfilesScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    profiles,
    setActiveProfileId,
    clearSelectedPlace,
    deleteProfile,
    isOffline,
  } = useAppState();

  const [menuProfile, setMenuProfile] = useState<KundliProfile | null>(null);
  const [confirmProfile, setConfirmProfile] = useState<KundliProfile | null>(
    null,
  );

  const handleOpenCreate = useCallback(() => {
    clearSelectedPlace();
    navigation.navigate('ProfileForm', { mode: 'create' });
  }, [navigation, clearSelectedPlace]);

  const handleOpenProfile = useCallback(
    (profile: KundliProfile) => {
      setActiveProfileId(profile.id);
      navigation.navigate('KundliDetail', {
        profileId: profile.id,
        initialTab: 'chart',
      });
    },
    [navigation, setActiveProfileId],
  );

  const handleMore = useCallback((profile: KundliProfile) => {
    setMenuProfile(profile);
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: KundliProfile }) => (
      <ProfileCard
        profile={item}
        onOpen={handleOpenProfile}
        onMore={handleMore}
      />
    ),
    [handleOpenProfile, handleMore],
  );

  const listHeader = (
    <View>
      {isOffline ? (
        <GlassCard>
          <ListRow
            lead={<IconBox name="wifi-off" />}
            title="You are offline"
            sub="Saved charts and calculations still work. New place search needs a connection."
            last
          />
        </GlassCard>
      ) : null}
      <View style={[styles.hero, { borderBottomColor: colors.line }]}>
        <View style={styles.heroWheel} pointerEvents="none">
          <ZodiacWheel size={270} opacity={0.7} />
        </View>
        <View style={styles.heroText}>
          <Text style={[TYPOGRAPHY.heroTitle, { color: colors.text }]}>
            {'Your birth\ncharts'}
          </Text>
          <Text style={[styles.heroSub, { color: colors.muted }]}>
            {`${profiles.length} ${profiles.length === 1 ? 'Kundli' : 'Kundlis'} saved on this phone`}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <ScreenBackground>
      <AppBar
        title="Kundli"
        right={
          <IconButton
            icon="plus"
            variant="fill"
            onPress={handleOpenCreate}
            accessibilityLabel="Create Kundli"
          />
        }
      />

      {profiles.length === 0 ? (
        <View style={styles.emptyContainer}>
          <EmptyState
            visual={<ZodiacWheel size={220} />}
            title="Create your first Kundli"
            description="Add birth details once. Your charts, Dashas and horoscope stay saved on this phone."
            action={
              <ActionButton
                title="Create Kundli"
                icon="plus"
                onPress={handleOpenCreate}
              />
            }
          />
        </View>
      ) : (
        <FlatList
          data={profiles}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          ListHeaderComponent={listHeader}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
          showsVerticalScrollIndicator={false}
        />
      )}

      {/* Centered three-dot actions modal */}
      <BottomSheetModal
        visible={menuProfile !== null}
        onClose={() => setMenuProfile(null)}
        variant="dialog"
      >
        <View style={styles.modalHeader}>
          <View style={styles.modalHeaderText}>
            <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
              {menuProfile?.name ?? ''}
            </Text>
            {menuProfile ? (
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                {`${menuProfile.dateOfBirth} · ${menuProfile.birthplace}`}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => setMenuProfile(null)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            style={styles.closeBtn}
          >
            <AppIcon name="close" size={17} color={colors.muted} />
          </Pressable>
        </View>

        <GlassCard style={styles.modalCard}>
          <ListRow
            lead={<AppIcon name="orbit" size={18} color={colors.text} />}
            title="Open"
            onPress={() => {
              const target = menuProfile;
              setMenuProfile(null);
              if (target) handleOpenProfile(target);
            }}
          />
          <ListRow
            lead={<AppIcon name="pencil" size={17} color={colors.text} />}
            title="Edit Details"
            onPress={() => {
              const target = menuProfile;
              setMenuProfile(null);
              if (target) {
                clearSelectedPlace();
                navigation.navigate('ProfileForm', {
                  mode: 'edit',
                  profileId: target.id,
                });
              }
            }}
          />
          <ListRow
            lead={<AppIcon name="trash-2" size={17} color={colors.bad} />}
            title="Delete Profile"
            titleColor={colors.bad}
            last
            onPress={() => {
              const target = menuProfile;
              setMenuProfile(null);
              if (target) setConfirmProfile(target);
            }}
          />
        </GlassCard>
      </BottomSheetModal>

      {/* Delete confirmation centered dialog */}
      <BottomSheetModal
        visible={confirmProfile !== null}
        onClose={() => setConfirmProfile(null)}
        variant="dialog"
      >
        <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
          {`Delete ${confirmProfile?.name ?? ''}?`}
        </Text>
        <Text
          style={[
            TYPOGRAPHY.bodySm,
            styles.dialogBody,
            { color: colors.muted },
          ]}
        >
          The saved Kundli and its chat history will be removed from this phone.
        </Text>
        <ActionButton
          title="Delete"
          icon="trash-2"
          variant="danger"
          onPress={() => {
            const target = confirmProfile;
            setConfirmProfile(null);
            if (target) deleteProfile(target.id);
          }}
        />
        <ActionButton
          title="Cancel"
          variant="ghost"
          onPress={() => setConfirmProfile(null)}
        />
      </BottomSheetModal>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  emptyContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  hero: {
    position: 'relative',
    height: 176,
    marginHorizontal: -SPACING.lg,
    marginTop: -4,
    marginBottom: 14,
    borderBottomWidth: 1,
    overflow: 'hidden',
  },
  heroWheel: {
    position: 'absolute',
    right: -104,
    top: -44,
  },
  heroText: {
    position: 'absolute',
    left: 18,
    bottom: 18,
  },
  heroSub: {
    fontSize: 13,
    marginTop: 5,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: 13,
    paddingLeft: SPACING.base,
  },
  medal: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: {
    flex: 1,
    minWidth: 0,
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  moreBtn: {
    width: 44,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  modalHeaderText: {
    flex: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCard: {
    marginBottom: 0,
  },
  dialogBody: {
    marginTop: 8,
    marginBottom: 12,
  },
});
