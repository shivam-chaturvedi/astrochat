import { DeviceEventEmitter, Platform } from 'react-native';
import { getAppEnv } from '../../config/appEnv';
import {
  checkLocalModelFile,
  LocalModelFileProbe,
} from '../../services/nativeEngine';
import NativePlayAiDelivery, {
  NativeAiPackState,
  Spec as NativePlayAiDeliverySpec,
} from '../../specs/NativePlayAiDelivery';
import {
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
  MODEL_REGISTRY,
} from './modelConfig';

export const PLAY_AI_PACK_STATUS = {
  UNKNOWN: 0,
  PENDING: 1,
  DOWNLOADING: 2,
  TRANSFERRING: 3,
  COMPLETED: 4,
  FAILED: 5,
  CANCELED: 6,
  WAITING_FOR_WIFI: 7,
  NOT_INSTALLED: 8,
  REQUIRES_USER_CONFIRMATION: 9,
} as const;

export type ModelStatus =
  | 'ready'
  | 'not_downloaded'
  | 'downloading'
  | 'waiting_for_wifi'
  | 'requires_user_confirmation'
  | 'verifying'
  | 'download_failed'
  | 'unavailable';

export interface ModelStateSnapshot {
  status: ModelStatus;
  modelId: string;
  modelPath: string | null;
  downloadedBytes: number;
  totalBytes: number;
  progressPct: number;
  source: 'dev_local' | 'dev_internet_sim' | 'play_ai_pack';
  error?: string;
}

export interface InstallModelOptions {
  wifiOnly?: boolean;
}

export interface ModelProvider {
  getState(modelId?: string): Promise<ModelStateSnapshot>;
  subscribe(listener: (state: ModelStateSnapshot) => void): () => void;
  requestInstall(modelId?: string, options?: InstallModelOptions): Promise<void>;
  requestCellularOrConsent(modelId?: string): Promise<boolean>;
  cancelInstall?(modelId?: string): Promise<void>;
  resetSimulationForPreview?(modelId?: string): Promise<void>;
  verifyIntegrity(modelPath: string, expectedSha256: string): Promise<boolean>;
}

export type ModelProbeFn = (filename: string) => LocalModelFileProbe;
export type IntegrityVerifierFn = (
  modelPath: string,
  expectedSha256: string,
) => Promise<boolean>;

/**
 * Development ModelProvider whose state is derived strictly from the filesystem via native C++
 * (`files/models/<filename>`), with zero key-value or SQLite state persistence.
 */
export class DevFileModelProvider implements ModelProvider {
  private readonly listeners = new Set<(state: ModelStateSnapshot) => void>();
  private readonly probeFn: ModelProbeFn;
  private readonly integrityFn?: IntegrityVerifierFn;

  constructor(options?: {
    probeFn?: ModelProbeFn;
    integrityVerifier?: IntegrityVerifierFn;
  }) {
    this.probeFn = options?.probeFn ?? checkLocalModelFile;
    this.integrityFn = options?.integrityVerifier;
  }

