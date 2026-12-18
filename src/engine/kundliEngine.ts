import {
  PLANET_ABBR,
} from '../data/astroConstants';
import {
  AnalysisSubTab,
  AyanamsaSystem,
  ComputedDivisionalChart,
  ComputedKundliBundle,
  ComputedPanchanga,
  KundliProfile,
  NodeMode,
  PlanetPosition,
  TimeSensitivityMeta,
  VargaMethod,
} from '../types/astro';
import {
  computeBirthBatch,
  ENGINE_VERSION,
  findPanchangaCrossings,
  getEngineRuntimeMeta,
} from '../services/nativeEngine';
import {
  buildProfileInputHash,
  parseBirthDateString,
  parseBirthTimeString,
} from '../utils/timeNormalization';
import { computeAllAspects } from './aspects';
import { computeAshtakavarga } from './ashtakavarga';
import {
  degInSign,
  dmsParts,
  nakshatraOf,
  norm360,
  planetOwnedHouses,
  signName,
  signOf,
  wholeSignHouse,
} from './core';
import {
  computeActiveMahadashaEndJd,
  computeAshtottariDashaSummary,
  computeVimshottariDasha,
  computeYoginiDashaSummary,
} from './dasha/vimshottari';
import {
  checkCombustion,
  evaluateDignity,
  evaluateFunctionalNature,
} from './dignities';
import { computeKpTable } from './kp';
import { buildComputedPanchanga } from './panchanga';
import { computeShadbalaAndBhavaBala } from './shadbala';
import { computeVarshaphal } from './varshaphal';
import { buildDivisionalChart } from './vargas';
import { evaluateYogasAndDoshas } from './yogas';

const CLASSICAL_NINE_ORDER = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
];

