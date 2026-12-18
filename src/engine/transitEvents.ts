import { NAKSHATRAS, PLANET_NAMES } from '../data/astroConstants';
import {
  computeInstantPositions,
  computeTransitScan,
  resolveJdToLocal,
} from '../services/nativeEngine';
import { AyanamsaSystem, NodeMode } from '../types/astro';
import { nakshatraOf, norm360, signName, signOf } from './core';
import { wrappedSiderealDiffDeg } from './varshaphal';

export const MAX_SCAN_STEPS_PER_CALL = 3900; // Strictly under native 4000-step clamp (AstroEngineCore.cpp:406)
export const ROOT_BRACKET_TOLERANCE_DAYS = 1e-4; // ~8.64s numerical bracket
export const MAX_ROOT_ITERATIONS = 60;
export const BASE_SCAN_STEP_DAYS = 1.0;
export const MOON_SCAN_STEP_DAYS = 0.25;
export const TRUE_NODE_SCAN_STEP_DAYS = 0.25;
export const STATION_REFINE_STEP_DAYS = 0.1;
export const CUSP_REFINE_STEP_DAYS = 0.05;

const SPEED_NEAR_STATION_THRESH: Record<string, number> = {
  Mercury: 0.08,
  Venus: 0.08,
  Mars: 0.08,
  Jupiter: 0.02,
  Saturn: 0.02,
};

const STATION_CAPABLE_PLANETS = new Set(['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']);

export interface BodyStateSample {
  lon: number;
  speedLon: number;
}

export interface TransitScanSample {
  jd: number;
  bodies: BodyStateSample[]; // indexed by PLANET_NAMES 0..8
}

export interface StationEvent {
  planet: string;
  stationKind: 'retrograde' | 'direct';
  jdUt1: number;
  signIndex: number;
  signName: string;
  degreeInSign: number;
  localDateTime?: string;
}

export interface SignIngressEvent {
  planet: string;
  jdUt1: number;
  fromSignIndex: number;
  fromSignName: string;
  toSignIndex: number;
  toSignName: string;
  cuspLon: number;
  direction: 'direct_ingress' | 'retrograde_reentry';
  localDateTime?: string;
}

export interface MoonBoundaryEvent {
  kind: 'moon_sign' | 'moon_nakshatra';
  jdUt1: number;
  fromIndex: number;
  fromLabel: string;
  toIndex: number;
  toLabel: string;
  localDateTime?: string;
}

export interface ChandrashtamaWindow {
  startJd: number;
  endJd: number;
  startLocal?: string;
  endLocal?: string;
}

export interface UnresolvedTransitEvent {
  planet: string;
  startJd: number;
  endJd: number;
  kind: 'station' | 'ingress' | 'moon_boundary';
  reason: string;
}

export interface StationSearchResult {
  stations: StationEvent[];
  unresolved: UnresolvedTransitEvent[];
}

export interface IngressSearchResult {
  ingresses: SignIngressEvent[];
  stations: StationEvent[];
  unresolved: UnresolvedTransitEvent[];
  resolutionNotes: string[];
}

export interface MoonCrossingResult {
  events: MoonBoundaryEvent[];
  chandrashtamaWindows: ChandrashtamaWindow[];
  unresolved: UnresolvedTransitEvent[];
}

const NAKSHATRA_SPAN_DEG = 360 / 27;

function planetIndexOf(planet: string): number {
  const idx = (PLANET_NAMES as readonly string[]).indexOf(planet);
  if (idx < 0) {
    throw new Error(`UNKNOWN_PLANET: unsupported transit planet '${planet}'`);
  }
  return idx;
}

function minDistToMultiplesDeg(lon: number, stepDeg: number): number {
  const mod = ((lon % stepDeg) + stepDeg) % stepDeg;
  return Math.min(mod, stepDeg - mod);
}

function assertFiniteSample(val: number, label: string): number {
  if (!Number.isFinite(val)) {
    throw new Error(`TRANSIT_EPHEMERIS_ERROR: non-finite ${label}`);
  }
  return val;
}

