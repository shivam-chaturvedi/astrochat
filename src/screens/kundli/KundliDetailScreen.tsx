import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { ChipBar } from '../../components/ChipBar';
import { DataTable } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { ListRow, SectionLabel } from '../../components/ListRow';
import { ProgressMeter } from '../../components/ProgressMeter';
import { ScreenBackground } from '../../components/ScreenBackground';
import { SegmentedControl } from '../../components/SegmentedControl';
import { SkeletonBox } from '../../components/SkeletonBox';
import { TagBadge } from '../../components/TagBadge';
import { KundliChart } from '../../components/KundliChart';
import {
  ALL_D1_TO_D60_ITEMS,
  HOUSE_MEANINGS,
  SIGN_LORDS,
  SIGNS,
} from '../../data/astroConstants';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  AnalysisSubTab,
  AyanamsaSystem,
  DashaNode,
  KundliDetailTab,
  VargaMethod,
} from '../../types/astro';
import { KundliStackParamList } from '../../types/navigation';
import { formatOffsetLabel } from '../../utils/timeNormalization';

type Props = NativeStackScreenProps<KundliStackParamList, 'KundliDetail'>;

const MAIN_TABS: Array<{ label: string; key: KundliDetailTab }> = [
  { label: 'Chart', key: 'chart' },
  { label: 'Planets', key: 'planets' },
  { label: 'Dasha', key: 'dasha' },
  { label: 'Analysis', key: 'analysis' },
  { label: 'Panchang', key: 'panchang' },
  { label: 'Birth Details', key: 'birthDetails' },
];

const ANALYSIS_CHIPS: Array<{ label: string; value: AnalysisSubTab }> = [
  { label: 'Yogas & Dosha', value: 'analysis' },
  { label: 'Strength', value: 'shadbala' },
  { label: 'Ashtakavarga', value: 'akv' },
  { label: 'Aspects', value: 'aspects' },
  { label: 'KP', value: 'kp' },
];