export async function computeCoreKundli(
  profile: KundliProfile,
  opts?: { bypassCache?: boolean; refNowDate?: Date },
): Promise<ComputedKundliBundle> {
  const runtimeMeta = getEngineRuntimeMeta();
  const tzVer = runtimeMeta.tzdataVersion || '2026f';
  const ayanamsa = profile.settings?.ayanamsa ?? 'lahiri';
  const nodeMode = profile.settings?.nodeMode ?? 'mean';
  const inputHash = buildProfileInputHash(profile, ENGINE_VERSION, tzVer);

  const d = parseBirthDateString(profile.dateOfBirth);
  const t = parseBirthTimeString(profile.timeOfBirth);

  const arr = await computeBirthBatch({
    year: d.year,
    month: d.month,
    day: d.day,
    hour: t.hour,
    minute: t.minute,
    second: t.second,
    ianaTimezone: profile.timezone || 'Asia/Kolkata',
    hasManualOffset: typeof profile.manualUtcOffsetMinutes === 'number',
    manualOffsetMinutes: profile.manualUtcOffsetMinutes ?? 0,
    dstFold: profile.dstFold ?? 0,
    latitude: profile.latitude,
    longitude: profile.longitude,
    altitudeMeters: 0,
    ayanamsa,
    nodeMode,
    houseSystem: 80, // 'P' Placidus for KP cusps
    sunriseFlags: 768,
    ephemModeReq: 1,
    includeSensitivityScan: true,
  });

  const jdUt1 = arr[0];
  const jdTt = arr[1];
  const deltaTSec = arr[2];
  const ayanamsaDeg = arr[3];
  const tzOffsetMin = Math.round(arr[4]);
  const dstStatus = Math.round(arr[5]) as TimeSensitivityMeta['dstStatus'];
  const ephemModeUsed =
    Math.round(arr[6]) === 0 ? 'SEFLG_SWIEPH' : 'SEFLG_MOSEPH';
  const utcISO = `${Math.round(arr[7])}-${String(Math.round(arr[8])).padStart(2, '0')}-${String(Math.round(arr[9])).padStart(2, '0')}T${String(Math.round(arr[10])).padStart(2, '0')}:${String(Math.round(arr[11])).padStart(2, '0')}:${String(Math.round(arr[12])).padStart(2, '0')}Z`;

  const lagnaLon = norm360(arr[62]);
  const mcLon = norm360(arr[63]);
  const bhavaCusps = arr.slice(64, 76).map(norm360);

  const lagnaSignIndex = signOf(lagnaLon);
  const lagnaSign = signName(lagnaSignIndex);
  const lagnaDms = dmsParts(degInSign(lagnaLon)).dms;
  const lagnaNak = nakshatraOf(lagnaLon);

  const rawBodies: Array<{
    name: string;
    lon: number;
    lat: number;
    distAu: number;
    speedLon: number;
  }> = CLASSICAL_NINE_ORDER.map((name, idx) => {
    const base = 14 + idx * 4;
    return {
      name,
      lon: norm360(arr[base]),
      lat: arr[base + 1],
      distAu: arr[base + 2],
      speedLon: arr[base + 3],
    };
  });

  const sunLon = rawBodies[0].lon;
  const signMap: Record<string, number> = {};
  for (const b of rawBodies) signMap[b.name] = signOf(b.lon);

  const planets: PlanetPosition[] = rawBodies.map(b => {
    const sIdx = signOf(b.lon);
    const degVal = degInSign(b.lon);
    const parts = dmsParts(degVal);
    const nak = nakshatraOf(b.lon);
    const house = wholeSignHouse(sIdx, lagnaSignIndex);
    const isRetrograde =
      b.name !== 'Sun' && b.name !== 'Moon' && b.name !== 'Rahu' && b.name !== 'Ketu'
        ? b.speedLon < 0
        : b.name === 'Rahu' || b.name === 'Ketu';
    const isCombust = checkCombustion(b.name, b.lon, sunLon, isRetrograde);
    const status: PlanetPosition['status'] = isCombust
      ? 'C'
      : isRetrograde && b.name !== 'Rahu' && b.name !== 'Ketu'
        ? 'R'
        : '';
    const ownedHouses = planetOwnedHouses(b.name, lagnaSignIndex);
    const dignity = evaluateDignity(b.name, sIdx, degVal, signMap);
    const functionalNature = evaluateFunctionalNature(b.name, ownedHouses);

    return {
      id: PLANET_ABBR[b.name].toLowerCase(),
      name: b.name,
      abbr: PLANET_ABBR[b.name],
      lon: b.lon,
      lat: b.lat,
      distAu: b.distAu,
      speedLon: b.speedLon,
      signIndex: sIdx,
      sign: signName(sIdx),
      degree: parts.degree,
      minute: parts.minute,
      second: parts.second,
      dms: parts.dms,
      nakshatra: nak.name,
      nakshatraLord: nak.lord,
      pada: nak.pada,
      house,
      status,
      isRetrograde: b.name !== 'Sun' && b.name !== 'Moon' ? isRetrograde : false,
      isCombust,
      dignity,
      functionalNature,
      lordOfHouses: ownedHouses,
    };
  });

  // Check historical India & sensitivity warnings
  const isHistoricalPre1950India =
    profile.countryCode === 'IN' && d.year < 1950 && !profile.manualUtcOffsetMinutes;
  const warnings: string[] = [];
  if (dstStatus === 2 || dstStatus === 3) {
    warnings.push('Birth time falls near an ambiguous DST fold; verify Fold 0 vs Fold 1.');
  } else if (dstStatus === 4) {
    warnings.push('Birth time falls in a nonexistent DST gap; shifted forward to valid wall clock.');
  } else if (dstStatus === 6) {
    warnings.push('Unrecognized timezone identifier; resolved via fallback offset.');
  }
  if (isHistoricalPre1950India) {
    warnings.push(
      'Pre-1950 India region may have followed Bombay/Calcutta/Madras or Princely local time rather than standard IST.',
    );
  }
  if (ephemModeUsed === 'SEFLG_MOSEPH') {
    warnings.push(
      'Using built-in analytical Moshier ephemeris (<1" planets, few arcsec Moon vs DE404; up to ~70" True Node).',
    );
  }

  const margins = {
    d1Lagna: Number((arr[82] ?? 0).toFixed(2)),
    d9Lagna: Number((arr[83] ?? 0).toFixed(2)),
    d10Lagna: Number((arr[84] ?? 0).toFixed(2)),
    d60Lagna: Number((arr[85] ?? 0).toFixed(2)),
    moonNakshatra: Number((arr[86] ?? 0).toFixed(2)),
    moonPada: Number((arr[87] ?? 0).toFixed(2)),
    dashaLord: Number((arr[88] ?? 0).toFixed(2)),
  };

  if (
    profile.birthTimeUncertaintyMinutes > 0 &&
    margins.d9Lagna < profile.birthTimeUncertaintyMinutes
  ) {
    warnings.push(
      `±${profile.birthTimeUncertaintyMinutes}m uncertainty exceeds the ${margins.d9Lagna}m Navamsa Lagna margin.`,
    );
  }

  const timeMeta: TimeSensitivityMeta = {
    jdUt1,
    jdTt,
    deltaTSec,
    ayanamsaDeg,
    tzOffsetMin,
    dstStatus,
    ephemModeUsed,
    utcISO,
    tzdataVersion: runtimeMeta.tzdataVersion || '2026f',
    swephVersion: runtimeMeta.swephVersion || '2.10.04',
    isHistoricalPre1950India,
    marginsMinutes: margins,
    warnings,
  };

  // Precompute D1 and D9 immediately so Vargottama and default view are instantaneous
  const d1 = buildDivisionalChart(1, lagnaLon, planets, 'classical');
  const d9 = buildDivisionalChart(9, lagnaLon, planets, 'classical');
  const divisionalCharts: Record<string, ComputedDivisionalChart> = {
    D1: d1,
    D9: d9,
  };

  const nowDate = opts?.refNowDate ?? new Date();
  const nowJd = nowDate.getTime() / 86400000 + 2440587.5;
  const moonLon = planets[1].lon;

  const vimshottari = computeVimshottariDasha(moonLon, jdUt1, tzOffsetMin, nowJd);
  const yoginiSummary = computeYoginiDashaSummary(moonLon, jdUt1, tzOffsetMin, nowJd);
  const ashtottariSummary = computeAshtottariDashaSummary(moonLon, jdUt1, tzOffsetMin, nowJd);

  const crossings = await findPanchangaCrossings(jdUt1, ayanamsa);
  const birthPanchanga = buildComputedPanchanga({
    jdUt1,
    offsetMin: tzOffsetMin,
    locationLabel: profile.birthplace,
    sunLonSidereal: sunLon,
    moonLonSidereal: moonLon,
    prevSunriseJd: arr[76],
    sunriseJd: arr[77],
    sunsetJd: arr[78],
    nextSunriseJd: arr[79],
    moonriseJd: arr[80],
    moonsetJd: arr[81],
    crossingJds: crossings,
  });

  const bundle: ComputedKundliBundle = {
    profileId: profile.id,
    inputHash,
    computedAtMs: Date.now(),
    timeMeta,
    lagnaLon,
    lagnaSignIndex,
    lagnaSign,
    lagnaDms,
    lagnaNakshatra: `${lagnaNak.name} (Pada ${lagnaNak.pada})`,
    lagnaPada: lagnaNak.pada,
    mcLon,
    bhavaCusps,
    planets,
    divisionalCharts,
    dashaSummary: vimshottari.dashaSummary,
    activeMahadashaPlanet: vimshottari.activeChain.md,
    activeAntardashaPlanet: vimshottari.activeChain.ad,
    activePratyantarPlanet: vimshottari.activeChain.pd,
    vimshottariTree: vimshottari.tree,
    yoginiSummary,
    ashtottariSummary,
    upcomingDashaTransitions: vimshottari.upcomingTransitions,
    birthPanchanga,
  };

  return bundle;
}

