import React, { useState } from 'react';
import {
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
import { JatakSwitcherSheet } from '../../components/JatakSwitcherSheet';
import { IconBox, ListRow, SectionLabel } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { HoroscopeSkeleton } from '../../components/skeletons/ScreenSkeletons';
import { TagBadge } from '../../components/TagBadge';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  HoroscopeCategoryId,
  HoroscopeHorizon,
  HoroscopeWeekMode,
} from '../../types/horoscope';
import {
  HoroscopeStackParamList,
  RootTabParamList,
} from '../../types/navigation';

type Props = NativeStackScreenProps<HoroscopeStackParamList, 'HoroscopeHome'>;

const CATEGORY_ORDER: Array<{ id: HoroscopeCategoryId; icon: AppIconName }> = [
  { id: 'career', icon: 'briefcase' },
  { id: 'finance', icon: 'wallet' },
  { id: 'relationships', icon: 'heart-handshake' },
  { id: 'health', icon: 'sprout' },
];

export function HoroscopeScreen({ navigation }: Props) {
  const tabNav = useNavigation<BottomTabNavigationProp<RootTabParamList>>();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const {
    profiles,
    activeProfile,
    setActiveProfileId,
    activeBundle,
    horoscopeHorizon,
    setHoroscopeHorizon,
    horoscopePrefs,
    updateHoroscopePrefs,
    activeHoroscopeReport,
    isComputingHoroscope,
    horoscopeError,
    refreshHoroscope,
  } = useAppState();

  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [showFullPanchangaSpans, setShowFullPanchangaSpans] = useState(false);
  const [transitTab, setTransitTab] = useState<'ingresses' | 'stations'>('ingresses');

  if (!activeProfile) {
    return (
      <ScreenBackground>
        <AppBar
          title="Horoscope"
          right={
            <View style={styles.headerActions}>
              <IconButton
                icon="settings"
                onPress={() => navigation.navigate('Preferences')}
                accessibilityLabel="Preferences"
              />
              <IconButton
                icon="bell"
                onPress={() => navigation.navigate('Notifications')}
                accessibilityLabel="Notifications"
              />
            </View>
          }
        />
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.emptyBody}
          showsVerticalScrollIndicator={false}
        >
          <EmptyState
            icon="sun"
            title="Select or Create a Birth Profile"
            description="AstroChat computes personalized Gochara transits, Dasha context, and observer Panchanga from an actual Vedic birth chart."
            action={
              <ActionButton
                title="Open Kundli Profiles"
                icon="orbit"
                onPress={() => tabNav.navigate('KundliTab')}
              />
            }
          />
        </ScrollView>
      </ScreenBackground>
    );
  }

  const report = activeHoroscopeReport;

  return (
    <ScreenBackground>
      <AppBar
        title="Horoscope"
        right={
          <View style={styles.headerActions}>
            <IconButton
              icon="settings"
              onPress={() => navigation.navigate('Preferences')}
              accessibilityLabel="Preferences"
            />
            <IconButton
              icon="bell"
              onPress={() => navigation.navigate('Notifications')}
              accessibilityLabel="Notifications"
            />
          </View>
        }
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Active Jaatak + Transit Observer Switcher */}
        <GlassCard style={styles.topCard}>
          <ListRow
            lead={
              <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
                <Text style={[TYPOGRAPHY.chip, { color: colors.accent }]}>
                  {activeProfile.initials}
                </Text>
              </View>
            }
            title={activeProfile.name}
            sub={`${activeBundle?.planets[1]?.sign ?? activeProfile.moonSign ?? 'Chart ready'} Moon · ${activeBundle?.lagnaSign ?? activeProfile.lagnaSign ?? ''}`}
            end={
              <Pressable
                onPress={() => setProfileSheetOpen(true)}
                style={[styles.pillBtn, { borderColor: colors.line, backgroundColor: colors.glass2 }]}
              >
                <Text style={[TYPOGRAPHY.tag, { color: colors.text }]}>Switch</Text>
              </Pressable>
            }
            last
          />
        </GlassCard>

        {/* Horizon Tabs */}
        <SegmentedControl<HoroscopeHorizon>
          value={horoscopeHorizon}
          onChange={setHoroscopeHorizon}
          options={[
            { label: 'Daily', value: 'day' },
            { label: 'Weekly', value: 'week' },
            { label: 'Monthly', value: 'month' },
            { label: 'Yearly', value: 'year' },
          ]}
          style={styles.horizonTabs}
        />

        {horoscopeHorizon === 'week' ? (
          <SegmentedControl<HoroscopeWeekMode>
            value={horoscopePrefs.weekMode}
            onChange={v => updateHoroscopePrefs({ weekMode: v })}
            options={[
              { label: 'ISO Mon-Sun', value: 'iso_mon' },
              { label: 'Next 7 Days', value: 'rolling_7d' },
            ]}
            style={styles.subTabs}
          />
        ) : null}

        {horoscopeError ? (
          <GlassCard style={styles.bannerCard}>
            <ListRow
              lead={<IconBox name="triangle-alert" />}
              title="Calculation Error"
              sub={horoscopeError}
              end={
                <ActionButton
                  title="Retry"
                  icon="refresh-cw"
                  onPress={() => void refreshHoroscope(horoscopeHorizon, true)}
                />
              }
              last
            />
          </GlassCard>
        ) : null}

        {isComputingHoroscope && !report ? (
          <HoroscopeSkeleton />
        ) : !report && !horoscopeError ? (
          <GlassCard style={styles.bannerCard}>
            <ListRow
              lead={<IconBox name="sun" />}
              title="Horoscope Unavailable"
              sub="Birth-chart transit data could not be prepared yet. Tap Retry to compute your horoscope now."
              end={
                <ActionButton
                  title="Retry"
                  icon="refresh-cw"
                  onPress={() => void refreshHoroscope(horoscopeHorizon, true)}
                />
              }
              last
            />
          </GlassCard>
        ) : null}

        {report ? (
          <>
            {/* Overall Overview Hero Card */}
            <GlassCard style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <View style={styles.flex}>
                  <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                    {report.periodLabel}
                  </Text>
                  <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                    {report.activeDashaLabel}
                  </Text>
                </View>
                <TagBadge label={report.overallStatus} tone={report.overallTone} />
              </View>
              <Text style={[TYPOGRAPHY.readingBody, styles.summaryText, { color: colors.text }]}>
                {report.overallSummary}
              </Text>
              <View style={styles.chipWrap}>
                <TagBadge
                  label={`Confidence: ${report.overallConfidence}`}
                  tone={report.overallConfidence === 'high' ? 'good' : report.overallConfidence === 'moderate' ? 'default' : 'warn'}
                />
                {report.saturnPhase && report.saturnPhase.kind !== 'none' ? (
                  <TagBadge
                    label={report.saturnPhase.kind.replace(/_/g, ' ')}
                    tone="warn"
                  />
                ) : null}
                {report.chandrabala ? (
                  <TagBadge
                    label={
                      report.chandrabala.isChandrashtama
                        ? `Chandrashtama (H8)`
                        : `Moon H${report.chandrabala.houseFromNatalMoon} (${report.chandrabala.transitMoonSign})`
                    }
                    tone={report.chandrabala.favorable ? 'good' : report.chandrabala.isChandrashtama ? 'warn' : 'default'}
                  />
                ) : null}
              </View>
            </GlassCard>

            {/* 4 Life-Domain Categories */}
            <SectionLabel title="Life Areas" />
            {CATEGORY_ORDER.map(({ id, icon }) => {
              const cat = report.categories[id];
              return (
                <GlassCard key={id} style={styles.catCard}>
                  <ListRow
                    lead={<IconBox name={icon} />}
                    title={cat.title}
                    sub={cat.summaryText}
                    end={
                      <View style={styles.catEnd}>
                        <TagBadge label={cat.statusLabel} tone={cat.statusTone} />
                        <AppIcon name="chevron-right" size={14} color={colors.muted} />
                      </View>
                    }
                    onPress={() =>
                      navigation.navigate('HoroscopeCategoryDetail', {
                        category: id,
                        horizon: report.horizon,
                      })
                    }
                    last
                  />
                </GlassCard>
              );
            })}

            {/* Daily Moon Shifts & Live Panchanga */}
            {report.horizon === 'day' && report.dailyPanchanga ? (
              <>
                {report.tarabala ? (
                  <>
                    <SectionLabel title="Tarabala & Moon Shifts" />
                    <GlassCard style={styles.sectionCard}>
                      <ListRow
                        lead={<IconBox name="moon" />}
                        title={`Tarabala: ${report.tarabala.taraName} (${report.tarabala.dayNakshatra})`}
                        sub={`Daytime midpoint Moon anchor · Tithi/Nakshatra shifts listed below`}
                        end={
                          <TagBadge
                            label={
                              report.tarabala.status === 'supportive'
                                ? 'Supportive'
                                : report.tarabala.status === 'mixed'
                                  ? 'Mixed'
                                  : 'Caution'
                            }
                            tone={
                              report.tarabala.status === 'supportive'
                                ? 'good'
                                : report.tarabala.status === 'adverse'
                                  ? 'warn'
                                  : 'default'
                            }
                          />
                        }
                        last={report.dailyPanchanga.moonShifts.length === 0}
                      />
                      {report.dailyPanchanga.moonShifts.map((ms, idx) => (
                        <ListRow
                          key={`ms-${idx}`}
                          lead={<IconBox name="clock" />}
                          title={
                            ms.kind === 'moon_sign'
                              ? `Moon enters ${ms.toLabel}`
                              : `Nakshatra shifts to ${ms.toLabel}`
                          }
                          sub={`Exact crossing: ${ms.localDateTime ?? ''}`}
                          last={idx === report.dailyPanchanga!.moonShifts.length - 1}
                        />
                      ))}
                    </GlassCard>
                  </>
                ) : null}

                <SectionLabel title="Today's Live Panchanga & Muhurta" />
                <GlassCard style={styles.sectionCard}>
                  <ListRow
                    lead={<IconBox name="sunrise" />}
                    title={`Sunrise / Sunset (${report.sunriseFlags === 768 ? 'Center' : 'Limb'})`}
                    sub={`${report.dailyPanchanga.panchanga.sunrise} · ${report.dailyPanchanga.panchanga.sunset}`}
                  />
                  <ListRow
                    lead={<IconBox name="sun" />}
                    title={`${report.dailyPanchanga.panchanga.vara} · ${report.dailyPanchanga.panchanga.tithi}`}
                    sub={`Nakshatra: ${report.dailyPanchanga.panchanga.nakshatra}`}
                  />
                  <ListRow
                    lead={<IconBox name="compass" />}
                    title={`Yoga & Karana`}
                    sub={`${report.dailyPanchanga.panchanga.yoga} · ${report.dailyPanchanga.panchanga.karana}`}
                  />
                  <ListRow
                    lead={<IconBox name="clock" />}
                    title="Rahu Kaal · Abhijit Muhurta"
                    sub={`Rahu: ${report.dailyPanchanga.panchanga.rahuKaal} · Abhijit: ${report.dailyPanchanga.panchanga.abhijitMuhurta}`}
                    last={report.dailyPanchanga.cautionSpans.length === 0}
                  />

                  {report.dailyPanchanga.headlineCautions.map((c, idx) => (
                    <ListRow
                      key={`hc-${idx}`}
                      lead={<IconBox name="triangle-alert" />}
                      title={`Daytime Advisory: ${c.label}`}
                      sub={`${c.startLocal} to ${c.endLocal} (${c.daytimeOverlapMinutes}m daytime overlap)`}
                      end={<TagBadge label="Muhurta" tone="warn" />}
                      last={!showFullPanchangaSpans && idx === report.dailyPanchanga!.headlineCautions.length - 1}
                    />
                  ))}

                  {report.dailyPanchanga.cautionSpans.length > 0 ? (
                    <ListRow
                      title={
                        showFullPanchangaSpans
                          ? 'Hide Full Astronomical Spans'
                          : `View Full Astronomical Spans (${report.dailyPanchanga.cautionSpans.length})`
                      }
                      sub={`Daytime filter: >= ${report.dailyPanchanga.minOverlapMinutesApplied} min`}
                      end={
                        <AppIcon
                          name={showFullPanchangaSpans ? 'chevron-down' : 'chevron-right'}
                          size={14}
                          color={colors.muted}
                        />
                      }
                      onPress={() => setShowFullPanchangaSpans(prev => !prev)}
                      last={!showFullPanchangaSpans}
                    />
                  ) : null}

                  {showFullPanchangaSpans
                    ? report.dailyPanchanga.cautionSpans.map((sp, idx) => (
                        <ListRow
                          key={`full-${idx}`}
                          lead={<IconBox name="info" />}
                          title={sp.label}
                          sub={`${sp.startLocal} to ${sp.endLocal}${sp.crossesMidnight ? ' (spans midnight)' : ''} · Daytime overlap ${sp.daytimeOverlapMinutes}m`}
                          end={
                            <TagBadge
                              label={sp.isHeadlineCaution ? 'Daytime' : 'Off-peak'}
                              tone={sp.isHeadlineCaution ? 'warn' : 'default'}
                            />
                          }
                          last={idx === report.dailyPanchanga!.cautionSpans.length - 1}
                        />
                      ))
                    : null}
                </GlassCard>
              </>
            ) : null}

            {/* Weekly / Monthly Highlights */}
            {report.dayHighlights ? (
              <>
                <SectionLabel title="Timing Highlights & Chandrashtama" />
                <GlassCard style={styles.sectionCard}>
                  {report.dayHighlights.bestDays.map((bd, idx) => (
                    <ListRow
                      key={`bd-${bd.dateStr}`}
                      lead={<IconBox name="check" />}
                      title={`Constructive Day: ${bd.label}`}
                      sub="Clear of Chandrashtama · supportive Moon transit"
                      end={<TagBadge label="Favorable" tone="good" />}
                      last={
                        report.dayHighlights!.carefulDays.length === 0 &&
                        report.dayHighlights!.chandrashtamaWindows.length === 0 &&
                        idx === report.dayHighlights!.bestDays.length - 1
                      }
                    />
                  ))}
                  {report.dayHighlights.carefulDays.map((cd, idx) => (
                    <ListRow
                      key={`cd-${cd.dateStr}`}
                      lead={<IconBox name="clock" />}
                      title={`Measured Day: ${cd.label}`}
                      sub={cd.note}
                      end={<TagBadge label="Pace" tone="warn" />}
                      last={
                        report.dayHighlights!.chandrashtamaWindows.length === 0 &&
                        idx === report.dayHighlights!.carefulDays.length - 1
                      }
                    />
                  ))}
                  {report.dayHighlights.chandrashtamaWindows.map((cw, idx) => (
                    <ListRow
                      key={`cw-${idx}`}
                      lead={<IconBox name="moon" />}
                      title="Chandrashtama Interval (H8 Moon)"
                      sub={`${cw.startLocal ?? ''} to ${cw.endLocal ?? ''}`}
                      end={<TagBadge label="H8 Moon" tone="warn" />}
                      last={idx === report.dayHighlights!.chandrashtamaWindows.length - 1}
                    />
                  ))}
                </GlassCard>
              </>
            ) : null}

            {report.retrogradeSpells && report.retrogradeSpells.length > 0 ? (
              <>
                <SectionLabel title="Mercury & Venus Retrograde Spells" />
                <GlassCard style={styles.sectionCard}>
                  {report.retrogradeSpells.map((sp, idx) => (
                    <ListRow
                      key={`rx-${idx}`}
                      lead={<IconBox name="refresh-cw" />}
                      title={`${sp.planet} Retrograde`}
                      sub={`${sp.startLocal} to ${sp.endLocal}`}
                      last={idx === report.retrogradeSpells!.length - 1}
                    />
                  ))}
                </GlassCard>
              </>
            ) : null}

            {/* Yearly: 12-Month Breakdown + Double Transit + Separated Solar Return (Tajaka) */}
            {report.horizon === 'year' && report.monthBreakdown ? (
              <>
                <SectionLabel title="12-Month Overview Strip" />
                <GlassCard style={styles.sectionCard}>
                  <View style={styles.monthGrid}>
                    {report.monthBreakdown.map(m => (
                      <View
                        key={m.monthIndex}
                        style={[styles.monthCell, { borderColor: colors.line, backgroundColor: colors.glass2 }]}
                      >
                        <Text style={[TYPOGRAPHY.tag, { color: colors.text }]}>{m.label}</Text>
                        <TagBadge
                          label={m.status === 'Insufficient Data' ? 'Low' : m.status}
                          tone={
                            m.status === 'Supportive'
                              ? 'good'
                              : m.status === 'Mindful'
                                ? 'warn'
                                : 'default'
                          }
                        />
                      </View>
                    ))}
                  </View>
                </GlassCard>

                {report.doubleTransitHighlights && report.doubleTransitHighlights.length > 0 ? (
                  <>
                    <SectionLabel title="Double Transit Context" />
                    <GlassCard style={styles.sectionCard}>
                      {report.doubleTransitHighlights.map((dt, idx) => (
                        <ListRow
                          key={`dt-${idx}`}
                          lead={<IconBox name="orbit" />}
                          title="Jupiter-Saturn Activation"
                          sub={dt}
                          last={idx === report.doubleTransitHighlights!.length - 1}
                        />
                      ))}
                    </GlassCard>
                  </>
                ) : null}

                {report.solarReturnCards && report.solarReturnCards.length > 0 ? (
                  <>
                    <SectionLabel title="Solar Return (Tajaka / Varshaphal)" />
                    <GlassCard style={styles.sectionCard}>
                      {report.solarReturnCards.map((sr, idx) => (
                        <ListRow
                          key={`sr-${sr.solarReturnYear}`}
                          lead={<IconBox name="sun" />}
                          title={`Solar Return ${sr.solarReturnYear}-${sr.solarReturnYear + 1}`}
                          sub={`${sr.startLocal} to ${sr.endLocal}\nVarsha Lagna: ${sr.varshaLagnaSign}${sr.lagnaReliable ? ` · Muntha: ${sr.munthaSign} (H${sr.munthaHouse})` : ''}${sr.warning ? `\n${sr.warning}` : ''}`}
                          last={idx === report.solarReturnCards!.length - 1}
                        />
                      ))}
                    </GlassCard>
                  </>
                ) : null}
              </>
            ) : null}

            {/* Bisected Upcoming Slow Transits & Stations */}
            {report.upcomingIngresses.length > 0 || report.upcomingStations.length > 0 ? (
              <>
                <SectionLabel title="Upcoming Transits & Stations" />
                <SegmentedControl<'ingresses' | 'stations'>
                  value={transitTab}
                  onChange={setTransitTab}
                  options={[
                    { label: `Ingresses (${report.upcomingIngresses.length})`, value: 'ingresses' },
                    { label: `Stations (${report.upcomingStations.length})`, value: 'stations' },
                  ]}
                  style={styles.subTabs}
                />
                <GlassCard style={styles.sectionCard}>
                  {(transitTab === 'ingresses'
                    ? report.upcomingIngresses
                    : report.upcomingStations
                  ).slice(0, 8).map((ev, idx, arr) => (
                    <ListRow
                      key={ev.id}
                      lead={<IconBox name={transitTab === 'ingresses' ? 'orbit' : 'refresh-cw'} />}
                      title={ev.title}
                      sub={ev.subtitle}
                      end={<TagBadge label={`in ${ev.daysUntil}d`} />}
                      last={idx === arr.length - 1}
                    />
                  ))}
                  {(transitTab === 'ingresses'
                    ? report.upcomingIngresses
                    : report.upcomingStations
                  ).length === 0 ? (
                    <ListRow
                      title="No events in this horizon window"
                      sub="Switch to Yearly or Monthly for wider transit coverage."
                      last
                    />
                  ) : null}
                </GlassCard>
              </>
            ) : null}

            <GlassCard style={styles.footerCard}>
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                {report.disclaimer}
              </Text>
            </GlassCard>
          </>
        ) : null}
      </ScrollView>

      <JatakSwitcherSheet
        visible={profileSheetOpen}
        profiles={profiles}
        activeProfileId={activeProfile.id}
        title="Select Profile"
        subtitle="Switch birth profile for daily & transit horoscopes."
        onSelect={id => setActiveProfileId(id)}
        onClose={() => setProfileSheetOpen(false)}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emptyBody: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: 24,
  },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  topCard: {
    marginBottom: SPACING.sm,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cityBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  horizonTabs: {
    marginBottom: SPACING.sm,
  },
  subTabs: {
    marginBottom: SPACING.sm,
  },
  bannerCard: {
    marginBottom: SPACING.sm,
  },
  skeletonWrap: {
    gap: SPACING.sm,
    marginVertical: SPACING.sm,
  },
  heroCard: {
    marginBottom: SPACING.xs,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  summaryText: {
    marginBottom: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  catCard: {
    marginBottom: SPACING.xs,
  },
  catEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionCard: {
    marginBottom: SPACING.xs,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 4,
  },
  monthCell: {
    width: '31%',
    padding: 8,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
  },
  footerCard: {
    marginTop: SPACING.md,
  },
  sheetTitle: {
    marginBottom: 10,
  },
  sheetScroll: {
    maxHeight: 320,
  },
});
