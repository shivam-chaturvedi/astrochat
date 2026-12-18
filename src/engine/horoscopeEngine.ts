import { PLANET_NAMES } from '../data/astroConstants';
import {
  AshtakavargaMatrix,
  AyanamsaSystem,
  ComputedKundliBundle,
  DashaTransitionItem,
  GocharaReport,
  KundliProfile,
  NodeMode,
  PlanetPosition,
} from '../types/astro';
import {
  HoroscopeCategoryId,
  HoroscopeCategoryReport,
  HoroscopeDailyPanchangaBlock,
  HoroscopeFactor,
  HoroscopeHorizon,
  HoroscopeOverviewReport,
  HoroscopeSolarReturnCard,
  HoroscopeWeekMode,
  ObserverLocation,
  PanchangaCautionSpan,
} from '../types/horoscope';
import {
  computeInstantPositions,
  computeVedicDayBounds,
  ENGINE_VERSION,
  getEngineRuntimeMeta,
  resolveJdToLocal,
  resolveUtcToLocal,
} from '../services/nativeEngine';
import { jdToDate, resolveUncertaintyMinutes } from '../utils/timeNormalization';
import { nakshatraOf, norm360, signName, signOf } from './core';
import { computeAshtakavarga } from './ashtakavarga';
import { computeGrahaDrishtiStrength } from './aspects';
import { evaluateGocharaBodies, computeGocharaReport } from './gochara';
import { computeTodayPanchanga } from './kundliEngine';
import { computeVarshaphal } from './varshaphal';
import {
  chunkedTransitScan,
  findMoonSignAndNakshatraCrossings,
  findSignIngressesInWindow,
  MAX_ROOT_ITERATIONS,
  ROOT_BRACKET_TOLERANCE_DAYS,
  SignIngressEvent,
  StationEvent,
  TransitScanSample,
} from './transitEvents';
import {
  computeDualLordRelevance,
  computeSlotANatalFactors,
  computeSlotBDashaFactors,
  evaluateBirthUncertainty,
} from './horoscopePromise';
import {
  computeBavTransitEffect,
  computeOverallHorizonScore,
  scoreHoroscopeCategory,
} from './horoscopeCategories';
import { buildOverallNarrative, HOROSCOPE_DISCLAIMER } from './horoscopeNarrative';

export const HOROSCOPE_SCHEMA_VERSION = 1;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const ALL_CATEGORIES: HoroscopeCategoryId[] = [
  'career',
  'finance',
  'relationships',
  'health',
];
const RIKTA_NUMBERS = new Set([4, 9, 14]);
const VISHTI_KARANA_INDICES = new Set([7, 14, 21, 28, 35, 42, 49, 56]);
const FAVORABLE_TARAS = new Set([2, 4, 6, 8, 9]);
const TITHI_NAMES_15 = [
  'Pratipada',
  'Dwitiya',
  'Tritiya',
  'Chaturthi',
  'Panchami',
  'Shashthi',
  'Saptami',
  'Ashtami',
  'Navami',
  'Dashami',
  'Ekadashi',
  'Dwadashi',
  'Trayodashi',
  'Chaturdashi',
  'Purnima',
];
const FAST_PLANETS_SET = new Set(['Sun', 'Mars', 'Mercury', 'Venus']);
const SLOW_PLANETS = ['Jupiter', 'Saturn', 'Rahu', 'Ketu'];
const MACRO_TRANSIT_PLANETS = ['Sun', 'Mars', 'Jupiter', 'Saturn', 'Rahu', 'Ketu'];

export function buildHoroscopeRuleVariantHash(): string {
  return 'rk3611_v113_tara1m_ch13671011_dl_eq_heur_v1';
}

