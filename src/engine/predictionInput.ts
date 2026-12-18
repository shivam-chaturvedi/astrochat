import {
  ALL_D1_TO_D60_ITEMS,
  SIGN_LORDS,
  SIGNS,
} from '../data/astroConstants';
import {
  AiKundliContext,
  ComputedDivisionalChart,
  ComputedKundliBundle,
  ComputedPanchanga,
  GocharaReport,
  KundliProfile,
  PlanetPosition,
  VarshaphalReport,
} from '../types/astro';
import {
  AvailabilityEntry,
  AvailabilityStatus,
  PREDICTION_INPUT_SCHEMA_VERSION,
  PredictionInputPayload,
  SerializedDivisionalChartEntry,
} from '../types/prediction';
import {
  computeVargaLagnaMargins,
  ENGINE_VERSION,
} from '../services/nativeEngine';
import {
  dateToJd,
  jdToDate,
  parseBirthDateString,
  parseBirthTimeString,
  resolveUncertaintyMinutes,
} from '../utils/timeNormalization';
import { nakshatraOf, norm360, shortestArc, signName, signOf } from './core';
import {
  DAYS_PER_SAVANA_YEAR,
  resolveVimshottariForTargetDate,
} from './dasha/vimshottari';
import { getPanchadhaRelation } from './dignities';
import { houseOfLongitudeCusps } from './kp';
import { ensureFullPredictionBundle, PAYLOAD_EAGER_VARGAS } from './kundliEngine';
import { SignIngressEvent, StationEvent } from './transitEvents';
import { computeVargaLongitude } from './vargas';

const SIGN_NAME_TO_INDEX: Record<string, number> = Object.fromEntries(
  SIGNS.map((s, i) => [s.toLowerCase(), i]),
);

const ABBR_TO_NAME: Record<string, string> = {
  Su: 'Sun',
  Mo: 'Moon',
  Ma: 'Mars',
  Me: 'Mercury',
  Ju: 'Jupiter',
  Ve: 'Venus',
  Sa: 'Saturn',
  Ra: 'Rahu',
  Ke: 'Ketu',
};

function stableSerialize(val: unknown): string {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return '[' + val.map(stableSerialize).join(',') + ']';
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys
      .filter(k => obj[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + stableSerialize(obj[k]))
      .join(',') +
    '}'
  );
}

/**
 * Pure deterministic 128-bit digest (dual FNV-1a passes) compatible with both Hermes and Jest.
 */
export function computeCanonicalPayloadDigest(objWithoutHash: unknown): string {
  const s = stableSerialize(objWithoutHash);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `fnv128:${hex1}${hex2}`;
}

export function stableStringifyPayload(payload: PredictionInputPayload): string {
  return stableSerialize(payload);
}

function degToSignBoundary(lonDeg: number): number {
  const d = norm360(lonDeg) % 30;
  return Math.min(d, 30 - d);
}

function degToD30Boundary(lonDeg: number): number {
  const n = norm360(lonDeg);
  const s = signOf(n);
  const d = n % 30;
  const edges = s % 2 === 0 ? [0, 5, 10, 18, 25, 30] : [0, 5, 12, 20, 25, 30];
  let best = 30;
  for (const e of edges) {
    best = Math.min(best, Math.abs(d - e));
  }
  return best;
}

function degToVargaBoundary(lonDeg: number, vargaNum: number): number {
  if (vargaNum === 1) return degToSignBoundary(lonDeg);
  if (vargaNum === 30) return degToD30Boundary(lonDeg);
  const d = norm360(lonDeg) % 30;
  const span = 30 / vargaNum;
  const rem = d % span;
  return Math.min(rem, span - rem);
}

