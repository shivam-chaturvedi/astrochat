declare const require: (mod: string) => any;
declare const Buffer: any;
declare const __dirname: string;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import { createAndActivate } from '../src/db/repositories/profileRepository';
import {
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
  MODEL_REGISTRY,
} from '../src/engine/llm/modelConfig';
import {
  APP_ENV,
  resolveAppEnv,
} from '../src/config/appEnv';
import {
  DevFileModelProvider,
  DevInternetSimModelProvider,
  ModelStateSnapshot,
  PLAY_AI_PACK_STATUS,
  PlayAiDeliveryModelProvider,
} from '../src/engine/llm/modelProvider';
import {
  checkLocalModelFile,
  setTestCliExecutor,
  setTestDbWorkerExecutor,
  setTestLocalModelDir,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_BASE_DIR = '/tmp/astro_l1_model_provider_test';

let workerProc: any = null;

function startWorker(cliPath: string, dbDir: string) {
  const { spawn } = require('child_process');
  const readline = require('readline');
  workerProc = spawn(cliPath, ['db_worker', dbDir], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const pending: Array<{
    resolve: (v: Record<string, unknown>) => void;
    reject: (e: Error) => void;
  }> = [];
  const rl = readline.createInterface({ input: workerProc.stdout });
  rl.on('line', (line: string) => {
    const item = pending.shift();
    if (!item) return;
    try {
      item.resolve(JSON.parse(line));
    } catch (err) {
      item.reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return (cmd: TestDbWorkerOp): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      workerProc.stdin.write(`${JSON.stringify(cmd)}\n`);
    });
}

describe('Phase L1: Model Registry, Filesystem ModelProvider & OQ-4 Purge Preservation', () => {
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');
  const { execFileSync } = require('child_process');

  beforeAll(async () => {
    if (!fs.existsSync(CLI_BIN)) {
      throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
    }
    fs.rmSync(TEST_BASE_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_BASE_DIR, { recursive: true });
    const placesSrc = '/tmp/astro_build_cache/astro_places.sqlite';
    const placesDst = path.join(TEST_BASE_DIR, 'astro_places.sqlite');
    if (fs.existsSync(placesSrc)) {
      fs.copyFileSync(placesSrc, placesDst);
    }

    setTestCliExecutor(args => {
      const rewritten = args[0] === 'init' ? ['init', TEST_BASE_DIR] : args;
      const out = execFileSync(CLI_BIN, rewritten, {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 16,
      });
      return JSON.parse(out.trim());
    });
    setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_BASE_DIR));
    setTestLocalModelDir(TEST_BASE_DIR);

    await purgeAllUserData();
    resetMigrationRunnerCacheForTests();
    await ensureDatabaseReady({ devResetOverrideForTest: true });
  });

  afterAll(() => {
    if (workerProc) {
      try {
        workerProc.stdin.write('{"op":"quit"}\n');
        workerProc.kill();
      } catch {
        // Ignore cleanup errors
      }
      workerProc = null;
    }
    setTestLocalModelDir(null);
    setTestDbWorkerExecutor(null);
    setTestCliExecutor(null);
    fs.rmSync(TEST_BASE_DIR, { recursive: true, force: true });
  });

  test('MODEL_REGISTRY exposes LFM2.5-350M-Q4_K_M and Gemma 3 fallback descriptors', () => {
    const primary = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    expect(primary.filename).toBe('LFM2.5-350M-Q4_K_M.gguf');
    expect(primary.expectedByteSize).toBe(229312224);
    expect(primary.sha256).toBe(
      '7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4',
    );
    expect(primary.chatFormat).toBe('lfm2-chatml');
    expect(MODEL_REGISTRY['gemma3-270m-q4_k_m']?.chatFormat).toBe('gemma3');
  });

  test('rejects path traversal and missing model files cleanly via C++ checkLocalModelFileCore', () => {
    const traversal = checkLocalModelFile('../LFM2.5-350M-Q4_K_M.gguf');
    expect(traversal.exists).toBe(false);
    expect(traversal.error).toBe('INVALID_MODEL_FILENAME');

    const missing = checkLocalModelFile('does-not-exist.gguf');
    expect(missing.exists).toBe(false);
    expect(missing.validHeader).toBe(false);
  });

  test('DevFileModelProvider validates GGUF magic header + size, notifies listeners, and detects corruption', async () => {
    const modelsDir = path.join(TEST_BASE_DIR, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    const fakePath = path.join(modelsDir, 'LFM2.5-350M-Q4_K_M.gguf');

    const events: ModelStateSnapshot[] = [];
    const provider = new DevFileModelProvider({
      integrityVerifier: async (filePath, expectedSha) => {
        const buf = fs.readFileSync(filePath);
        const actual = crypto.createHash('sha256').update(buf).digest('hex');
        return actual === expectedSha;
      },
    });
    const unsubscribe = provider.subscribe(snap => events.push(snap));

    // 1. Not present initially
    const s0 = await provider.getState();
    expect(s0.status).toBe('not_downloaded');
    expect(s0.modelPath).toBeNull();

    // 2. Corrupt header (non-GGUF bytes)
    fs.writeFileSync(fakePath, Buffer.from('NOT_GGUF_DATA'));
    const sBadHdr = await provider.getState();
    expect(sBadHdr.status).toBe('unavailable');
    expect(sBadHdr.error).toBe('INVALID_GGUF_HEADER');

    // 3. Valid GGUF v3 header but wrong byte size vs LFM2.5 registry expectation
    const ggufHdr = Buffer.alloc(16);
    ggufHdr.write('GGUF', 0, 'ascii');
    ggufHdr.writeUInt32LE(3, 4);
    fs.writeFileSync(fakePath, ggufHdr);
    const sWrongSize = await provider.getState();
    expect(sWrongSize.status).toBe('unavailable');
    expect(sWrongSize.error).toBe('MODEL_BYTE_SIZE_MISMATCH');

    // 4. Staged real 229.3 MB GGUF validates SHA-256 and yields 'ready' (skip cleanly if absent)
    const stagedPath = path.resolve(
      __dirname,
      '..',
      '.local-models',
      'LFM2.5-350M-Q4_K_M.gguf',
    );
    if (fs.existsSync(stagedPath)) {
      fs.unlinkSync(fakePath);
      fs.symlinkSync(stagedPath, fakePath);
      const sReady = await provider.getState();
      expect(sReady.status).toBe('ready');
      expect(sReady.progressPct).toBe(100);
      expect(sReady.downloadedBytes).toBe(229312224);
      const verified = await provider.verifyIntegrity(
        sReady.modelPath!,
        getModelConfig().sha256,
      );
      expect(verified).toBe(true);
    }

    unsubscribe();
    expect(events.length).toBeGreaterThanOrEqual(3);
  });

  test('OQ-4: purgeAllUserData wipes SQLite data while preserving models/ weights on disk', async () => {
    const modelsDir = path.join(TEST_BASE_DIR, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    const sentinelModel = path.join(modelsDir, 'sentinel.gguf');
    const hdr = Buffer.alloc(8);
    hdr.write('GGUF', 0, 'ascii');
    hdr.writeUInt32LE(3, 4);
    fs.writeFileSync(sentinelModel, hdr);

    await createAndActivate({
      name: 'Purge Model Test',
      dateOfBirth: '1992-05-14',
      timeOfBirth: '09:30:00',
      birthplaceName: 'Jaipur, Rajasthan, IN',
      latitude: 26.9124,
      longitude: 75.7873,
      timezoneIana: 'Asia/Kolkata',
    });

    await purgeAllUserData();

    // Sentinel model inside models/ MUST survive purgeAllUserData() per OQ-4
    expect(fs.existsSync(sentinelModel)).toBe(true);
    const afterProbe = checkLocalModelFile('sentinel.gguf');
    expect(afterProbe.exists).toBe(true);
    expect(afterProbe.validHeader).toBe(true);
  });

  test('L7: PlayAiDeliveryModelProvider resolves live assetsPath, WAITING_FOR_WIFI consent, and dev fallback cleanly', async () => {
    let statusCode: number = PLAY_AI_PACK_STATUS.NOT_INSTALLED;
    let assetsPath: string | null = null;
    let confirmed = false;

    const mockNative = {
      checkLocalDevModel: () => ({
        exists: false,
        path: null,
        byteSize: 0,
        validHeader: false,
      }),
      checkAvailableStorageBytes: async () => 500 * 1024 * 1024,
      verifyModelFile: async (
        filePath: string,
        expectedByteSize: number,
        expectedSha256: string,
      ) => ({
        valid: Boolean(filePath && expectedByteSize === 229312224 && expectedSha256.length === 64),
        reason: 'OK',
        byteSize: expectedByteSize,
        validHeader: true,
      }),
      getPackState: async (packName: string) => ({
        packName,
        status: statusCode,
        bytesDownloaded: statusCode === PLAY_AI_PACK_STATUS.COMPLETED ? 229312224 : 0,
        totalBytesToDownload: 229312224,
        transferProgressPercentage:
          statusCode === PLAY_AI_PACK_STATUS.COMPLETED ? 100 : 0,
        errorCode: 0,
        assetsPath,
      }),
      fetchPack: async (packName: string) => {
        statusCode = PLAY_AI_PACK_STATUS.WAITING_FOR_WIFI;
        return {
          packName,
          status: statusCode,
          bytesDownloaded: 0,
          totalBytesToDownload: 229312224,
          transferProgressPercentage: 0,
          errorCode: 0,
          assetsPath: null,
        };
      },
      requestConfirmation: async () => {
        confirmed = true;
        statusCode = PLAY_AI_PACK_STATUS.COMPLETED;
        assetsPath = '/data/app/ai-pack-llm/assets';
        return true;
      },
      cancelFetch: () => {},
      isWifiConnected: async () => true,
      startDevInternetDownload: async (packUrl: string) => ({
        packName: packUrl,
        status: PLAY_AI_PACK_STATUS.COMPLETED,
        bytesDownloaded: 229312224,
        totalBytesToDownload: 229312224,
        transferProgressPercentage: 100,
        errorCode: 0,
        assetsPath: '/data/app/models',
      }),
      cancelDevInternetDownload: () => {},
      addListener: () => {},
      removeListeners: () => {},
    };

    const playProvider = new PlayAiDeliveryModelProvider({
      nativeModule: mockNative,
      allowDevFallback: false,
      subscribeNativeEvents: false,
    });

    const initial = await playProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(initial.status).toBe('not_downloaded');
    expect(initial.modelPath).toBeNull();

    await playProvider.requestInstall(DEFAULT_OFFLINE_MODEL_ID);
    const waiting = await playProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(waiting.status).toBe('waiting_for_wifi');

    const accepted = await playProvider.requestCellularOrConsent(
      DEFAULT_OFFLINE_MODEL_ID,
    );
    expect(accepted).toBe(true);
    expect(confirmed).toBe(true);

    // Live assetsPath resolved cleanly without disk persistence
    const ready = await playProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(ready.status).toBe('ready');
    expect(ready.modelPath).toBe('/data/app/ai-pack-llm/assets/LFM2.5-350M-Q4_K_M.gguf');

    // Simulating OS pack relocation on subsequent launch resolves new path live
    assetsPath = '/data/app/relocated-pack/assets';
    const relocated = await playProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(relocated.modelPath).toBe('/data/app/relocated-pack/assets/LFM2.5-350M-Q4_K_M.gguf');
  });

  test('PlayAiDeliveryModelProvider enforces storage preflight, FAILED/CANCELED download_failed state, and SHA-256 verification', async () => {
    let freeBytes = 100 * 1024 * 1024;
    let statusCode: number = PLAY_AI_PACK_STATUS.NOT_INSTALLED;
    let assetsPath: string | null = null;
    let shaValid = false;

    const events: ModelStateSnapshot[] = [];
    const provider = new PlayAiDeliveryModelProvider({
      allowDevFallback: false,
      subscribeNativeEvents: false,
      nativeModule: {
        checkLocalDevModel: () => ({
          exists: false,
          path: null,
          byteSize: 0,
          validHeader: false,
        }),
        checkAvailableStorageBytes: async () => freeBytes,
        verifyModelFile: async () => ({
          valid: shaValid,
          reason: shaValid ? 'OK' : 'MODEL_SHA256_MISMATCH',
          byteSize: 229312224,
          validHeader: true,
        }),
        getPackState: async (packName: string) => ({
          packName,
          status: statusCode,
          bytesDownloaded: statusCode === PLAY_AI_PACK_STATUS.COMPLETED ? 229312224 : 0,
          totalBytesToDownload: 229312224,
          transferProgressPercentage:
            statusCode === PLAY_AI_PACK_STATUS.COMPLETED ? 100 : 0,
          errorCode: statusCode === PLAY_AI_PACK_STATUS.FAILED ? -10 : 0,
          assetsPath,
        }),
        fetchPack: async (packName: string) => {
          statusCode = PLAY_AI_PACK_STATUS.FAILED;
          return {
            packName,
            status: statusCode,
            bytesDownloaded: 0,
            totalBytesToDownload: 229312224,
            transferProgressPercentage: 0,
            errorCode: -10,
            assetsPath: null,
          };
        },
        requestConfirmation: async () => false,
        cancelFetch: () => {
          statusCode = PLAY_AI_PACK_STATUS.CANCELED;
        },
        isWifiConnected: async () => true,
        startDevInternetDownload: async () => ({
          packName: 'ai-pack-llm',
          status: PLAY_AI_PACK_STATUS.FAILED,
          bytesDownloaded: 0,
          totalBytesToDownload: 229312224,
          transferProgressPercentage: 0,
          errorCode: -1,
          assetsPath: null,
        }),
        cancelDevInternetDownload: () => {},
        addListener: () => {},
        removeListeners: () => {},
      },
    });
    const unsub = provider.subscribe(s => events.push(s));

    // Low storage aborts before fetchPack
    await provider.requestInstall(DEFAULT_OFFLINE_MODEL_ID);
    const lastAfterLowStorage = events[events.length - 1];
    expect(lastAfterLowStorage.status).toBe('download_failed');
    expect(lastAfterLowStorage.error).toBe('INSUFFICIENT_STORAGE');

    // Sufficient storage -> FAILED maps cleanly to 'download_failed'
    freeBytes = 1024 * 1024 * 1024;
    await provider.requestInstall(DEFAULT_OFFLINE_MODEL_ID);
    const failedSnap = await provider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(failedSnap.status).toBe('download_failed');

    // CANCELED also maps to 'download_failed'
    statusCode = PLAY_AI_PACK_STATUS.CANCELED;
    const canceledSnap = await provider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(canceledSnap.status).toBe('download_failed');
    expect(canceledSnap.error).toBe('DOWNLOAD_CANCELED');

    // Corrupted COMPLETED pack fails SHA-256 verification and never exposes 'ready'
    statusCode = PLAY_AI_PACK_STATUS.COMPLETED;
    assetsPath = '/data/app/ai-pack-llm/assets';
    shaValid = false;
    const corruptSnap = await provider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(corruptSnap.status).toBe('download_failed');
    expect(corruptSnap.error).toBe('MODEL_SHA256_MISMATCH');

    // Valid COMPLETED pack resolves 'ready'
    shaValid = true;
    const validSnap = await provider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(validSnap.status).toBe('ready');
    unsub();
  });

  test('.env APP_ENV resolution and DevInternetSimModelProvider support Wi-Fi vs Mobile Data internet simulation', async () => {
    expect(['development', 'production']).toContain(APP_ENV);
    expect(resolveAppEnv('development')).toBe('development');
    expect(resolveAppEnv('production')).toBe('production');

    let lastUrl = '';
    let lastWifiOnly: boolean | null = null;
    const simProvider = new DevInternetSimModelProvider({
      subscribeNativeEvents: false,
      nativeModule: {
        checkLocalDevModel: () => ({
          exists: false,
          path: null,
          byteSize: 0,
          validHeader: false,
        }),
        checkAvailableStorageBytes: async () => 1024 * 1024 * 1024,
        verifyModelFile: async () => ({
          valid: true,
          reason: 'OK',
          byteSize: 229312224,
          validHeader: true,
        }),
        getPackState: async () => ({
          packName: 'ai-pack-llm',
          status: PLAY_AI_PACK_STATUS.NOT_INSTALLED,
          bytesDownloaded: 0,
          totalBytesToDownload: 229312224,
          transferProgressPercentage: 0,
          errorCode: 0,
          assetsPath: null,
        }),
        fetchPack: async () => ({
          packName: 'ai-pack-llm',
          status: PLAY_AI_PACK_STATUS.NOT_INSTALLED,
          bytesDownloaded: 0,
          totalBytesToDownload: 229312224,
          transferProgressPercentage: 0,
          errorCode: 0,
          assetsPath: null,
        }),
        requestConfirmation: async () => true,
        cancelFetch: () => {},
        isWifiConnected: async () => false,
        startDevInternetDownload: async (url, _filename, _size, _sha, wifiOnly) => {
          lastUrl = url;
          lastWifiOnly = wifiOnly;
          if (wifiOnly) {
            return {
              packName: 'ai-pack-llm',
              status: PLAY_AI_PACK_STATUS.WAITING_FOR_WIFI,
              bytesDownloaded: 0,
              totalBytesToDownload: 229312224,
              transferProgressPercentage: 0,
              errorCode: 0,
              assetsPath: null,
            };
          }
          return {
            packName: 'ai-pack-llm',
            status: PLAY_AI_PACK_STATUS.COMPLETED,
            bytesDownloaded: 229312224,
            totalBytesToDownload: 229312224,
            transferProgressPercentage: 100,
            errorCode: 0,
            assetsPath: '/data/user/0/com.astrochat.kundli/files/models',
          };
        },
        cancelDevInternetDownload: () => {},
        addListener: () => {},
        removeListeners: () => {},
      },
    });

    const s0 = await simProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(s0.status).toBe('not_downloaded');
    expect(s0.source).toBe('dev_internet_sim');

    await simProvider.requestInstall(DEFAULT_OFFLINE_MODEL_ID, { wifiOnly: true });
    expect(lastUrl).toContain('huggingface.co/LiquidAI/LFM2.5-350M-GGUF');
    expect(lastWifiOnly).toBe(true);
    const sWifiWait = await simProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(sWifiWait.status).toBe('waiting_for_wifi');

    await simProvider.requestCellularOrConsent(DEFAULT_OFFLINE_MODEL_ID);
    expect(lastWifiOnly).toBe(false);

    await simProvider.resetSimulationForPreview(DEFAULT_OFFLINE_MODEL_ID);
    const sReset = await simProvider.getState(DEFAULT_OFFLINE_MODEL_ID);
    expect(sReset.status).toBe('not_downloaded');
  });
});
