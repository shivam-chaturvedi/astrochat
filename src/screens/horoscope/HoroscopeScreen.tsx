import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon, AppIconName } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { HoroscopePeriod } from '../../types/astro';
import {
  HoroscopeStackParamList,
  RootTabParamList,
} from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'HoroscopeHome'>;

export function HoroscopeScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    profiles,
    activeProfile,
    horoscopePeriod,
    setHoroscopePeriod,
    horoscopeBundle,
    isLoadingHoroscope,
  } = useAppState();
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();

  if (profiles.length === 0 || !activeProfile) {
    return (
      <ScreenBackground>
        <AppBar title="Horoscope" />
        <EmptyState
          icon="user-round"
          title="Create a Kundli first"
          description="Forecasts and transit guidance are computed from a saved birth profile."
          action={
            <ActionButton
              title="Create Kundli"
              icon="plus"
              onPress={() => tabNav.navigate('KundliTab')}
            />
          }
        />
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <AppBar
        title="Horoscope"
        right={
          <IconButton
            icon="bell"
            onPress={() => navigation.navigate('Notifications')}
            accessibilityLabel="Notifications"
          />
        }
      />

      <View style={styles.pickerWrap}>
        <Pressable
          onPress={() => navigation.navigate('HoroPickProfile')}
          android_ripple={{ color: colors.ripple }}
          style={({ pressed }) => [
            styles.pickerBtn,
            {
              backgroundColor: colors.glass,
              borderColor: colors.line,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <AppIcon name="user-round" size={16} color={colors.muted} />
          <Text
            style={[
              TYPOGRAPHY.input,
              styles.pickerText,
              { color: colors.text },
            ]}
            numberOfLines={1}
          >
            {activeProfile.name}
          </Text>
          <AppIcon name="chevron-down" size={15} color={colors.muted} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SegmentedControl<HoroscopePeriod>
          value={horoscopePeriod}
          onChange={setHoroscopePeriod}
          options={[
            { label: 'Daily', value: 'Daily' },
            { label: 'Weekly', value: 'Weekly' },
            { label: 'Monthly', value: 'Monthly' },
            { label: 'Yearly', value: 'Yearly' },
          ]}
        />

        {isLoadingHoroscope || !horoscopeBundle ? (
          <GlassCard padded>
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                Computing live Gochara & Panchanga forecast...
              </Text>
            </View>
          </GlassCard>
        ) : (
          <>
            <GlassCard padded>
              <View style={styles.summaryTop}>
                <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted }]}>
                  {`${horoscopeBundle.dateKey} · ${horoscopeBundle.moonSign} Moon`}
                </Text>
                <TagBadge
                  label={horoscopeBundle.overallTagLabel}
                  tone={horoscopeBundle.overallTagTone}
                />
              </View>
              <Text
                style={[
                  TYPOGRAPHY.rowTitle,
                  styles.summaryHeadline,
                  { color: colors.text },
                ]}
              >
                {horoscopeBundle.overviewHeadline}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.bodySm,
                  styles.mt8,
                  { color: colors.muted },
                ]}
              >
                {horoscopeBundle.overviewSummary}
              </Text>
              <View style={styles.metaRow}>
                <TagBadge label={`Lucky: ${horoscopeBundle.luckyNumbers}`} />
                <TagBadge label={horoscopeBundle.luckyColor} />
                <TagBadge
                  label={`Tarabala: ${horoscopeBundle.gochara.tarabala.taraName}`}
                  tone={horoscopeBundle.gochara.tarabala.favorable ? 'good' : 'default'}
                />
              </View>
            </GlassCard>

            <GlassCard>
              {horoscopeBundle.categories.map((cat, idx) => (
                <ListRow
                  key={cat.id}
                  lead={
                    <AppIcon
                      name={cat.icon as AppIconName}
                      size={17}
                      color={colors.text}
                    />
                  }
                  title={cat.title}
                  sub={cat.headline}
                  end={<TagBadge label={cat.tagLabel} tone={cat.tagTone} />}
                  onPress={() =>
                    navigation.navigate('HoroCategory', {
                      categoryId: cat.id,
                      period: horoscopePeriod,
                    })
                  }
                  last={idx === horoscopeBundle.categories.length - 1}
                />
              ))}
            </GlassCard>

            <SectionLabel title="Today's Live Panchang" />
            <GlassCard>
              <ListRow
                lead={<IconBox name="sun" />}
                title={`${horoscopeBundle.panchangaToday.vara} · ${horoscopeBundle.panchangaToday.tithi.name}`}
                sub={`Nakshatra: ${horoscopeBundle.panchangaToday.nakshatra.name} · Rahu Kaal: ${horoscopeBundle.panchangaToday.rahuKaal}`}
                last
              />
            </GlassCard>

            <SectionLabel title="Upcoming Slow Transits" />
            <GlassCard>
              {horoscopeBundle.gochara.upcomingIngresses.length === 0 ? (
                <ListRow
                  lead={<IconBox name="orbit" />}
                  title="No slow planetary sign changes"
                  sub="Jupiter, Saturn, and Rahu remain steady over the next year."
                  last
                />
              ) : (
                horoscopeBundle.gochara.upcomingIngresses.map((ing, idx, arr) => (
                  <ListRow
                    key={ing.id}
                    lead={<IconBox name="orbit" />}
                    title={ing.title}
                    sub={`${ing.dateLabel} · ${ing.subtitle}`}
                    end={<TagBadge label={`in ${ing.daysUntil}d`} />}
                    last={idx === arr.length - 1}
                  />
                ))
              )}
            </GlassCard>
          </>
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  pickerWrap: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: 10,
  },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.lg,
    overflow: 'hidden',
  },
  pickerText: {
    flex: 1,
  },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
    paddingBottom: 24,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryHeadline: {
    lineHeight: 24,
    marginTop: 4,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  mt8: {
    marginTop: 8,
  },
});