  private emit(snapshot: ModelStateSnapshot): void {
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  async getState(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<ModelStateSnapshot> {
    const cfg = getModelConfig(modelId);
    let probe: LocalModelFileProbe;
    try {
      probe = this.probeFn(cfg.filename);
    } catch (err) {
      const snap: ModelStateSnapshot = {
        status: 'unavailable',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'dev_local',
        error: err instanceof Error ? err.message : String(err),
      };
      this.emit(snap);
      return snap;
    }

    if (!probe.exists || !probe.path) {
      const snap: ModelStateSnapshot = {
        status:
          probe.error === 'INVALID_MODEL_FILENAME'
            ? 'unavailable'
            : 'not_downloaded',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'dev_local',
        error: probe.error,
      };
      this.emit(snap);
      return snap;
    }

    const exactSizeMatches =
      cfg.expectedByteSize > 0
        ? probe.byteSize === cfg.expectedByteSize
        : probe.byteSize > 0;

    if (!probe.validHeader || !exactSizeMatches) {
      const snap: ModelStateSnapshot = {
        status: 'unavailable',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: probe.byteSize,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'dev_local',
        error: !probe.validHeader
          ? 'INVALID_GGUF_HEADER'
          : 'MODEL_BYTE_SIZE_MISMATCH',
      };
      this.emit(snap);
      return snap;
    }

    const snap: ModelStateSnapshot = {
      status: 'ready',
      modelId: cfg.id,
      modelPath: probe.path,
      downloadedBytes: probe.byteSize,
      totalBytes: cfg.expectedByteSize,
      progressPct: 100,
      source: 'dev_local',
    };
    this.emit(snap);
    return snap;
  }

  subscribe(listener: (state: ModelStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async requestInstall(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
    _options?: InstallModelOptions,
  ): Promise<void> {
    await this.getState(modelId);
  }

  async requestCellularOrConsent(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<boolean> {
    const snap = await this.getState(modelId);
    return snap.status === 'ready';
  }

  async verifyIntegrity(
    modelPath: string,
    _expectedSha256: string,
  ): Promise<boolean> {
    if (!modelPath) return false;
    if (this.integrityFn) {
      return this.integrityFn(modelPath, _expectedSha256);
    }
    const cfg = Object.values(MODEL_REGISTRY).find(
      c =>
        modelPath.endsWith(`/${c.filename}`) ||
        modelPath.endsWith(`\\${c.filename}`),
    );
    const targetCfg = cfg ?? getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    const probe = this.probeFn(targetCfg.filename);
    return Boolean(
      probe.exists &&
        probe.validHeader &&
        probe.path === modelPath &&
        (!targetCfg.expectedByteSize ||
          probe.byteSize === targetCfg.expectedByteSize),
    );
  }
}

function mapPlayStatusToModelStatus(
  status: number,
  assetsPath: string | null,
  bytesDownloaded = 0,
  totalBytes = 0,
): ModelStatus {
  switch (status) {
    case PLAY_AI_PACK_STATUS.COMPLETED:
      return assetsPath ? 'ready' : 'not_downloaded';
    case PLAY_AI_PACK_STATUS.TRANSFERRING:
      return totalBytes > 0 && bytesDownloaded >= totalBytes
        ? 'verifying'
        : 'downloading';
    case PLAY_AI_PACK_STATUS.DOWNLOADING:
    case PLAY_AI_PACK_STATUS.PENDING:
      return 'downloading';
    case PLAY_AI_PACK_STATUS.WAITING_FOR_WIFI:
      return 'waiting_for_wifi';
    case PLAY_AI_PACK_STATUS.REQUIRES_USER_CONFIRMATION:
      return 'requires_user_confirmation';
    case PLAY_AI_PACK_STATUS.FAILED:
    case PLAY_AI_PACK_STATUS.CANCELED:
      return 'download_failed';
    case PLAY_AI_PACK_STATUS.NOT_INSTALLED:
      return 'not_downloaded';
    default:
      return 'unavailable';
  }
}

const STORAGE_HEADROOM_BYTES = 50 * 1024 * 1024;

/**
 * Production Play On-device AI ModelProvider backed by `PlayAiDeliveryModule`.
 * Queries `AiPackManager.getPackLocation` freshly at runtime (never caches paths on disk),
 * and only falls back to local dev files when `allowDevFallback` is explicitly enabled.
 */
export class PlayAiDeliveryModelProvider implements ModelProvider {
  private readonly listeners = new Set<(state: ModelStateSnapshot) => void>();
  private readonly nativeMod: NativePlayAiDeliverySpec;
  private readonly devFallback: DevFileModelProvider;
  private readonly allowDevFallback: boolean;
  private readonly subscribeNativeEvents: boolean;
  private nativeSub: { remove: () => void } | null = null;
  private lastModelId = DEFAULT_OFFLINE_MODEL_ID;
  private verifiedPlayPackIds = new Set<string>();

  constructor(options?: {
    nativeModule?: NativePlayAiDeliverySpec;
    devFallback?: DevFileModelProvider;
    allowDevFallback?: boolean;
    subscribeNativeEvents?: boolean;
  }) {
    this.nativeMod = options?.nativeModule ?? NativePlayAiDelivery!;
    this.devFallback = options?.devFallback ?? new DevFileModelProvider();
    this.allowDevFallback = options?.allowDevFallback ?? false;
    this.subscribeNativeEvents = options?.subscribeNativeEvents ?? true;
  }

  private ensureEventSubscription(): void {
    if (
      !this.subscribeNativeEvents ||
      this.nativeSub ||
      typeof DeviceEventEmitter?.addListener !== 'function'
    ) {
      return;
    }
    this.nativeSub = DeviceEventEmitter.addListener(
      'onAiPackStateUpdate',
      (raw: NativeAiPackState) => {
        const snap = this.mapNativeState(this.lastModelId, raw);
        if (snap.status === 'ready' && snap.modelPath) {
          void this.verifyCompletedPack(this.lastModelId, snap);
          return;
        }
        this.emit(snap);
      },
    );
  }

  private async verifyCompletedPack(
    modelId: string,
    snap: ModelStateSnapshot,
  ): Promise<ModelStateSnapshot> {
    if (!snap.modelPath || typeof this.nativeMod.verifyModelFile !== 'function') {
      this.emit(snap);
      return snap;
    }
    if (this.verifiedPlayPackIds.has(snap.modelPath)) {
      this.emit(snap);
      return snap;
    }
    this.emit({
      ...snap,
      status: 'verifying',
      modelPath: null,
      progressPct: 100,
    });
    const cfg = getModelConfig(modelId);
    const res = await this.nativeMod.verifyModelFile(
      snap.modelPath,
      cfg.expectedByteSize,
      cfg.sha256,
    );
    if (!res.valid) {
      const failedSnap: ModelStateSnapshot = {
        ...snap,
        status: 'download_failed',
        modelPath: null,
        error: res.reason || 'MODEL_INTEGRITY_FAILED',
      };
      this.emit(failedSnap);
      return failedSnap;
    }
    this.verifiedPlayPackIds.add(snap.modelPath);
    this.emit(snap);
    return snap;
  }

  private emit(snap: ModelStateSnapshot): void {
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private mapNativeState(
    modelId: string,
    pack: NativeAiPackState,
  ): ModelStateSnapshot {
    const cfg = getModelConfig(modelId);
    const totalBytes =
      pack.totalBytesToDownload > 0
        ? pack.totalBytesToDownload
        : cfg.expectedByteSize;
    const downloadedBytes = Math.max(0, pack.bytesDownloaded);
    const status = mapPlayStatusToModelStatus(
      pack.status,
      pack.assetsPath,
      downloadedBytes,
      totalBytes,
    );
    const modelPath =
      status === 'ready' && pack.assetsPath
        ? `${pack.assetsPath.replace(/\/$/, '')}/${cfg.filename}`
        : null;

    return {
      status,
      modelId: cfg.id,
      modelPath,
      downloadedBytes,
      totalBytes,
      progressPct:
        status === 'ready' || status === 'verifying'
          ? 100
          : Math.max(0, Math.min(100, pack.transferProgressPercentage)),
      source: 'play_ai_pack',
      ...(pack.errorCode === -2
        ? { error: 'MODEL_INTEGRITY_FAILED' }
        : pack.errorCode !== 0
          ? { error: `PLAY_AI_PACK_ERR_${pack.errorCode}` }
          : status === 'download_failed'
            ? {
                error:
                  pack.status === PLAY_AI_PACK_STATUS.CANCELED
                    ? 'DOWNLOAD_CANCELED'
                    : 'DOWNLOAD_FAILED',
              }
            : {}),
    };
  }

  async getState(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<ModelStateSnapshot> {
    this.lastModelId = modelId;
    const cfg = getModelConfig(modelId);

    if (this.allowDevFallback) {
      const localProbe = this.nativeMod.checkLocalDevModel(cfg.filename);
      if (
        localProbe.exists &&
        localProbe.path &&
        localProbe.validHeader &&
        (!cfg.expectedByteSize || localProbe.byteSize === cfg.expectedByteSize)
      ) {
        const snap: ModelStateSnapshot = {
          status: 'ready',
          modelId: cfg.id,
          modelPath: localProbe.path,
          downloadedBytes: localProbe.byteSize,
          totalBytes: cfg.expectedByteSize,
          progressPct: 100,
          source: 'dev_local',
        };
        this.emit(snap);
        return snap;
      }
    }

    try {
      const raw = await this.nativeMod.getPackState(cfg.packName);
      let snap = this.mapNativeState(modelId, raw);
      if (
        snap.status === 'ready' &&
        snap.modelPath &&
        typeof this.nativeMod.verifyModelFile === 'function'
      ) {
        const res = await this.nativeMod.verifyModelFile(
          snap.modelPath,
          cfg.expectedByteSize,
          cfg.sha256,
        );
        if (!res.valid) {
          snap = {
            ...snap,
            status: 'download_failed',
            modelPath: null,
            error: res.reason || 'MODEL_INTEGRITY_FAILED',
          };
        }
      }
      this.emit(snap);
      return snap;
    } catch (err) {
      if (this.allowDevFallback) {
        return this.devFallback.getState(modelId);
      }
      const snap: ModelStateSnapshot = {
        status: 'unavailable',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'play_ai_pack',
        error: err instanceof Error ? err.message : String(err),
      };
      this.emit(snap);
      return snap;
    }
  }

  subscribe(listener: (state: ModelStateSnapshot) => void): () => void {
    this.ensureEventSubscription();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.nativeSub) {
        this.nativeSub.remove();
        this.nativeSub = null;
      }
    };
  }

  async requestInstall(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
    options?: InstallModelOptions,
  ): Promise<void> {
    this.lastModelId = modelId;
    this.ensureEventSubscription();
    const cfg = getModelConfig(modelId);
    try {
      const current = await this.getState(modelId);
      if (current.status === 'ready') return;
      if (typeof this.nativeMod.checkAvailableStorageBytes === 'function') {
        const freeBytes = await this.nativeMod.checkAvailableStorageBytes();
        const requiredBytes = (cfg.expectedByteSize || 0) + STORAGE_HEADROOM_BYTES;
        if (Number.isFinite(freeBytes) && freeBytes < requiredBytes) {
          this.emit({
            status: 'download_failed',
            modelId: cfg.id,
            modelPath: null,
            downloadedBytes: 0,
            totalBytes: cfg.expectedByteSize,
            progressPct: 0,
            source: 'play_ai_pack',
            error: 'INSUFFICIENT_STORAGE',
          });
          return;
        }
      }

      if (
        options?.wifiOnly === true &&
        typeof this.nativeMod.isWifiConnected === 'function'
      ) {
        const onWifi = await this.nativeMod.isWifiConnected();
        if (!onWifi) {
          this.emit({
            status: 'waiting_for_wifi',
            modelId: cfg.id,
            modelPath: null,
            downloadedBytes: 0,
            totalBytes: cfg.expectedByteSize,
            progressPct: 0,
            source: 'play_ai_pack',
          });
          return;
        }
      }

      const raw = await this.nativeMod.fetchPack(cfg.packName);
      const snap = this.mapNativeState(modelId, raw);
      this.emit(snap);

      // If user explicitly chose Mobile Data / Internet, immediately prompt Play cellular consent when Play waits for Wi-Fi
      if (
        options?.wifiOnly === false &&
        (snap.status === 'waiting_for_wifi' ||
          snap.status === 'requires_user_confirmation')
      ) {
        await this.requestCellularOrConsent(modelId);
      }
    } catch (err) {
      this.emit({
        status: 'download_failed',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'play_ai_pack',
        error: err instanceof Error ? err.message : 'PACK_FETCH_FAILED',
      });
    }
  }

  async cancelInstall(modelId: string = DEFAULT_OFFLINE_MODEL_ID): Promise<void> {
    const cfg = getModelConfig(modelId);
    try {
      this.nativeMod.cancelFetch(cfg.packName);
      await this.getState(modelId);
    } catch {
      // Ignore cancel errors
    }
  }

  async requestCellularOrConsent(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<boolean> {
    this.lastModelId = modelId;
    const cfg = getModelConfig(modelId);
    try {
      const accepted = await this.nativeMod.requestConfirmation(cfg.packName);
      if (accepted) {
        await this.getState(modelId);
      }
      return accepted;
    } catch {
      return false;
    }
  }

  async verifyIntegrity(
    modelPath: string,
    expectedSha256: string,
  ): Promise<boolean> {
    if (!modelPath) return false;
    if (modelPath.includes('/models/')) {
      return this.devFallback.verifyIntegrity(modelPath, expectedSha256);
    }
    const cfg = getModelConfig(this.lastModelId);
    const state = await this.nativeMod.getPackState(cfg.packName);
    if (
      state.status !== PLAY_AI_PACK_STATUS.COMPLETED ||
      !state.assetsPath ||
      !modelPath.startsWith(state.assetsPath)
    ) {
      return false;
    }
    if (typeof this.nativeMod.verifyModelFile === 'function') {
      const res = await this.nativeMod.verifyModelFile(
        modelPath,
        cfg.expectedByteSize,
        expectedSha256 || cfg.sha256,
      );
      return Boolean(res.valid);
    }
    return true;
  }
}

/**
 * Development Simulation Provider (controlled by `.env` `APP_ENV=development`).
 * Starts in `not_downloaded` so the first-time user experience can be previewed cleanly
 * on the emulator, and drives 0% -> 100% progress from a real HTTPS download stream.
 */
export class DevInternetSimModelProvider implements ModelProvider {
  private readonly listeners = new Set<(state: ModelStateSnapshot) => void>();
  private readonly nativeMod: NativePlayAiDeliverySpec;
  private readonly subscribeNativeEvents: boolean;
  private nativeSub: { remove: () => void } | null = null;
  private lastModelId = DEFAULT_OFFLINE_MODEL_ID;
  private completedInSession = false;
  private readyPathInSession: string | null = null;
  private currentSnap: ModelStateSnapshot;

  constructor(options?: {
    nativeModule?: NativePlayAiDeliverySpec;
    subscribeNativeEvents?: boolean;
  }) {
    this.nativeMod = options?.nativeModule ?? NativePlayAiDelivery!;
    this.subscribeNativeEvents = options?.subscribeNativeEvents ?? true;
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    this.currentSnap = {
      status: 'not_downloaded',
      modelId: cfg.id,
      modelPath: null,
      downloadedBytes: 0,
      totalBytes: cfg.expectedByteSize,
      progressPct: 0,
      source: 'dev_internet_sim',
    };
  }

  private ensureEventSubscription(): void {
    if (
      !this.subscribeNativeEvents ||
      this.nativeSub ||
      typeof DeviceEventEmitter?.addListener !== 'function'
    ) {
      return;
    }
    this.nativeSub = DeviceEventEmitter.addListener(
      'onAiPackStateUpdate',
      (raw: NativeAiPackState) => {
        const snap = this.mapSimState(this.lastModelId, raw);
        if (snap.status === 'ready' && snap.modelPath) {
          this.completedInSession = true;
          this.readyPathInSession = snap.modelPath;
        }
        this.emit(snap);
      },
    );
  }

  private emit(snap: ModelStateSnapshot): void {
    this.currentSnap = snap;
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private mapSimState(
    modelId: string,
    raw: NativeAiPackState,
  ): ModelStateSnapshot {
    const cfg = getModelConfig(modelId);
    const totalBytes =
      raw.totalBytesToDownload > 0
        ? raw.totalBytesToDownload
        : cfg.expectedByteSize;
    const downloadedBytes = Math.max(0, raw.bytesDownloaded);
    const status = mapPlayStatusToModelStatus(
      raw.status,
      raw.assetsPath,
      downloadedBytes,
      totalBytes,
    );
    const modelPath =
      status === 'ready' && raw.assetsPath
        ? `${raw.assetsPath.replace(/\/$/, '')}/${cfg.filename}`
        : null;

    return {
      status,
      modelId: cfg.id,
      modelPath,
      downloadedBytes,
      totalBytes,
      progressPct:
        status === 'ready' || status === 'verifying'
          ? 100
          : Math.max(0, Math.min(100, raw.transferProgressPercentage)),
      source: 'dev_internet_sim',
      ...(raw.errorCode === -2
        ? { error: 'MODEL_INTEGRITY_FAILED' }
        : raw.errorCode !== 0
          ? { error: 'NETWORK_ERROR' }
          : status === 'download_failed'
            ? {
                error:
                  raw.status === PLAY_AI_PACK_STATUS.CANCELED
                    ? 'DOWNLOAD_CANCELED'
                    : 'NETWORK_ERROR',
              }
            : {}),
    };
  }

  async getState(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<ModelStateSnapshot> {
    this.lastModelId = modelId;
    const cfg = getModelConfig(modelId);
    if (this.completedInSession && this.readyPathInSession) {
      const snap: ModelStateSnapshot = {
        status: 'ready',
        modelId: cfg.id,
        modelPath: this.readyPathInSession,
        downloadedBytes: cfg.expectedByteSize,
        totalBytes: cfg.expectedByteSize,
        progressPct: 100,
        source: 'dev_internet_sim',
      };
      this.emit(snap);
      return snap;
    }

    if (
      this.currentSnap.status === 'downloading' ||
      this.currentSnap.status === 'verifying' ||
      this.currentSnap.status === 'waiting_for_wifi'
    ) {
      this.emit(this.currentSnap);
      return this.currentSnap;
    }

    const initial: ModelStateSnapshot = {
      status: 'not_downloaded',
      modelId: cfg.id,
      modelPath: null,
      downloadedBytes: 0,
      totalBytes: cfg.expectedByteSize,
      progressPct: 0,
      source: 'dev_internet_sim',
    };
    this.emit(initial);
    return initial;
  }

  subscribe(listener: (state: ModelStateSnapshot) => void): () => void {
    this.ensureEventSubscription();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.nativeSub) {
        this.nativeSub.remove();
        this.nativeSub = null;
      }
    };
  }

  async resetSimulationForPreview(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<void> {
    this.lastModelId = modelId;
    try {
      this.nativeMod.cancelDevInternetDownload?.();
    } catch {
      // Ignore cancel errors
    }
    this.completedInSession = false;
    this.readyPathInSession = null;
    const cfg = getModelConfig(modelId);
    this.emit({
      status: 'not_downloaded',
      modelId: cfg.id,
      modelPath: null,
      downloadedBytes: 0,
      totalBytes: cfg.expectedByteSize,
      progressPct: 0,
      source: 'dev_internet_sim',
    });
  }

  async requestInstall(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
    options?: InstallModelOptions,
  ): Promise<void> {
    this.lastModelId = modelId;
    this.ensureEventSubscription();
    const cfg = getModelConfig(modelId);

    if (this.completedInSession) {
      await this.getState(modelId);
      return;
    }

    if (typeof this.nativeMod.checkAvailableStorageBytes === 'function') {
      try {
        const freeBytes = await this.nativeMod.checkAvailableStorageBytes();
        const requiredBytes = (cfg.expectedByteSize || 0) + STORAGE_HEADROOM_BYTES;
        if (Number.isFinite(freeBytes) && freeBytes < requiredBytes) {
          this.emit({
            status: 'download_failed',
            modelId: cfg.id,
            modelPath: null,
            downloadedBytes: 0,
            totalBytes: cfg.expectedByteSize,
            progressPct: 0,
            source: 'dev_internet_sim',
            error: 'INSUFFICIENT_STORAGE',
          });
          return;
        }
      } catch {
        // Proceed if StatFs unavailable
      }
    }

    const wifiOnly = options?.wifiOnly === true;
    try {
      const raw = await this.nativeMod.startDevInternetDownload(
        cfg.devDownloadUrl,
        cfg.filename,
        cfg.expectedByteSize,
        cfg.sha256,
        wifiOnly,
      );
      this.emit(this.mapSimState(modelId, raw));
    } catch (err) {
      this.emit({
        status: 'download_failed',
        modelId: cfg.id,
        modelPath: null,
        downloadedBytes: 0,
        totalBytes: cfg.expectedByteSize,
        progressPct: 0,
        source: 'dev_internet_sim',
        error: err instanceof Error ? err.message : 'NETWORK_ERROR',
      });
    }
  }

  async requestCellularOrConsent(
    modelId: string = DEFAULT_OFFLINE_MODEL_ID,
  ): Promise<boolean> {
    await this.requestInstall(modelId, { wifiOnly: false });
    return true;
  }

  async cancelInstall(modelId: string = DEFAULT_OFFLINE_MODEL_ID): Promise<void> {
    this.lastModelId = modelId;
    try {
      this.nativeMod.cancelDevInternetDownload?.();
    } catch {
      // Ignore cancel errors
    }
    const cfg = getModelConfig(modelId);
    this.emit({
      status: 'download_failed',
      modelId: cfg.id,
      modelPath: null,
      downloadedBytes: 0,
      totalBytes: cfg.expectedByteSize,
      progressPct: 0,
      source: 'dev_internet_sim',
      error: 'DOWNLOAD_CANCELED',
    });
  }

  async verifyIntegrity(
    modelPath: string,
    expectedSha256: string,
  ): Promise<boolean> {
    if (!modelPath) return false;
    const cfg = getModelConfig(this.lastModelId);
    if (typeof this.nativeMod.verifyModelFile === 'function') {
      const res = await this.nativeMod.verifyModelFile(
        modelPath,
        cfg.expectedByteSize,
        expectedSha256 || cfg.sha256,
      );
      return Boolean(res.valid);
    }
    const probe = checkLocalModelFile(cfg.filename);
    return Boolean(probe.exists && probe.validHeader);
  }
}

export function createModelProviderForEnv(): ModelProvider {
  if (Platform.OS === 'android' && NativePlayAiDelivery) {
    if (getAppEnv() === 'development') {
      return new DevInternetSimModelProvider();
    }
    return new PlayAiDeliveryModelProvider({
      allowDevFallback: typeof __DEV__ !== 'undefined' && __DEV__,
    });
  }
  return new DevFileModelProvider();
}

let activeProvider: ModelProvider = createModelProviderForEnv();

export function getActiveModelProvider(): ModelProvider {
  return activeProvider;
}

export function setActiveModelProvider(provider: ModelProvider): void {
  activeProvider = provider;
}