export function buildHoroscopeCacheKey(params: {
  inputHash: string;
  horizon: HoroscopeHorizon;
  weekMode: HoroscopeWeekMode;
  periodKey: string;
  varshaYear?: number | string;
  observer: ObserverLocation;
  sunriseFlags: 0 | 768;
  minPanchangaOverlapMinutes: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  houseSystem: string;
  ephemModeUsed: string;
}): string {
  const obsPlaceKey = `${params.observer.latitude.toFixed(4)},${params.observer.longitude.toFixed(4)}`;
  return [
    `v${HOROSCOPE_SCHEMA_VERSION}`,
    params.inputHash,
    params.horizon,
    params.weekMode,
    params.periodKey,
    params.varshaYear ?? 'none',
    obsPlaceKey,
    params.observer.timezone,
    String(params.sunriseFlags),
    String(params.minPanchangaOverlapMinutes),
    buildHoroscopeRuleVariantHash(),
    ENGINE_VERSION,
    getEngineRuntimeMeta().tzdataVersion,
    params.ephemModeUsed,
    params.ayanamsa,
    params.nodeMode,
    params.houseSystem,
  ].join('|');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addCivilDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

/** ISO day of week: 1 = Monday .. 7 = Sunday */
function isoDayOfWeek(year: number, month: number, day: number): number {
  const dow = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

function formatIsoDate(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function formatPrettyDate(y: number, m: number, d: number): string {
  return `${pad2(d)} ${MONTHS_SHORT[Math.max(0, Math.min(11, m - 1))]} ${y}`;
}

function formatJdDateTimeLocal(jdUt1: number, ianaTimezone: string): string {
  const loc = resolveJdToLocal(jdUt1, ianaTimezone);
  return `${formatPrettyDate(loc.year, loc.month, loc.day)} · ${pad2(loc.hour)}:${pad2(loc.minute)}`;
}

function formatJdClockLocal(jdUt1: number, ianaTimezone: string): string {
  const loc = resolveJdToLocal(jdUt1, ianaTimezone);
  return `${pad2(loc.hour)}:${pad2(loc.minute)}`;
}

export interface HorizonPeriodBounds {
  periodKey: string;
  periodLabel: string;
  startDate: { year: number; month: number; day: number };
  endDate: { year: number; month: number; day: number }; // half-open civil date boundary
  startJd: number;
  endJd: number;
  dayCount: number;
  dayBoundsList: Array<{
    date: { year: number; month: number; day: number };
    dateStr: string;
    boundaryStartJd: number;
    boundaryEndJd: number;
    sunriseJd: number | null;
    sunsetJd: number | null;
    solarDayStatus: 'astronomical' | 'polar_midnight_sun' | 'polar_night';
  }>;
}

export function resolveHorizonPeriodBounds(params: {
  horizon: HoroscopeHorizon;
  weekMode: HoroscopeWeekMode;
  refDate: Date;
  observer: ObserverLocation;
  sunriseFlags: 0 | 768;
}): HorizonPeriodBounds {
  const { horizon, weekMode, refDate, observer, sunriseFlags } = params;
  const refLocal = resolveUtcToLocal(
    Math.floor(refDate.getTime() / 1000),
    observer.timezone,
  );
  const { year, month, day } = refLocal;

  if (horizon === 'day') {
    const b = computeVedicDayBounds(
      year,
      month,
      day,
      observer.timezone,
      observer.latitude,
      observer.longitude,
      sunriseFlags,
    );
    const nextD = addCivilDays(year, month, day, 1);
    const dateStr = formatIsoDate(year, month, day);
    return {
      periodKey: dateStr,
      periodLabel: formatPrettyDate(year, month, day),
      startDate: { year, month, day },
      endDate: nextD,
      startJd: b.boundaryStartJd,
      endJd: b.boundaryEndJd,
      dayCount: 1,
      dayBoundsList: [
        {
          date: { year, month, day },
          dateStr,
          boundaryStartJd: b.boundaryStartJd,
          boundaryEndJd: b.boundaryEndJd,
          sunriseJd: b.sunriseJd,
          sunsetJd: b.sunsetJd,
          solarDayStatus: b.solarDayStatus,
        },
      ],
    };
  }

  if (horizon === 'week') {
    const dow = isoDayOfWeek(year, month, day);
    const startOffset = weekMode === 'iso_mon' ? -(dow - 1) : 0;
    const startDate = addCivilDays(year, month, day, startOffset);
    const endDate = addCivilDays(startDate.year, startDate.month, startDate.day, 7);
    const dayBoundsList: HorizonPeriodBounds['dayBoundsList'] = [];
    for (let i = 0; i < 7; i++) {
      const cur = addCivilDays(startDate.year, startDate.month, startDate.day, i);
      const db = computeVedicDayBounds(
        cur.year,
        cur.month,
        cur.day,
        observer.timezone,
        observer.latitude,
        observer.longitude,
        sunriseFlags,
      );
      dayBoundsList.push({
        date: cur,
        dateStr: formatIsoDate(cur.year, cur.month, cur.day),
        boundaryStartJd: db.boundaryStartJd,
        boundaryEndJd: db.boundaryEndJd,
        sunriseJd: db.sunriseJd,
        sunsetJd: db.sunsetJd,
        solarDayStatus: db.solarDayStatus,
      });
    }
    const lastDayLast = addCivilDays(startDate.year, startDate.month, startDate.day, 6);
    return {
      periodKey: `${formatIsoDate(startDate.year, startDate.month, startDate.day)}_${weekMode === 'iso_mon' ? 'iso7d' : 'roll7d'}`,
      periodLabel: `${formatPrettyDate(startDate.year, startDate.month, startDate.day)} to ${formatPrettyDate(lastDayLast.year, lastDayLast.month, lastDayLast.day)}`,
      startDate,
      endDate,
      startJd: dayBoundsList[0].boundaryStartJd,
      endJd: dayBoundsList[6].boundaryEndJd,
      dayCount: 7,
      dayBoundsList,
    };
  }

  if (horizon === 'month') {
    const startDate = { year, month, day: 1 };
    const nextMonthYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    const endDate = { year: nextMonthYear, month: nextMonth, day: 1 };
    const daysInMonth = Math.round(
      (Date.UTC(nextMonthYear, nextMonth - 1, 1) - Date.UTC(year, month - 1, 1)) /
        86400000,
    );
    const startB = computeVedicDayBounds(
      year,
      month,
      1,
      observer.timezone,
      observer.latitude,
      observer.longitude,
      sunriseFlags,
    );
    const endB = computeVedicDayBounds(
      nextMonthYear,
      nextMonth,
      1,
      observer.timezone,
      observer.latitude,
      observer.longitude,
      sunriseFlags,
    );
    return {
      periodKey: `${year}-${pad2(month)}`,
      periodLabel: `${MONTHS_SHORT[month - 1]} ${year}`,
      startDate,
      endDate,
      startJd: startB.boundaryStartJd,
      endJd: endB.boundaryStartJd,
      dayCount: daysInMonth,
      dayBoundsList: [],
    };
  }

  // horizon === 'year'
  const startDate = { year, month: 1, day: 1 };
  const endDate = { year: year + 1, month: 1, day: 1 };
  const startB = computeVedicDayBounds(
    year,
    1,
    1,
    observer.timezone,
    observer.latitude,
    observer.longitude,
    sunriseFlags,
  );
  const endB = computeVedicDayBounds(
    year + 1,
    1,
    1,
    observer.timezone,
    observer.latitude,
    observer.longitude,
    sunriseFlags,
  );
  return {
    periodKey: String(year),
    periodLabel: `Calendar Year ${year}`,
    startDate,
    endDate,
    startJd: startB.boundaryStartJd,
    endJd: endB.boundaryStartJd,
    dayCount: 365,
    dayBoundsList: [],
  };
}

function moonSunElongationAt(
  jd: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  lat: number,
  lon: number,
): number {
  const inst = computeInstantPositions(jd, ayanamsa, nodeMode, lat, lon);
  return norm360(inst[3] - inst[1]);
}

function bisectElongationTarget(
  loJd: number,
  hiJd: number,
  targetDeg: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  lat: number,
  lon: number,
): number {
  let lo = loJd;
  let hi = hiJd;
  let fLo = ((((moonSunElongationAt(lo, ayanamsa, nodeMode, lat, lon) - targetDeg) % 360) + 540) % 360) - 180;
  for (let i = 0; i < MAX_ROOT_ITERATIONS; i++) {
    if (hi - lo <= ROOT_BRACKET_TOLERANCE_DAYS) break;
    const mid = 0.5 * (lo + hi);
    const fMid = ((((moonSunElongationAt(mid, ayanamsa, nodeMode, lat, lon) - targetDeg) % 360) + 540) % 360) - 180;
    if ((fLo <= 0 && fMid >= 0) || (fLo >= 0 && fMid <= 0)) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * H4: Bisects all Tithi (1..30) and Karana (0..59) spans across full Vedic day [vedicDayStartJd, vedicDayEndJd).
 * Preserves ALL astronomical spans in `cautionSpans` while applying configurable `minPanchangaOverlapMinutes`
 * (default 60m) to `headlineCautions` when `solarDayStatus === 'astronomical'`.
 */
export async function computePanchangaCautionSpans(params: {
  vedicDayStartJd: number;
  vedicDayEndJd: number;
  sunriseJd: number;
  sunsetJd: number;
  solarDayStatus: 'astronomical' | 'polar_midnight_sun' | 'polar_night';
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude: number;
  longitude: number;
  ianaTimezone: string;
  minOverlapMinutes?: number;
}): Promise<{
  cautionSpans: PanchangaCautionSpan[];
  headlineCautions: PanchangaCautionSpan[];
}> {
  const {
    vedicDayStartJd,
    vedicDayEndJd,
    sunriseJd,
    sunsetJd,
    solarDayStatus,
    ayanamsa,
    nodeMode,
    latitude,
    longitude,
    ianaTimezone,
    minOverlapMinutes = 60,
  } = params;

  const samples = await chunkedTransitScan(
    vedicDayStartJd,
    vedicDayEndJd,
    0.1,
    ayanamsa,
    nodeMode,
  );
  if (samples.length < 2) {
    return { cautionSpans: [], headlineCautions: [] };
  }

  const partitionByStep = (stepDeg: number, totalCount: number) => {
    const boundaries: Array<{ jd: number; nextIdx: number }> = [];
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const dA = norm360(a.bodies[1].lon - a.bodies[0].lon);
      const dB = norm360(b.bodies[1].lon - b.bodies[0].lon);
      const idxA = Math.floor(dA / stepDeg) % totalCount;
      const idxB = Math.floor(dB / stepDeg) % totalCount;
      if (idxA !== idxB) {
        const targetDeg = (idxB * stepDeg) % 360;
        const tCross = bisectElongationTarget(
          a.jd,
          b.jd,
          targetDeg,
          ayanamsa,
          nodeMode,
          latitude,
          longitude,
        );
        if (tCross >= vedicDayStartJd && tCross < vedicDayEndJd) {
          boundaries.push({ jd: tCross, nextIdx: idxB });
        }
      }
    }

    const startIdx =
      Math.floor(
        norm360(samples[0].bodies[1].lon - samples[0].bodies[0].lon) / stepDeg,
      ) % totalCount;

    const segs: Array<{ idx: number; startJd: number; endJd: number }> = [];
    let curStart = vedicDayStartJd;
    let curIdx = startIdx;
    for (const b of boundaries) {
      if (b.jd > curStart) {
        segs.push({ idx: curIdx, startJd: curStart, endJd: b.jd });
      }
      curStart = b.jd;
      curIdx = b.nextIdx;
    }
    if (curStart < vedicDayEndJd) {
      segs.push({ idx: curIdx, startJd: curStart, endJd: vedicDayEndJd });
    }
    return segs;
  };

  const tithiSegs = partitionByStep(12, 30);
  const karanaSegs = partitionByStep(6, 60);
  const cautionSpans: PanchangaCautionSpan[] = [];

  const pushSpan = (
    kind: PanchangaCautionSpan['kind'],
    label: string,
    startJd: number,
    endJd: number,
  ) => {
    const locStart = resolveJdToLocal(startJd, ianaTimezone);
    const locEnd = resolveJdToLocal(endJd, ianaTimezone);
    const crossesMidnight =
      locStart.year !== locEnd.year ||
      locStart.month !== locEnd.month ||
      locStart.day !== locEnd.day;

    const daytimeOverlapMinutes =
      solarDayStatus === 'astronomical' &&
      Number.isFinite(sunriseJd) &&
      Number.isFinite(sunsetJd) &&
      sunsetJd > sunriseJd
        ? Math.max(
            0,
            Math.round(
              (Math.min(endJd, sunsetJd) - Math.max(startJd, sunriseJd)) * 1440,
            ),
          )
        : 0;

    cautionSpans.push({
      kind,
      label,
      startJd,
      endJd,
      startLocal: formatJdDateTimeLocal(startJd, ianaTimezone),
      endLocal: formatJdDateTimeLocal(endJd, ianaTimezone),
      crossesMidnight,
      daytimeOverlapMinutes,
      isHeadlineCaution:
        solarDayStatus === 'astronomical' &&
        daytimeOverlapMinutes >= minOverlapMinutes,
    });
  };

  for (const ts of tithiSegs) {
    const tithi1 = ts.idx + 1; // 1..30
    const mod15 = ((tithi1 - 1) % 15) + 1;
    if (tithi1 === 30) {
      pushSpan('amavasya', 'Amavasya (Tithi 30)', ts.startJd, ts.endJd);
    } else if (RIKTA_NUMBERS.has(mod15)) {
      const paksha = tithi1 <= 15 ? 'Shukla' : 'Krishna';
      const tName = TITHI_NAMES_15[mod15 - 1];
      pushSpan(
        'rikta',
        `Rikta Tithi (${paksha} ${tName})`,
        ts.startJd,
        ts.endJd,
      );
    }
  }

  for (const ks of karanaSegs) {
    if (VISHTI_KARANA_INDICES.has(ks.idx)) {
      pushSpan('vishti', 'Vishti (Bhadra) Karana', ks.startJd, ks.endJd);
    }
  }

  cautionSpans.sort((a, b) => a.startJd - b.startJd);
  return {
    cautionSpans,
    headlineCautions: cautionSpans.filter(s => s.isHeadlineCaution),
  };
}

function planetCategoryWeight(
  planetName: string,
  category: HoroscopeCategoryId,
  natalPlanet: PlanetPosition | undefined,
  d1LagnaReliable: boolean,
): number {
  let w = 0.55;
  const karakas: Record<HoroscopeCategoryId, string[]> = {
    career: ['Sun', 'Saturn', 'Jupiter', 'Mercury'],
    finance: ['Jupiter', 'Venus'],
    relationships: ['Venus', 'Jupiter'],
    health: ['Sun', 'Moon', 'Mars', 'Saturn'],
  };
  const primaryHouses: Record<HoroscopeCategoryId, number[]> = {
    career: [10, 6, 1, 11],
    finance: [2, 11, 5, 9],
    relationships: [7, 2, 4, 5],
    health: [1, 6, 8],
  };

  if (karakas[category].includes(planetName)) w += 0.25;
  if (planetName === 'Jupiter' || planetName === 'Saturn') w += 0.2;
  if (d1LagnaReliable && natalPlanet) {
    const dual = computeDualLordRelevance(
      natalPlanet.lordOfHouses,
      primaryHouses[category],
    );
    w += 0.35 * dual.equalShareWeight;
  }
  return Number(w.toFixed(3));
}

function buildMoonSlotDFactors(params: {
  category: HoroscopeCategoryId;
  taraNumber: number;
  taraName: string;
  moonHouseFromNatalMoon: number;
  moonSignName: string;
  dayNakshatra: string;
  tau?: number;
  subIndex?: number;
  moonNakshatraReliable: boolean;
}): HoroscopeFactor[] {
  const {
    category,
    taraNumber,
    taraName,
    moonHouseFromNatalMoon,
    moonSignName,
    dayNakshatra,
    tau = 1,
    subIndex = 0,
    moonNakshatraReliable,
  } = params;

  const taraEffect = FAVORABLE_TARAS.has(taraNumber)
    ? 0.7
    : taraNumber === 1
      ? 0
      : -0.7;

  const factors: HoroscopeFactor[] = [
    {
      id: `slotD-${category}-tara-${subIndex}`,
      slot: 'D',
      category,
      label: `Tarabala: ${taraName} (${dayNakshatra})`,
      sourceRule: 'Rao Table 64 / classical 9-Tara count (Janma = Mixed)',
      weight: 0.9,
      tau,
      effect: moonNakshatraReliable ? taraEffect : 0,
      available: moonNakshatraReliable,
      detail: moonNakshatraReliable
        ? `${taraName} Tara from natal Moon Nakshatra.`
        : 'Omitted: birth-time uncertainty spans Nakshatra boundary.',
    },
  ];

  // Mutual exclusion: if transit Moon occupies H8 (Chandrashtama), emit ONLY Chandrashtama
  if (moonHouseFromNatalMoon === 8) {
    factors.push({
      id: `slotD-${category}-chandrashtama-${subIndex}`,
      slot: 'D',
      category,
      label: `Chandrashtama (Moon in H8 ${moonSignName})`,
      sourceRule: 'Phaladeepika Ch. 26 (whole 8th sign mutually exclusive w/ Chandrabala)',
      weight: 1.1,
      tau,
      effect: -0.85,
      available: true,
      detail: `Transit Moon traverses your 8th Rashi (${moonSignName}); prioritize unhurried pacing.`,
    });
  } else {
    const chandraGood = [1, 3, 6, 7, 10, 11].includes(moonHouseFromNatalMoon);
    factors.push({
      id: `slotD-${category}-chandra-${subIndex}`,
      slot: 'D',
      category,
      label: `Chandrabala: Moon H${moonHouseFromNatalMoon} (${moonSignName})`,
      sourceRule: 'Phaladeepika Ch. 26 ({1,3,6,7,10,11} supportive)',
      weight: 1.0,
      tau,
      effect: chandraGood ? 0.72 : -0.45,
      available: true,
      detail: chandraGood
        ? `Supportive ${moonHouseFromNatalMoon}th-from-Moon transit in ${moonSignName}.`
        : `H${moonHouseFromNatalMoon} from natal Moon, steady emotional pacing.`,
    });
  }

  return factors;
}

function sampleStateAtJd(
  samples: TransitScanSample[],
  targetJd: number,
): TransitScanSample {
  let best = samples[0];
  let bestDiff = Math.abs(samples[0].jd - targetJd);
  for (let i = 1; i < samples.length; i++) {
    const d = Math.abs(samples[i].jd - targetJd);
    if (d < bestDiff) {
      best = samples[i];
      bestDiff = d;
    } else if (samples[i].jd > targetJd && d > bestDiff) {
      break;
    }
  }
  return best;
}

function buildStretchGocharaFactors(params: {
  planetsToInclude: string[];
  subGroup?: 'fast' | 'slow';
  periodStartJd: number;
  periodEndJd: number;
  ingresses: SignIngressEvent[];
  samples: TransitScanSample[];
  natalMoonSignIdx: number;
  natalLagnaSignIdx: number;
  planetByName: Map<string, PlanetPosition>;
  ak: AshtakavargaMatrix;
  d1LagnaReliable: boolean;
  ianaTimezone: string;
}): Record<HoroscopeCategoryId, HoroscopeFactor[]> {
  const {
    planetsToInclude,
    subGroup,
    periodStartJd,
    periodEndJd,
    ingresses,
    samples,
    natalMoonSignIdx,
    natalLagnaSignIdx,
    planetByName,
    ak,
    d1LagnaReliable,
    ianaTimezone,
  } = params;

  const out: Record<HoroscopeCategoryId, HoroscopeFactor[]> = {
    career: [],
    finance: [],
    relationships: [],
    health: [],
  };
  const totalDur = periodEndJd - periodStartJd;
  if (totalDur <= 0) return out;

  for (const pName of planetsToInclude) {
    const pCuts = ingresses
      .filter(ing => ing.planet === pName && ing.jdUt1 > periodStartJd && ing.jdUt1 < periodEndJd)
      .map(ing => ing.jdUt1)
      .sort((a, b) => a - b);

    const points = [periodStartJd, ...pCuts, periodEndJd];
    for (let k = 0; k < points.length - 1; k++) {
      const t0 = points[k];
      const t1 = points[k + 1];
      if (t1 <= t0) continue;
      const tau = (t1 - t0) / totalDur;
      const midJd = 0.5 * (t0 + t1);
      const midSample = sampleStateAtJd(samples, midJd);

      const signIdxByName: Record<string, number> = {};
      const degByName: Record<string, number> = {};
      const speedByName: Record<string, number> = {};
      for (let i = 0; i < PLANET_NAMES.length; i++) {
        const pn = PLANET_NAMES[i];
        signIdxByName[pn] = signOf(midSample.bodies[i].lon);
        degByName[pn] = midSample.bodies[i].lon % 30;
        speedByName[pn] = midSample.bodies[i].speedLon;
      }

      const evalRes = evaluateGocharaBodies({
        signIdxByName,
        degByName,
        speedByName,
        natalMoonSignIdx,
        natalLagnaSignIdx,
        ashtakavarga: ak,
      });
      const entry = evalRes.transits.find(t => t.planet === pName);
      if (!entry) continue;

      const natalP = planetByName.get(pName);
      const eff = computeBavTransitEffect(
        entry.netEffect ?? 0,
        entry.bavBindus,
        natalP?.functionalNature,
      );
      const spanLabel =
        points.length > 2
          ? `${formatJdDateTimeLocal(t0, ianaTimezone).split(' · ')[0]} to ${formatJdDateTimeLocal(t1, ianaTimezone).split(' · ')[0]}`
          : undefined;

      for (const cat of ALL_CATEGORIES) {
        out[cat].push({
          id: `slotC-${cat}-${pName}-${k}`,
          slot: 'C',
          category: cat,
          label: `${pName} in ${entry.currentSign} (H${entry.houseFromMoon} Moon)`,
          sourceRule: 'Phaladeepika Ch. 26 Gochara + BAV/Vedha/Vipareeta',
          weight: planetCategoryWeight(pName, cat, natalP, d1LagnaReliable),
          tau,
          effect: eff,
          available: true,
          subGroup,
          detail: entry.summary,
          periodSpanLabel: spanLabel,
        });
      }
    }
  }

  return out;
}

function formatIngressItems(
  ingresses: SignIngressEvent[],
  stations: StationEvent[],
  natalMoonSignIdx: number,
  refJd: number,
  ianaTimezone: string,
): {
  upcomingIngresses: DashaTransitionItem[];
  upcomingStations: DashaTransitionItem[];
} {
  const upcomingIngresses: DashaTransitionItem[] = ingresses.map((ing, idx) => ({
    id: `h-ing-${ing.planet}-${ing.toSignIndex}-${idx}`,
    title: `${ing.planet} ${ing.direction === 'retrograde_reentry' ? 'retrogrades into' : 'enters'} ${ing.toSignName}`,
    subtitle: `H${((ing.toSignIndex - natalMoonSignIdx + 12) % 12) + 1} from Moon · ${formatJdDateTimeLocal(ing.jdUt1, ianaTimezone)}`,
    dateLabel: formatJdDateTimeLocal(ing.jdUt1, ianaTimezone),
    daysUntil: Math.max(0, Math.round(ing.jdUt1 - refJd)),
    jd: ing.jdUt1,
  }));

  const upcomingStations: DashaTransitionItem[] = stations.map((st, idx) => ({
    id: `h-st-${st.planet}-${st.stationKind}-${idx}`,
    title: `${st.planet} turns ${st.stationKind === 'retrograde' ? 'Retrograde' : 'Direct'}`,
    subtitle: `${st.degreeInSign.toFixed(1)}° ${st.signName} · ${formatJdDateTimeLocal(st.jdUt1, ianaTimezone)}`,
    dateLabel: formatJdDateTimeLocal(st.jdUt1, ianaTimezone),
    daysUntil: Math.max(0, Math.round(st.jdUt1 - refJd)),
    jd: st.jdUt1,
  }));

  return { upcomingIngresses, upcomingStations };
}

function extractRetrogradeSpells(
  planets: string[],
  samples: TransitScanSample[],
  stations: StationEvent[],
  periodStartJd: number,
  periodEndJd: number,
  ianaTimezone: string,
): Array<{ planet: string; startLocal: string; endLocal: string }> {
  const spells: Array<{ planet: string; startLocal: string; endLocal: string }> = [];
  for (const pName of planets) {
    const pIdx = (PLANET_NAMES as readonly string[]).indexOf(pName);
    if (pIdx < 0) continue;
    const pStations = stations
      .filter(s => s.planet === pName && s.jdUt1 >= periodStartJd && s.jdUt1 < periodEndJd)
      .sort((a, b) => a.jdUt1 - b.jdUt1);

    const startState = sampleStateAtJd(samples, periodStartJd);
    let inRx = startState.bodies[pIdx].speedLon < 0;
    let curStart = inRx ? periodStartJd : -1;

    for (const st of pStations) {
      if (st.stationKind === 'retrograde' && !inRx) {
        inRx = true;
        curStart = st.jdUt1;
      } else if (st.stationKind === 'direct' && inRx) {
        spells.push({
          planet: pName,
          startLocal: formatJdDateTimeLocal(curStart, ianaTimezone),
          endLocal: formatJdDateTimeLocal(st.jdUt1, ianaTimezone),
        });
        inRx = false;
        curStart = -1;
      }
    }
    if (inRx && curStart >= periodStartJd) {
      spells.push({
        planet: pName,
        startLocal: formatJdDateTimeLocal(curStart, ianaTimezone),
        endLocal: formatJdDateTimeLocal(periodEndJd, ianaTimezone),
      });
    }
  }
  return spells;
}

export async function computeHoroscopeForHorizon(params: {
  profile: KundliProfile;
  bundle: ComputedKundliBundle;
  horizon: HoroscopeHorizon;
  refDate?: Date;
  observer?: ObserverLocation;
  weekMode?: HoroscopeWeekMode;
  sunriseFlags?: 0 | 768;
  minPanchangaOverlapMinutes?: number;
}): Promise<HoroscopeOverviewReport> {
  const {
    profile,
    bundle,
    horizon,
    refDate = new Date(),
    weekMode = 'iso_mon',
    sunriseFlags = 768,
    minPanchangaOverlapMinutes = 60,
  } = params;

  const observer: ObserverLocation = params.observer ?? {
    label: profile.birthplace,
    latitude: profile.latitude,
    longitude: profile.longitude,
    timezone: profile.timezone,
    isBirthplaceDefault: true,
  };

  const activeSettings = profile.settings ?? {
    ayanamsa: 'lahiri' as const,
    nodeMode: 'mean' as const,
    houseSystem: 'whole_sign' as const,
  };
  const ayanamsa = activeSettings.ayanamsa;
  const nodeMode = activeSettings.nodeMode;
  const ephemModeUsed = bundle.timeMeta.ephemModeUsed || 'SEFLG_MOSEPH';
  const ak: AshtakavargaMatrix =
    bundle.ashtakavarga ?? computeAshtakavarga(bundle.planets, bundle.lagnaSignIndex);
  const planetByName = new Map(bundle.planets.map(p => [p.name, p]));
  const moonPlanet = bundle.planets[1];
  const natalMoonSignIdx = moonPlanet.signIndex;
  const natalMoonNakIdx = nakshatraOf(moonPlanet.lon).index;
  const uncFlags = evaluateBirthUncertainty(profile, bundle);
  const bounds = resolveHorizonPeriodBounds({
    horizon,
    weekMode,
    refDate,
    observer,
    sunriseFlags,
  });

  const uncertaintyWarnings: string[] = [];
  if (!uncFlags.d1LagnaReliable) {
    uncertaintyWarnings.push(
      `Birth-time uncertainty (±${uncFlags.uncertaintyMinutes}m) exceeds D1 Lagna margin (${bundle.timeMeta.marginsMinutes.d1Lagna.toFixed(1)}m); house-lord, SAV, and Varsha Lagna insights are hidden.`,
    );
  } else {
    if (!uncFlags.d10LagnaReliable) {
      uncertaintyWarnings.push(
        `Career D10 Lagna omitted: uncertainty (±${uncFlags.uncertaintyMinutes}m) exceeds D10 margin (${bundle.timeMeta.marginsMinutes.d10Lagna.toFixed(1)}m).`,
      );
    }
    if (!uncFlags.d9LagnaReliable) {
      uncertaintyWarnings.push(
        `Relationships D9 Lagna omitted: uncertainty (±${uncFlags.uncertaintyMinutes}m) exceeds D9 margin (${bundle.timeMeta.marginsMinutes.d9Lagna.toFixed(1)}m).`,
      );
    }
  }
  if (!uncFlags.moonNakshatraReliable) {
    uncertaintyWarnings.push(
      `Moon Nakshatra boundary crossed within uncertainty (±${uncFlags.uncertaintyMinutes}m); Tarabala & Dasha timing reduced.`,
    );
  }

  // Slot A (evaluated strictly ONCE per category)
  const slotAByCat: Record<HoroscopeCategoryId, HoroscopeFactor[]> = {
    career: computeSlotANatalFactors({ profile, bundle, category: 'career' }),
    finance: computeSlotANatalFactors({ profile, bundle, category: 'finance' }),
    relationships: computeSlotANatalFactors({ profile, bundle, category: 'relationships' }),
    health: computeSlotANatalFactors({ profile, bundle, category: 'health' }),
  };

  let slotBByCat: Record<HoroscopeCategoryId, HoroscopeFactor[]>;
  const slotCByCat: Record<HoroscopeCategoryId, HoroscopeFactor[]> = {
    career: [],
    finance: [],
    relationships: [],
    health: [],
  };
  const slotDByCat: Record<HoroscopeCategoryId, HoroscopeFactor[]> = {
    career: [],
    finance: [],
    relationships: [],
    health: [],
  };

  let dailyPanchanga: HoroscopeDailyPanchangaBlock | undefined;
  let tarabala: GocharaReport['tarabala'] | undefined;
  let chandrabala: GocharaReport['chandrabala'] | undefined;
  let saturnPhase: GocharaReport['saturnPhase'] | undefined;
  let chandrashtamaMajorityCap = false;
  let isPolarDay = false;
  let dayHighlights: HoroscopeOverviewReport['dayHighlights'];
  let monthBreakdown: HoroscopeOverviewReport['monthBreakdown'];
  let retrogradeSpells: HoroscopeOverviewReport['retrogradeSpells'];
  let upcomingIngresses: DashaTransitionItem[] = [];
  let upcomingStations: DashaTransitionItem[] = [];
  let doubleTransitHighlights: string[] | undefined;
  let solarReturnCards: HoroscopeSolarReturnCard[] | undefined;

  if (horizon === 'day') {
    const d0 = bounds.dayBoundsList[0];
    isPolarDay = d0.solarDayStatus !== 'astronomical';
    const solarDayStatus = d0.solarDayStatus;
    if (isPolarDay) {
      uncertaintyWarnings.push(
        `Polar solar condition at ${observer.label}: sunrise/sunset daytime cautions are marked N/A; civil midnight bounds apply.`,
      );
    }

    const midpointJd =
      solarDayStatus === 'astronomical' &&
      d0.sunriseJd !== null &&
      d0.sunsetJd !== null &&
      d0.sunsetJd > d0.sunriseJd
        ? 0.5 * (d0.sunriseJd + d0.sunsetJd)
        : 0.5 * (d0.boundaryStartJd + d0.boundaryEndJd);

    const midDate = jdToDate(midpointJd);
    const [panchanga, gochara, moonCross, cautionData] = await Promise.all([
      computeTodayPanchanga({
        latitude: observer.latitude,
        longitude: observer.longitude,
        timezone: observer.timezone,
        locationLabel: observer.label,
        ayanamsa,
        nodeMode,
        sunriseFlags,
        polarMode: 'explicit',
        nowDate: midDate,
      }),
      computeGocharaReport({
        natalMoonSignIdx,
        natalMoonNakIdx,
        natalLagnaSignIdx: bundle.lagnaSignIndex,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        offsetMin: bundle.timeMeta.tzOffsetMin,
        ianaTimezone: observer.timezone,
        ashtakavarga: ak,
        refDate: midDate,
        includeSlowIngresses: true,
      }),
      findMoonSignAndNakshatraCrossings({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        natalMoonSignIdx,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
      computePanchangaCautionSpans({
        vedicDayStartJd: bounds.startJd,
        vedicDayEndJd: bounds.endJd,
        sunriseJd: d0.sunriseJd ?? Number.NaN,
        sunsetJd: d0.sunsetJd ?? Number.NaN,
        solarDayStatus,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
        minOverlapMinutes: minPanchangaOverlapMinutes,
      }),
    ]);

    dailyPanchanga = {
      panchanga,
      solarDayStatus,
      sunriseFlags,
      vedicDayStartJd: bounds.startJd,
      vedicDayEndJd: bounds.endJd,
      daytimeMidpointJd: midpointJd,
      moonShifts: moonCross.events,
      cautionSpans: cautionData.cautionSpans,
      headlineCautions: cautionData.headlineCautions,
      minOverlapMinutesApplied: minPanchangaOverlapMinutes,
    };
    tarabala = gochara.tarabala;
    chandrabala = gochara.chandrabala;
    saturnPhase = gochara.saturnPhase;
    upcomingIngresses = gochara.upcomingIngresses;
    upcomingStations = gochara.upcomingStations ?? [];

    // Check daytime Chandrashtama majority overlap across [sunriseJd, sunsetJd) (or full day if polar)
    const dayWinStart =
      solarDayStatus === 'astronomical' && d0.sunriseJd !== null
        ? d0.sunriseJd
        : bounds.startJd;
    const dayWinEnd =
      solarDayStatus === 'astronomical' && d0.sunsetJd !== null
        ? d0.sunsetJd
        : bounds.endJd;
    const chOverlap = moonCross.chandrashtamaWindows.reduce(
      (sum, w) =>
        sum + Math.max(0, Math.min(w.endJd, dayWinEnd) - Math.max(w.startJd, dayWinStart)),
      0,
    );
    chandrashtamaMajorityCap =
      Boolean(gochara.chandrabala.isChandrashtama) &&
      (dayWinEnd > dayWinStart ? chOverlap / (dayWinEnd - dayWinStart) >= 0.5 : true);

    for (const entry of gochara.transits) {
      if (entry.planet === 'Moon') continue; // Moon belongs exclusively in Slot D
      const natalP = planetByName.get(entry.planet);
      const eff = computeBavTransitEffect(
        entry.netEffect ?? 0,
        entry.bavBindus,
        natalP?.functionalNature,
      );
      for (const cat of ALL_CATEGORIES) {
        slotCByCat[cat].push({
          id: `slotC-day-${cat}-${entry.planet}`,
          slot: 'C',
          category: cat,
          label: `${entry.planet} in ${entry.currentSign} (H${entry.houseFromMoon} Moon)`,
          sourceRule: 'Phaladeepika Ch. 26 Gochara + BAV/Vedha/Kakshya',
          weight: planetCategoryWeight(entry.planet, cat, natalP, uncFlags.d1LagnaReliable),
          tau: 1,
          effect: eff,
          available: true,
          detail: entry.summary,
        });
      }
    }

    for (const cat of ALL_CATEGORIES) {
      slotDByCat[cat] = buildMoonSlotDFactors({
        category: cat,
        taraNumber: gochara.tarabala.taraNumber,
        taraName: gochara.tarabala.taraName,
        moonHouseFromNatalMoon: gochara.chandrabala.houseFromNatalMoon,
        moonSignName: gochara.chandrabala.transitMoonSign,
        dayNakshatra: gochara.tarabala.dayNakshatra,
        moonNakshatraReliable: uncFlags.moonNakshatraReliable,
      });
    }

    const activeC = new Set(PLANET_NAMES.filter(p => p !== 'Moon'));
    slotBByCat = {
      career: computeSlotBDashaFactors({ profile, bundle, category: 'career', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      finance: computeSlotBDashaFactors({ profile, bundle, category: 'finance', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      relationships: computeSlotBDashaFactors({ profile, bundle, category: 'relationships', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      health: computeSlotBDashaFactors({ profile, bundle, category: 'health', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
    };
  } else if (horizon === 'week') {
    const [ingressRes, samples, moonCross] = await Promise.all([
      findSignIngressesInWindow({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        planets: ['Sun', 'Mars', 'Mercury', 'Jupiter', 'Saturn', 'Venus', 'Rahu', 'Ketu'],
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
      chunkedTransitScan(bounds.startJd, bounds.endJd, 0.25, ayanamsa, nodeMode),
      findMoonSignAndNakshatraCrossings({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        natalMoonSignIdx,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
    ]);

    const ingItems = formatIngressItems(
      ingressRes.ingresses,
      ingressRes.stations,
      natalMoonSignIdx,
      bounds.startJd,
      observer.timezone,
    );
    upcomingIngresses = ingItems.upcomingIngresses;
    upcomingStations = ingItems.upcomingStations;

    const slowStretches = buildStretchGocharaFactors({
      planetsToInclude: SLOW_PLANETS,
      subGroup: 'slow',
      periodStartJd: bounds.startJd,
      periodEndJd: bounds.endJd,
      ingresses: ingressRes.ingresses,
      samples,
      natalMoonSignIdx,
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      planetByName,
      ak,
      d1LagnaReliable: uncFlags.d1LagnaReliable,
      ianaTimezone: observer.timezone,
    });
    for (const cat of ALL_CATEGORIES) {
      slotCByCat[cat].push(...slowStretches[cat]);
    }

    const dailyScores: Array<{
      dateStr: string;
      label: string;
      score: number;
      isChandrashtama: boolean;
    }> = [];

    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const db = bounds.dayBoundsList[dIdx];
      const midJd =
        db.solarDayStatus === 'astronomical' &&
        db.sunriseJd !== null &&
        db.sunsetJd !== null &&
        db.sunsetJd > db.sunriseJd
          ? 0.5 * (db.sunriseJd + db.sunsetJd)
          : 0.5 * (db.boundaryStartJd + db.boundaryEndJd);
      const midS = sampleStateAtJd(samples, midJd);

      const signIdxByName: Record<string, number> = {};
      const degByName: Record<string, number> = {};
      const speedByName: Record<string, number> = {};
      for (let i = 0; i < PLANET_NAMES.length; i++) {
        const pn = PLANET_NAMES[i];
        signIdxByName[pn] = signOf(midS.bodies[i].lon);
        degByName[pn] = midS.bodies[i].lon % 30;
        speedByName[pn] = midS.bodies[i].speedLon;
      }

      const evalRes = evaluateGocharaBodies({
        signIdxByName,
        degByName,
        speedByName,
        natalMoonSignIdx,
        natalLagnaSignIdx: bundle.lagnaSignIndex,
        ashtakavarga: ak,
      });

      let fastDaySum = 0;
      let fastCount = 0;
      for (const entry of evalRes.transits) {
        if (!FAST_PLANETS_SET.has(entry.planet)) continue;
        const natalP = planetByName.get(entry.planet);
        const eff = computeBavTransitEffect(
          entry.netEffect ?? 0,
          entry.bavBindus,
          natalP?.functionalNature,
        );
        fastDaySum += eff;
        fastCount++;
        for (const cat of ALL_CATEGORIES) {
          slotCByCat[cat].push({
            id: `slotC-wk-${cat}-${entry.planet}-d${dIdx}`,
            slot: 'C',
            category: cat,
            label: `${entry.planet} in ${entry.currentSign} (${db.dateStr})`,
            sourceRule: 'Phaladeepika Ch. 26 Weekly Fast Gochara',
            weight: planetCategoryWeight(entry.planet, cat, natalP, uncFlags.d1LagnaReliable),
            tau: 1 / 7,
            effect: eff,
            available: true,
            subGroup: 'fast',
            detail: entry.summary,
          });
        }
      }

      const mLon = midS.bodies[1].lon;
      const mNak = nakshatraOf(mLon);
      const tCount = ((mNak.index - natalMoonNakIdx + 27) % 27) + 1;
      const tNum = ((tCount - 1) % 9) + 1;
      const tNames = ['Janma', 'Sampat', 'Vipat', 'Kshema', 'Pratyari', 'Sadhaka', 'Vadha', 'Mitra', 'Parama Mitra'];
      const hMoon = evalRes.houseFromMoonByName.Moon;
      const isCh = hMoon === 8;

      for (const cat of ALL_CATEGORIES) {
        slotDByCat[cat].push(
          ...buildMoonSlotDFactors({
            category: cat,
            taraNumber: tNum,
            taraName: tNames[tNum - 1],
            moonHouseFromNatalMoon: hMoon,
            moonSignName: signName(signIdxByName.Moon),
            dayNakshatra: mNak.name,
            tau: 1 / 7,
            subIndex: dIdx,
            moonNakshatraReliable: uncFlags.moonNakshatraReliable,
          }),
        );
      }

      const moonScore = isCh
        ? -0.85
        : ([1, 3, 6, 7, 10, 11].includes(hMoon) ? 0.65 : -0.35) +
          (FAVORABLE_TARAS.has(tNum) ? 0.35 : tNum === 1 ? 0 : -0.35);
      const fastAvg = fastCount > 0 ? fastDaySum / fastCount : 0;
      dailyScores.push({
        dateStr: db.dateStr,
        label: formatPrettyDate(db.date.year, db.date.month, db.date.day),
        score: Number((0.65 * moonScore + 0.35 * fastAvg).toFixed(3)),
        isChandrashtama: isCh,
      });
    }

    const bestCandidates = dailyScores
      .filter(d => !d.isChandrashtama)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    const carefulCandidates = [...dailyScores]
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map(d => ({
        dateStr: d.dateStr,
        label: d.label,
        note: d.isChandrashtama ? 'Chandrashtama Moon transit' : 'Measured daily Moon pace',
      }));

    dayHighlights = {
      bestDays: bestCandidates.map(({ dateStr, label, score }) => ({ dateStr, label, score })),
      carefulDays: carefulCandidates,
      chandrashtamaWindows: moonCross.chandrashtamaWindows,
    };

    const activeC = new Set(PLANET_NAMES.filter(p => p !== 'Moon'));
    slotBByCat = {
      career: computeSlotBDashaFactors({ profile, bundle, category: 'career', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      finance: computeSlotBDashaFactors({ profile, bundle, category: 'finance', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      relationships: computeSlotBDashaFactors({ profile, bundle, category: 'relationships', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      health: computeSlotBDashaFactors({ profile, bundle, category: 'health', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
    };
  } else if (horizon === 'month') {
    // Monthly: w_D = 0. Continuous stretches over Sun, Mars, Jupiter, Saturn, Rahu, Ketu
    const [ingressRes, samples, moonCross] = await Promise.all([
      findSignIngressesInWindow({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        planets: ['Sun', 'Mars', 'Mercury', 'Jupiter', 'Saturn', 'Venus', 'Rahu', 'Ketu'],
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
      chunkedTransitScan(bounds.startJd, bounds.endJd, 0.25, ayanamsa, nodeMode),
      findMoonSignAndNakshatraCrossings({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        natalMoonSignIdx,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
    ]);

    const ingItems = formatIngressItems(
      ingressRes.ingresses,
      ingressRes.stations,
      natalMoonSignIdx,
      bounds.startJd,
      observer.timezone,
    );
    upcomingIngresses = ingItems.upcomingIngresses;
    upcomingStations = ingItems.upcomingStations;
    retrogradeSpells = extractRetrogradeSpells(
      ['Mercury', 'Venus'],
      samples,
      ingressRes.stations,
      bounds.startJd,
      bounds.endJd,
      observer.timezone,
    );

    const macroStretches = buildStretchGocharaFactors({
      planetsToInclude: MACRO_TRANSIT_PLANETS,
      periodStartJd: bounds.startJd,
      periodEndJd: bounds.endJd,
      ingresses: ingressRes.ingresses,
      samples,
      natalMoonSignIdx,
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      planetByName,
      ak,
      d1LagnaReliable: uncFlags.d1LagnaReliable,
      ianaTimezone: observer.timezone,
    });
    for (const cat of ALL_CATEGORIES) {
      slotCByCat[cat].push(...macroStretches[cat]);
    }

    // Rank Best 3 Days & Careful 3 Days from Moon/Tarabala midpoints (NEVER entering Monthly category score!)
    const dayRanks: Array<{
      dateStr: string;
      label: string;
      score: number;
      isChandrashtama: boolean;
    }> = [];
    for (let d = 1; d <= bounds.dayCount; d++) {
      const db = computeVedicDayBounds(
        bounds.startDate.year,
        bounds.startDate.month,
        d,
        observer.timezone,
        observer.latitude,
        observer.longitude,
        sunriseFlags,
      );
      const midJd =
        db.solarDayStatus === 'astronomical' &&
        db.sunriseJd !== null &&
        db.sunsetJd !== null &&
        db.sunsetJd > db.sunriseJd
          ? 0.5 * (db.sunriseJd + db.sunsetJd)
          : 0.5 * (db.boundaryStartJd + db.boundaryEndJd);
      const s = sampleStateAtJd(samples, midJd);
      const mLon = s.bodies[1].lon;
      const mSign = signOf(mLon);
      const mHouse = ((mSign - natalMoonSignIdx + 12) % 12) + 1;
      const mNak = nakshatraOf(mLon);
      const tNum = ((((mNak.index - natalMoonNakIdx + 27) % 27) + 1 - 1) % 9) + 1;
      const isCh = mHouse === 8;
      const sc = isCh
        ? -0.9
        : ([1, 3, 6, 7, 10, 11].includes(mHouse) ? 0.65 : -0.35) +
          (FAVORABLE_TARAS.has(tNum) ? 0.35 : tNum === 1 ? 0 : -0.35);
      dayRanks.push({
        dateStr: formatIsoDate(bounds.startDate.year, bounds.startDate.month, d),
        label: formatPrettyDate(bounds.startDate.year, bounds.startDate.month, d),
        score: Number(sc.toFixed(3)),
        isChandrashtama: isCh,
      });
    }

    dayHighlights = {
      bestDays: dayRanks
        .filter(x => !x.isChandrashtama)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ dateStr, label, score }) => ({ dateStr, label, score })),
      carefulDays: [...dayRanks]
        .sort((a, b) => a.score - b.score)
        .slice(0, 3)
        .map(x => ({
          dateStr: x.dateStr,
          label: x.label,
          note: x.isChandrashtama ? 'Chandrashtama Moon transit' : 'Measured Moon pacing',
        })),
      chandrashtamaWindows: moonCross.chandrashtamaWindows,
    };

    const activeC = new Set(MACRO_TRANSIT_PLANETS);
    slotBByCat = {
      career: computeSlotBDashaFactors({ profile, bundle, category: 'career', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      finance: computeSlotBDashaFactors({ profile, bundle, category: 'finance', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      relationships: computeSlotBDashaFactors({ profile, bundle, category: 'relationships', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      health: computeSlotBDashaFactors({ profile, bundle, category: 'health', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
    };
  } else {
    // horizon === 'year' -> Calendar Year YYYY separated cleanly from Varshaphal / Tajaka Solar Return
    const yearlyBreakdownPlanets = ['Sun', 'Mars', ...SLOW_PLANETS];
    const [ingressRes, samples] = await Promise.all([
      findSignIngressesInWindow({
        startJd: bounds.startJd,
        endJd: bounds.endJd,
        planets: yearlyBreakdownPlanets,
        ayanamsa,
        nodeMode,
        latitude: observer.latitude,
        longitude: observer.longitude,
        ianaTimezone: observer.timezone,
      }),
      chunkedTransitScan(bounds.startJd, bounds.endJd, 1.0, ayanamsa, nodeMode),
    ]);

    const ingItems = formatIngressItems(
      ingressRes.ingresses.filter(ev => SLOW_PLANETS.includes(ev.planet)),
      ingressRes.stations,
      natalMoonSignIdx,
      bounds.startJd,
      observer.timezone,
    );
    upcomingIngresses = ingItems.upcomingIngresses;
    upcomingStations = ingItems.upcomingStations;

    const slowStretches = buildStretchGocharaFactors({
      planetsToInclude: SLOW_PLANETS,
      periodStartJd: bounds.startJd,
      periodEndJd: bounds.endJd,
      ingresses: ingressRes.ingresses,
      samples,
      natalMoonSignIdx,
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      planetByName,
      ak,
      d1LagnaReliable: uncFlags.d1LagnaReliable,
      ianaTimezone: observer.timezone,
    });
    for (const cat of ALL_CATEGORIES) {
      slotCByCat[cat].push(...slowStretches[cat]);
    }

    const activeC = new Set(SLOW_PLANETS);
    slotBByCat = {
      career: computeSlotBDashaFactors({ profile, bundle, category: 'career', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      finance: computeSlotBDashaFactors({ profile, bundle, category: 'finance', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      relationships: computeSlotBDashaFactors({ profile, bundle, category: 'relationships', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
      health: computeSlotBDashaFactors({ profile, bundle, category: 'health', periodStartJd: bounds.startJd, periodEndJd: bounds.endJd, activeTransitPlanetsInSlotC: activeC }),
    };

    // 12-Month Breakdown Strip (telescoping B_{Y-m-01} .. B_{Y-(m+1)-01}, using Year Slot A + monthly Slot B + monthly Slow Slot C)
    const yr = bounds.startDate.year;
    const monthEdges: number[] = [];
    for (let m = 1; m <= 12; m++) {
      monthEdges.push(
        computeVedicDayBounds(
          yr,
          m,
          1,
          observer.timezone,
          observer.latitude,
          observer.longitude,
          sunriseFlags,
        ).boundaryStartJd,
      );
    }
    monthEdges.push(bounds.endJd);

    monthBreakdown = [];
    const monthlyActiveC = new Set(yearlyBreakdownPlanets);
    for (let m = 0; m < 12; m++) {
      const mStart = monthEdges[m];
      const mEnd = monthEdges[m + 1];
      const mStretches = buildStretchGocharaFactors({
        planetsToInclude: yearlyBreakdownPlanets,
        periodStartJd: mStart,
        periodEndJd: mEnd,
        ingresses: ingressRes.ingresses,
        samples,
        natalMoonSignIdx,
        natalLagnaSignIdx: bundle.lagnaSignIndex,
        planetByName,
        ak,
        d1LagnaReliable: uncFlags.d1LagnaReliable,
        ianaTimezone: observer.timezone,
      });
      const mCats = {} as Record<HoroscopeCategoryId, HoroscopeCategoryReport>;
      for (const cat of ALL_CATEGORIES) {
        const mB = computeSlotBDashaFactors({
          profile,
          bundle,
          category: cat,
          periodStartJd: mStart,
          periodEndJd: mEnd,
          activeTransitPlanetsInSlotC: monthlyActiveC,
        });
        mCats[cat] = scoreHoroscopeCategory({
          category: cat,
          horizon: 'month',
          factors: [...slotAByCat[cat], ...mB, ...mStretches[cat]],
          birthTimeConfidence: profile.birthTimeConfidence,
          d1LagnaReliable: uncFlags.d1LagnaReliable,
          vargaReliable:
            cat === 'career'
              ? uncFlags.d10LagnaReliable
              : cat === 'relationships'
                ? uncFlags.d9LagnaReliable
                : true,
        });
      }
      const mOverall = computeOverallHorizonScore({ categories: mCats, horizon: 'month' });
      monthBreakdown.push({
        monthIndex: m + 1,
        label: MONTHS_SHORT[m],
        score: mOverall.overallScore,
        status: mOverall.overallStatus,
      });
    }

    // Contextual Double Transit check at mid-year (0 numeric weight in category sums)
    const midYrSample = sampleStateAtJd(samples, 0.5 * (bounds.startJd + bounds.endJd));
    const jupSign = signOf(midYrSample.bodies[4].lon);
    const satSign = signOf(midYrSample.bodies[6].lon);
    const dtSigns: string[] = [];
    for (let s = 0; s < 12; s++) {
      const jOff = ((s - jupSign + 12) % 12) + 1;
      const sOff = ((s - satSign + 12) % 12) + 1;
      const jHits = jOff === 1 || computeGrahaDrishtiStrength('Jupiter', jOff).active;
      const sHits = sOff === 1 || computeGrahaDrishtiStrength('Saturn', sOff).active;
      if (jHits && sHits) {
        const houseText = uncFlags.d1LagnaReliable
          ? `H${((s - bundle.lagnaSignIndex + 12) % 12) + 1} (${signName(s)})`
          : signName(s);
        dtSigns.push(houseText);
      }
    }
    doubleTransitHighlights = dtSigns.length > 0
      ? [`Jupiter & Saturn jointly aspect ${dtSigns.join(', ')} (modern Double Transit context).`]
      : [];

    // Lightweight Separated Solar Return (Tajaka) Cards (Q-Varsha)
    const sunNatal = bundle.planets[0].lon;
    const birthYear = resolveUtcToLocal(
      Math.floor((bundle.timeMeta.jdUt1 - 2440587.5) * 86400),
      profile.timezone,
    ).year;
    solarReturnCards = [];
    for (const srYear of [yr - 1, yr]) {
      if (srYear < birthYear) continue;
      try {
        const curSr = computeVarshaphal({
          natalSunLon: sunNatal,
          natalLagnaSignIdx: bundle.lagnaSignIndex,
          birthYear,
          birthJdUt: bundle.timeMeta.jdUt1,
          targetYear: srYear,
          ayanamsa,
          nodeMode,
          latitude: observer.latitude,
          longitude: observer.longitude,
          offsetMin: bundle.timeMeta.tzOffsetMin,
          ianaTimezone: observer.timezone,
        });
        const nextSr = computeVarshaphal({
          natalSunLon: sunNatal,
          natalLagnaSignIdx: bundle.lagnaSignIndex,
          birthYear,
          birthJdUt: bundle.timeMeta.jdUt1,
          targetYear: srYear + 1,
          ayanamsa,
          nodeMode,
          latitude: observer.latitude,
          longitude: observer.longitude,
          offsetMin: bundle.timeMeta.tzOffsetMin,
          ianaTimezone: observer.timezone,
        });
        if (
          curSr.solarReturnJd !== undefined &&
          nextSr.solarReturnJd !== undefined &&
          nextSr.solarReturnJd > bounds.startJd &&
          curSr.solarReturnJd < bounds.endJd
        ) {
          solarReturnCards.push({
            solarReturnYear: srYear,
            startLocal: formatJdDateTimeLocal(curSr.solarReturnJd, observer.timezone),
            endLocal: formatJdDateTimeLocal(nextSr.solarReturnJd, observer.timezone),
            varshaLagnaSign: uncFlags.d1LagnaReliable
              ? curSr.varshaLagnaSign
              : 'Unreliable (birth time uncertain)',
            munthaSign: uncFlags.d1LagnaReliable
              ? curSr.munthaSign
              : 'Unreliable (birth time uncertain)',
            munthaHouse: uncFlags.d1LagnaReliable ? curSr.munthaHouse : 0,
            lagnaReliable: uncFlags.d1LagnaReliable,
            warning: uncFlags.d1LagnaReliable
              ? undefined
              : 'Varsha Lagna & Muntha house suppressed because birth-time uncertainty exceeds D1 Lagna margin.',
          });
        }
      } catch {
        // Explicit failure handled safely without fabricating return timestamps
      }
    }
  }

  // Evaluate Saturn phase context across non-daily horizons too if absent
  if (!saturnPhase) {
    const midSample = computeInstantPositions(
      0.5 * (bounds.startJd + bounds.endJd),
      ayanamsa,
      nodeMode,
      observer.latitude,
      observer.longitude,
    );
    const satSignIdx = signOf(midSample[1 + 6 * 2]);
    const hSat = ((satSignIdx - natalMoonSignIdx + 12) % 12) + 1;
    const sSign = signName(satSignIdx);
    const kind =
      hSat === 12
        ? 'sade_sati_rising'
        : hSat === 1
          ? 'sade_sati_peak'
          : hSat === 2
            ? 'sade_sati_setting'
            : hSat === 8
              ? 'ashtama_shani'
              : hSat === 4
                ? 'ardhashtama_shani'
                : 'none';
    saturnPhase = {
      kind,
      houseFromMoon: hSat,
      saturnSign: sSign,
      summary:
        kind === 'none'
          ? `Saturn transits H${hSat} (${sSign}) from natal Moon.`
          : `Saturn transits H${hSat} (${sSign}) from natal Moon (${kind.replace(/_/g, ' ')}).`,
    };
  }

  const categories = {} as Record<HoroscopeCategoryId, HoroscopeCategoryReport>;
  for (const cat of ALL_CATEGORIES) {
    categories[cat] = scoreHoroscopeCategory({
      category: cat,
      horizon,
      factors: [
        ...slotAByCat[cat],
        ...slotBByCat[cat],
        ...slotCByCat[cat],
        ...slotDByCat[cat],
      ],
      birthTimeConfidence: profile.birthTimeConfidence,
      d1LagnaReliable: uncFlags.d1LagnaReliable,
      vargaReliable:
        cat === 'career'
          ? uncFlags.d10LagnaReliable
          : cat === 'relationships'
            ? uncFlags.d9LagnaReliable
            : true,
      isPolarDay,
      chandrashtamaMajorityCap,
    });
  }

  const overall = computeOverallHorizonScore({
    categories,
    horizon,
    chandrashtamaMajorityCap,
  });

  const activeDashaLabel = `${bundle.activeMahadashaPlanet} · ${bundle.activeAntardashaPlanet} · ${bundle.activePratyantarPlanet}`;
  const overallSummary = buildOverallNarrative({
    horizon,
    status: overall.overallStatus,
    tone: overall.overallTone,
    categories,
    activeDashaLabel,
    saturnPhaseSummary: saturnPhase?.summary,
    chandrashtamaActive: chandrashtamaMajorityCap,
  });

  const cacheKey = buildHoroscopeCacheKey({
    inputHash: bundle.inputHash,
    horizon,
    weekMode,
    periodKey: bounds.periodKey,
    varshaYear:
      horizon === 'year'
        ? `${bounds.startDate.year - 1}-${bounds.startDate.year}`
        : 'none',
    observer,
    sunriseFlags,
    minPanchangaOverlapMinutes,
    ayanamsa,
    nodeMode,
    houseSystem: activeSettings.houseSystem,
    ephemModeUsed,
  });

  return {
    schemaVersion: HOROSCOPE_SCHEMA_VERSION,
    cacheKey,
    profileId: profile.id,
    horizon,
    weekMode,
    periodKey: bounds.periodKey,
    periodLabel: bounds.periodLabel,
    periodStartJd: bounds.startJd,
    periodEndJd: bounds.endJd,
    computedAtIso: refDate.toISOString(),
    observer,
    sunriseFlags,
    minPanchangaOverlapMinutes,
    engineVersion: ENGINE_VERSION,
    tzdataVersion: getEngineRuntimeMeta().tzdataVersion,
    ephemModeUsed,
    birthTimeConfidence: profile.birthTimeConfidence,
    birthTimeUncertaintyMinutes: resolveUncertaintyMinutes(
      profile.birthTimeConfidence,
      profile.birthTimeUncertaintyMinutes,
    ),
    uncertaintyWarnings,
    activeDashaLabel,
    overallScore: overall.overallScore,
    overallStatus: overall.overallStatus,
    overallTone: overall.overallTone,
    overallConfidence: overall.overallConfidence,
    overallSummary,
    categories,
    dailyPanchanga,
    tarabala,
    chandrabala,
    saturnPhase,
    dayHighlights,
    monthBreakdown,
    retrogradeSpells,
    upcomingIngresses,
    upcomingStations,
    doubleTransitHighlights,
    solarReturnCards,
    disclaimer: HOROSCOPE_DISCLAIMER,
  };
}

export { formatJdClockLocal };