export function getOrComputeVarga(
  bundle: ComputedKundliBundle,
  vargaNum: number,
  method: VargaMethod = 'classical',
): ComputedDivisionalChart {
  const key = method === 'classical' ? `D${vargaNum}` : `D${vargaNum}_cyc`;
  if (!bundle.divisionalCharts[key]) {
    bundle.divisionalCharts[key] = buildDivisionalChart(
      vargaNum,
      bundle.lagnaLon,
      bundle.planets,
      method,
    );
  }
  return bundle.divisionalCharts[key];
}

export const PAYLOAD_EAGER_VARGAS: number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 24, 27, 30, 40, 45, 60,
];

/**
 * Ensures all lazy analysis tabs and Vargas required by PredictionInputPayload
 * are materialized on the bundle without duplicating Swiss Ephemeris calls.
 */
export function ensureFullPredictionBundle(
  bundle: ComputedKundliBundle,
  profile: KundliProfile,
  options?: {
    vargaScope?: 'd1_to_d16_plus_classical' | 'all_d1_to_d60';
    varshaphalYear?: number;
  },
): ComputedKundliBundle {
  ensureAnalysisSubTabComputed(bundle, 'analysis');
  ensureAnalysisSubTabComputed(bundle, 'shadbala');
  ensureAnalysisSubTabComputed(bundle, 'akv');
  ensureAnalysisSubTabComputed(bundle, 'aspects');
  ensureAnalysisSubTabComputed(bundle, 'kp');

  const vargasToBuild =
    options?.vargaScope === 'all_d1_to_d60'
      ? Array.from({ length: 60 }, (_, idx) => idx + 1)
      : PAYLOAD_EAGER_VARGAS;
  for (const vNum of vargasToBuild) {
    getOrComputeVarga(bundle, vNum, 'classical');
  }

  if (options?.varshaphalYear) {
    const birth = parseBirthDateString(profile.dateOfBirth);
    if (
      options.varshaphalYear >= birth.year &&
      (!bundle.varshaphal ||
        bundle.varshaphal.solarReturnYear !== options.varshaphalYear)
    ) {
      computeBundleVarshaphal(bundle, profile, options.varshaphalYear);
    }
  }
  return bundle;
}

