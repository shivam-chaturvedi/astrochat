import NativeAstroEngine, {
  NativeBatchRequest,
  NativeInitResult,
  NativePlaceHit,
} from '../specs/NativeAstroEngine';
import { AYANAMSA_CODES } from '../data/astroConstants';
import { AyanamsaSystem, NodeMode } from '../types/astro';

declare const process:
  | { env?: { JEST_WORKER_ID?: string } }
  | undefined;

export const ENGINE_VERSION = '1.1.0-sweph2.10.04';

export interface EngineRuntimeInfo extends NativeInitResult {
  initialized: boolean;
}

let cachedInit: EngineRuntimeInfo | null = null;
let initPromise: Promise<EngineRuntimeInfo> | null = null;

function isJestEnv(): boolean {
  return (
    typeof process !== 'undefined' &&
    Boolean(process.env && process.env.JEST_WORKER_ID)
  );
}

export type TestDbWorkerOp =
  | { op: 'quick_check' }
  | { op: 'quarantine_corrupt' }
  | { op: 'prune_quarantine'; maxAgeDays: number; maxCount: number }
  | { op: 'begin_tx' }
  | { op: 'commit_tx'; txToken: string }
  | { op: 'rollback_tx'; txToken: string }
  | { op: 'query'; sql: string; paramsJson: string; txToken: string }
  | { op: 'exec'; sql: string; paramsJson: string; txToken: string }
  | { op: 'exec_batch'; opsJson: string }
  | { op: 'exec_script'; sqlScript: string; txToken: string }
  | { op: 'purge_all' }
  | { op: 'check_model'; filename: string; dbDir?: string }
  | { op: 'reinit'; dbDir?: string }
  | { op: 'simulate_invalidate' }
  | { op: 'set_watchdog_ttl_ms'; ttlMs: number };

let testCliExecutor: ((args: string[]) => unknown) | null = null;
let testDbWorkerExecutor:
  | ((cmd: TestDbWorkerOp) => Promise<Record<string, unknown>>)
  | null = null;
let testLocalModelDir: string | null = null;

export function setTestCliExecutor(fn: ((args: string[]) => unknown) | null): void {
  testCliExecutor = fn;
}

export function setTestDbWorkerExecutor(
  fn: ((cmd: TestDbWorkerOp) => Promise<Record<string, unknown>>) | null,
): void {
  testDbWorkerExecutor = fn;
}

export function setTestLocalModelDir(dir: string | null): void {
  testLocalModelDir = dir;
}

export function getTestDbWorkerExecutor():
  | ((cmd: TestDbWorkerOp) => Promise<Record<string, unknown>>)
  | null {
  return testDbWorkerExecutor;
}

export function getNativeAstroEngineForDbClient() {
  return NativeAstroEngine;
}

function runCliJson(args: string[]): unknown {
  if (!testCliExecutor) {
    throw new Error('Test C++ CLI bridge not registered via setTestCliExecutor.');
  }
  return testCliExecutor(args);
}