function probeBodyAt(
  jd: number,
  planetIdx: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  latitude: number,
  longitude: number,
): { jd: number; lon: number; speedLon: number } {
  const inst = computeInstantPositions(jd, ayanamsa, nodeMode, latitude, longitude);
  if (!Array.isArray(inst) || inst.length < 20) {
    throw new Error('TRANSIT_EPHEMERIS_ERROR: invalid computeInstantPositions payload');
  }
  const lon = assertFiniteSample(inst[1 + planetIdx * 2], 'longitude');
  const speedLon = assertFiniteSample(inst[2 + planetIdx * 2], 'speedLon');
  return { jd, lon, speedLon };
}

/**
 * Sequential chunked C++ scan respecting AstroEngineCore's 4000-step limit.
 */
export async function chunkedTransitScan(
  startJd: number,
  endJd: number,
  stepDays: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
): Promise<TransitScanSample[]> {
  if (!Number.isFinite(startJd) || !Number.isFinite(endJd) || stepDays <= 0) {
    throw new Error('TRANSIT_EPHEMERIS_ERROR: invalid chunkedTransitScan bounds');
  }
  if (endJd < startJd) return [];

  const maxChunkSpan = (MAX_SCAN_STEPS_PER_CALL - 1) * stepDays;
  const rows: TransitScanSample[] = [];
  let cursor = startJd;

  while (cursor <= endJd + 1e-12) {
    const chunkEnd = Math.min(endJd, cursor + maxChunkSpan);
    const flat = await computeTransitScan(cursor, chunkEnd, stepDays, ayanamsa, nodeMode);
    if (!Array.isArray(flat) || flat.length === 0 || flat.length % 19 !== 0) {
      throw new Error(
        `TRANSIT_EPHEMERIS_ERROR: malformed scan buffer length (${flat?.length ?? 0})`,
      );
    }
    const nRows = flat.length / 19;
    for (let r = 0; r < nRows; r++) {
      const base = r * 19;
      const jd = assertFiniteSample(flat[base], 'scan jd');
      if (rows.length > 0 && jd <= rows[rows.length - 1].jd + 1e-10) {
        continue; // avoid duplicate chunk-boundary row
      }
      const bodies: BodyStateSample[] = [];
      for (let i = 0; i < 9; i++) {
        bodies.push({
          lon: assertFiniteSample(flat[base + 1 + i * 2], `${PLANET_NAMES[i]} lon`),
          speedLon: assertFiniteSample(flat[base + 2 + i * 2], `${PLANET_NAMES[i]} speedLon`),
        });
      }
      rows.push({ jd, bodies });
    }
    const lastJd = rows[rows.length - 1]?.jd ?? chunkEnd;
    if (lastJd >= endJd - 1e-10 || chunkEnd >= endJd - 1e-10) {
      break;
    }
    cursor = lastJd + stepDays;
  }

  // Ensure exact endJd sample exists if step remainder left a tail gap
  const last = rows[rows.length - 1];
  if (last && last.jd < endJd - 1e-7) {
    const tailFlat = await computeTransitScan(endJd, endJd, stepDays, ayanamsa, nodeMode);
    if (!Array.isArray(tailFlat) || tailFlat.length < 19) {
      throw new Error('TRANSIT_EPHEMERIS_ERROR: failed fetching tail scan boundary');
    }
    const bodies: BodyStateSample[] = [];
    for (let i = 0; i < 9; i++) {
      bodies.push({
        lon: assertFiniteSample(tailFlat[1 + i * 2], `${PLANET_NAMES[i]} tail lon`),
        speedLon: assertFiniteSample(tailFlat[2 + i * 2], `${PLANET_NAMES[i]} tail speedLon`),
      });
    }
    rows.push({ jd: assertFiniteSample(tailFlat[0], 'tail jd'), bodies });
  }

  return rows;
}