function computeBodyMarginMinutes(
  degDist: number,
  speedLonDegPerDay: number,
): number {
  const absSpeedPerMin = Math.max(Math.abs(speedLonDegPerDay) / 1440, 0.02 / 1440);
  return Number(Math.min(1_000_000, degDist / absSpeedPerMin).toFixed(2));
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function normalizeBirthDateIso(str: string): string {
  const p = parseBirthDateString(str);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function normalizeBirthTimeIso(str: string): string {
  const t = parseBirthTimeString(str);
  return `${pad2(t.hour)}:${pad2(t.minute)}:${pad2(t.second)}`;
}

export interface BuildPredictionPayloadParams {
  profile: KundliProfile;
  bundle: ComputedKundliBundle;
  gochara?: GocharaReport | null;
  varshaphal?: VarshaphalReport | null;
  transitIngresses?: SignIngressEvent[] | null;
  transitStations?: StationEvent[] | null;
  todayPanchanga?: ComputedPanchanga | null;
  targetDate?: Date;
  observerLocation?: { latitude: number; longitude: number; timezoneIana: string };
  vargaScope?: 'd1_to_d16_plus_classical' | 'all_d1_to_d60';
}

export function buildPredictionInputPayload(
  params: BuildPredictionPayloadParams,
): PredictionInputPayload {
  const {
    profile,
    bundle,
    gochara = null,
    todayPanchanga = null,
    targetDate = new Date(),
    observerLocation,
    vargaScope = 'd1_to_d16_plus_classical',
  } = params;

  const targetJdUt1 = dateToJd(targetDate);
  const targetYear = targetDate.getUTCFullYear();
  const varshaphalYear = params.varshaphal?.solarReturnYear ?? targetYear;

  // Trigger all lazy modules and requested Vargas cleanly on bundle
  ensureFullPredictionBundle(bundle, profile, {
    vargaScope,
    varshaphalYear,
  });

  const resolvedVarshaphal = params.varshaphal ?? bundle.varshaphal ?? null;
  const margins = bundle.timeMeta.marginsMinutes;
  const confidence = profile.birthTimeConfidence ?? 'exact';
  const uncertaintyMinutes = resolveUncertaintyMinutes(
    confidence,
    profile.birthTimeUncertaintyMinutes,
  );

  // D1 Lagna & House-Frame certainty
  const d1KnownTime = confidence !== 'unknown';
  const natalHouseFrameReliable =
    d1KnownTime && uncertaintyMinutes <= margins.d1Lagna;

  // Compute exact per-Varga Ascendant margins for every requested Varga
  const requestedVargas =
    vargaScope === 'all_d1_to_d60'
      ? Array.from({ length: 60 }, (_, idx) => idx + 1)
      : PAYLOAD_EAGER_VARGAS;

  const extraVargas = requestedVargas.filter(
    v => v !== 1 && v !== 9 && v !== 10 && v !== 60,
  );
  const vargaMarginMap: Record<
    number,
    {
      key: 'd1Lagna' | 'd9Lagna' | 'd10Lagna' | 'd60Lagna' | 'vargaAscendantBoundary';
      margin: number | null;
      source: 'cpp_exact_bisection' | 'varga_boundary_bisection' | 'unmeasured';
    }
  > = {
    1: { key: 'd1Lagna', margin: margins.d1Lagna, source: 'cpp_exact_bisection' },
    9: { key: 'd9Lagna', margin: margins.d9Lagna, source: 'cpp_exact_bisection' },
    10: { key: 'd10Lagna', margin: margins.d10Lagna, source: 'cpp_exact_bisection' },
    60: { key: 'd60Lagna', margin: margins.d60Lagna, source: 'cpp_exact_bisection' },
  };

  if (extraVargas.length > 0) {
    try {
      const exactArr = computeVargaLagnaMargins({
        jdUt1: bundle.timeMeta.jdUt1,
        ayanamsa: profile.settings?.ayanamsa ?? 'lahiri',
        latitude: profile.latitude,
        longitude: profile.longitude,
        vargaNumbers: extraVargas,
      });
      extraVargas.forEach((vNum, idx) => {
        const val = exactArr[idx];
        vargaMarginMap[vNum] = {
          key: 'vargaAscendantBoundary',
          margin: Number.isFinite(val) ? Number(val.toFixed(2)) : null,
          source: Number.isFinite(val) ? 'varga_boundary_bisection' : 'unmeasured',
        };
      });
    } catch {
      for (const vNum of extraVargas) {
        vargaMarginMap[vNum] = {
          key: 'vargaAscendantBoundary',
          margin: null,
          source: 'unmeasured',
        };
      }
    }
  }

  // Evaluate D9 planet reliability first so D1 planetaryPositions[].isVargottama respects it
  const d9Chart = bundle.divisionalCharts.D9;

  // Build planetaryPositions with per-planet uncertainty separation
  const planetaryPositions: PredictionInputPayload['planetaryPositions'] =
    bundle.planets.map(p => {
      const sDist = degToSignBoundary(p.lon);
      const nak = nakshatraOf(p.lon);
      const nakSpan = 360 / 27;
      const nakDist = Math.min(
        nak.degInNakshatra,
        nakSpan - nak.degInNakshatra,
      );
      const padaSpan = nakSpan / 4;
      const padaRem = nak.degInNakshatra % padaSpan;
      const padaDist = Math.min(padaRem, padaSpan - padaRem);

      const signMarginMinutes = computeBodyMarginMinutes(sDist, p.speedLon);
      const nakshatraMarginMinutes =
        p.name === 'Moon'
          ? margins.moonNakshatra
          : computeBodyMarginMinutes(nakDist, p.speedLon);
      const padaMarginMinutes =
        p.name === 'Moon'
          ? margins.moonPada
          : computeBodyMarginMinutes(padaDist, p.speedLon);

      const signReliable = uncertaintyMinutes <= signMarginMinutes;
      const nakshatraReliable = uncertaintyMinutes <= nakshatraMarginMinutes;
      const padaReliable = uncertaintyMinutes <= padaMarginMinutes;
      const wholeSignHouseReliable = natalHouseFrameReliable && signReliable;

      let placidusCuspHouse: number | null = null;
      if (wholeSignHouseReliable && bundle.bhavaCusps.length >= 12) {
        placidusCuspHouse = houseOfLongitudeCusps(p.lon, bundle.bhavaCusps);
      }

      const d9P = d9Chart?.planets.find(dp => dp.name === p.name);
      const d9PlanetMargin = computeBodyMarginMinutes(
        degToVargaBoundary(p.lon, 9),
        p.speedLon,
      );
      const d9PlanetReliable = uncertaintyMinutes <= d9PlanetMargin;
      const isVargottama =
        signReliable && d9PlanetReliable && d9P
          ? d9P.signIndex === p.signIndex
          : null;

      return {
        name: p.name,
        abbr: p.abbr,
        lonDeg: p.lon,
        degInSign: norm360(p.lon) % 30,
        latDeg: p.lat,
        distAu: p.distAu,
        speedLonDegPerDay: p.speedLon,
        signIndex: signReliable ? p.signIndex : null,
        signName: signReliable ? p.sign : null,
        signLord: signReliable ? SIGN_LORDS[p.signIndex] : null,
        wholeSignHouse: wholeSignHouseReliable ? p.house : null,
        placidusCuspHouse,
        nakshatraIndex: nakshatraReliable ? nak.index : null,
        nakshatraName: nakshatraReliable ? p.nakshatra : null,
        nakshatraLord: nakshatraReliable ? p.nakshatraLord : null,
        pada: padaReliable ? p.pada : null,
        isRetrograde: p.isRetrograde,
        isCombust: p.isCombust,
        dignity: signReliable ? p.dignity : null,
        functionalNature: wholeSignHouseReliable ? p.functionalNature : null,
        lordOfHouses: wholeSignHouseReliable ? [...p.lordOfHouses] : null,
        isVargottama,
        uncertainty: {
          signMarginMinutes,
          signReliable,
          nakshatraMarginMinutes,
          nakshatraReliable,
          padaMarginMinutes,
          padaReliable,
          wholeSignHouseReliable,
        },
      };
    });

  // Build houses & natalChart respecting natalHouseFrameReliable
  const lagnaNak = nakshatraOf(bundle.lagnaLon);
  const wholeSignHouseLords = natalHouseFrameReliable
    ? Array.from({ length: 12 }, (_, idx) => {
        const sIdx = (bundle.lagnaSignIndex + idx) % 12;
        return {
          house: idx + 1,
          signIndex: sIdx,
          signName: signName(sIdx),
          lordPlanet: SIGN_LORDS[sIdx],
        };
      })
    : null;

  const houseOccupantsWholeSign: Record<number, string[]> | null =
    natalHouseFrameReliable
      ? (() => {
          const map: Record<number, string[]> = {};
          for (let h = 1; h <= 12; h++) map[h] = [];
          for (const pp of planetaryPositions) {
            if (pp.wholeSignHouse !== null) {
              map[pp.wholeSignHouse].push(pp.name);
            }
          }
          return map;
        })()
      : null;

  const moonPos = planetaryPositions.find(p => p.name === 'Moon');
  const sunPos = planetaryPositions.find(p => p.name === 'Sun');

  // Build divisionalCharts with separate Ascendant/House vs Planet Varga-Sign gates
  const divisionalCharts: Record<string, SerializedDivisionalChartEntry> = {};
  const avDivisionalCharts: Record<string, AvailabilityEntry> = {};
  const avDivisionalChartComponents: Record<
    string,
    { ascendantAndHouses: AvailabilityEntry; planetarySigns: AvailabilityEntry }
  > = {};
  const limitations: string[] = [];

  for (const itemMeta of ALL_D1_TO_D60_ITEMS) {
    const vNum = itemMeta.varga;
    const key = itemMeta.id;
    const isIncluded = requestedVargas.includes(vNum);
    const chart: ComputedDivisionalChart | undefined = bundle.divisionalCharts[key];

    if (!isIncluded || !chart) {
      avDivisionalCharts[key] = {
        status: 'lazy_pending',
        sourceModule: 'vargas.ts',
        reason: `Varga ${key} excluded by vargaScope=${vargaScope}`,
      };
      continue;
    }

    const gInfo = vargaMarginMap[vNum] ?? {
      key: 'vargaAscendantBoundary' as const,
      margin: null,
      source: 'unmeasured' as const,
    };
    const ascSuppressed =
      !d1KnownTime ||
      (gInfo.margin === null
        ? uncertaintyMinutes > 0
        : uncertaintyMinutes > gInfo.margin);

    const thresholdReason = !d1KnownTime
      ? `${key} Ascendant/houses suppressed: birth time is unknown`
      : gInfo.margin === null && uncertaintyMinutes > 0
        ? `${key} Ascendant/houses suppressed: boundary margin unmeasured at ±${uncertaintyMinutes}m uncertainty`
        : ascSuppressed
          ? `${key} Ascendant/houses suppressed: uncertainty (${uncertaintyMinutes}m) > ${gInfo.key} margin (${gInfo.margin}m)`
          : `Within ${gInfo.key} margin (${uncertaintyMinutes}m <= ${gInfo.margin}m)`;

    let reliablePlanetsCount = 0;
    const serializedPlanets: SerializedDivisionalChartEntry['planets'] =
      chart.planets.map(cp => {
        const rawPlanet = bundle.planets.find(bp => bp.name === cp.name);
        const speed = rawPlanet?.speedLon ?? 0;
        const pLon = rawPlanet?.lon ?? 0;
        const pMargin = computeBodyMarginMinutes(
          degToVargaBoundary(pLon, vNum),
          speed,
        );
        const pReliable = uncertaintyMinutes <= pMargin;
        if (pReliable) reliablePlanetsCount += 1;

        const fallbackCompute = rawPlanet
          ? computeVargaLongitude(pLon, vNum, chart.methodUsed)
          : null;
        const floatDeg =
          cp.degInSignFloat ?? fallbackCompute?.vargaDegInSign ?? cp.degree + cp.minute / 60;

        return {
          name: cp.name,
          abbr: cp.abbr,
          signIndex: pReliable ? cp.signIndex : null,
          signName: pReliable ? signName(cp.signIndex) : null,
          degInSignFloat: pReliable ? Number(floatDeg.toFixed(4)) : null,
          house: !ascSuppressed && pReliable ? cp.house : null,
          isRetrograde: cp.isRetrograde,
          isCombust: cp.isCombust,
          planetVargaSignMarginMinutes: pMargin,
          planetVargaSignReliable: pReliable,
          suppressedReason: !pReliable
            ? `${cp.name} ${key} cusp margin (${pMargin}m) < uncertainty (${uncertaintyMinutes}m)`
            : undefined,
        };
      });

    const ascStatus: AvailabilityStatus = ascSuppressed
      ? 'suppressed_uncertainty'
      : 'available';
    const plStatus: AvailabilityStatus =
      reliablePlanetsCount === serializedPlanets.length
        ? 'available'
        : reliablePlanetsCount > 0
          ? 'partial'
          : 'suppressed_uncertainty';

    divisionalCharts[key] = {
      vargaNumber: vNum,
      id: key,
      title: chart.title,
      purpose: chart.purpose,
      isClassicalParashara: chart.isClassicalParashara,
      methodUsed: chart.methodUsed,
      houseAssignmentsReliable: !ascSuppressed,
      ascendantUncertaintyGate: {
        requiredMarginKey: gInfo.key,
        exactBoundaryMarginMinutes: gInfo.margin,
        marginSource: gInfo.source,
        suppressed: ascSuppressed,
        thresholdReason,
      },
      componentStatus: {
        ascendantAndHouses: ascStatus,
        planetarySigns: plStatus,
      },
      ascendant: ascSuppressed
        ? null
        : {
            signIndex: chart.ascSignIndex,
            signName: signName(chart.ascSignIndex),
            degInSignFloat: Number(
              (
                chart.ascDegInSignFloat ??
                chart.ascDegree + chart.ascMinute / 60
              ).toFixed(4),
            ),
          },
      planets: serializedPlanets,
    };

    const summaryStatus: AvailabilityStatus =
      ascStatus === 'available' && plStatus === 'available'
        ? 'available'
        : ascStatus === 'suppressed_uncertainty' && plStatus === 'suppressed_uncertainty'
          ? 'suppressed_uncertainty'
          : 'partial';

    avDivisionalCharts[key] = {
      status: summaryStatus,
      sourceModule: 'vargas.ts',
      detail: chart.isClassicalParashara ? undefined : 'cyclic_parivritti_non_bphs',
      reason: ascSuppressed ? thresholdReason : undefined,
    };
    avDivisionalChartComponents[key] = {
      ascendantAndHouses: {
        status: ascStatus,
        sourceModule: 'vargas.ts',
        reason: ascSuppressed ? thresholdReason : undefined,
      },
      planetarySigns: {
        status: plStatus,
        sourceModule: 'vargas.ts',
        detail: `${reliablePlanetsCount}/${serializedPlanets.length} planets within cusp margin`,
      },
    };
  }

  // Authoritative Target-Date Vimshottari resolution
  const vimshottariResolved = resolveVimshottariForTargetDate({
    moonLonSidereal: bundle.planets[1].lon,
    birthJdUt: bundle.timeMeta.jdUt1,
    targetJdUt: targetJdUt1,
  });
  const dashaReliable = uncertaintyMinutes <= margins.dashaLord;
  const vimshottariStatus: AvailabilityStatus =
    vimshottariResolved.cycleRangeStatus === 'pre_birth'
      ? 'failed'
      : dashaReliable
        ? 'available'
        : 'partial';

  const yoginiEntries = bundle.yoginiSummary.map(y => ({
    id: y.id,
    yogini: y.yogini,
    lord: y.lord,
    active: y.active,
    rangeDisplay: y.range,
    startJd: null as number | null,
    endJd: null as number | null,
  }));
  const ashtottariEntries = bundle.ashtottariSummary.map(a => ({
    id: a.id,
    lord: a.lord,
    active: a.active,
    rangeDisplay: a.range,
    startJd: null as number | null,
    endJd: null as number | null,
  }));

  // Separate Yogas vs Doshas cleanly
  const allYogas = bundle.yogasAndDoshas ?? [];
  const yogas = allYogas.filter(
    y => y.category !== 'Dosha' && y.category !== 'Challenging',
  );
  const doshas = allYogas.filter(
    y => y.category === 'Dosha' || y.category === 'Challenging',
  );

  // Build derived relationships (conjunctions w/ orbs, dispositors w/ Panchadha relation, Parivartana exchanges)
  const signBuckets = new Map<number, typeof planetaryPositions>();
  for (const pp of planetaryPositions) {
    if (pp.signIndex === null) continue;
    const arr = signBuckets.get(pp.signIndex) ?? [];
    arr.push(pp);
    signBuckets.set(pp.signIndex, arr);
  }
  const conjunctions: PredictionInputPayload['planetaryRelationships']['conjunctions'] =
    [];
  for (const [sIdx, arr] of Array.from(signBuckets.entries()).sort((a, b) => a[0] - b[0])) {
    if (arr.length < 2) continue;
    const pairs: Array<{ planetA: string; planetB: string; orbDeg: number }> = [];
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const aLon = arr[i].lonDeg ?? 0;
        const bLon = arr[j].lonDeg ?? 0;
        pairs.push({
          planetA: arr[i].name,
          planetB: arr[j].name,
          orbDeg: Number(shortestArc(aLon, bLon).toFixed(2)),
        });
      }
    }
    conjunctions.push({
      signIndex: sIdx,
      signName: signName(sIdx),
      planets: arr.map(x => x.name),
      pairs,
    });
  }

  const planetByName = new Map(planetaryPositions.map(p => [p.name, p]));
  const dispositors: PredictionInputPayload['planetaryRelationships']['dispositors'] =
    [];
  for (const pp of planetaryPositions) {
    if (pp.signIndex === null || !pp.signLord) continue;
    const dPlanet = planetByName.get(pp.signLord);
    if (!dPlanet || dPlanet.signIndex === null) continue;
    dispositors.push({
      planet: pp.name,
      signIndex: pp.signIndex,
      dispositorPlanet: pp.signLord,
      dispositorHouse: dPlanet.wholeSignHouse,
      panchadhaRelation: getPanchadhaRelation(
        pp.name,
        pp.signIndex,
        pp.signLord,
        dPlanet.signIndex,
      ),
    });
  }

  const parivartanaSigns: PredictionInputPayload['planetaryRelationships']['parivartanaSigns'] =
    [];
  for (let i = 0; i < planetaryPositions.length; i++) {
    const a = planetaryPositions[i];
    if (a.signIndex === null || !a.signLord) continue;
    for (let j = i + 1; j < planetaryPositions.length; j++) {
      const b = planetaryPositions[j];
      if (b.signIndex === null || !b.signLord) continue;
      if (a.signLord === b.name && b.signLord === a.name && a.signIndex !== b.signIndex) {
        parivartanaSigns.push({
          planetA: a.name,
          signIndexA: a.signIndex,
          houseA: a.wholeSignHouse,
          planetB: b.name,
          signIndexB: b.signIndex,
          houseB: b.wholeSignHouse,
        });
      }
    }
  }

  // Gochara & transitEvents
  const gocharaSection: PredictionInputPayload['gochara'] = gochara
    ? (() => {
        const parsedGocharaMs = Date.parse(gochara.computedAtIso);
        const refJd = Number.isFinite(parsedGocharaMs)
          ? dateToJd(new Date(parsedGocharaMs))
          : targetJdUt1;
        return {
          referenceUtcIso: Number.isFinite(parsedGocharaMs)
            ? new Date(parsedGocharaMs).toISOString()
            : targetDate.toISOString(),
          referenceJdUt1: refJd,
          observerLocation: observerLocation ?? {
            latitude: profile.latitude,
            longitude: profile.longitude,
            timezoneIana: profile.timezone,
          },
          tarabala: gochara.tarabala,
          chandrabala: gochara.chandrabala,
          sadeSati: gochara.sadeSati,
          saturnPhase: gochara.saturnPhase ?? null,
          transits: gochara.transits,
        };
      })()
    : null;

  const moonSignIndex = moonPos?.signIndex ?? null;
  const transitEventsSection: PredictionInputPayload['transitEvents'] =
    params.transitIngresses || params.transitStations
      ? {
          windowDays: 450,
          ingresses: (params.transitIngresses ?? []).map(ing => ({
            planet: ing.planet,
            jdUt1: ing.jdUt1,
            utcIso: jdToDate(ing.jdUt1).toISOString(),
            fromSignIndex: ing.fromSignIndex,
            toSignIndex: ing.toSignIndex,
            houseFromMoon:
              moonSignIndex !== null
                ? ((ing.toSignIndex - moonSignIndex + 12) % 12) + 1
                : null,
            direction: ing.direction,
          })),
          stations: (params.transitStations ?? []).map(st => ({
            planet: st.planet,
            stationKind: st.stationKind,
            jdUt1: st.jdUt1,
            utcIso: jdToDate(st.jdUt1).toISOString(),
            signIndex: st.signIndex,
            degreeInSign: st.degreeInSign,
          })),
        }
      : null;

  // Assemble limitations honestly
  if (!natalHouseFrameReliable) {
    limitations.push(
      d1KnownTime
        ? `D1 House Frame suppressed: uncertainty (${uncertaintyMinutes}m) exceeds D1 Lagna margin (${margins.d1Lagna}m); planetary sign placements remain preserved.`
        : 'D1 House Frame suppressed: birth time is unknown; planetary sign placements remain preserved where stable.',
    );
  }
  const suppressedVargaList = Object.values(divisionalCharts)
    .filter(v => !v.houseAssignmentsReliable)
    .map(v => v.id);
  if (suppressedVargaList.length > 0) {
    limitations.push(
      `Varga Ascendant/houses suppressed for [${suppressedVargaList.join(', ')}]; reliable planetary Varga signs are retained individually.`,
    );
  }
  if (!dashaReliable) {
    limitations.push(
      `Vimshottari Moon Nakshatra boundary margin (${margins.dashaLord}m) < birth-time uncertainty (${uncertaintyMinutes}m).`,
    );
  }
  limitations.push(
    'D13-D15 use Parivritti cyclic harmonic method (excluded from classical Parashari rules).',
    'Yogini and Ashtottari summaries have status "partial" (no numeric startJd/endJd bounds).',
    'Inactive Vimshottari Mahadashas carry expansionDepth: 2 (MD->AD only); targetDate active Mahadasha carries expansionDepth: 5.',
  );

  const partialBodyCount = planetaryPositions.filter(
    p => !p.uncertainty.signReliable,
  ).length;

  const basePayload: Omit<PredictionInputPayload, 'payloadHash'> = {
    schemaVersion: PREDICTION_INPUT_SCHEMA_VERSION,
    sourceMode: 'full_bundle',
    calculationMeta: {
      engineVersion: ENGINE_VERSION,
      swephVersion: bundle.timeMeta.swephVersion,
      tzdataVersion: bundle.timeMeta.tzdataVersion,
      ephemModeUsed: bundle.timeMeta.ephemModeUsed,
      ayanamsaSystem: profile.settings?.ayanamsa ?? 'lahiri',
      ayanamsaDeg: bundle.timeMeta.ayanamsaDeg,
      nodeMode: profile.settings?.nodeMode ?? 'mean',
      houseSystemNatal: 'whole_sign',
      houseSystemCusps: 'placidus',
      vimshottariYearDays: DAYS_PER_SAVANA_YEAR,
      vargaScope,
      computedAtUtcIso: new Date(bundle.computedAtMs).toISOString(),
      targetQueryUtcIso: targetDate.toISOString(),
      targetQueryJdUt1: targetJdUt1,
    },
    birthData: {
      dateNormalizedIso: normalizeBirthDateIso(profile.dateOfBirth),
      timeNormalizedIso: normalizeBirthTimeIso(profile.timeOfBirth),
      latitude: profile.latitude,
      longitude: profile.longitude,
      timezoneIana: profile.timezone,
      tzOffsetMinutes: bundle.timeMeta.tzOffsetMin,
      dstStatus: bundle.timeMeta.dstStatus,
      isHistoricalPre1950India: bundle.timeMeta.isHistoricalPre1950India,
      utcISO: bundle.timeMeta.utcISO,
      jdUt1: bundle.timeMeta.jdUt1,
      jdTt: bundle.timeMeta.jdTt,
      deltaTSec: bundle.timeMeta.deltaTSec,
    },
    houses: {
      natalHouseFrameReliable,
      ascendant: natalHouseFrameReliable
        ? {
            lonDeg: bundle.lagnaLon,
            signIndex: bundle.lagnaSignIndex,
            signName: bundle.lagnaSign,
            degInSign: norm360(bundle.lagnaLon) % 30,
            nakshatraIndex: lagnaNak.index,
            nakshatraName: lagnaNak.name,
            nakshatraLord: lagnaNak.lord,
            pada: lagnaNak.pada,
          }
        : null,
      mcLonDeg: natalHouseFrameReliable ? bundle.mcLon : null,
      bhavaCuspsPlacidusDeg: natalHouseFrameReliable
        ? [...bundle.bhavaCusps]
        : null,
      wholeSignHouseLords,
    },
    natalChart: {
      ayanamsaDeg: bundle.timeMeta.ayanamsaDeg,
      lagnaSignIndex: natalHouseFrameReliable ? bundle.lagnaSignIndex : null,
      moonSignIndex: moonPos?.signIndex ?? null,
      sunSignIndex: sunPos?.signIndex ?? null,
      houseOccupantsWholeSign,
    },
    planetaryPositions,
    divisionalCharts,
    dashaSystems: {
      vimshottari: vimshottariResolved,
      yogini: yoginiEntries,
      ashtottari: ashtottariEntries,
    },
    planetaryStrengths: bundle.shadbala ?? null,
    bhavaBala: bundle.bhavaBala ?? null,
    ashtakavarga: bundle.ashtakavarga
      ? {
          ...bundle.ashtakavarga,
          savByHouse: natalHouseFrameReliable
            ? bundle.ashtakavarga.savByHouse
            : null,
        }
      : null,
    yogas,
    doshas,
    aspects: bundle.aspects ?? null,
    planetaryRelationships: {
      conjunctions,
      dispositors,
      parivartanaSigns,
      jaiminiKarakaStatus: {
        supported: false,
        reason: 'Chara Karakas not yet implemented in src/engine/',
      },
    },
    gochara: gocharaSection,
    transitEvents: transitEventsSection,
    kpData: bundle.kp ?? null,
    varshaphal: resolvedVarshaphal,
    panchanga: {
      birth: { ...bundle.birthPanchanga, locationLabel: 'Omitted (PII-free)' },
      observerCurrent: todayPanchanga
        ? { ...todayPanchanga, locationLabel: 'Omitted (PII-free)' }
        : null,
    },
    timeUncertainty: {
      confidence,
      uncertaintyMinutes,
      marginsMinutes: margins,
      dstStatus: bundle.timeMeta.dstStatus,
      warnings: [...bundle.timeMeta.warnings],
    },
    availability: {
      birthData: { status: 'available', sourceModule: 'kundliEngine.ts' },
      natalChart: {
        status: partialBodyCount === 0 ? 'available' : 'partial',
        sourceModule: 'kundliEngine.ts',
        reason:
          partialBodyCount > 0
            ? `${partialBodyCount} body sign(s) near cusp under birth-time uncertainty`
            : undefined,
      },
      natalHouseFrame: {
        status: natalHouseFrameReliable ? 'available' : 'suppressed_uncertainty',
        sourceModule: 'kundliEngine.ts',
        reason: natalHouseFrameReliable
          ? undefined
          : `uncertainty (${uncertaintyMinutes}m) > d1Lagna margin (${margins.d1Lagna}m) or unknown`,
      },
      planetaryPositions: {
        status: partialBodyCount === 0 ? 'available' : 'partial',
        sourceModule: 'kundliEngine.ts',
      },
      divisionalCharts: avDivisionalCharts,
      divisionalChartComponents: avDivisionalChartComponents,
      dashaSystems: {
        vimshottari: {
          status: vimshottariStatus,
          sourceModule: 'dasha/vimshottari.ts',
          depth: ['MD', 'AD', 'PD', 'Sookshma', 'Prana'],
          reason: !dashaReliable
            ? `Nakshatra cusp margin (${margins.dashaLord}m) < uncertainty (${uncertaintyMinutes}m)`
            : vimshottariResolved.cycleRangeStatus === 'pre_birth'
              ? 'Target date precedes birth time'
              : undefined,
        },
        yogini: {
          status: 'partial',
          sourceModule: 'dasha/vimshottari.ts',
          detail: 'display_ranges_only_missing_numeric_jd_bounds',
          reason: 'Yogini summary currently lacks numeric startJd/endJd bounds',
        },
        ashtottari: {
          status: 'partial',
          sourceModule: 'dasha/vimshottari.ts',
          detail: 'display_ranges_only_missing_numeric_jd_bounds',
          reason: 'Ashtottari summary currently lacks numeric startJd/endJd bounds',
        },
      },
      planetaryStrengths: bundle.shadbala
        ? { status: 'available', sourceModule: 'shadbala.ts' }
        : { status: 'failed', sourceModule: 'shadbala.ts', reason: 'Shadbala not computed' },
      bhavaBala: bundle.bhavaBala
        ? natalHouseFrameReliable
          ? { status: 'available', sourceModule: 'shadbala.ts' }
          : { status: 'suppressed_uncertainty', sourceModule: 'shadbala.ts', reason: 'BhavaBala depends on uncertain D1 Lagna' }
        : { status: 'failed', sourceModule: 'shadbala.ts', reason: 'BhavaBala not computed' },
      ashtakavarga: bundle.ashtakavarga
        ? natalHouseFrameReliable
          ? { status: 'available', sourceModule: 'ashtakavarga.ts' }
          : {
              status: 'partial',
              sourceModule: 'ashtakavarga.ts',
              reason: 'Zodiacal BAV available for stable planets; savByHouse requires confirmed D1 Lagna',
            }
        : { status: 'failed', sourceModule: 'ashtakavarga.ts', reason: 'Ashtakavarga not computed' },
      yogasAndDoshas: {
        status: natalHouseFrameReliable ? 'available' : 'partial',
        sourceModule: 'yogas.ts',
        reason: natalHouseFrameReliable
          ? undefined
          : 'House-dependent Yogas/Doshas limited by uncertain D1 Lagna',
      },
      aspects: bundle.aspects
        ? {
            status: natalHouseFrameReliable ? 'available' : 'partial',
            sourceModule: 'aspects.ts',
          }
        : { status: 'failed', sourceModule: 'aspects.ts' },
      planetaryRelationships: {
        status: 'available',
        sourceModule: 'predictionInput.ts',
      },
      gochara: gocharaSection
        ? { status: 'available', sourceModule: 'gochara.ts' }
        : {
            status: 'lazy_pending',
            sourceModule: 'gochara.ts',
            reason: 'Gochara report not passed for this invocation',
          },
      transitEvents: transitEventsSection
        ? { status: 'available', sourceModule: 'transitEvents.ts' }
        : {
            status: 'lazy_pending',
            sourceModule: 'transitEvents.ts',
            reason: 'Upcoming ingress/station scan not provided',
          },
      kpData: bundle.kp
        ? natalHouseFrameReliable
          ? { status: 'available', sourceModule: 'kp.ts' }
          : { status: 'suppressed_uncertainty', sourceModule: 'kp.ts', reason: 'Placidus cusps depend on exact birth time' }
        : { status: 'lazy_pending', sourceModule: 'kp.ts' },
      varshaphal: resolvedVarshaphal
        ? natalHouseFrameReliable
          ? { status: 'available', sourceModule: 'varshaphal.ts' }
          : { status: 'partial', sourceModule: 'varshaphal.ts', reason: 'Solar return instant accurate; Varsha Lagna/Muntha suppressed under D1 Lagna uncertainty' }
        : { status: 'lazy_pending', sourceModule: 'varshaphal.ts', reason: 'Varshaphal outside request year or uncomputed' },
      panchanga: {
        status: 'available',
        sourceModule: 'panchanga.ts',
      },
      jaiminiKarakas: {
        status: 'unsupported',
        sourceModule: 'predictionInput.ts',
        reason: 'Chara Karakas not yet implemented in src/engine/',
      },
    },
    limitations,
  };

  const hashBasis = {
    ...basePayload,
    calculationMeta: {
      ...basePayload.calculationMeta,
      computedAtUtcIso: 'canonical',
    },
  };

  return {
    ...basePayload,
    payloadHash: computeCanonicalPayloadDigest(hashBasis),
  };
}