export async function ensureNativeEngineInitialized(): Promise<EngineRuntimeInfo> {
  if (cachedInit?.initialized) return cachedInit;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (NativeAstroEngine) {
      const res = await NativeAstroEngine.initEngine('', '');
      cachedInit = { ...res, initialized: true };
      return cachedInit;
    }
    if (isJestEnv()) {
      const info = runCliJson(['init', '/tmp/astro_build_cache']) as NativeInitResult;
      cachedInit = { ...info, initialized: true };
      return cachedInit;
    }
    throw new Error(
      'NativeAstroEngine TurboModule is unavailable in this build. Rebuild Android/iOS native modules.',
    );
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export function getEngineRuntimeMeta(): EngineRuntimeInfo {
  return (
    cachedInit ?? {
      swephVersion: '2.10.04',
      tzdataVersion: '2026f',
      ephemerisAssetHash: 'pending',
      placesCount: 0,
      initialized: false,
    }
  );
}

export async function computeBirthBatch(
  req: Omit<NativeBatchRequest, 'ayanamsaCode' | 'nodeMode'> & {
    ayanamsa?: AyanamsaSystem;
    nodeMode?: NodeMode;
  },
): Promise<number[]> {
  await ensureNativeEngineInitialized();
  const fullReq: NativeBatchRequest = {
    ...req,
    ayanamsaCode: AYANAMSA_CODES[req.ayanamsa ?? 'lahiri'],
    nodeMode: (req.nodeMode ?? 'mean') === 'true' ? 1 : 0,
  };

  if (NativeAstroEngine) {
    return NativeAstroEngine.computeBirthBatchAsync(fullReq);
  }
  if (isJestEnv()) {
    return runCliJson([
      'batch_json',
      JSON.stringify(fullReq),
      '/tmp/astro_build_cache',
    ]) as number[];
  }
  throw new Error('NativeAstroEngine unavailable');
}

export function computeInstantPositions(
  jdUt1: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  latitude: number,
  longitude: number,
): number[] {
  const ayanamsaCode = AYANAMSA_CODES[ayanamsa];
  const nm = nodeMode === 'true' ? 1 : 0;
  if (NativeAstroEngine) {
    return NativeAstroEngine.computeInstantSync(
      jdUt1,
      ayanamsaCode,
      nm,
      latitude,
      longitude,
    );
  }
  if (isJestEnv()) {
    return runCliJson([
      'instant',
      String(jdUt1),
      String(ayanamsaCode),
      String(nm),
      String(latitude),
      String(longitude),
      '/tmp/astro_build_cache',
    ]) as number[];
  }
  throw new Error('NativeAstroEngine unavailable');
}

export async function computeTransitScan(
  startJd: number,
  endJd: number,
  stepDays: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
): Promise<number[]> {
  await ensureNativeEngineInitialized();
  const ayCode = AYANAMSA_CODES[ayanamsa];
  const nm = nodeMode === 'true' ? 1 : 0;
  if (NativeAstroEngine) {
    return NativeAstroEngine.computeTransitScanBatchAsync(
      startJd,
      endJd,
      stepDays,
      ayCode,
      nm,
    );
  }
  if (isJestEnv()) {
    return runCliJson([
      'scan',
      String(startJd),
      String(endJd),
      String(stepDays),
      String(ayCode),
      String(nm),
      '/tmp/astro_build_cache',
    ]) as number[];
  }
  throw new Error('NativeAstroEngine unavailable');
}

export async function findPanchangaCrossings(
  birthJd: number,
  ayanamsa: AyanamsaSystem,
): Promise<number[]> {
  await ensureNativeEngineInitialized();
  const ayCode = AYANAMSA_CODES[ayanamsa];
  if (NativeAstroEngine) {
    return NativeAstroEngine.findPanchangaCrossingsBatchAsync(birthJd, ayCode);
  }
  if (isJestEnv()) {
    return runCliJson([
      'panchanga',
      String(birthJd),
      String(ayCode),
      '/tmp/astro_build_cache',
    ]) as number[];
  }
  throw new Error('NativeAstroEngine unavailable');
}

export function searchPlaces(
  query: string,
  countryBias: string = 'IN',
  limit: number = 40,
): NativePlaceHit[] {
  if (NativeAstroEngine) {
    return NativeAstroEngine.searchPlacesSync(query, countryBias, limit);
  }
  if (isJestEnv()) {
    return runCliJson([
      'search_json',
      '/tmp/astro_build_cache',
      query,
      countryBias,
      String(limit),
    ]) as NativePlaceHit[];
  }
  return [];
}

export interface ResolvedTimePreview {
  offsetMinutes: number;
  dstStatus: number;
}

export function resolveTimePreview(params: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  ianaTimezone: string;
  hasManualOffset: boolean;
  manualOffsetMinutes: number;
  dstFold: 0 | 1;
}): ResolvedTimePreview {
  let raw: number[];
  if (NativeAstroEngine) {
    raw = NativeAstroEngine.resolveTimePreviewSync(
      params.year,
      params.month,
      params.day,
      params.hour,
      params.minute,
      params.second,
      params.ianaTimezone,
      params.hasManualOffset,
      params.manualOffsetMinutes,
      params.dstFold,
    );
  } else if (isJestEnv()) {
    raw = runCliJson([
      'resolve_time_preview',
      String(params.year),
      String(params.month),
      String(params.day),
      String(params.hour),
      String(params.minute),
      String(params.second),
      params.ianaTimezone,
      params.hasManualOffset ? '1' : '0',
      String(params.manualOffsetMinutes),
      String(params.dstFold),
    ]) as number[];
  } else {
    throw new Error('NativeAstroEngine unavailable');
  }
  return {
    offsetMinutes: Math.round(raw[0] ?? 0),
    dstStatus: Math.round(raw[1] ?? 0),
  };
}

