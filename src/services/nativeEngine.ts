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

export const ENGINE_VERSION = '1.0.0-sweph2.10.04';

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

let testCliExecutor: ((args: string[]) => unknown) | null = null;

export function setTestCliExecutor(fn: ((args: string[]) => unknown) | null): void {
  testCliExecutor = fn;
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

export function execUserStorageOp(
  op: 'get' | 'set' | 'del' | 'purge_all',
  ns: string,
  key: string,
  payload: string = '',
): string {
  const packedKey = `${ns}:${key}`;
  if (NativeAstroEngine) {
    return NativeAstroEngine.execUserSql(op, packedKey, payload);
  }
  if (isJestEnv()) {
    return (
      runCliJson([
        'sql',
        '/tmp/astro_build_cache',
        op,
        packedKey,
        payload,
      ]) as { result: string }
    ).result;
  }
  return '';
}

export type { NativePlaceHit, NativeBatchRequest };
