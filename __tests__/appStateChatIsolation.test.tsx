declare const require: (mod: string) => any;
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AppStateProvider, useAppState } from '../src/state/AppStateContext';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { resetMigrationRunnerCacheForTests } from '../src/db/migrations/migrationRunner';
import {
  listConversationsForProfile,
  listMessages,
} from '../src/db/repositories/chatRepository';
import {
  setTestCliExecutor,
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

jest.mock('../src/engine/horoscopeEngine', () => {
  const actual = jest.requireActual('../src/engine/horoscopeEngine');
  return {
    ...actual,
    computeHoroscopeForHorizon: jest
      .fn()
      .mockRejectedValue(new Error('skipped_in_chat_test')),
  };
});
jest.mock('../src/engine/transitEvents', () => {
  const actual = jest.requireActual('../src/engine/transitEvents');
  return {
    ...actual,
    findSignIngressesInWindow: jest
      .fn()
      .mockResolvedValue({ ingresses: [], unresolved: [] }),
    findStationsInWindow: jest
      .fn()
      .mockResolvedValue({ stations: [], unresolved: [] }),
  };
});

const CLI_PATH = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_appstate_chat_iso_cache';

let workerProc: any = null;

function createWorkerBridge(cliPath: string, dbDir: string) {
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

beforeAll(() => {
  const { existsSync, mkdirSync } = require('fs');
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_PATH)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_PATH}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestCliExecutor(args => {
    const rewritten =
      args[0] === 'init' ? ['init', TEST_DB_DIR] : args;
    const out = execFileSync(CLI_PATH, rewritten, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 8,
    });
    return JSON.parse(out.trim());
  });
  setTestDbWorkerExecutor(createWorkerBridge(CLI_PATH, TEST_DB_DIR));
  resetMigrationRunnerCacheForTests();
});

afterAll(async () => {
  try {
    await purgeAllUserData();
  } catch {
    // Ignore cleanup errors
  }
  if (workerProc) {
    try {
      workerProc.stdin.write('{"op":"quit"}\n');
      workerProc.kill();
    } catch {
      // Ignore
    }
    workerProc = null;
  }
  setTestDbWorkerExecutor(null);
  setTestCliExecutor(null);
});

describe('AppStateContext Multi-Jatak Relational Chat Isolation (10-Table SQLite)', () => {
  it('isolates conversations per Jatak, persists in SQLite, blocks stale Jatak switch replies & cascades delete', async () => {
    const ctxHolder: { current: ReturnType<typeof useAppState> | null } = {
      current: null,
    };
    const getCtx = () => ctxHolder.current;
    function Harness() {
      ctxHolder.current = useAppState();
      return null;
    }

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <AppStateProvider>
            <Harness />
          </AppStateProvider>
        </ThemeProvider>,
      );
    });

    for (let i = 0; i < 40 && !getCtx()?.engineReady; i++) {
      await ReactTestRenderer.act(async () => {
        await new Promise<void>(r => setTimeout(() => r(), 30));
      });
    }
    expect(getCtx()?.engineReady).toBe(true);

    await ReactTestRenderer.act(async () => {
      await getCtx()!.deleteAllUserData();
    });

    let jatakAId = '';
    let jatakBId = '';
    await ReactTestRenderer.act(async () => {
      const pA = await getCtx()!.createProfile({
        name: 'Jatak Alpha',
        dateOfBirth: '14 May 1994',
        timeOfBirth: '09:45:00',
        birthplace: 'Jaipur',
        region: 'Rajasthan, IN',
        coords: '26.9124° N, 75.7873° E',
        latitude: 26.9124,
        longitude: 75.7873,
        timezone: 'Asia/Kolkata',
        birthTimeConfidence: 'exact',
      });
      jatakAId = pA.id;
    });

    for (let i = 0; i < 60 && !getCtx()?.activeBundle; i++) {
      await ReactTestRenderer.act(async () => {
        await new Promise<void>(r => setTimeout(() => r(), 50));
      });
    }
    expect(getCtx()?.activeBundle).not.toBeNull();

    await ReactTestRenderer.act(async () => {
      await getCtx()!.sendAiQuestion('How is my career outlook?');
    });
    expect(getCtx()!.activeMessages).toHaveLength(2);
    expect(getCtx()!.activeMessages[1].report).toBeDefined();
    expect(getCtx()!.activeMessages[1].jatakId).toBe(jatakAId);
    const convAId = getCtx()!.activeConversationId!;
    const dbMsgs = await listMessages(convAId, jatakAId);
    expect(dbMsgs.messages).toHaveLength(2);

    await ReactTestRenderer.act(async () => {
      const pB = await getCtx()!.createProfile({
        name: 'Jatak Beta',
        dateOfBirth: '22 Nov 1988',
        timeOfBirth: '23:20:00',
        birthplace: 'New York',
        region: 'NY, US',
        coords: '40.7128° N, 74.0060° W',
        latitude: 40.7128,
        longitude: -74.006,
        timezone: 'America/New_York',
        birthTimeConfidence: 'exact',
      });
      jatakBId = pB.id;
    });

    for (let i = 0; i < 60 && getCtx()?.activeProfile?.id !== jatakBId; i++) {
      await ReactTestRenderer.act(async () => {
        await new Promise<void>(r => setTimeout(() => r(), 50));
      });
    }
    for (let i = 0; i < 60 && !getCtx()?.activeBundle; i++) {
      await ReactTestRenderer.act(async () => {
        await new Promise<void>(r => setTimeout(() => r(), 50));
      });
    }

    expect(getCtx()!.activeMessages).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      const inflightPromise = getCtx()!.sendAiQuestion(
        'How is my marriage and D9 outlook in 2027?',
      );
      getCtx()!.setActiveProfileId(jatakAId);
      const res = await inflightPromise;
      expect(res).toBeNull();
    });

    expect(getCtx()!.activeProfile?.id).toBe(jatakAId);
    expect(getCtx()!.activeMessages).toHaveLength(2);
    expect(getCtx()!.activeMessages[0].jatakId).toBe(jatakAId);

    await ReactTestRenderer.act(async () => {
      await getCtx()!.deleteProfile(jatakAId);
    });
    expect(await listConversationsForProfile(jatakAId)).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      await getCtx()!.deleteAllUserData();
      renderer?.unmount();
    });
  }, 30000);
});