function buildUniformSubGrid(t0: number, t1: number, stepDays: number): number[] {
  const pts: number[] = [t0];
  const n = Math.max(1, Math.ceil((t1 - t0) / stepDays));
  for (let i = 1; i < n; i++) {
    pts.push(t0 + ((t1 - t0) * i) / n);
  }
  pts.push(t1);
  return pts;
}

function bisectZeroFunction(
  tLo: number,
  fLo: number,
  tHi: number,
  fHi: number,
  evalFn: (t: number) => number,
  toleranceDays: number,
): { jd: number; converged: boolean } {
  if (Math.abs(fLo) === 0) return { jd: tLo, converged: true };
  if (Math.abs(fHi) === 0) return { jd: tHi, converged: true };

  let lo = tLo;
  let hi = tHi;
  let vlo = fLo;
  let vhi = fHi;

  for (let iter = 0; iter < MAX_ROOT_ITERATIONS; iter++) {
    if (hi - lo <= toleranceDays) {
      return { jd: 0.5 * (lo + hi), converged: true };
    }
    let mid = 0.5 * (lo + hi);
    const denom = vhi - vlo;
    if (Math.abs(denom) > 1e-12) {
      const secant = lo - (vlo * (hi - lo)) / denom;
      const pad = (hi - lo) * 0.05;
      if (secant > lo + pad && secant < hi - pad) {
        mid = secant;
      }
    }
    const vmid = evalFn(mid);
    if (!Number.isFinite(vmid)) {
      throw new Error('TRANSIT_EPHEMERIS_ERROR: non-finite root function evaluation');
    }
    if (vmid === 0) return { jd: mid, converged: true };
    if ((vlo < 0 && vmid <= 0) || (vlo > 0 && vmid >= 0)) {
      lo = mid;
      vlo = vmid;
    } else {
      hi = mid;
      vhi = vmid;
    }
  }
  return {
    jd: 0.5 * (lo + hi),
    converged: hi - lo <= toleranceDays,
  };
}

async function detectStationsFromSamples(
  samples: TransitScanSample[],
  planet: string,
  startJd: number,
  endJd: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  latitude: number,
  longitude: number,
  ianaTimezone?: string,
): Promise<StationSearchResult> {
  if (!STATION_CAPABLE_PLANETS.has(planet)) {
    return { stations: [], unresolved: [] };
  }
  const pIdx = planetIndexOf(planet);
  const vThresh = SPEED_NEAR_STATION_THRESH[planet] ?? 0.05;
  const stations: StationEvent[] = [];
  const unresolved: UnresolvedTransitEvent[] = [];

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const va = a.bodies[pIdx].speedLon;
    const vb = b.bodies[pIdx].speedLon;

    const signFlip = (va > 0 && vb < 0) || (va < 0 && vb > 0) || va === 0 || vb === 0;
    const nearZero = Math.abs(va) < vThresh || Math.abs(vb) < vThresh;
    if (!signFlip && !nearZero) continue;

    // Adaptive subdivision via single batched computeTransitScan (1 call vs N sequential probes)
    const subRows = await chunkedTransitScan(
      a.jd,
      b.jd,
      STATION_REFINE_STEP_DAYS,
      ayanamsa,
      nodeMode,
    );
    const subSamples = subRows.map(r => ({
      jd: r.jd,
      lon: r.bodies[pIdx].lon,
      speedLon: r.bodies[pIdx].speedLon,
    }));

    for (let j = 0; j < subSamples.length - 1; j++) {
      const p0 = subSamples[j];
      const p1 = subSamples[j + 1];
      if (p0.speedLon === 0 && p0.jd >= startJd && p0.jd < endJd) {
        // Avoid double recording exact boundary twice
        if (stations.some(s => Math.abs(s.jdUt1 - p0.jd) < 1e-3)) continue;
        const nextProbe = j + 1 < subSamples.length ? p1.speedLon : p0.speedLon;
        const kind: StationEvent['stationKind'] =
          nextProbe < 0 ? 'retrograde' : 'direct';
        const sIdx = signOf(p0.lon);
        stations.push({
          planet,
          stationKind: kind,
          jdUt1: p0.jd,
          signIndex: sIdx,
          signName: signName(sIdx),
          degreeInSign: p0.lon % 30,
          localDateTime: ianaTimezone
            ? resolveJdToLocal(p0.jd, ianaTimezone).formattedDateTime
            : undefined,
        });
        continue;
      }

      const pairFlips =
        (p0.speedLon > 0 && p1.speedLon < 0) ||
        (p0.speedLon < 0 && p1.speedLon > 0);
      if (!pairFlips) continue;

      const root = bisectZeroFunction(
        p0.jd,
        p0.speedLon,
        p1.jd,
        p1.speedLon,
        t => probeBodyAt(t, pIdx, ayanamsa, nodeMode, latitude, longitude).speedLon,
        ROOT_BRACKET_TOLERANCE_DAYS,
      );

      if (!root.converged) {
        unresolved.push({
          planet,
          startJd: p0.jd,
          endJd: p1.jd,
          kind: 'station',
          reason: `Station root did not converge within ${MAX_ROOT_ITERATIONS} iterations`,
        });
        continue;
      }

      if (root.jd < startJd || root.jd >= endJd) continue;
      if (stations.some(s => Math.abs(s.jdUt1 - root.jd) < 1e-3)) continue;

      const atRoot = probeBodyAt(root.jd, pIdx, ayanamsa, nodeMode, latitude, longitude);
      const sIdx = signOf(atRoot.lon);
      stations.push({
        planet,
        stationKind: p0.speedLon > 0 ? 'retrograde' : 'direct',
        jdUt1: root.jd,
        signIndex: sIdx,
        signName: signName(sIdx),
        degreeInSign: atRoot.lon % 30,
        localDateTime: ianaTimezone
          ? resolveJdToLocal(root.jd, ianaTimezone).formattedDateTime
          : undefined,
      });
    }
  }

  stations.sort((x, y) => x.jdUt1 - y.jdUt1);
  return { stations, unresolved };
}