const AKV_KEYS = ['Sarva', 'Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
const DIV_CHIP_WIDTH = 56;
const DIV_CHIP_GAP = 6;

export function KundliDetailScreen({ navigation, route }: Props) {
  const {
    profileId,
    initialTab = 'chart',
    initialSub = 'analysis',
    showUpcoming: initUpcoming = false,
  } = route.params ?? {};

  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const {
    profiles,
    activeProfile,
    setActiveProfileId,
    activeBundle,
    isComputingKundli,
    kundliError,
    refreshActiveKundli,
    ensureAnalysisTab,
    getVargaChart,
    refreshVarshaphalYear,
    activeGochara,
    horoscopeBundle,
    calcSettings,
    updateCalcSettings,
    clearSelectedPlace,
    showToast,
  } = useAppState();

  const [tab, setTab] = useState<KundliDetailTab>(initialTab);
  const [subTab, setSubTab] = useState<AnalysisSubTab>(initialSub);
  const [selectedVarga, setSelectedVarga] = useState<number>(1);
  const [vargaMethod, setVargaMethod] = useState<VargaMethod>('classical');
  const [referenceSignIndex, setReferenceSignIndex] = useState<number | null>(null);
  const [inspectedHouse, setInspectedHouse] = useState<{
    signIndex: number;
    houseNum: number;
  } | null>(null);
  const [dashaView, setDashaView] = useState<'vimshottari' | 'yogini' | 'ashtottari' | 'upcoming'>(
    initUpcoming ? 'upcoming' : 'vimshottari',
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [akvKey, setAkvKey] = useState('Sarva');
  const [panchangMode, setPanchangMode] = useState<'birth' | 'today'>('birth');
  const divListRef = useRef<FlatList<(typeof ALL_D1_TO_D60_ITEMS)[number]>>(null);

  useEffect(() => {
    if (profileId && activeProfile?.id !== profileId) {
      setActiveProfileId(profileId);
    }
  }, [profileId, activeProfile?.id, setActiveProfileId]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'chart') {
        setTab('chart');
        return true;
      }
      if (referenceSignIndex !== null) {
        setReferenceSignIndex(null);
        setInspectedHouse(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [tab, referenceSignIndex]);

  useEffect(() => {
    if (tab === 'analysis' && activeBundle) {
      ensureAnalysisTab(subTab);
    }
  }, [tab, subTab, activeBundle, ensureAnalysisTab]);

  // Reset rotation when switching varga or profile
  useEffect(() => {
    setReferenceSignIndex(null);
    setInspectedHouse(null);
  }, [selectedVarga, activeProfile?.id]);

  const profile =
    profiles.find(p => p.id === (profileId ?? activeProfile?.id)) ??
    activeProfile;

  const displayedVargaChart = useMemo(() => {
    if (!activeBundle) return null;
    return getVargaChart(selectedVarga, vargaMethod);
  }, [activeBundle, selectedVarga, vargaMethod, getVargaChart]);

  const handleSelectVarga = useCallback((vNum: number, index: number) => {
    setSelectedVarga(vNum);
    divListRef.current?.scrollToIndex({
      index,
      animated: true,
      viewPosition: 0.5,
    });
  }, []);

  const handleChartCellPress = useCallback(
    (signIndex: number, houseNumber: number) => {
      if (!displayedVargaChart) return;
      // AstroSage-style rotation: tapping any house 2..12 rotates it to top (House 1) & shows House Inspector.
      // Tapping current House 1 resets back to Natal Lagna if rotated, otherwise opens H1 Inspector.
      if (
        houseNumber === 1 &&
        referenceSignIndex !== null &&
        referenceSignIndex !== displayedVargaChart.ascSignIndex
      ) {
        setReferenceSignIndex(null);
        setInspectedHouse({
          signIndex: displayedVargaChart.ascSignIndex,
          houseNum: 1,
        });
      } else {
        setReferenceSignIndex(signIndex);
        setInspectedHouse({ signIndex, houseNum: houseNumber });
      }
    },
    [displayedVargaChart, referenceSignIndex],
  );

  const toggleDashaNode = useCallback((id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const renderDashaBranch = useCallback(
    (node: DashaNode, depth: number) => {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isOpen =
        expandedIds[node.id] ?? (Boolean(node.active) && depth < 2);

      return (
        <View key={node.id}>
          <Pressable
            onPress={hasChildren ? () => toggleDashaNode(node.id) : undefined}
            style={[
              styles.dashaRow,
              {
                paddingLeft: 12 + depth * 14,
                borderBottomColor: colors.line,
                backgroundColor: node.active ? colors.accentSoft : 'transparent',
              },
            ]}
          >
            <View style={styles.dashaLeft}>
              {hasChildren ? (
                <AppIcon
                  name={isOpen ? 'chevron-down' : 'chevron-right'}
                  size={13}
                  color={colors.muted}
                />
              ) : (
                <View style={styles.dashaDotSpacer} />
              )}
              <View>
                <Text
                  style={[
                    TYPOGRAPHY.bodySm,
                    { color: colors.text, fontWeight: node.active ? '700' : '600' },
                  ]}
                >
                  {`${node.planet} (${node.level})`}
                </Text>
                <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                  {node.range}
                </Text>
              </View>
            </View>
            {node.active ? <TagBadge label="Running" tone="good" /> : null}
          </Pressable>
          {isOpen && node.children
            ? node.children.map(child => renderDashaBranch(child, depth + 1))
            : null}
        </View>
      );
    },
    [colors, expandedIds, toggleDashaNode],
  );

  if (!profile) {
    return (
      <ScreenBackground>
        <AppBar title="Kundli" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="user-round"
          title="No profile selected"
          description="Create or choose a Kundli profile to inspect live astronomical calculations."
          action={
            <ActionButton
              title="Back to profiles"
              icon="chevron-left"
              onPress={() => navigation.goBack()}
            />
          }
        />
      </ScreenBackground>
    );
  }

  const isRotated =
    Boolean(displayedVargaChart) &&
    referenceSignIndex !== null &&
    referenceSignIndex !== displayedVargaChart?.ascSignIndex;

  const currentVargaMeta = ALL_D1_TO_D60_ITEMS[selectedVarga - 1];

  const renderChartTab = () => {
    if (!activeBundle || !displayedVargaChart) {
      return (
        <GlassCard padded>
          <SkeletonBox height={280} />
        </GlassCard>
      );
    }

    const activeRefSign =
      referenceSignIndex ?? displayedVargaChart.ascSignIndex;
    const inspectedSignIdx =
      inspectedHouse?.signIndex ?? activeRefSign;
    const inspectedLord = SIGN_LORDS[inspectedSignIdx];
    const relHouseFromNatal =
      ((inspectedSignIdx - displayedVargaChart.ascSignIndex + 12) % 12) + 1;
    const houseTopic = HOUSE_MEANINGS[relHouseFromNatal];
    const housePlanets = displayedVargaChart.planets.filter(
      p => p.signIndex === inspectedSignIdx,
    );

    const sunPlanet = activeBundle.planets[0];
    const moonPlanet = activeBundle.planets[1];

    return (
      <View>
        {/* Horizontal D1–D60 selector */}
        <FlatList
          ref={divListRef}
          horizontal
          data={ALL_D1_TO_D60_ITEMS}
          keyExtractor={item => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.divList}
          getItemLayout={(_, idx) => ({
            length: DIV_CHIP_WIDTH + DIV_CHIP_GAP,
            offset: (DIV_CHIP_WIDTH + DIV_CHIP_GAP) * idx,
            index: idx,
          })}
          renderItem={({ item, index }) => {
            const selected = item.varga === selectedVarga;
            return (
              <Pressable
                onPress={() => handleSelectVarga(item.varga, index)}
                style={[
                  styles.divChip,
                  {
                    backgroundColor: selected ? colors.accent : colors.glass,
                    borderColor: selected ? colors.accent : colors.line,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.divChipLabel,
                    { color: selected ? colors.on : colors.text },
                  ]}
                >
                  {item.id}
                </Text>
              </Pressable>
            );
          }}
        />

        <GlassCard padded>
          <View style={styles.chartHeader}>
            <View style={styles.flex}>
              <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                {displayedVargaChart.title}
              </Text>
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                {displayedVargaChart.purpose}
              </Text>
            </View>
            <TagBadge
              label={
                currentVargaMeta?.classical ? 'BPHS' : 'Parivritti'
              }
              tone={currentVargaMeta?.classical ? 'good' : 'default'}
            />
          </View>

          {currentVargaMeta?.classical ? (
            <View style={styles.methodToggleRow}>
              <SegmentedControl<VargaMethod>
                value={vargaMethod}
                onChange={setVargaMethod}
                options={[
                  { label: 'Parashara', value: 'classical' },
                  { label: 'Parivritti Cyclic', value: 'parivritti' },
                ]}
              />
            </View>
          ) : null}

          {isRotated ? (
            <View
              style={[
                styles.rotationBanner,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accent,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.text, flex: 1 }]}>
                {`Rotated: Viewing from House ${relHouseFromNatal} (${SIGNS[activeRefSign]}) as Lagna`}
              </Text>
              <Pressable
                onPress={() => {
                  setReferenceSignIndex(null);
                  setInspectedHouse(null);
                }}
                hitSlop={8}
              >
                <Text
                  style={[
                    TYPOGRAPHY.bodySm,
                    { color: colors.accent, fontWeight: '700' },
                  ]}
                >
                  Reset
                </Text>
              </Pressable>
            </View>
          ) : (
            <Text
              style={[
                TYPOGRAPHY.sub,
                { color: colors.muted, textAlign: 'center', marginBottom: 8 },
              ]}
            >
              Tap any house to rotate chart ascendant & inspect placements
            </Text>
          )}

          <KundliChart
            chart={displayedVargaChart}
            referenceSignIndex={referenceSignIndex}
            selectedIndex={inspectedSignIdx}
            showDegrees={selectedVarga === 1}
            onSelectCell={handleChartCellPress}
          />
        </GlassCard>

        {/* Interactive House Inspector Card */}
        <GlassCard padded>
          <View style={styles.inspectorTop}>
            <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
              {`Natal House ${relHouseFromNatal} · ${SIGNS[inspectedSignIdx]}`}
            </Text>
            <TagBadge label={`Lord: ${inspectedLord}`} />
          </View>
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginTop: 4 }]}>
            {`${houseTopic.topic}: ${houseTopic.summary}`}
          </Text>
          <View style={styles.planetPills}>
            {housePlanets.length === 0 ? (
              <TagBadge label="No planets residing" />
            ) : (
              housePlanets.map(pl => (
                <TagBadge
                  key={pl.abbr}
                  label={`${pl.name} ${pl.degree}°${String(pl.minute).padStart(2, '0')}'${pl.isRetrograde ? ' (R)' : ''}`}
                  tone={pl.isRetrograde ? 'warn' : 'default'}
                />
              ))
            )}
          </View>
        </GlassCard>

        {/* Birth time uncertainty / sensitivity warnings */}
        {activeBundle.timeMeta.warnings.length > 0 ? (
          <GlassCard padded style={{ borderColor: colors.warn }}>
            <Text style={[TYPOGRAPHY.rowTitle, { color: colors.warn, marginBottom: 4 }]}>
              Timing & Ephemeris Sensitivity
            </Text>
            {activeBundle.timeMeta.warnings.map((w, i) => (
              <Text key={i} style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginTop: 2 }]}>
                {`• ${w}`}
              </Text>
            ))}
            <Text style={[TYPOGRAPHY.sub, { color: colors.muted, marginTop: 6 }]}>
              {`Cusps change if off by: D1 ${activeBundle.timeMeta.marginsMinutes.d1Lagna}m · D9 ${activeBundle.timeMeta.marginsMinutes.d9Lagna}m · D60 ${activeBundle.timeMeta.marginsMinutes.d60Lagna}m`}
            </Text>
          </GlassCard>
        ) : null}

        <SectionLabel title="Chart Highlights" />
        <GlassCard>
          <ListRow
            title="Lagna (Ascendant)"
            sub={`${activeBundle.lagnaSign} · ${activeBundle.lagnaDms} · ${activeBundle.lagnaNakshatra}`}
            end={<TagBadge label={calcSettings.ayanamsa.toUpperCase()} />}
          />
          <ListRow
            title="Moon (Janma Rashi)"
            sub={`${moonPlanet.sign} ${moonPlanet.dms} · ${moonPlanet.nakshatra} (Pada ${moonPlanet.pada})`}
          />
          <ListRow
            title="Sun Sign"
            sub={`${sunPlanet.sign} ${sunPlanet.dms} · ${sunPlanet.nakshatra}`}
          />
          <ListRow
            title="Active Vimshottari"
            sub={`${activeBundle.activeMahadashaPlanet} – ${activeBundle.activeAntardashaPlanet} – ${activeBundle.activePratyantarPlanet}`}
            last
          />
        </GlassCard>

        <SectionLabel title="Ayanamsa & Calculation" />
        <SegmentedControl<AyanamsaSystem>
          value={calcSettings.ayanamsa}
          onChange={v => updateCalcSettings({ ayanamsa: v })}
          options={[
            { label: 'Lahiri', value: 'lahiri' },
            { label: 'Raman', value: 'raman' },
            { label: 'KP', value: 'kp' },
          ]}
        />
      </View>
    );
  };

  const renderPlanetsTab = () => {
    if (!activeBundle) return <SkeletonBox height={260} />;
    return (
      <View>
        <SectionLabel title="Sidereal Planetary Longitudes" />
        <GlassCard>
          <DataTable
            columns={[
              { label: 'Body', flex: 0.9 },
              { label: 'Sign', flex: 0.8 },
              { label: 'Deg', flex: 0.9, align: 'right' },
              { label: 'H', flex: 0.4, align: 'right' },
              { label: 'Nakshatra', flex: 1.4 },
            ]}
            rows={activeBundle.planets.map(p => [
              `${p.abbr}${p.status ? ` (${p.status})` : ''}`,
              p.sign.slice(0, 3),
              `${p.degree}°${String(p.minute).padStart(2, '0')}'`,
              String(p.house),
              `${p.nakshatra.slice(0, 7)} P${p.pada}`,
            ])}
          />
        </GlassCard>

        <SectionLabel title="Dignities & House Lordships" />
        <GlassCard>
          {activeBundle.planets.map((p, idx) => (
            <ListRow
              key={p.id}
              title={`${p.name} · House ${p.house} (${p.sign})`}
              sub={`${p.dms} · Owns H${p.lordOfHouses.join(', H') || '—'} · ${p.functionalNature}`}
              end={
                <TagBadge
                  label={p.dignity}
                  tone={
                    p.dignity === 'Exalted' ||
                    p.dignity === 'Own Sign' ||
                    p.dignity === 'Moolatrikona'
                      ? 'good'
                      : p.dignity === 'Debilitated'
                        ? 'bad'
                        : 'default'
                  }
                />
              }
              last={idx === activeBundle.planets.length - 1}
            />
          ))}
        </GlassCard>
      </View>
    );
  };

  const renderDashaTab = () => {
    if (!activeBundle) return <SkeletonBox height={260} />;
    const combinedUpcoming = [
      ...activeBundle.upcomingDashaTransitions,
      ...(activeGochara?.upcomingIngresses ?? []),
    ].sort((a, b) => a.jd - b.jd);

    return (
      <View>
        <SegmentedControl<'vimshottari' | 'yogini' | 'ashtottari' | 'upcoming'>
          value={dashaView}
          onChange={setDashaView}
          options={[
            { label: 'Vimshottari', value: 'vimshottari' },
            { label: 'Yogini', value: 'yogini' },
            { label: 'Ashtottari', value: 'ashtottari' },
            { label: 'Upcoming', value: 'upcoming' },
          ]}
        />

        {dashaView === 'vimshottari' ? (
          <View style={styles.mtMd}>
            <GlassCard padded>
              <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
                Active 3-level chain
              </Text>
              <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text, marginTop: 2 }]}>
                {`${activeBundle.activeMahadashaPlanet} → ${activeBundle.activeAntardashaPlanet} → ${activeBundle.activePratyantarPlanet}`}
              </Text>
            </GlassCard>
            <GlassCard>
              {activeBundle.vimshottariTree.map(md => renderDashaBranch(md, 0))}
            </GlassCard>
          </View>
        ) : dashaView === 'yogini' ? (
          <GlassCard style={styles.mtMd}>
            {activeBundle.yoginiSummary.map((y, idx) => (
              <ListRow
                key={y.id}
                title={`${y.yogini} (${y.lord})`}
                sub={y.range}
                end={y.active ? <TagBadge label="Active" tone="good" /> : undefined}
                last={idx === activeBundle.yoginiSummary.length - 1}
              />
            ))}
          </GlassCard>
        ) : dashaView === 'ashtottari' ? (
          <GlassCard style={styles.mtMd}>
            {activeBundle.ashtottariSummary.map((a, idx) => (
              <ListRow
                key={a.id}
                title={`${a.lord} Dasha`}
                sub={a.range}
                end={a.active ? <TagBadge label="Active" tone="good" /> : undefined}
                last={idx === activeBundle.ashtottariSummary.length - 1}
              />
            ))}
          </GlassCard>
        ) : (
          <GlassCard style={styles.mtMd}>
            {combinedUpcoming.map((item, idx) => (
              <ListRow
                key={item.id}
                title={item.title}
                sub={`${item.dateLabel} · ${item.subtitle}`}
                end={<TagBadge label={`in ${item.daysUntil}d`} />}
                last={idx === combinedUpcoming.length - 1}
              />
            ))}
          </GlassCard>
        )}
      </View>
    );
  };

  const renderAnalysisTab = () => {
    if (!activeBundle) return <SkeletonBox height={260} />;
    return (
      <View>
        <ChipBar<AnalysisSubTab>
          items={ANALYSIS_CHIPS}
          selectedValue={subTab}
          onSelect={v => {
            setSubTab(v);
            ensureAnalysisTab(v);
          }}
        />

        {subTab === 'analysis' ? (
          <View>
            <SectionLabel title="Yogas & Doshas" />
            <GlassCard>
              {(activeBundle.yogasAndDoshas ?? []).map((y, idx, arr) => (
                <ListRow
                  key={y.id}
                  title={y.name}
                  sub={`${y.summary}\n${y.conditionsChecked.join(' · ')}`}
                  end={<TagBadge label={y.statusLabel} tone={y.statusTone} />}
                  last={idx === arr.length - 1}
                />
              ))}
            </GlassCard>

            {activeGochara ? (
              <>
                <SectionLabel title="Current Sade Sati & Transit Status" />
                <GlassCard>
                  <ListRow
                    title={`Saturn (${activeGochara.sadeSati.saturnSign})`}
                    sub={activeGochara.sadeSati.summary}
                    end={
                      <TagBadge
                        label={activeGochara.sadeSati.phase}
                        tone={activeGochara.sadeSati.active ? 'warn' : 'good'}
                      />
                    }
                  />
                  <ListRow
                    title="Tarabala / Chandrabala Today"
                    sub={`${activeGochara.tarabala.taraName} (${activeGochara.tarabala.dayNakshatra}) · Moon in H${activeGochara.chandrabala.houseFromNatalMoon}`}
                    last
                  />
                </GlassCard>
              </>
            ) : null}

            <SectionLabel title="Annual Varshaphal (Tajaka Solar Return)" />
            <GlassCard padded>
              {activeBundle.varshaphal ? (
                <View>
                  <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                    {`Year ${activeBundle.varshaphal.solarReturnYear} · ${activeBundle.varshaphal.varshaLagnaSign} Varsha Lagna`}
                  </Text>
                  <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginTop: 4 }]}>
                    {`Return: ${activeBundle.varshaphal.solarReturnIso}`}
                  </Text>
                  <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginTop: 2 }]}>
                    {`Muntha in ${activeBundle.varshaphal.munthaSign} (House ${activeBundle.varshaphal.munthaHouse}) · ${activeBundle.varshaphal.panchadhikariSummary}`}
                  </Text>
                </View>
              ) : (
                <ActionButton
                  title={`Compute ${new Date().getFullYear()} Varshaphal`}
                  icon="orbit"
                  variant="ghost"
                  onPress={() => refreshVarshaphalYear(new Date().getFullYear())}
                />
              )}
            </GlassCard>
          </View>
        ) : null}

        {subTab === 'shadbala' ? (
          <View>
            <SectionLabel title="6-Fold Planetary Strength (Rupas)" />
            <GlassCard padded>
              {(activeBundle.shadbala ?? []).map(s => (
                <View key={s.planet} style={styles.shadbalaRow}>
                  <View style={styles.shadbalaHead}>
                    <Text style={[TYPOGRAPHY.rowTitle, { color: colors.text }]}>
                      {`${s.planet} (${s.rupas} / ${s.requiredRupas} Rupas)`}
                    </Text>
                    <TagBadge
                      label={`${s.percentOfRequired}% (${s.status})`}
                      tone={
                        s.status === 'Strong'
                          ? 'good'
                          : s.status === 'Moderate'
                            ? 'default'
                            : 'warn'
                      }
                    />
                  </View>
                  <ProgressMeter percent={Math.min(100, Math.round(s.percentOfRequired * 0.75))} />
                  <Text style={[TYPOGRAPHY.sub, { color: colors.muted, marginTop: 4 }]}>
                    {`Sthana ${s.sthana} · Dig ${s.dig} · Kala ${s.kala} · Cheshta ${s.cheshta} · Naisargika ${s.naisargika} · Drig ${s.drig}`}
                  </Text>
                </View>
              ))}
            </GlassCard>

            <SectionLabel title="Bhava Bala (House Strength)" />
            <GlassCard>
              <DataTable
                columns={[
                  { label: 'H', flex: 0.5 },
                  { label: 'Sign', flex: 1.2 },
                  { label: 'Lord', flex: 1 },
                  { label: 'Rupas', flex: 0.8, align: 'right' },
                  { label: 'Rank', flex: 0.6, align: 'right' },
                ]}
                rows={(activeBundle.bhavaBala ?? []).map(b => [
                  `H${b.house}`,
                  b.sign,
                  b.lord,
                  b.totalRupas.toFixed(2),
                  `#${b.rank}`,
                ])}
              />
            </GlassCard>
          </View>
        ) : null}

        {subTab === 'akv' && activeBundle.ashtakavarga ? (
          <View>
            <ChipBar<string>
              items={AKV_KEYS.map(k => ({ label: k, value: k }))}
              selectedValue={akvKey}
              onSelect={setAkvKey}
            />
            <SectionLabel
              title={
                akvKey === 'Sarva'
                  ? `Sarvashtakavarga (${activeBundle.ashtakavarga.sav.reduce((a, b) => a + b, 0)} total Bindus)`
                  : `${akvKey} Bhinnashtakavarga`
              }
            />
            <GlassCard>
              <DataTable
                columns={[
                  { label: 'Sign', flex: 1.2 },
                  { label: 'House', flex: 0.7 },
                  { label: 'Bindus', flex: 0.7, align: 'right' },
                  { label: 'Rating', flex: 1, align: 'right' },
                ]}
                rows={SIGNS.map((sName, sIdx) => {
                  const arr =
                    akvKey === 'Sarva'
                      ? activeBundle.ashtakavarga!.sav
                      : activeBundle.ashtakavarga!.bav[akvKey] ?? [];
                  const val = arr[sIdx] ?? 0;
                  const house =
                    ((sIdx - activeBundle.lagnaSignIndex + 12) % 12) + 1;
                  const rating =
                    akvKey === 'Sarva'
                      ? val >= 30
                        ? 'Strong'
                        : val >= 25
                          ? 'Balanced'
                          : 'Mild'
                      : val >= 5
                        ? 'Strong'
                        : val >= 3
                          ? 'Average'
                          : 'Low';
                  return [sName, `H${house}`, String(val), rating];
                })}
              />
            </GlassCard>
          </View>
        ) : null}

        {subTab === 'aspects' && activeBundle.aspects ? (
          <View>
            <SectionLabel title="Parashara Graha Drishti" />
            <GlassCard>
              {activeBundle.aspects.grahaDrishti.map((a, idx, arr) => (
                <ListRow
                  key={a.id}
                  title={`${a.fromPlanet} (H${a.fromHouse} ${a.fromSign}) → H${a.toHouse} (${a.toSign})`}
                  sub={`${a.kind} · Occupants: ${a.toPlanets.join(', ') || 'House sign only'}`}
                  end={<TagBadge label={`${a.strengthPct}%`} />}
                  last={idx === arr.length - 1}
                />
              ))}
            </GlassCard>

            <SectionLabel title="Jaimini Rashi Drishti" />
            <GlassCard>
              {activeBundle.aspects.rashiDrishti.slice(0, 18).map((r, idx, arr) => (
                <ListRow
                  key={r.id}
                  title={`${r.fromPlanet} (${r.fromSign}) → H${r.toHouse} (${r.toSign})`}
                  sub={r.toPlanets.length ? `Aspects ${r.toPlanets.join(', ')}` : 'Aspects empty sign'}
                  last={idx === arr.length - 1}
                />
              ))}
            </GlassCard>
          </View>
        ) : null}

        {subTab === 'kp' && activeBundle.kp ? (
          <View>
            <SectionLabel title="KP Placidus Cusps & Sub-Lords" />
            <GlassCard>
              <DataTable
                columns={[
                  { label: 'H', flex: 0.4 },
                  { label: 'Sign · DMS', flex: 1.4 },
                  { label: 'Star', flex: 0.8 },
                  { label: 'Sub', flex: 0.8 },
                ]}
                rows={activeBundle.kp.cusps.map(c => [
                  String(c.house),
                  `${c.sign.slice(0, 3)} ${c.dms}`,
                  c.starLord.slice(0, 4),
                  c.subLord.slice(0, 4),
                ])}
              />
            </GlassCard>

            <SectionLabel title="4-Fold Planetary Significators" />
            <GlassCard>
              {activeBundle.kp.significators.map((k, idx, arr) => (
                <ListRow
                  key={k.abbr}
                  title={`${k.planet} (Star: ${k.starLord} · Sub: ${k.subLord})`}
                  sub={`Signifies Houses: ${k.allSignifiedHouses.join(', ')}\nL1 Star Occ: [${k.level1Houses.join(',')}] · L2 Self Occ: [${k.level2Houses.join(',')}]`}
                  last={idx === arr.length - 1}
                />
              ))}
            </GlassCard>
          </View>
        ) : null}
      </View>
    );
  };

  const renderPanchangTab = () => {
    const pData =
      panchangMode === 'today' && horoscopeBundle?.panchangaToday
        ? horoscopeBundle.panchangaToday
        : activeBundle?.birthPanchanga;
    if (!pData) return <SkeletonBox height={260} />;
    return (
      <View>
        <SegmentedControl<'birth' | 'today'>
          value={panchangMode}
          onChange={setPanchangMode}
          options={[
            { label: 'At Birth Moment', value: 'birth' },
            { label: 'Today (Live)', value: 'today' },
          ]}
        />

        <SectionLabel title={`${pData.dateLabel} · ${pData.locationLabel}`} />
        <GlassCard>
          <ListRow title="Vara (Weekday)" sub={`Ruled by ${pData.varaLord}`} end={<TagBadge label={pData.vara} />} />
          <ListRow title="Tithi" sub={`${pData.tithi.name} (${pData.tithi.paksha} Paksha)`} end={<TagBadge label={`till ${pData.tithi.endTimeLabel}`} />} />
          <ListRow title="Nakshatra" sub={`${pData.nakshatra.name} · Pada ${pData.nakshatra.pada} (${pData.nakshatra.meta ?? ''})`} end={<TagBadge label={`till ${pData.nakshatra.endTimeLabel}`} />} />
          <ListRow title="Yoga" sub={pData.yoga.name} end={<TagBadge label={`till ${pData.yoga.endTimeLabel}`} />} />
          <ListRow title="Karana" sub={pData.karana.name} end={<TagBadge label={`till ${pData.karana.endTimeLabel}`} />} last />
        </GlassCard>

        <SectionLabel title="Sun & Moon Timings" />
        <GlassCard>
          <ListRow title="Sunrise / Sunset" sub={`${pData.sunrise}  —  ${pData.sunset}`} />
          <ListRow title="Moonrise / Moonset" sub={`${pData.moonrise}  —  ${pData.moonset}`} />
          <ListRow title="Lunar Illumination" sub={`${pData.lunarPhasePct}% illuminated`} last />
        </GlassCard>

        <SectionLabel title="Daily Muhurta Windows" />
        <GlassCard>
          <ListRow title="Abhijit Muhurta" sub={pData.abhijitMuhurta} end={<TagBadge label="Auspicious" tone="good" />} />
          <ListRow title="Rahu Kaal" sub={pData.rahuKaal} end={<TagBadge label="Avoid start" tone="warn" />} />
          <ListRow title="Yamaganda" sub={pData.yamaganda} />
          <ListRow title="Gulika Kaal" sub={pData.gulika} last />
        </GlassCard>
      </View>
    );
  };

  const renderBirthDetailsTab = () => {
    if (!activeBundle) return <SkeletonBox height={240} />;
    const tm = activeBundle.timeMeta;
    return (
      <View>
        <SectionLabel title="Saved Profile" />
        <GlassCard>
          <ListRow title="Full Name" sub={profile.name} />
          <ListRow title="Date of Birth" sub={profile.dateOfBirth} />
          <ListRow
            title="Time of Birth"
            sub={`${profile.timeOfBirth} (Precision: ${profile.birthTimeConfidence}, ±${profile.birthTimeUncertaintyMinutes}m)`}
          />
          <ListRow title="Birthplace" sub={`${profile.birthplace}${profile.region ? `, ${profile.region}` : ''}`} />
          <ListRow title="Coordinates" sub={`${profile.latitude.toFixed(5)}°, ${profile.longitude.toFixed(5)}°`} />
          <ListRow
            title="Time Zone"
            sub={`${profile.timezone} · ${formatOffsetLabel(tm.tzOffsetMin)}${tm.dstStatus === 1 ? ' (DST active)' : ''}`}
            last
          />
        </GlassCard>

        <SectionLabel title="Astronomical & Reproducibility Metadata" />
        <GlassCard>
          <ListRow title="Resolved UTC Instant" sub={tm.utcISO} />
          <ListRow title="Julian Day (UT1 / TT)" sub={`${tm.jdUt1.toFixed(6)} / ${tm.jdTt.toFixed(6)} (ΔT ${tm.deltaTSec.toFixed(2)}s)`} />
          <ListRow title="Ayanamsa" sub={`${calcSettings.ayanamsa.toUpperCase()} (${tm.ayanamsaDeg.toFixed(6)}°)`} />
          <ListRow title="Engine Versions" sub={`SwissEph ${tm.swephVersion} (${tm.ephemModeUsed}) · tzdata ${tm.tzdataVersion}`} />
          <ListRow
            title="Boundary Margins"
            sub={`D1 ${tm.marginsMinutes.d1Lagna}m · D9 ${tm.marginsMinutes.d9Lagna}m · D10 ${tm.marginsMinutes.d10Lagna}m · D60 ${tm.marginsMinutes.d60Lagna}m · Moon Nak ${tm.marginsMinutes.moonNakshatra}m`}
            last
          />
        </GlassCard>

        <ActionButton
          title="Recalculate Chart (Bypass Cache)"
          icon="refresh-cw"
          variant="ghost"
          onPress={async () => {
            await refreshActiveKundli(true);
            showToast('Recalculated cleanly');
          }}
        />
      </View>
    );
  };

  return (
    <ScreenBackground>
      <AppBar
        title={profile.name}
        onBack={() => navigation.goBack()}
        right={
          <IconButton
            icon="pencil"
            onPress={() => {
              clearSelectedPlace();
              navigation.navigate('ProfileForm', {
                mode: 'edit',
                profileId: profile.id,
              });
            }}
            accessibilityLabel="Edit profile"
          />
        }
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabBarScroll}
        contentContainerStyle={styles.tabBarContent}
      >
        {MAIN_TABS.map(item => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key)}
              style={[
                styles.tabPill,
                {
                  borderBottomColor: active ? colors.accent : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: active ? colors.text : colors.muted,
                    fontWeight: active ? '700' : '500',
                  },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {isComputingKundli && !activeBundle ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.accent} />
          <Text style={[TYPOGRAPHY.bodySm, { color: colors.muted, marginTop: 10 }]}>
            Computing Swiss Ephemeris chart...
          </Text>
        </View>
      ) : kundliError ? (
        <EmptyState
          icon="triangle-alert"
          title="Chart calculation error"
          description={kundliError}
          action={
            <ActionButton
              title="Retry"
              icon="refresh-cw"
              onPress={() => refreshActiveKundli(true)}
            />
          }
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: Math.max(insets.bottom, 16) + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {tab === 'chart' ? renderChartTab() : null}
          {tab === 'planets' ? renderPlanetsTab() : null}
          {tab === 'dasha' ? renderDashaTab() : null}
          {tab === 'analysis' ? renderAnalysisTab() : null}
          {tab === 'panchang' ? renderPanchangTab() : null}
          {tab === 'birthDetails' ? renderBirthDetailsTab() : null}
        </ScrollView>
      )}
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  tabBarScroll: {
    flexGrow: 0,
    maxHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  tabBarContent: {
    paddingHorizontal: SPACING.md,
    gap: 10,
  },
  tabPill: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 2,
  },
  tabLabel: {
    fontSize: 13.5,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  divList: {
    paddingBottom: SPACING.md,
    gap: DIV_CHIP_GAP,
  },
  divChip: {
    width: DIV_CHIP_WIDTH,
    height: 32,
    borderRadius: RADII.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divChipLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  methodToggleRow: {
    marginBottom: 10,
  },
  rotationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: 10,
  },
  inspectorTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  planetPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  dashaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingRight: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dashaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dashaDotSpacer: {
    width: 13,
  },
  mtMd: {
    marginTop: SPACING.md,
  },
  shadbalaRow: {
    marginBottom: 14,
  },
  shadbalaHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
});