export function ensureAnalysisSubTabComputed(
  bundle: ComputedKundliBundle,
  subTab: AnalysisSubTab,
): ComputedKundliBundle {
  if ((subTab === 'shadbala' || subTab === 'analysis') && !bundle.shadbala) {
    const res = computeShadbalaAndBhavaBala({
      planets: bundle.planets,
      lagnaLon: bundle.lagnaLon,
      bhavaCusps: bundle.bhavaCusps,
      jdUt1: bundle.timeMeta.jdUt1,
      sunriseJd: bundle.birthPanchanga.sunriseJd ?? Number.NaN,
      sunsetJd: bundle.birthPanchanga.sunsetJd ?? Number.NaN,
      ayanamsaDeg: bundle.timeMeta.ayanamsaDeg,
      offsetMin: bundle.timeMeta.tzOffsetMin,
    });
    bundle.shadbala = res.shadbala;
    bundle.bhavaBala = res.bhavaBala;
  }

  if (subTab === 'analysis' && !bundle.yogasAndDoshas) {
    bundle.yogasAndDoshas = evaluateYogasAndDoshas(
      bundle.planets,
      bundle.lagnaSignIndex,
    );
  }

  if (subTab === 'akv' && !bundle.ashtakavarga) {
    bundle.ashtakavarga = computeAshtakavarga(
      bundle.planets,
      bundle.lagnaSignIndex,
    );
  }

  if (subTab === 'aspects' && !bundle.aspects) {
    bundle.aspects = computeAllAspects(bundle.planets, bundle.lagnaSignIndex);
  }

  if (subTab === 'kp' && !bundle.kp) {
    bundle.kp = computeKpTable(bundle.bhavaCusps, bundle.planets);
  }

  return bundle;
}

export function computeBundleVarshaphal(
  bundle: ComputedKundliBundle,
  profile: KundliProfile,
  targetYear: number,
): ComputedKundliBundle {
  const birth = parseBirthDateString(profile.dateOfBirth);
  const sun = bundle.planets[0];
  bundle.varshaphal = computeVarshaphal({
    natalSunLon: sun.lon,
    natalLagnaSignIdx: bundle.lagnaSignIndex,
    birthYear: birth.year,
    birthJdUt: bundle.timeMeta.jdUt1,
    targetYear,
    ayanamsa: profile.settings?.ayanamsa ?? 'lahiri',
    nodeMode: profile.settings?.nodeMode ?? 'mean',
    latitude: profile.latitude,
    longitude: profile.longitude,
    offsetMin: bundle.timeMeta.tzOffsetMin,
    ianaTimezone: profile.timezone,
  });
  return bundle;
}