export async function findStationsInWindow(params: {
  startJd: number;
  endJd: number;
  planets?: string[];
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude?: number;
  longitude?: number;
  ianaTimezone?: string;
}): Promise<StationSearchResult> {
  const {
    startJd,
    endJd,
    planets = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'],
    ayanamsa,
    nodeMode,
    latitude = 0,
    longitude = 0,
    ianaTimezone,
  } = params;

  const samples = await chunkedTransitScan(
    startJd - BASE_SCAN_STEP_DAYS,
    endJd + BASE_SCAN_STEP_DAYS,
    BASE_SCAN_STEP_DAYS,
    ayanamsa,
    nodeMode,
  );

  const stations: StationEvent[] = [];
  const unresolved: UnresolvedTransitEvent[] = [];
  for (const planet of planets) {
    const res = await detectStationsFromSamples(
      samples,
      planet,
      startJd,
      endJd,
      ayanamsa,
      nodeMode,
      latitude,
      longitude,
      ianaTimezone,
    );
    stations.push(...res.stations);
    unresolved.push(...res.unresolved);
  }
  stations.sort((a, b) => a.jdUt1 - b.jdUt1);
  return { stations, unresolved };
}

function chooseSignCuspDeg(lonA: number, lonB: number): number {
  const signA = signOf(lonA);
  const signB = signOf(lonB);
  const delta = wrappedSiderealDiffDeg(lonB, lonA);
  if (delta >= 0) {
    return norm360(((signA + 1) % 12) * 30);
  }
  return norm360(signA * 30 === norm360(signB * 30 + 30) ? signA * 30 : ((signB + 1) % 12) * 30);
}

