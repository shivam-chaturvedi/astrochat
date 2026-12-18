import {
  getNativeAstroEngineForDbClient,
  getTestDbWorkerExecutor,
  TestDbWorkerOp,
} from '../services/nativeEngine';

export type SqlPrimitive = string | number | boolean | null;

export interface RawQueryResult {
  columns: string[];
  rows: SqlPrimitive[][];
}

export interface ExecResult {
  ok: boolean;
  changes: number;
  lastInsertRowId: number;
}

export interface QuickCheckResult {
  ok: boolean;
  result: string;
}

export interface BatchOp {
  sql: string;
  params?: SqlPrimitive[];
}

export interface TxContext {
  readonly txToken: string;
  query<T = Record<string, SqlPrimitive>>(
    sql: string,
    params?: SqlPrimitive[],
  ): Promise<T[]>;
  queryFirst<T = Record<string, SqlPrimitive>>(
    sql: string,
    params?: SqlPrimitive[],
  ): Promise<T | null>;
  exec(sql: string, params?: SqlPrimitive[]): Promise<ExecResult>;
  execScript(sqlScript: string): Promise<void>;
}

let queueTail: Promise<unknown> = Promise.resolve();

/**
 * Serializes every access to astro_user.sqlite through one strict FIFO queue so JS async awaits
 * never interleave with an open BEGIN IMMEDIATE transaction on g_user_db.
 */
function enqueueExclusiveDbOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueTail.then(fn, fn);
  queueTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function dispatchWorker(cmd: TestDbWorkerOp): Promise<Record<string, unknown>> {
  const worker = getTestDbWorkerExecutor();
  if (!worker) {
    throw new Error(
      'NativeAstroEngine DB primitives unavailable and no Jest test DB worker registered.',
    );
  }
  const resp = await worker(cmd);
  if (resp.ok === false) {
    throw new Error(String(resp.error || 'DB_WORKER_ERROR'));
  }
  return resp;
}

async function rawQuickCheck(): Promise<QuickCheckResult> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    return JSON.parse(native.dbQuickCheckSync()) as QuickCheckResult;
  }
  const res = await dispatchWorker({ op: 'quick_check' });
  return res.raw as QuickCheckResult;
}

async function rawQuarantineCorrupt(): Promise<{ ok: boolean; quarantineFile?: string }> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    return JSON.parse(native.dbQuarantineCorruptSync()) as {
      ok: boolean;
      quarantineFile?: string;
    };
  }
  const res = await dispatchWorker({ op: 'quarantine_corrupt' });
  return res.raw as { ok: boolean; quarantineFile?: string };
}

async function rawPruneQuarantineFiles(maxAgeDays: number, maxCount: number): Promise<void> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbPruneQuarantineFilesSync(maxAgeDays, maxCount);
    return;
  }
  await dispatchWorker({ op: 'prune_quarantine', maxAgeDays, maxCount });
}

async function rawBeginTx(): Promise<string> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    return native.dbBeginTxSync();
  }
  const res = await dispatchWorker({ op: 'begin_tx' });
  return String(res.txToken);
}

async function rawCommitTx(txToken: string): Promise<void> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbCommitTxSync(txToken);
    return;
  }
  await dispatchWorker({ op: 'commit_tx', txToken });
}

async function rawRollbackTx(txToken: string): Promise<void> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbRollbackTxSync(txToken);
    return;
  }
  await dispatchWorker({ op: 'rollback_tx', txToken });
}

async function rawQuery(
  sql: string,
  params: SqlPrimitive[],
  txToken: string,
): Promise<RawQueryResult> {
  const paramsJson = JSON.stringify(params);
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    return JSON.parse(native.dbQuerySync(sql, paramsJson, txToken)) as RawQueryResult;
  }
  const res = await dispatchWorker({ op: 'query', sql, paramsJson, txToken });
  return res.raw as RawQueryResult;
}

async function rawExec(
  sql: string,
  params: SqlPrimitive[],
  txToken: string,
): Promise<ExecResult> {
  const paramsJson = JSON.stringify(params);
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    return JSON.parse(native.dbExecSync(sql, paramsJson, txToken)) as ExecResult;
  }
  const res = await dispatchWorker({ op: 'exec', sql, paramsJson, txToken });
  return res.raw as ExecResult;
}

async function rawExecBatch(ops: BatchOp[]): Promise<void> {
  const opsJson = JSON.stringify(
    ops.map(o => ({ sql: o.sql, params: o.params ?? [] })),
  );
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbExecTransactionBatchSync(opsJson);
    return;
  }
  await dispatchWorker({ op: 'exec_batch', opsJson });
}

