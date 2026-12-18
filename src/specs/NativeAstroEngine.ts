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
  // Returns [year, month, day, hour, minute, second, offsetMinutes, dstStatus, utcEpochSec]
  resolveUtcToLocalSync(utcEpochSec: number, ianaTimezone: string): number[];
  // Returns [utcEpochSec, jdUt1, jdTt, offsetMinutes, dstStatus]
  resolveWallClockToUtcSync(
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second: number,
    ianaTimezone: string,
    dstFold: number,
  ): number[];
  // Returns [M_d_jdUt1, M_next_jdUt1, sr_d_jdUt1, ss_d_jdUt1, B_d_jdUt1, B_next_jdUt1, statusCode]
  computeVedicDayBoundsSync(
    year: number,
    month: number,
    day: number,
    ianaTimezone: string,
    latitude: number,
    longitude: number,
    sunriseFlags: number,
  ): number[];
  // Guarded SQLite primitives for astro_user.sqlite (called exclusively by src/db/client.ts)
  dbQuickCheckSync(): string;
  dbQuarantineCorruptSync(): string;
  dbPruneQuarantineFilesSync(maxAgeDays: number, maxCount: number): void;
  dbBeginTxSync(): string;
  dbCommitTxSync(txToken: string): string;
  dbRollbackTxSync(txToken: string): string;
  dbQuerySync(sql: string, paramsJson: string, txToken: string): string;
  dbExecSync(sql: string, paramsJson: string, txToken: string): string;
  dbExecTransactionBatchSync(opsJson: string): string;
  dbExecScriptSync(sqlScript: string, txToken: string): string;
  dbPurgeAllFilesSync(): string;
  resolveTimePreviewSync(
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second: number,
    ianaTimezone: string,
    hasManualOffset: boolean,
    manualOffsetMinutes: number,
    dstFold: number,
  ): number[];
  computeVargaLagnaMarginsSync(
    jdUt1: number,
    ayanamsaCode: number,
    latitude: number,
    longitude: number,
    houseSystem: number,
    vargaNumbers: number[],
  ): number[];
  checkLocalModelFileSync(filename: string): string;
}

export default TurboModuleRegistry.get<Spec>('NativeAstroEngine');