export async function findSignIngressesInWindow(params: {
  startJd: number;
  endJd: number;
  planets?: string[];
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude?: number;
  longitude?: number;
  ianaTimezone?: string;
  applyTrueNodeHysteresis?: boolean;
}): Promise<IngressSearchResult> {
  const {
    startJd,
    endJd,
    planets = ['Sun', 'Mars', 'Mercury', 'Jupiter', 'Saturn', 'Venus', 'Rahu', 'Ketu'],
    ayanamsa,
    nodeMode,
    latitude = 0,
    longitude = 0,
    ianaTimezone,
    applyTrueNodeHysteresis = true,
  } = params;

  if (planets.includes('Moon') && endJd - startJd > 45) {
    throw new Error('TRANSIT_SCAN_SCOPE_ERROR: Moon ingresses must be queried over <= 45d spans');
  }

  const useFineBase =
    planets.includes('Moon') ||
    (nodeMode === 'true' && (planets.includes('Rahu') || planets.includes('Ketu')));
  const stepDays = useFineBase ? TRUE_NODE_SCAN_STEP_DAYS : BASE_SCAN_STEP_DAYS;

  const samples = await chunkedTransitScan(
    startJd - stepDays,
    endJd + stepDays,
    stepDays,
    ayanamsa,
    nodeMode,
  );

  const allIngresses: SignIngressEvent[] = [];
  const allStations: StationEvent[] = [];
  const unresolved: UnresolvedTransitEvent[] = [];
  const resolutionNotes: string[] = [];

  if (nodeMode === 'true' && (planets.includes('Rahu') || planets.includes('Ketu'))) {
    resolutionNotes.push(
      'True Node mode uses 0.25d (6h) base scan + 0.05d near-cusp refinement; osculating excursions < 6h outside near-cusp neighborhoods exceed detection resolution.',
    );
  }

  for (const planet of planets) {
    const pIdx = planetIndexOf(planet);
    const stRes = await detectStationsFromSamples(
      samples,
      planet,
      startJd - stepDays,
      endJd + stepDays,
      ayanamsa,
      nodeMode,
      latitude,
      longitude,
      ianaTimezone,
    );
    allStations.push(...stRes.stations.filter(s => s.jdUt1 >= startJd && s.jdUt1 < endJd));
    unresolved.push(...stRes.unresolved);

    const planetIngresses: SignIngressEvent[] = [];
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const lonA = a.bodies[pIdx].lon;
      const lonB = b.bodies[pIdx].lon;
      const spA = a.bodies[pIdx].speedLon;
      const spB = b.bodies[pIdx].speedLon;

      const subStations = stRes.stations.filter(
        s => s.jdUt1 > a.jd + 1e-6 && s.jdUt1 < b.jd - 1e-6,
      );
      const splitPoints = [a.jd, ...subStations.map(s => s.jdUt1), b.jd];

      for (let sp = 0; sp < splitPoints.length - 1; sp++) {
        const t0 = splitPoints[sp];
        const t1 = splitPoints[sp + 1];
        const p0 =
          sp === 0 && subStations.length === 0
            ? { jd: a.jd, lon: lonA, speedLon: spA }
            : probeBodyAt(t0, pIdx, ayanamsa, nodeMode, latitude, longitude);
        const p1 =
          sp === splitPoints.length - 2 && subStations.length === 0
            ? { jd: b.jd, lon: lonB, speedLon: spB }
            : probeBodyAt(t1, pIdx, ayanamsa, nodeMode, latitude, longitude);

        const dt = p1.jd - p0.jd;
        const maxMove = Math.max(Math.abs(p0.speedLon), Math.abs(p1.speedLon)) * dt;
        const distA = minDistToMultiplesDeg(p0.lon, 30);
        const distB = minDistToMultiplesDeg(p1.lon, 30);
        const signsDiffer = signOf(p0.lon) !== signOf(p1.lon);
        // Same-sign near-cusp check applies only where direction reversal is physically possible (station-capable planets or True Node)
        const canReverseSameSign =
          STATION_CAPABLE_PLANETS.has(planet) || (nodeMode === 'true' && (pIdx === 7 || pIdx === 8));
        const nearCuspSameSign =
          !signsDiffer &&
          canReverseSameSign &&
          (distA <= maxMove + 0.15 ||
            distB <= maxMove + 0.15 ||
            (nodeMode === 'true' && (pIdx === 7 || pIdx === 8) && (distA <= 0.5 || distB <= 0.5)));

        if (!signsDiffer && !nearCuspSameSign && maxMove < 25) continue;

        // If signs already differ cleanly across <= 1d (and < 25 deg), bisect [p0, p1] directly; otherwise scan at 0.05d batch
        const deltaDirect = wrappedSiderealDiffDeg(p1.lon, p0.lon);
        let fine: Array<{ jd: number; lon: number; speedLon: number }>;
        if (signsDiffer && Math.abs(deltaDirect) < 25) {
          fine = [p0, p1];
        } else {
          const scanned = await chunkedTransitScan(
            p0.jd,
            p1.jd,
            CUSP_REFINE_STEP_DAYS,
            ayanamsa,
            nodeMode,
          );
          fine = scanned.map(row => ({
            jd: row.jd,
            lon: row.bodies[pIdx].lon,
            speedLon: row.bodies[pIdx].speedLon,
          }));
        }

        for (let k = 0; k < fine.length - 1; k++) {
          const u0 = fine[k];
          const u1 = fine[k + 1];
          const s0 = signOf(u0.lon);
          const s1 = signOf(u1.lon);
          if (s0 === s1) continue;

          const delta = wrappedSiderealDiffDeg(u1.lon, u0.lon);
          if (Math.abs(delta) >= 25) {
            unresolved.push({
              planet,
              startJd: u0.jd,
              endJd: u1.jd,
              kind: 'ingress',
              reason: `Multiple boundary crossings inside ${CUSP_REFINE_STEP_DAYS}d sub-step (delta=${delta.toFixed(2)} deg)`,
            });
            continue;
          }

          const cuspDeg = chooseSignCuspDeg(u0.lon, u1.lon);
          const root = bisectZeroFunction(
            u0.jd,
            wrappedSiderealDiffDeg(u0.lon, cuspDeg),
            u1.jd,
            wrappedSiderealDiffDeg(u1.lon, cuspDeg),
            t => wrappedSiderealDiffDeg(
              probeBodyAt(t, pIdx, ayanamsa, nodeMode, latitude, longitude).lon,
              cuspDeg,
            ),
            ROOT_BRACKET_TOLERANCE_DAYS,
          );

          if (!root.converged) {
            unresolved.push({
              planet,
              startJd: u0.jd,
              endJd: u1.jd,
              kind: 'ingress',
              reason: `Ingress root did not converge within ${MAX_ROOT_ITERATIONS} iterations`,
            });
            continue;
          }

          if (root.jd < startJd || root.jd >= endJd) continue;
          if (planetIngresses.some(ev => Math.abs(ev.jdUt1 - root.jd) < 2e-4 && ev.toSignIndex === s1)) {
            continue;
          }

          const isRetro = delta < 0 || s1 === (s0 + 11) % 12;
          planetIngresses.push({
            planet,
            jdUt1: root.jd,
            fromSignIndex: s0,
            fromSignName: signName(s0),
            toSignIndex: s1,
            toSignName: signName(s1),
            cuspLon: cuspDeg,
            direction: isRetro ? 'retrograde_reentry' : 'direct_ingress',
            localDateTime: ianaTimezone
              ? resolveJdToLocal(root.jd, ianaTimezone).formattedDateTime
              : undefined,
          });
        }
      }
    }

    // Optional deterministic < 6h hysteresis for oscillating True Node sign flips
    if (applyTrueNodeHysteresis && nodeMode === 'true' && (pIdx === 7 || pIdx === 8)) {
      planetIngresses.sort((x, y) => x.jdUt1 - y.jdUt1);
      const filtered: SignIngressEvent[] = [];
      let idx = 0;
      while (idx < planetIngresses.length) {
        const cur = planetIngresses[idx];
        const next = idx + 1 < planetIngresses.length ? planetIngresses[idx + 1] : null;
        if (
          next &&
          next.jdUt1 - cur.jdUt1 < TRUE_NODE_SCAN_STEP_DAYS &&
          cur.fromSignIndex === next.toSignIndex &&
          cur.toSignIndex === next.fromSignIndex
        ) {
          resolutionNotes.push(
            `True Node <6h wobble suppressed on ${planet} across ${cur.fromSignName}/${cur.toSignName}`,
          );
          idx += 2;
          continue;
        }
        filtered.push(cur);
        idx += 1;
      }
      allIngresses.push(...filtered);
    } else {
      allIngresses.push(...planetIngresses);
    }
  }

  allIngresses.sort((a, b) => a.jdUt1 - b.jdUt1);
  allStations.sort((a, b) => a.jdUt1 - b.jdUt1);
  return {
    ingresses: allIngresses,
    stations: allStations,
    unresolved,
    resolutionNotes,
  };
}

