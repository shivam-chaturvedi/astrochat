import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActionButton } from '../../components/ActionButton';
import { AppBar } from '../../components/AppBar';
import { AppIcon } from '../../components/AppIcon';
import { EmptyState } from '../../components/EmptyState';
import { FormField } from '../../components/FormField';
import { GlassCard } from '../../components/GlassCard';
import { IconBox, ListRow } from '../../components/ListRow';
import { ScreenBackground } from '../../components/ScreenBackground';
import { LocationSearchSkeleton } from '../../components/skeletons/ScreenSkeletons';
import { searchPlaces } from '../../services/nativeEngine';
import { useAppState } from '../../state/AppStateContext';
import { useTheme } from '../../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { BirthPlace } from '../../types/astro';
import {
  KundliStackParamList,
  MilanStackParamList,
} from '../../types/navigation';
import { formatCoordsDisplay } from '../../utils/timeNormalization';

type Props =
  | NativeStackScreenProps<KundliStackParamList, 'LocationSearch'>
  | NativeStackScreenProps<MilanStackParamList, 'MilanLocationSearch'>;

export function LocationSearchScreen({ navigation, route }: Props) {
  const { target } = route.params;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { engineReady, engineMeta, applyLocationSelection, showToast } = useAppState();
  const [query, setQuery] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualCity, setManualCity] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLon, setManualLon] = useState('');
  const [manualTz, setManualTz] = useState('Asia/Kolkata');
  const [manualError, setManualError] = useState<string | null>(null);

  const results = useMemo<BirthPlace[]>(() => {
    const q = query.trim();
    if (q.length < 2) return [];
    const hits = searchPlaces(q, 'IN', 45);
    return hits.map(h => {
      const regionParts = [
        h.district !== h.name ? h.district : '',
        h.state !== h.name ? h.state : '',
        h.countryName,
      ]
        .map(s => (s || '').trim())
        .filter(Boolean);
      const uniqueRegion = Array.from(new Set(regionParts)).join(', ');
      return {
        geonameId: h.geonameId,
        city: h.name,
        region: uniqueRegion || h.countryCode,
        countryCode: h.countryCode,
        coords: formatCoordsDisplay(h.latitude, h.longitude),
        latitude: h.latitude,
        longitude: h.longitude,
        timezone: h.timezone || 'UTC',
        population: h.population,
      };
    });
  }, [query]);

  const handleSelect = (place: BirthPlace) => {
    applyLocationSelection(place, target);
    showToast(`Birthplace set to ${place.city}`);
    navigation.goBack();
  };

  const handleApplyManual = () => {
    const lat = parseFloat(manualLat);
    const lon = parseFloat(manualLon);
    if (!manualCity.trim()) {
      setManualError('Enter a place or village name.');
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setManualError('Latitude must be between -90 and +90.');
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setManualError('Longitude must be between -180 and +180.');
      return;
    }
    const tz = manualTz.trim() || 'Asia/Kolkata';
    handleSelect({
      city: manualCity.trim(),
      region: 'Custom coordinates',
      countryCode: tz === 'Asia/Kolkata' ? 'IN' : '',
      coords: formatCoordsDisplay(lat, lon),
      latitude: lat,
      longitude: lon,
      timezone: tz,
    });
  };

  return (
    <ScreenBackground>
      <AppBar title="Select birthplace" onBack={() => navigation.goBack()} />

      <View
        style={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <FormField
          label="Birthplace"
          value={query}
          placeholder="Search city, town, or village (e.g. Jaipur)"
          icon="search"
          onChangeText={setQuery}
          autoFocus={!showManual}
          defaultFocusedStyle={!showManual}
        />

        <View style={styles.metaBar}>
          <Text style={[TYPOGRAPHY.sub, { color: colors.muted }]}>
            {`${engineMeta.placesCount.toLocaleString()} places available offline`}
          </Text>
          <Pressable onPress={() => setShowManual(v => !v)} hitSlop={8}>
            <Text style={[TYPOGRAPHY.sub, { color: colors.accent, fontWeight: '600' }]}>
              {showManual ? 'Back to search' : 'Enter coordinates'}
            </Text>
          </Pressable>
        </View>

        {!engineReady && !showManual ? (
          <LocationSearchSkeleton />
        ) : showManual ? (
          <GlassCard padded>
            <FormField
              label="Place / Village Name"
              value={manualCity}
              placeholder="e.g. Rampur"
              icon="map-pin"
              onChangeText={v => {
                setManualCity(v);
                setManualError(null);
              }}
            />
            <View style={styles.twoCol}>
              <View style={styles.col}>
                <FormField
                  label="Latitude (°N/+ or °S/-)"
                  value={manualLat}
                  placeholder="26.9124"
                  icon="compass"
                  onChangeText={v => {
                    setManualLat(v);
                    setManualError(null);
                  }}
                />
              </View>
              <View style={styles.col}>
                <FormField
                  label="Longitude (°E/+ or °W/-)"
                  value={manualLon}
                  placeholder="75.7873"
                  icon="compass"
                  onChangeText={v => {
                    setManualLon(v);
                    setManualError(null);
                  }}
                />
              </View>
            </View>
            <FormField
              label="Timezone"
              value={manualTz}
              placeholder="Asia/Kolkata"
              icon="clock"
              onChangeText={setManualTz}
            />
            {manualError ? (
              <Text style={[TYPOGRAPHY.bodySm, { color: colors.bad, marginBottom: 8 }]}>
                {manualError}
              </Text>
            ) : null}
            <ActionButton
              title="Use Custom Coordinates"
              icon="check"
              onPress={handleApplyManual}
            />
          </GlassCard>
        ) : query.trim().length < 2 ? (
          <EmptyState
            icon="search"
            title="Search for a birthplace"
            description="Type at least 2 characters of a city, town, or village name, or tap 'Enter coordinates' above."
          />
        ) : results.length === 0 ? (
          <EmptyState
            icon="map-pin"
            title="No matching place found"
            description="Try a nearby town or tap 'Enter coordinates' above."
          />
        ) : (
          <GlassCard style={styles.listCard}>
            <FlatList
              data={results}
              keyExtractor={(item, idx) =>
                `${item.geonameId ?? 'c'}-${item.city}-${idx}`
              }
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              renderItem={({ item, index }) => (
                <ListRow
                  lead={<IconBox name="map-pin" />}
                  title={item.city}
                  sub={`${item.region}\n${item.coords} · ${item.timezone}`}
                  end={
                    <AppIcon
                      name="chevron-right"
                      size={14}
                      color={colors.muted}
                    />
                  }
                  onPress={() => handleSelect(item)}
                  last={index === results.length - 1}
                />
              )}
            />
          </GlassCard>
        )}
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    paddingHorizontal: 2,
  },
  listCard: {
    flex: 1,
  },
  twoCol: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  col: {
    flex: 1,
  },
});