/**
 * Compatibility Fallback Adapter (`sourceMode: 'ai_context_fallback'`) for standalone AiKundliContext JSON.
 * Never fabricates missing arrays or numeric longitudes/strengths as zero!
 */
export function buildPayloadFromAiContext(params: {
  aiContext: AiKundliContext;
  targetDate?: Date;
}): PredictionInputPayload {
  const { aiContext, targetDate = new Date() } = params;
  const targetJdUt1 = dateToJd(targetDate);
  const margins = aiContext.uncertaintyMarginsMinutes;
  const uncertaintyMinutes = resolveUncertaintyMinutes(aiContext.birthTimeConfidence);
  const lagnaIdx = SIGN_NAME_TO_INDEX[aiContext.lagnaSign.toLowerCase()] ?? null;
  const moonIdx = SIGN_NAME_TO_INDEX[aiContext.moonSign.toLowerCase()] ?? null;
  const sunIdx = SIGN_NAME_TO_INDEX[aiContext.sunSign.toLowerCase()] ?? null;
  const houseReliable =
    aiContext.birthTimeConfidence !== 'unknown' &&
    uncertaintyMinutes <= margins.d1Lagna &&
    lagnaIdx !== null;

  const houseOccupantsWholeSign: Record<number, string[]> | null = houseReliable
    ? (() => {
        const m: Record<number, string[]> = {};
        for (let h = 1; h <= 12; h++) m[h] = [];
        for (const p of aiContext.planetsSummary) {
          const fullName = ABBR_TO_NAME[p.abbr] ?? p.abbr;
          if (p.house >= 1 && p.house <= 12) m[p.house].push(fullName);
        }
        return m;
      })()
    : null;

  const planetaryPositions: PredictionInputPayload['planetaryPositions'] =
    aiContext.planetsSummary.map(p => {
      const fullName = ABBR_TO_NAME[p.abbr] ?? p.abbr;
      const sIdx = SIGN_NAME_TO_INDEX[p.sign.toLowerCase()] ?? null;
      return {
        name: fullName,
        abbr: p.abbr,
        lonDeg: null,
        degInSign: null,
        latDeg: null,
        distAu: null,
        speedLonDegPerDay: null,
        signIndex: sIdx,
        signName: sIdx !== null ? signName(sIdx) : p.sign,
        signLord: sIdx !== null ? SIGN_LORDS[sIdx] : null,
        wholeSignHouse: houseReliable ? p.house : null,
        placidusCuspHouse: null,
        nakshatraIndex: null,
        nakshatraName: p.nakshatra,
        nakshatraLord: null,
        pada: null,
        isRetrograde: p.retrograde,
        isCombust: p.combust,
        dignity: (p.dignity as PlanetPosition['dignity']) ?? null,
        functionalNature: null,
        lordOfHouses: null,
        isVargottama: aiContext.vargaHighlights.vargottamaPlanets.includes(fullName),
        uncertainty: {
          signMarginMinutes: null,
          signReliable: sIdx !== null,
          nakshatraMarginMinutes:
            fullName === 'Moon' ? margins.moonNakshatra : null,
          nakshatraReliable:
            fullName === 'Moon'
              ? uncertaintyMinutes <= margins.moonNakshatra
              : true,
          padaMarginMinutes: fullName === 'Moon' ? margins.moonPada : null,
          padaReliable:
            fullName === 'Moon' ? uncertaintyMinutes <= margins.moonPada : true,
          wholeSignHouseReliable: houseReliable,
        },
      };
    });

  // Parse MD/AD/PD labels safely if present in "Saturn MD / Sun AD / Ketu PD"
  const dashaParts = aiContext.currentDashaChain
    .split('/')
    .map(s => s.trim().replace(/\s+(MD|AD|PD)$/i, ''));

  const yogas = aiContext.activeYogas.map((name, i) => ({
    id: `fallback-yoga-${i}`,
    name,
    category: 'Benefic Yoga' as const,
    present: true,
    statusLabel: 'Active',
    statusTone: 'good' as const,
    involvedPlanets: [],
    summary: `${name} reported in AiKundliContext summary.`,
    conditionsChecked: ['Provided via fallback AiKundliContext'],
  }));

  const doshas = aiContext.activeDoshas.map((name, i) => ({
    id: `fallback-dosha-${i}`,
    name,
    category: 'Dosha' as const,
    present: true,
    cancelled: false,
    statusLabel: 'Reported',
    statusTone: 'warn' as const,
    involvedPlanets: [],
    summary: `${name} reported in AiKundliContext summary (cancellations omitted in fallback).`,
    conditionsChecked: ['Provided via fallback AiKundliContext'],
  }));

  const omitted = (mod: string, reason: string): AvailabilityEntry => ({
    status: 'omitted_in_source',
    sourceModule: mod,
    reason,
  });

  const basePayload: Omit<PredictionInputPayload, 'payloadHash'> = {
    schemaVersion: PREDICTION_INPUT_SCHEMA_VERSION,
    sourceMode: 'ai_context_fallback',
    calculationMeta: {
      engineVersion: ENGINE_VERSION,
      swephVersion: 'unknown_fallback',
      tzdataVersion: 'unknown_fallback',
      ephemModeUsed: 'SEFLG_MOSEPH',
      ayanamsaSystem: aiContext.ayanamsaSystem,
      ayanamsaDeg: 0,
      nodeMode: 'mean',
      houseSystemNatal: 'whole_sign',
      houseSystemCusps: 'placidus',
      vimshottariYearDays: DAYS_PER_SAVANA_YEAR,
      vargaScope: 'd1_to_d16_plus_classical',
      computedAtUtcIso: targetDate.toISOString(),
      targetQueryUtcIso: targetDate.toISOString(),
      targetQueryJdUt1: targetJdUt1,
    },
    birthData: {
      dateNormalizedIso: 'omitted_in_fallback',
      timeNormalizedIso: 'omitted_in_fallback',
      latitude: null,
      longitude: null,
      timezoneIana: null,
      tzOffsetMinutes: null,
      dstStatus: 0,
      isHistoricalPre1950India: false,
      utcISO: null,
      jdUt1: null,
      jdTt: null,
      deltaTSec: null,
    },
    houses: {
      natalHouseFrameReliable: houseReliable,
      ascendant: null,
      mcLonDeg: null,
      bhavaCuspsPlacidusDeg: null,
      wholeSignHouseLords:
        houseReliable && lagnaIdx !== null
          ? Array.from({ length: 12 }, (_, idx) => {
              const sIdx = (lagnaIdx + idx) % 12;
              return {
                house: idx + 1,
                signIndex: sIdx,
                signName: signName(sIdx),
                lordPlanet: SIGN_LORDS[sIdx],
              };
            })
          : null,
    },
    natalChart: {
      ayanamsaDeg: 0,
      lagnaSignIndex: houseReliable ? lagnaIdx : null,
      moonSignIndex: moonIdx,
      sunSignIndex: sunIdx,
      houseOccupantsWholeSign,
    },
    planetaryPositions,
    divisionalCharts: {},
    dashaSystems: {
      vimshottari: {
        system: 'vimshottari_120y',
        targetQueryJdUt1: targetJdUt1,
        targetQueryUtcIso: targetDate.toISOString(),
        cycleRangeStatus: 'fallback_labels_only',
        cycleIndex: 0,
        activeChainAtTarget: dashaParts[0]
          ? {
              md: dashaParts[0],
              ad: dashaParts[1] ?? dashaParts[0],
              pd: dashaParts[2] ?? dashaParts[1] ?? dashaParts[0],
              sd: null,
              prana: null,
              mdStartJd: null,
              mdEndJd: null,
              adStartJd: null,
              adEndJd: null,
              pdStartJd: null,
              pdEndJd: null,
              sdStartJd: null,
              sdEndJd: null,
              pranaStartJd: null,
              pranaEndJd: null,
              mdStartUtcIso: null,
              mdEndUtcIso: null,
              adStartUtcIso: null,
              adEndUtcIso: null,
              pdStartUtcIso: null,
              pdEndUtcIso: null,
              sdStartUtcIso: null,
              sdEndUtcIso: null,
              pranaStartUtcIso: null,
              pranaEndUtcIso: null,
              mdDurationDays: null,
              adDurationDays: null,
              pdDurationDays: null,
              sdDurationDays: null,
              pranaDurationDays: null,
              mdRemainingDays: null,
              adRemainingDays: null,
              pdRemainingDays: null,
              sdRemainingDays: null,
              pranaRemainingDays: null,
            }
          : null,
        mahadashas: [],
        upcomingTransitions: [],
      },
      yogini: [],
      ashtottari: [],
    },
    planetaryStrengths: null,
    bhavaBala: null,
    ashtakavarga: null,
    yogas,
    doshas,
    aspects: null,
    planetaryRelationships: {
      conjunctions: [],
      dispositors: [],
      parivartanaSigns: [],
      jaiminiKarakaStatus: {
        supported: false,
        reason: 'Chara Karakas not yet implemented in src/engine/',
      },
    },
    gochara: null,
    transitEvents: null,
    kpData: null,
    varshaphal: null,
    panchanga: null,
    timeUncertainty: {
      confidence: aiContext.birthTimeConfidence,
      uncertaintyMinutes,
      marginsMinutes: margins,
      dstStatus: 0,
      warnings: aiContext.sensitivityWarning ? [aiContext.sensitivityWarning] : [],
    },
    availability: {
      birthData: omitted('aiContext.ts', 'Birth coordinates/time omitted from PII-stripped AiKundliContext'),
      natalChart: { status: 'partial', sourceModule: 'aiContext.ts', detail: 'Sign names & integer houses only; numeric longitudes omitted' },
      natalHouseFrame: houseReliable
        ? { status: 'partial', sourceModule: 'aiContext.ts', detail: 'Derived whole-sign lords only; Ascendant DMS omitted from numeric lon' }
        : { status: 'suppressed_uncertainty', sourceModule: 'aiContext.ts', reason: 'Birth time unknown or exceeds D1 Lagna margin' },
      planetaryPositions: { status: 'partial', sourceModule: 'aiContext.ts', detail: 'Summary signs/houses/dignities only; numeric longitudes/speeds omitted' },
      divisionalCharts: {
        D9: {
          status:
            aiContext.birthTimeConfidence !== 'unknown' &&
            uncertaintyMinutes <= margins.d9Lagna
              ? 'partial'
              : 'suppressed_uncertainty',
          sourceModule: 'aiContext.ts',
          detail: 'D9 Ascendant sign only in AiKundliContext fallback; planet placements omitted',
        },
        D10: {
          status:
            aiContext.birthTimeConfidence !== 'unknown' &&
            uncertaintyMinutes <= margins.d10Lagna
              ? 'partial'
              : 'suppressed_uncertainty',
          sourceModule: 'aiContext.ts',
          detail: 'D10 Ascendant sign only in AiKundliContext fallback; planet placements omitted',
        },
      },
      divisionalChartComponents: {
        D9: {
          ascendantAndHouses: {
            status:
              aiContext.birthTimeConfidence !== 'unknown' &&
              uncertaintyMinutes <= margins.d9Lagna
                ? 'partial'
                : 'suppressed_uncertainty',
            sourceModule: 'aiContext.ts',
          },
          planetarySigns: omitted(
            'aiContext.ts',
            'D9 planetary placements omitted from AiKundliContext',
          ),
        },
        D10: {
          ascendantAndHouses: {
            status:
              aiContext.birthTimeConfidence !== 'unknown' &&
              uncertaintyMinutes <= margins.d10Lagna
                ? 'partial'
                : 'suppressed_uncertainty',
            sourceModule: 'aiContext.ts',
          },
          planetarySigns: omitted(
            'aiContext.ts',
            'D10 planetary placements omitted from AiKundliContext',
          ),
        },
      },
      dashaSystems: {
        vimshottari: { status: 'partial', sourceModule: 'aiContext.ts', detail: 'Summary MD/AD/PD labels only; start/end JDs & future transitions omitted' },
        yogini: omitted('aiContext.ts', 'Omitted from AiKundliContext'),
        ashtottari: omitted('aiContext.ts', 'Omitted from AiKundliContext'),
      },
      planetaryStrengths: omitted('aiContext.ts', 'Shadbala array omitted from AiKundliContext'),
      bhavaBala: omitted('aiContext.ts', 'BhavaBala array omitted from AiKundliContext'),
      ashtakavarga: omitted('aiContext.ts', 'Ashtakavarga BAV/SAV matrices omitted from AiKundliContext'),
      yogasAndDoshas: { status: 'partial', sourceModule: 'aiContext.ts', detail: 'Yoga/Dosha names only; cancellation details omitted' },
      aspects: omitted('aiContext.ts', 'Aspects omitted from AiKundliContext'),
      planetaryRelationships: omitted('aiContext.ts', 'Exact orbs/dispositors require full longitudes'),
      gochara: omitted('aiContext.ts', '9-body Gochara array omitted from AiKundliContext'),
      transitEvents: omitted('aiContext.ts', '450d ingress/station timelines omitted from AiKundliContext'),
      kpData: omitted('aiContext.ts', 'KP cusps omitted from AiKundliContext'),
      varshaphal: omitted('aiContext.ts', 'Varshaphal omitted from AiKundliContext'),
      panchanga: omitted('aiContext.ts', 'Panchanga omitted from AiKundliContext'),
      jaiminiKarakas: {
        status: 'unsupported',
        sourceModule: 'predictionInput.ts',
        reason: 'Chara Karakas not yet implemented in src/engine/',
      },
    },
    limitations: [
      'Running in AiKundliContext compatibility fallback mode: full longitudes, Shadbala, BhavaBala, SAV/BAV, Varga planet placements, 9-planet Gochara, and Dasha transition dates are omitted_in_source.',
    ],
  };

  const hashBasis = {
    ...basePayload,
    calculationMeta: {
      ...basePayload.calculationMeta,
      computedAtUtcIso: 'canonical',
    },
  };

  return {
    ...basePayload,
    payloadHash: computeCanonicalPayloadDigest(hashBasis),
  };
}
