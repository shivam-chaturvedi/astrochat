import {
  dbPruneQuarantineFiles,
  dbQuarantineCorrupt,
  dbQuickCheck,
  dbQuery,
  purgeAllDatabaseFiles,
  runInTransaction,
} from '../client';
import { BUNDLED_MIGRATIONS, LATEST_SCHEMA_VERSION } from './index';
import { DatabaseBootstrapResult } from '../../types/persistence';

declare const __DEV__: boolean | undefined;

export const V1_BASELINE_TABLES = [
  'ai_conversation_categories',
  'ai_conversations',
  'ai_message_categories',
  'ai_messages',
  'app_settings',
  'kundli_profiles',
  'milan_comparison_partners',
  'milan_comparisons',
  'notifications',
  'schema_migrations',
].sort();

export const V2_BASELINE_TABLES = [
  'ai_conversation_categories',
  'ai_conversations',
  'ai_message_categories',
  'ai_messages',
  'app_settings',
  'kundli_profiles',
  'milan_comparison_partners',
  'milan_comparisons',
  'schema_migrations',
].sort();

export const EXPECTED_BASELINE_TABLES = [
  'ai_conversation_categories',
  'ai_conversations',
  'ai_message_categories',
  'ai_messages',
  'app_settings',
  'kundli_profiles',
  'milan_comparison_partners',
  'milan_comparisons',
  'notifications',
  'schema_migrations',
].sort();

const LEGACY_BANNED_TABLES = [
  'kv_store',
  'jataks',
  'conversations',
  'messages',
  'prediction_results',
];

function isCompileTimeDevBuild(): boolean {
  if (typeof __DEV__ !== 'undefined') {
    return Boolean(__DEV__);
  }
  return false;
}

export interface EnsureDatabaseOptions {
  appVersion?: string;
  /** Only intended for unit tests verifying release recovery vs debug dev-reset behavior */
  devResetOverrideForTest?: boolean;
}

let readyPromise: Promise<DatabaseBootstrapResult> | null = null;

export function resetMigrationRunnerCacheForTests(): void {
  readyPromise = null;
}

export async function ensureDatabaseReady(
  opts?: EnsureDatabaseOptions,
): Promise<DatabaseBootstrapResult> {
  if (readyPromise) return readyPromise;
  readyPromise = runDatabaseBootstrap(opts);
  try {
    return await readyPromise;
  } catch (err) {
    readyPromise = null;
    throw err;
  }
}

async function inspectCurrentSchemaState(): Promise<{
  tables: string[];
  userVersion: number;
  hasMigrationsTable: boolean;
  appliedRows: Array<{
    version: number;
    name: string;
    checksum_sha256: string;
  }>;
}> {
  const tableRows = await dbQuery<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`,
  );
  const tables = tableRows.map(r => r.name);
  const uvRows = await dbQuery<{ user_version: number }>('PRAGMA user_version;');
  const userVersion = Number(uvRows[0]?.user_version ?? 0);
  const hasMigrationsTable = tables.includes('schema_migrations');
  let appliedRows: Array<{
    version: number;
    name: string;
    checksum_sha256: string;
  }> = [];
  if (hasMigrationsTable) {
    appliedRows = await dbQuery<{
      version: number;
      name: string;
      checksum_sha256: string;
    }>(
      'SELECT version, name, checksum_sha256 FROM schema_migrations ORDER BY version ASC',
    );
  }
  return { tables, userVersion, hasMigrationsTable, appliedRows };
}

async function applyPendingMigrations(
  appVersion: string,
  alreadyAppliedVersions: Set<number>,
): Promise<number> {
  let latestApplied = 0;
  for (const existing of alreadyAppliedVersions) {
    if (existing > latestApplied) latestApplied = existing;
  }

  for (const migration of BUNDLED_MIGRATIONS) {
    if (alreadyAppliedVersions.has(migration.version)) {
      continue;
    }
    const startedMs = Date.now();
    await runInTransaction(async tx => {
      await tx.execScript(migration.sql);
      const elapsedMs = Math.max(0, Date.now() - startedMs);
      await tx.exec(
        `INSERT OR REPLACE INTO schema_migrations
          (version, name, checksum_sha256, app_version, execution_ms, applied_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          migration.version,
          migration.name,
          migration.checksumSha256,
          appVersion,
          elapsedMs,
          Date.now(),
        ],
      );
      await tx.execScript(`PRAGMA user_version = ${migration.version};`);
      const fkViolations = await tx.query('PRAGMA foreign_key_check;');
      if (fkViolations.length > 0) {
        throw new Error(
          `FOREIGN_KEY_CHECK_FAILED after migration ${migration.name}`,
        );
      }
    });
    if (migration.version > latestApplied) {
      latestApplied = migration.version;
    }
  }
  return latestApplied || LATEST_SCHEMA_VERSION;
}

