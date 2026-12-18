import { dbQuery, purgeAllDatabaseFiles } from './client';
import {
  ensureDatabaseReady,
  resetMigrationRunnerCacheForTests,
} from './migrations/migrationRunner';

/**
 * Generates an in-memory JSON export of all user/app tables (never cached or persisted on disk).
 */
export async function exportAllUserDataJson(): Promise<string> {
  const [
    profiles,
    settings,
    conversations,
    conversationCategories,
    messages,
    messageCategories,
    milanComparisons,
    milanPartners,
    notifications,
  ] = await Promise.all([
    dbQuery('SELECT * FROM kundli_profiles ORDER BY created_at ASC'),
    dbQuery('SELECT * FROM app_settings WHERE id = 1'),
    dbQuery('SELECT * FROM ai_conversations ORDER BY updated_at DESC'),
    dbQuery('SELECT * FROM ai_conversation_categories'),
    dbQuery('SELECT * FROM ai_messages ORDER BY conversation_id ASC, seq ASC'),
    dbQuery('SELECT * FROM ai_message_categories'),
    dbQuery('SELECT * FROM milan_comparisons ORDER BY updated_at DESC'),
    dbQuery('SELECT * FROM milan_comparison_partners ORDER BY comparison_id ASC, slot ASC'),
    dbQuery('SELECT * FROM notifications ORDER BY created_at DESC'),
  ]);

  return JSON.stringify(
    {
      schemaVersion: 3,
      exportedAtIso: new Date().toISOString(),
      kundliProfiles: profiles,
      appSettings: settings[0] ?? null,
      aiConversations: conversations,
      aiConversationCategories: conversationCategories,
      aiMessages: messages,
      aiMessageCategories: messageCategories,
      milanComparisons,
      milanComparisonPartners: milanPartners,
      notifications,
    },
    null,
    2,
  );
}

/**
 * Deletes astro_user.sqlite, -wal, -shm, any .corrupt.* quarantine copies, and temp export files,
 * then re-bootstraps a completely empty baseline schema.
 */
export async function purgeAllUserData(): Promise<void> {
  await purgeAllDatabaseFiles();
  resetMigrationRunnerCacheForTests();
  await ensureDatabaseReady();
}