async function rawExecScript(sqlScript: string, txToken: string): Promise<void> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbExecScriptSync(sqlScript, txToken);
    return;
  }
  await dispatchWorker({ op: 'exec_script', sqlScript, txToken });
}

async function rawPurgeAllFiles(): Promise<void> {
  const native = getNativeAstroEngineForDbClient();
  if (native) {
    native.dbPurgeAllFilesSync();
    return;
  }
  await dispatchWorker({ op: 'purge_all' });
}

function mapRows<T>(raw: RawQueryResult): T[] {
  return raw.rows.map(row => {
    const obj: Record<string, SqlPrimitive> = {};
    for (let i = 0; i < raw.columns.length; i++) {
      obj[raw.columns[i]] = row[i] ?? null;
    }
    return obj as T;
  });
}

export async function dbQuery<T = Record<string, SqlPrimitive>>(
  sql: string,
  params: SqlPrimitive[] = [],
): Promise<T[]> {
  return enqueueExclusiveDbOp(async () => {
    const raw = await rawQuery(sql, params, '');
    return mapRows<T>(raw);
  });
}

export async function dbQueryFirst<T = Record<string, SqlPrimitive>>(
  sql: string,
  params: SqlPrimitive[] = [],
): Promise<T | null> {
  const rows = await dbQuery<T>(sql, params);
  return rows[0] ?? null;
}

export async function dbExec(
  sql: string,
  params: SqlPrimitive[] = [],
): Promise<ExecResult> {
  return enqueueExclusiveDbOp(() => rawExec(sql, params, ''));
}

export async function dbExecTransactionBatch(ops: BatchOp[]): Promise<void> {
  return enqueueExclusiveDbOp(() => rawExecBatch(ops));
}

export async function runInTransaction<T>(
  fn: (tx: TxContext) => Promise<T>,
): Promise<T> {
  return enqueueExclusiveDbOp(async () => {
    const txToken = await rawBeginTx();
    let committed = false;
    const txCtx: TxContext = {
      txToken,
      async query<R = Record<string, SqlPrimitive>>(
        sql: string,
        params: SqlPrimitive[] = [],
      ): Promise<R[]> {
        const raw = await rawQuery(sql, params, txToken);
        return mapRows<R>(raw);
      },
      async queryFirst<R = Record<string, SqlPrimitive>>(
        sql: string,
        params: SqlPrimitive[] = [],
      ): Promise<R | null> {
        const raw = await rawQuery(sql, params, txToken);
        return mapRows<R>(raw)[0] ?? null;
      },
      exec(sql: string, params: SqlPrimitive[] = []): Promise<ExecResult> {
        return rawExec(sql, params, txToken);
      },
      execScript(sqlScript: string): Promise<void> {
        return rawExecScript(sqlScript, txToken);
      },
    };

    try {
      const result = await fn(txCtx);
      await rawCommitTx(txToken);
      committed = true;
      return result;
    } finally {
      if (!committed) {
        try {
          await rawRollbackTx(txToken);
        } catch {
          // Best-effort cleanup if watchdog or reload already rolled back
        }
      }
    }
  });
}

export async function dbQuickCheck(): Promise<QuickCheckResult> {
  return enqueueExclusiveDbOp(() => rawQuickCheck());
}

export async function dbQuarantineCorrupt(): Promise<{
  ok: boolean;
  quarantineFile?: string;
}> {
  return enqueueExclusiveDbOp(() => rawQuarantineCorrupt());
}

export async function dbPruneQuarantineFiles(
  maxAgeDays = 14,
  maxCount = 1,
): Promise<void> {
  return enqueueExclusiveDbOp(() =>
    rawPruneQuarantineFiles(maxAgeDays, maxCount),
  );
}

export async function purgeAllDatabaseFiles(): Promise<void> {
  return enqueueExclusiveDbOp(() => rawPurgeAllFiles());
}

export async function execScriptDirect(sqlScript: string): Promise<void> {
  return enqueueExclusiveDbOp(() => rawExecScript(sqlScript, ''));
}

export async function dbCheckpointWal(): Promise<void> {
  await dbQuery('PRAGMA wal_checkpoint(TRUNCATE);');
}

/** Test-only direct raw bypass hooks for concurrency / txToken / watchdog tests */
export const _unsafeTestDbHooks = {
  rawBeginTx,
  rawCommitTx,
  rawRollbackTx,
  rawQuery,
  rawExec,
  dispatchWorker,
};