async function runDatabaseBootstrap(
  opts?: EnsureDatabaseOptions,
): Promise<DatabaseBootstrapResult> {
  const appVersion = opts?.appVersion ?? '0.0.1';
  const allowDevReset =
    typeof opts?.devResetOverrideForTest === 'boolean'
      ? opts.devResetOverrideForTest
      : isCompileTimeDevBuild();

  let recoveredCorrupt = false;
  let didDevReset = false;

  // Step 1: Health check & corruption quarantine (max 1 file, 14-day retention)
  const qc = await dbQuickCheck();
  if (!qc.ok) {
    await dbQuarantineCorrupt();
    recoveredCorrupt = true;
  } else {
    await dbPruneQuarantineFiles(14, 1);
  }

  // Step 2: Inspect existing tables, user_version & schema_migrations
  let state = await inspectCurrentSchemaState();

  // Check for downgrade protection first
  const maxAppliedVersion = state.appliedRows.reduce(
    (max, r) => Math.max(max, Number(r.version)),
    0,
  );
  if (
    state.userVersion > LATEST_SCHEMA_VERSION ||
    maxAppliedVersion > LATEST_SCHEMA_VERSION
  ) {
    return {
      status: 'recovery_required',
      schemaVersion: Math.max(state.userVersion, maxAppliedVersion),
      recoveryReason: 'DB_VERSION_NEWER_THAN_APP',
      recoveryDetail: `Database version (${Math.max(state.userVersion, maxAppliedVersion)}) is newer than bundled schema (${LATEST_SCHEMA_VERSION}).`,
    };
  }

  // Empty brand-new database
  if (state.tables.length === 0) {
    const version = await applyPendingMigrations(appVersion, new Set());
    return {
      status: recoveredCorrupt ? 'recovered_corrupt' : 'ready',
      schemaVersion: version,
    };
  }

  // Validate schema against the version recorded in schema_migrations (so v1/v2 upgrade cleanly to v3+)
  const expectedForAppliedVersion =
    maxAppliedVersion === 1
      ? V1_BASELINE_TABLES
      : maxAppliedVersion === 2
        ? V2_BASELINE_TABLES
        : EXPECTED_BASELINE_TABLES;
  const hasBannedLegacy = state.tables.some(t =>
    LEGACY_BANNED_TABLES.includes(t),
  );
  const missingBaselineTable = expectedForAppliedVersion.some(
    t => !state.tables.includes(t),
  );
  const extraUnexpectedTable = state.tables.some(
    t => !expectedForAppliedVersion.includes(t),
  );

  let checksumMismatchDetail: string | null = null;
  for (const applied of state.appliedRows) {
    const bundled = BUNDLED_MIGRATIONS.find(m => m.version === applied.version);
    if (!bundled || bundled.checksumSha256 !== applied.checksum_sha256) {
      checksumMismatchDetail = `Checksum or name mismatch at migration v${applied.version} (${applied.name}).`;
      break;
    }
  }

  const isBaselineMismatch =
    hasBannedLegacy ||
    missingBaselineTable ||
    extraUnexpectedTable ||
    !state.hasMigrationsTable ||
    state.appliedRows.length === 0 ||
    Boolean(checksumMismatchDetail);

  // Never silently wipe existing user profiles in normal dev/release runs;
  // only allow automatic dev_reset for explicitly banned legacy schemas (kv_store) or explicit test override.
  const canAutoDevReset =
    typeof opts?.devResetOverrideForTest === 'boolean'
      ? opts.devResetOverrideForTest
      : allowDevReset && hasBannedLegacy && !state.tables.includes('kundli_profiles');

  if (isBaselineMismatch) {
    if (canAutoDevReset) {
      await purgeAllDatabaseFiles();
      didDevReset = true;
      state = await inspectCurrentSchemaState();
      const version = await applyPendingMigrations(
        appVersion,
        new Set(state.appliedRows.map(r => r.version)),
      );
      return {
        status: 'dev_reset',
        schemaVersion: version,
      };
    }

    const reason = checksumMismatchDetail
      ? 'MIGRATION_CHECKSUM_MISMATCH'
      : 'SCHEMA_BASELINE_MISMATCH';
    return {
      status: 'recovery_required',
      schemaVersion: state.userVersion,
      recoveryReason: reason,
      recoveryDetail:
        checksumMismatchDetail ??
        'Existing database schema does not match the release baseline.',
    };
  }

  // Apply any forward-only post-release migrations (002+) if present
  const appliedSet = new Set(state.appliedRows.map(r => Number(r.version)));
  try {
    const finalVersion = await applyPendingMigrations(appVersion, appliedSet);
    return {
      status: recoveredCorrupt
        ? 'recovered_corrupt'
        : didDevReset
          ? 'dev_reset'
          : 'ready',
      schemaVersion: finalVersion,
    };
  } catch (err) {
    return {
      status: 'recovery_required',
      schemaVersion: state.userVersion,
      recoveryReason: 'MIGRATION_FAILED',
      recoveryDetail: err instanceof Error ? err.message : String(err),
    };
  }
}
