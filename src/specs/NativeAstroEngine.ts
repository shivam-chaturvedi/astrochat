import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface NativeInitResult {
  swephVersion: string;
  tzdataVersion: string;
  ephemerisAssetHash: string;
  placesCount: number;
}

export interface NativeBatchRequest {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  ianaTimezone: string;
  hasManualOffset: boolean;
  manualOffsetMinutes: number;
  dstFold: number;
  latitude: number;
  longitude: number;
  altitudeMeters: number;
  ayanamsaCode: number;
  nodeMode: number;
  houseSystem: number;
  sunriseFlags: number;
  ephemModeReq: number;
  includeSensitivityScan: boolean;
}

export interface NativePlaceHit {
  geonameId: number;
  name: string;
  district: string;
  state: string;
  countryCode: string;
  countryName: string;
  latitude: number;
  longitude: number;
  timezone: string;
  population: number;
  featureCode: string;
}

export interface Spec extends TurboModule {
  initEngine(epheDir: string, dbDir: string): Promise<NativeInitResult>;
  computeBirthBatchAsync(req: NativeBatchRequest): Promise<number[]>;
  computeInstantSync(
    jdUt1: number,
    ayanamsaCode: number,
    nodeMode: number,
    latitude: number,
    longitude: number,
  ): number[];
  computeTransitScanBatchAsync(
    startJd: number,
    endJd: number,
    stepDays: number,
    ayanamsaCode: number,
    nodeMode: number,
  ): Promise<number[]>;
  findPanchangaCrossingsBatchAsync(
    birthJd: number,
    ayanamsaCode: number,
  ): Promise<number[]>;
  searchPlacesSync(
    query: string,
    countryBias: string,
    limit: number,
  ): NativePlaceHit[];
  execUserSql(op: string, key: string, payload: string): string;
}

export default TurboModuleRegistry.get<Spec>('NativeAstroEngine');