export async function findMoonSignAndNakshatraCrossings(params: {
  startJd: number;
  endJd: number;
  natalMoonSignIdx: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude?: number;
  longitude?: number;
  ianaTimezone?: string;
}): Promise<MoonCrossingResult> {
  const {
    startJd,
    endJd,
    natalMoonSignIdx,
    ayanamsa,
    nodeMode,
    latitude = 0,
    longitude = 0,
    ianaTimezone,
  } = params;

  const samples = await chunkedTransitScan(
    startJd - MOON_SCAN_STEP_DAYS,
    endJd + MOON_SCAN_STEP_DAYS,
    MOON_SCAN_STEP_DAYS,
    ayanamsa,
    nodeMode,
  );

  const events: MoonBoundaryEvent[] = [];
  const unresolved: UnresolvedTransitEvent[] = [];
  const pIdx = 1; // Moon

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const lonA = a.bodies[pIdx].lon;
    const lonB = b.bodies[pIdx].lon;

    const signA = signOf(lonA);
    const signB = signOf(lonB);
    const nakA = nakshatraOf(lonA).index;
    const nakB = nakshatraOf(lonB).index;
    const distSign = Math.min(minDistToMultiplesDeg(lonA, 30), minDistToMultiplesDeg(lonB, 30));
    const distNak = Math.min(
      minDistToMultiplesDeg(lonA, NAKSHATRA_SPAN_DEG),
      minDistToMultiplesDeg(lonB, NAKSHATRA_SPAN_DEG),
    );
    const spanDeg = norm360(lonB - lonA);

    if (signA === signB && nakA === nakB && distSign > 4.2 && distNak > 4.2 && spanDeg < 12) {
      continue;
    }

    // Over 0.25d, Moon moves < 4 deg (<< 13.33 deg Nakshatra span): bisect [a, b] directly unless spanDeg >= 12
    const fine =
      spanDeg < 12
        ? [
            { jd: a.jd, lon: lonA, speedLon: a.bodies[pIdx].speedLon },
            { jd: b.jd, lon: lonB, speedLon: b.bodies[pIdx].speedLon },
          ]
        : buildUniformSubGrid(a.jd, b.jd, CUSP_REFINE_STEP_DAYS).map(t =>
            probeBodyAt(t, pIdx, ayanamsa, nodeMode, latitude, longitude),
          );

    for (let k = 0; k < fine.length - 1; k++) {
      const u0 = fine[k];
      const u1 = fine[k + 1];

      // Sign crossing
      const s0 = signOf(u0.lon);
      const s1 = signOf(u1.lon);
      if (s0 !== s1) {
        const cuspDeg = norm360(((s0 + 1) % 12) * 30);
        const root = bisectZeroFunction(
          u0.jd,
          wrappedSiderealDiffDeg(u0.lon, cuspDeg),
          u1.jd,
          wrappedSiderealDiffDeg(u1.lon, cuspDeg),
          t => wrappedSiderealDiffDeg(
            probeBodyAt(t, pIdx, ayanamsa, nodeMode, latitude, longitude).lon,
            cuspDeg,
          ),
          ROOT_BRACKET_TOLERANCE_DAYS,
        );
        if (!root.converged) {
          unresolved.push({
            planet: 'Moon',
            startJd: u0.jd,
            endJd: u1.jd,
            kind: 'moon_boundary',
            reason: 'Moon sign boundary root did not converge',
          });
        } else if (root.jd >= startJd && root.jd < endJd) {
          events.push({
            kind: 'moon_sign',
            jdUt1: root.jd,
            fromIndex: s0,
            fromLabel: signName(s0),
            toIndex: s1,
            toLabel: signName(s1),
            localDateTime: ianaTimezone
              ? resolveJdToLocal(root.jd, ianaTimezone).formattedDateTime
              : undefined,
          });
        }
      }

      // Nakshatra crossing
      const n0 = nakshatraOf(u0.lon).index;
      const n1 = nakshatraOf(u1.lon).index;
      if (n0 !== n1) {
        const cuspDeg = norm360(((n0 + 1) % 27) * NAKSHATRA_SPAN_DEG);
        const root = bisectZeroFunction(
          u0.jd,
          wrappedSiderealDiffDeg(u0.lon, cuspDeg),
          u1.jd,
          wrappedSiderealDiffDeg(u1.lon, cuspDeg),
          t => wrappedSiderealDiffDeg(
            probeBodyAt(t, pIdx, ayanamsa, nodeMode, latitude, longitude).lon,
            cuspDeg,
          ),
          ROOT_BRACKET_TOLERANCE_DAYS,
        );
        if (!root.converged) {
          unresolved.push({
            planet: 'Moon',
            startJd: u0.jd,
            endJd: u1.jd,
            kind: 'moon_boundary',
            reason: 'Moon Nakshatra boundary root did not converge',
          });
        } else if (root.jd >= startJd && root.jd < endJd) {
          events.push({
            kind: 'moon_nakshatra',
            jdUt1: root.jd,
            fromIndex: n0,
            fromLabel: NAKSHATRAS[n0],
            toIndex: n1,
            toLabel: NAKSHATRAS[n1],
            localDateTime: ianaTimezone
              ? resolveJdToLocal(root.jd, ianaTimezone).formattedDateTime
              : undefined,
          });
        }
      }
    }
  }

  events.sort((a, b) => a.jdUt1 - b.jdUt1);

  // Build Chandrashtama (8th Moon sign from natalMoonSignIdx) [startJd, endJd) windows
  const chandrashtamaSignIdx = (natalMoonSignIdx + 7) % 12;
  const moonSignEvents = events.filter(e => e.kind === 'moon_sign');
  const chandrashtamaWindows: ChandrashtamaWindow[] = [];

  const atStart = probeBodyAt(startJd, pIdx, ayanamsa, nodeMode, latitude, longitude);
  let activeStart: number | null = signOf(atStart.lon) === chandrashtamaSignIdx ? startJd : null;

  for (const ev of moonSignEvents) {
    if (ev.toIndex === chandrashtamaSignIdx && activeStart === null) {
      activeStart = ev.jdUt1;
    } else if (ev.fromIndex === chandrashtamaSignIdx && activeStart !== null) {
      chandrashtamaWindows.push({
        startJd: activeStart,
        endJd: ev.jdUt1,
        startLocal: ianaTimezone ? resolveJdToLocal(activeStart, ianaTimezone).formattedDateTime : undefined,
        endLocal: ianaTimezone ? resolveJdToLocal(ev.jdUt1, ianaTimezone).formattedDateTime : undefined,
      });
      activeStart = null;
    }
  }
  if (activeStart !== null) {
    chandrashtamaWindows.push({
      startJd: activeStart,
      endJd,
      startLocal: ianaTimezone ? resolveJdToLocal(activeStart, ianaTimezone).formattedDateTime : undefined,
      endLocal: ianaTimezone ? resolveJdToLocal(endJd, ianaTimezone).formattedDateTime : undefined,
    });
  }

  return { events, chandrashtamaWindows, unresolved };
}