export interface ResolvedLocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  offsetMinutes: number;
  dstStatus: number;
  utcEpochSec: number;
  formattedDateTime: string;
  formattedTime: string;
  formattedDate: string;
}

export interface ResolvedUtcTime {
  utcEpochSec: number;
  jdUt1: number;
  jdTt: number;
  offsetMinutes: number;
  dstStatus: number;
}

export interface VedicDayBounds {
  midnightStartJd: number;
  midnightEndJd: number;
  sunriseJd: number | null;
  sunsetJd: number | null;
  boundaryStartJd: number;
  boundaryEndJd: number;
  solarDayStatus: 'astronomical' | 'polar_midnight_sun' | 'polar_night';
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function resolveUtcToLocal(
  utcEpochSec: number,
  ianaTimezone: string,
): ResolvedLocalTime {
  if (!Number.isFinite(utcEpochSec)) {
    throw new Error('INVALID_UTC_EPOCH: utcEpochSec must be finite');
  }
  let raw: number[];
  if (NativeAstroEngine) {
    raw = NativeAstroEngine.resolveUtcToLocalSync(utcEpochSec, ianaTimezone);
  } else if (isJestEnv()) {
    raw = runCliJson([
      'utc_to_local',
      String(Math.round(utcEpochSec)),
      ianaTimezone,
    ]) as number[];
  } else {
    throw new Error('NativeAstroEngine unavailable');
  }
  const [year, month, day, hour, minute, second, offsetMinutes, dstStatus, resolvedEpoch] = raw;
  const formattedTime = `${pad2(hour)}:${pad2(minute)}`;
  const formattedDate = `${pad2(day)} ${MONTH_SHORT[Math.max(0, Math.min(11, month - 1))]} ${year}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    offsetMinutes,
    dstStatus,
    utcEpochSec: resolvedEpoch,
    formattedTime,
    formattedDate,
    formattedDateTime: `${formattedDate} · ${formattedTime}`,
  };
}

export function resolveJdToLocal(
  jdUt1: number,
  ianaTimezone: string,
): ResolvedLocalTime {
  if (!Number.isFinite(jdUt1)) {
    throw new Error('INVALID_JD: jdUt1 must be finite');
  }
  const utcEpochSec = Math.round((jdUt1 - 2440587.5) * 86400);
  return resolveUtcToLocal(utcEpochSec, ianaTimezone);
}

export function resolveWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ianaTimezone: string,
  dstFold: 0 | 1 = 0,
): ResolvedUtcTime {
  let raw: number[];
  if (NativeAstroEngine) {
    raw = NativeAstroEngine.resolveWallClockToUtcSync(
      year,
      month,
      day,
      hour,
      minute,
      second,
      ianaTimezone,
      dstFold,
    );
  } else if (isJestEnv()) {
    raw = runCliJson([
      'wall_to_utc',
      String(year),
      String(month),
      String(day),
      String(hour),
      String(minute),
      String(second),
      ianaTimezone,
      String(dstFold),
    ]) as number[];
  } else {
    throw new Error('NativeAstroEngine unavailable');
  }
  return {
    utcEpochSec: raw[0],
    jdUt1: raw[1],
    jdTt: raw[2],
    offsetMinutes: raw[3],
    dstStatus: raw[4],
  };
}

export function computeVedicDayBounds(
  year: number,
  month: number,
  day: number,
  ianaTimezone: string,
  latitude: number,
  longitude: number,
  sunriseFlags: number = 768,
): VedicDayBounds {
  let raw: (number | null)[];
  if (NativeAstroEngine) {
    raw = NativeAstroEngine.computeVedicDayBoundsSync(
      year,
      month,
      day,
      ianaTimezone,
      latitude,
      longitude,
      sunriseFlags,
    );
  } else if (isJestEnv()) {
    raw = runCliJson([
      'day_bounds',
      String(year),
      String(month),
      String(day),
      ianaTimezone,
      String(latitude),
      String(longitude),
      String(sunriseFlags),
    ]) as (number | null)[];
  } else {
    throw new Error('NativeAstroEngine unavailable');
  }
  const srRaw = raw[2];
  const ssRaw = raw[3];
  const sr = srRaw !== null && Number.isFinite(srRaw) ? srRaw : null;
  const ss = ssRaw !== null && Number.isFinite(ssRaw) ? ssRaw : null;
  const code = Math.round(raw[6] ?? 0);
  const solarDayStatus: VedicDayBounds['solarDayStatus'] =
    code === 0 ? 'astronomical' : code === 1 ? 'polar_midnight_sun' : 'polar_night';
  return {
    midnightStartJd: raw[0] as number,
    midnightEndJd: raw[1] as number,
    sunriseJd: sr,
    sunsetJd: ss,
    boundaryStartJd: raw[4] as number,
    boundaryEndJd: raw[5] as number,
    solarDayStatus,
  };
}



export function computeVargaLagnaMargins(params: {
  jdUt1: number;
  ayanamsa: AyanamsaSystem;
  latitude: number;
  longitude: number;
  houseSystemCharCode?: number;
  vargaNumbers: number[];
}): number[] {
  const ayCode = AYANAMSA_CODES[params.ayanamsa];
  const hsys = params.houseSystemCharCode ?? 80; // 'P'
  if (NativeAstroEngine) {
    return NativeAstroEngine.computeVargaLagnaMarginsSync(
      params.jdUt1,
      ayCode,
      params.latitude,
      params.longitude,
      hsys,
      params.vargaNumbers,
    );
  }
  if (isJestEnv()) {
    return runCliJson([
      'varga_margins',
      String(params.jdUt1),
      String(ayCode),
      String(params.latitude),
      String(params.longitude),
      String(hsys),
      params.vargaNumbers.join(','),
      '/tmp/astro_build_cache',
    ]) as number[];
  }
  throw new Error('NativeAstroEngine unavailable');
}

export interface LocalModelFileProbe {
  exists: boolean;
  path: string | null;
  byteSize: number;
  validHeader: boolean;
  ggufVersion: number;
  error?: string;
}

export function checkLocalModelFile(filename: string): LocalModelFileProbe {
  if (NativeAstroEngine) {
    return JSON.parse(
      NativeAstroEngine.checkLocalModelFileSync(filename),
    ) as LocalModelFileProbe;
  }
  if (isJestEnv()) {
    const baseDir = testLocalModelDir ?? '/tmp/astro_build_cache';
    return runCliJson([
      'check_model',
      filename,
      baseDir,
    ]) as LocalModelFileProbe;
  }
  return {
    exists: false,
    path: null,
    byteSize: 0,
    validHeader: false,
    ggufVersion: 0,
    error: 'NATIVE_ENGINE_UNAVAILABLE',
  };
}

export type { NativePlaceHit, NativeBatchRequest };
