declare const require: (mod: string) => any;
import { purgeAllUserData } from '../src/db/exportAndPurge';
import { dbExec } from '../src/db/client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from '../src/db/migrations/migrationRunner';
import {
  appendTurn,
  clearConversationMessages,
  createConversation,
  deleteConversation,
  listConversationsForProfile,
  listMessages,
} from '../src/db/repositories/chatRepository';
import {
  createAndActivate,
  deleteProfile,
} from '../src/db/repositories/profileRepository';
import {
  setTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../src/services/nativeEngine';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';
const TEST_DB_DIR = '/tmp/astro_chat_repo_iso_test_cache';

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

beforeAll(async () => {
  const { existsSync, mkdirSync } = require('fs');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  mkdirSync(TEST_DB_DIR, { recursive: true });
  setTestDbWorkerExecutor(startWorker(CLI_BIN, TEST_DB_DIR));
  await purgeAllUserData();
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady({ devResetOverrideForTest: true });
});

afterAll(async () => {
  try {
    await purgeAllUserData();
  } catch {
    // Ignore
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
});

describe('ChatIsolationRepository 10-Kundli Composite FK Isolation & Keyset Pagination', () => {
  test('isolates conversations and categories across 10 Kundlis and enforces composite FKs', async () => {
    const profileIds: string[] = [];
    const convIds: string[] = [];

    for (let i = 0; i < 10; i++) {
      const p = await createAndActivate({
        name: `Jatak ${i}`,
        dateOfBirth: '1992-04-10',
        timeOfBirth: '10:30:00',
        birthplaceName: 'Jaipur',
        latitude: 26.9124,
        longitude: 75.7873,
        timezoneIana: 'Asia/Kolkata',
      });
      profileIds.push(p.id);
      const conv = await createConversation(p.id, `Thread ${i}`);
      convIds.push(conv.id);
      await appendTurn({
        conversationId: conv.id,
        profileId: p.id,
        userText: `Career question for ${i}`,
        assistantText: `Answer for ${i}`,
        targetDateIso: '2026-06-15',
        categories: ['career', 'finance'],
      });
    }

    // Attempt cross-profile appendTurn using profile 0 + conv 1 -> blocked cleanly
    await expect(
      appendTurn({
        conversationId: convIds[1],
        profileId: profileIds[0],
        userText: 'Cross-profile attack',
        assistantText: 'Should fail',
        categories: ['career'],
      }),
    ).rejects.toThrow('PROFILE_ISOLATION_VIOLATION');

    // Direct SQLite FK check: mismatched (conv_id, profile_id) rejected by composite FK
    await expect(
      dbExec(
        `INSERT INTO ai_messages
          (id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at)
         VALUES ('bad_fk', ?, ?, 'user', 'hack', 'text', NULL, 99, 1000)`,
        [convIds[1], profileIds[0]],
      ),
    ).rejects.toThrow();

    // Verify isolated categories loaded per profile
    const convs0 = await listConversationsForProfile(profileIds[0]);
    expect(convs0).toHaveLength(1);
    expect(convs0[0].lastCategories.sort()).toEqual(['career', 'finance']);

    // Delete profile 0 cascades convs/messages/categories without touching profile 1
    await deleteProfile(profileIds[0]);
    expect(await listConversationsForProfile(profileIds[0])).toHaveLength(0);
    expect(await listConversationsForProfile(profileIds[1])).toHaveLength(1);

    // Clear & delete conv on profile 1
    await clearConversationMessages(convIds[1], profileIds[1]);
    expect((await listMessages(convIds[1], profileIds[1])).messages).toHaveLength(0);
    await deleteConversation(convIds[1], profileIds[1]);
    expect(await listConversationsForProfile(profileIds[1])).toHaveLength(0);
  });

  test('supports backward keyset pagination (beforeSeq & limit) over 120 messages', async () => {
    const p = await createAndActivate({
      name: 'Pagination Profile',
      dateOfBirth: '1990-01-15',
      timeOfBirth: '08:00:00',
      birthplaceName: 'Delhi',
      latitude: 28.6139,
      longitude: 77.209,
      timezoneIana: 'Asia/Kolkata',
    });
    const conv = await createConversation(p.id, 'Long Consultation');
    for (let i = 0; i < 60; i++) {
      await appendTurn({
        conversationId: conv.id,
        profileId: p.id,
        userText: `Q${i}`,
        assistantText: `A${i}`,
        targetDateIso: '2026-06-15',
        categories: ['personality'],
      });
    }

    const page1 = await listMessages(conv.id, p.id, { limit: 50 });
    expect(page1.totalCount).toBe(120);
    expect(page1.messages).toHaveLength(50);
    expect(page1.messages[0].seq).toBe(71);
    expect(page1.messages[49].seq).toBe(120);

    const page2 = await listMessages(conv.id, p.id, {
      beforeSeq: page1.messages[0].seq,
      limit: 50,
    });
    expect(page2.messages).toHaveLength(50);
    expect(page2.messages[0].seq).toBe(21);
    expect(page2.messages[49].seq).toBe(70);
  }, 20000);
});