export async function computeTodayPanchanga(params: {
  latitude: number;
  longitude: number;
  timezone: string;
  locationLabel: string;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  nowDate?: Date;
  sunriseFlags?: number;
  polarMode?: 'legacy' | 'explicit';
}): Promise<ComputedPanchanga> {
  const now = params.nowDate ?? new Date();
  const sunriseFlags = params.sunriseFlags ?? 768;
  const polarMode = params.polarMode ?? 'legacy';
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const d = now.getUTCDate();
  const hh = now.getUTCHours();
  const mm = now.getUTCMinutes();
  const ss = now.getUTCSeconds();

  // First resolve the live local IANA offset for today at location via C++ tzdb
  const tzProbe = await computeBirthBatch({
    year: y,
    month: m,
    day: d,
    hour: hh,
    minute: mm,
    second: ss,
    ianaTimezone: params.timezone || 'Asia/Kolkata',
    hasManualOffset: false,
    manualOffsetMinutes: 0,
    dstFold: 0,
    latitude: params.latitude,
    longitude: params.longitude,
    altitudeMeters: 0,
    ayanamsa: params.ayanamsa,
    nodeMode: params.nodeMode,
    houseSystem: 87, // 'W' Whole Sign avoids Placidus undefined failures at polar latitudes
    sunriseFlags,
    ephemModeReq: 1,
    includeSensitivityScan: false,
  });
  const liveOffsetMin = Math.round(tzProbe[4]);

  // Re-evaluate exact UTC instant so device timezone never distorts astronomical JD
  const arr = await computeBirthBatch({
    year: y,
    month: m,
    day: d,
    hour: hh,
    minute: mm,
    second: ss,
    ianaTimezone: 'UTC',
    hasManualOffset: true,
    manualOffsetMinutes: 0,
    dstFold: 0,
    latitude: params.latitude,
    longitude: params.longitude,
    altitudeMeters: 0,
    ayanamsa: params.ayanamsa,
    nodeMode: params.nodeMode,
    houseSystem: 87, // 'W' Whole Sign avoids Placidus undefined failures at polar latitudes
    sunriseFlags,
    ephemModeReq: 1,
    includeSensitivityScan: false,
  });

  const jdToday = arr[0];
  const crossings = await findPanchangaCrossings(jdToday, params.ayanamsa);
  return buildComputedPanchanga({
    jdUt1: jdToday,
    offsetMin: liveOffsetMin,
    locationLabel: params.locationLabel,
    sunLonSidereal: arr[14],
    moonLonSidereal: arr[18],
    prevSunriseJd: arr[76],
    sunriseJd: arr[77],
    sunsetJd: arr[78],
    nextSunriseJd: arr[79],
    moonriseJd: arr[80],
    moonsetJd: arr[81],
    crossingJds: crossings,
    polarMode,
  });
}

export interface MinimalMilanChartData {
  inputHash: string;
  planets: PlanetPosition[];
  lagnaSignIndex: number;
  d1LagnaMargin: number;
  activeMdEndJd: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  engineVersion: string;
  tzdataVersion: string;
  ephemModeUsed: 'SEFLG_SWIEPH' | 'SEFLG_MOSEPH';
  fromBundleCache: boolean;
}

/**
 * Fast Milan chart resolver: reuses full ComputedKundliBundle cache when available,
 * otherwise runs a single C++ computeBirthBatch call skipping Varga/Panchanga/5-level Dasha trees.
 */
