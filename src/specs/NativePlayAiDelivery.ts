import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface NativeLocalModelProbe {
  exists: boolean;
  path: string | null;
  byteSize: number;
  validHeader: boolean;
}

export interface NativeAiPackState {
  packName: string;
  status: number;
  bytesDownloaded: number;
  totalBytesToDownload: number;
  transferProgressPercentage: number;
  errorCode: number;
  assetsPath: string | null;
}

export interface NativeModelVerificationResult {
  valid: boolean;
  reason: string;
  byteSize: number;
  validHeader: boolean;
}

export interface Spec extends TurboModule {
  checkLocalDevModel(filename: string): NativeLocalModelProbe;
  checkAvailableStorageBytes(): Promise<number>;
  verifyModelFile(
    filePath: string,
    expectedByteSize: number,
    expectedSha256: string,
  ): Promise<NativeModelVerificationResult>;
  getPackState(packName: string): Promise<NativeAiPackState>;
  fetchPack(packName: string): Promise<NativeAiPackState>;
  requestConfirmation(packName: string): Promise<boolean>;
  cancelFetch(packName: string): void;
  isWifiConnected(): Promise<boolean>;
  startDevInternetDownload(
    url: string,
    filename: string,
    expectedByteSize: number,
    expectedSha256: string,
    wifiOnly: boolean,
  ): Promise<NativeAiPackState>;
  cancelDevInternetDownload(): void;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.get<Spec>('PlayAiDelivery');