export async function computeMinimalMilanChartData(
  profile: KundliProfile,
  opts?: { cachedBundle?: ComputedKundliBundle | null; refNowDate?: Date },
): Promise<MinimalMilanChartData> {
  const runtimeMeta = getEngineRuntimeMeta();
  const tzVer = runtimeMeta.tzdataVersion || '2026f';
  const ayanamsa = profile.settings?.ayanamsa ?? 'lahiri';
  const nodeMode = profile.settings?.nodeMode ?? 'mean';
  const inputHash = buildProfileInputHash(profile, ENGINE_VERSION, tzVer);

  const memCached =
    opts?.cachedBundle && opts.cachedBundle.inputHash === inputHash
      ? opts.cachedBundle
      : null;
  const cached = memCached;
  if (cached) {
    const activeMd = cached.vimshottariTree.find(n => n.active);
    return {
      inputHash,
      planets: cached.planets,
      lagnaSignIndex: cached.lagnaSignIndex,
      d1LagnaMargin: cached.timeMeta.marginsMinutes.d1Lagna,
      activeMdEndJd: activeMd?.endJd ?? 0,
      ayanamsa,
      nodeMode,
      engineVersion: ENGINE_VERSION,
      tzdataVersion: cached.timeMeta.tzdataVersion,
      ephemModeUsed: cached.timeMeta.ephemModeUsed,
      fromBundleCache: true,
    };
  }

  const d = parseBirthDateString(profile.dateOfBirth);
  const t = parseBirthTimeString(profile.timeOfBirth);
  const arr = await computeBirthBatch({
    year: d.year,
    month: d.month,
    day: d.day,
    hour: t.hour,
    minute: t.minute,
    second: t.second,
    ianaTimezone: profile.timezone || 'UTC',
    hasManualOffset: typeof profile.manualUtcOffsetMinutes === 'number',
    manualOffsetMinutes: profile.manualUtcOffsetMinutes ?? 0,
    dstFold: profile.dstFold ?? 0,
    latitude: profile.latitude,
    longitude: profile.longitude,
    altitudeMeters: 0,
    ayanamsa,
    nodeMode,
    houseSystem: 80,
    sunriseFlags: 768,
    ephemModeReq: 1,
    includeSensitivityScan: true,
  });

  const jdUt1 = arr[0];
  const ephemModeUsed =
    Math.round(arr[6]) === 0 ? 'SEFLG_SWIEPH' : 'SEFLG_MOSEPH';
  const lagnaLon = norm360(arr[62]);
  const lagnaSignIndex = signOf(lagnaLon);
  const d1LagnaMargin = Number((arr[82] ?? 0).toFixed(2));

  const planets: PlanetPosition[] = CLASSICAL_NINE_ORDER.map((name, idx) => {
    const base = 14 + idx * 4;
    const lon = norm360(arr[base]);
    const sIdx = signOf(lon);
    const degVal = degInSign(lon);
    const parts = dmsParts(degVal);
    const nak = nakshatraOf(lon);
    return {
      id: PLANET_ABBR[name].toLowerCase(),
      name,
      abbr: PLANET_ABBR[name],
      lon,
      lat: arr[base + 1],
      distAu: arr[base + 2],
      speedLon: arr[base + 3],
      signIndex: sIdx,
      sign: signName(sIdx),
      degree: parts.degree,
      minute: parts.minute,
      second: parts.second,
      dms: parts.dms,
      nakshatra: nak.name,
      nakshatraLord: nak.lord,
      pada: nak.pada,
      house: wholeSignHouse(sIdx, lagnaSignIndex),
      status: '',
      isRetrograde: false,
      isCombust: false,
      dignity: 'Neutral',
      functionalNature: 'Neutral',
      lordOfHouses: [],
    };
  });

  const nowDate = opts?.refNowDate ?? new Date();
  const nowJd = nowDate.getTime() / 86400000 + 2440587.5;
  const activeMdEndJd = computeActiveMahadashaEndJd(
    planets[1].lon,
    jdUt1,
    nowJd,
  );

  return {
    inputHash,
    planets,
    lagnaSignIndex,
    d1LagnaMargin,
    activeMdEndJd,
    ayanamsa,
    nodeMode,
    engineVersion: ENGINE_VERSION,
    tzdataVersion: tzVer,
    ephemModeUsed,
    fromBundleCache: false,
  };
}
