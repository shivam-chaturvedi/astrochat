import { dbExec, dbQuery, runInTransaction } from '../client';
import { PredictionCategoryId } from '../../types/prediction';
import {
  PersistedConversationRecord,
  PersistedMessageRecord,
} from '../../types/persistence';

interface RawConversationRow {
  id: string;
  profile_id: string;
  title: string;
  created_at: number;
  updated_at: number;
  message_count: number;
}

interface RawConversationCategoryRow {
  conversation_id: string;
  category_id: PredictionCategoryId;
}

interface RawMessageRow {
  id: string;
  conversation_id: string;
  profile_id: string;
  role: PersistedMessageRecord['role'];
  content: string;
  message_type: PersistedMessageRecord['messageType'];
  target_date_iso: string | null;
  seq: number;
  created_at: number;
}

interface RawMessageCategoryRow {
  message_id: string;
  category_id: PredictionCategoryId;
}

let chatSeq = 0;

export async function listConversationsForProfile(
  profileId: string,
): Promise<PersistedConversationRecord[]> {
  const rows = await dbQuery<RawConversationRow>(
    `SELECT c.id, c.profile_id, c.title, c.created_at, c.updated_at,
            (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = c.id) AS message_count
     FROM ai_conversations c
     WHERE c.profile_id = ?
     ORDER BY c.updated_at DESC, c.created_at DESC`,
    [profileId],
  );
  if (rows.length === 0) return [];

  const catRows = await dbQuery<RawConversationCategoryRow>(
    `SELECT conversation_id, category_id FROM ai_conversation_categories WHERE profile_id = ?`,
    [profileId],
  );
  const catMap: Record<string, PredictionCategoryId[]> = {};
  for (const c of catRows) {
    if (!catMap[c.conversation_id]) catMap[c.conversation_id] = [];
    catMap[c.conversation_id].push(c.category_id);
  }

  return rows.map(r => ({
    id: r.id,
    profileId: r.profile_id,
    title: r.title,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    messageCount: Number(r.message_count),
    lastCategories: catMap[r.id] ?? [],
  }));
}

export async function createConversation(
  profileId: string,
  title = 'New Consultation',
): Promise<PersistedConversationRecord> {
  const now = Date.now();
  const id = `conv_${now}_${++chatSeq}`;
  const cleanTitle = title.trim() || 'New Consultation';

  await dbExec(
    `INSERT INTO ai_conversations (id, profile_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, profileId, cleanTitle, now, now],
  );

  return {
    id,
    profileId,
    title: cleanTitle,
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    lastCategories: [],
  };
}

export async function renameConversation(
  conversationId: string,
  profileId: string,
  title: string,
): Promise<void> {
  const cleanTitle = title.trim() || 'New Consultation';
  await dbExec(
    `UPDATE ai_conversations SET title = ?, updated_at = ? WHERE id = ? AND profile_id = ?`,
    [cleanTitle, Date.now(), conversationId, profileId],
  );
}

export async function deleteConversation(
  conversationId: string,
  profileId: string,
): Promise<void> {
  await dbExec(
    `DELETE FROM ai_conversations WHERE id = ? AND profile_id = ?`,
    [conversationId, profileId],
  );
}

export async function clearConversationMessages(
  conversationId: string,
  profileId: string,
): Promise<void> {
  await runInTransaction(async tx => {
    await tx.exec(
      `DELETE FROM ai_messages WHERE conversation_id = ? AND profile_id = ?`,
      [conversationId, profileId],
    );
    await tx.exec(
      `DELETE FROM ai_conversation_categories WHERE conversation_id = ? AND profile_id = ?`,
      [conversationId, profileId],
    );
    await tx.exec(
      `UPDATE ai_conversations SET updated_at = ? WHERE id = ? AND profile_id = ?`,
      [Date.now(), conversationId, profileId],
    );
  });
}

export async function listMessages(
  conversationId: string,
  profileId: string,
  opts?: { beforeSeq?: number; limit?: number },
): Promise<{ totalCount: number; messages: PersistedMessageRecord[] }> {
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 50));
  const countRows = await dbQuery<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM ai_messages WHERE conversation_id = ? AND profile_id = ?`,
    [conversationId, profileId],
  );
  const totalCount = Number(countRows[0]?.cnt ?? 0);

  let rows: RawMessageRow[];
  if (typeof opts?.beforeSeq === 'number') {
    rows = await dbQuery<RawMessageRow>(
      `SELECT id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at
       FROM ai_messages
       WHERE conversation_id = ? AND profile_id = ? AND seq < ?
       ORDER BY seq DESC
       LIMIT ?`,
      [conversationId, profileId, opts.beforeSeq, limit],
    );
    rows.reverse();
  } else {
    rows = await dbQuery<RawMessageRow>(
      `SELECT id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at
       FROM ai_messages
       WHERE conversation_id = ? AND profile_id = ?
       ORDER BY seq DESC
       LIMIT ?`,
      [conversationId, profileId, limit],
    );
    rows.reverse();
  }

  if (rows.length === 0) {
    return { totalCount, messages: [] };
  }

  const msgCatRows = await dbQuery<RawMessageCategoryRow>(
    `SELECT message_id, category_id FROM ai_message_categories
     WHERE conversation_id = ? AND profile_id = ?`,
    [conversationId, profileId],
  );
  const catByMsg: Record<string, PredictionCategoryId[]> = {};
  for (const r of msgCatRows) {
    if (!catByMsg[r.message_id]) catByMsg[r.message_id] = [];
    catByMsg[r.message_id].push(r.category_id);
  }

  return {
    totalCount,
    messages: rows.map(r => ({
      id: r.id,
      conversationId: r.conversation_id,
      profileId: r.profile_id,
      role: r.role,
      content: r.content,
      messageType: r.message_type,
      targetDateIso: r.target_date_iso ?? null,
      seq: Number(r.seq),
      createdAt: Number(r.created_at),
      queryCategories: catByMsg[r.id] ?? [],
    })),
  };
}

export async function appendTurn(params: {
  conversationId: string;
  profileId: string;
  userText: string;
  assistantText: string;
  messageType?: PersistedMessageRecord['messageType'];
  targetDateIso?: string | null;
  categories: PredictionCategoryId[];
}): Promise<{
  userMessage: PersistedMessageRecord;
  assistantMessage: PersistedMessageRecord;
}> {
  const now = Date.now();
  const userId = `msg_${now}_${++chatSeq}`;
  const assistantId = `msg_${now}_${++chatSeq}`;
  const messageType = params.messageType ?? 'prediction_report';
  const targetDateIso = params.targetDateIso ?? null;
  const uniqueCategories = Array.from(new Set(params.categories));

  return runInTransaction(async tx => {
    const conv = await tx.queryFirst<{ profile_id: string }>(
      `SELECT profile_id FROM ai_conversations WHERE id = ?`,
      [params.conversationId],
    );
    if (!conv) {
      throw new Error('CONVERSATION_NOT_FOUND');
    }
    if (conv.profile_id !== params.profileId) {
      throw new Error('PROFILE_ISOLATION_VIOLATION');
    }

    const maxSeqRow = await tx.queryFirst<{ max_seq: number | null }>(
      `SELECT MAX(seq) AS max_seq FROM ai_messages WHERE conversation_id = ?`,
      [params.conversationId],
    );
    const userSeq = Number(maxSeqRow?.max_seq ?? 0) + 1;
    const assistantSeq = userSeq + 1;

    await tx.exec(
      `INSERT INTO ai_messages
        (id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at)
       VALUES (?, ?, ?, 'user', ?, 'text', NULL, ?, ?)`,
      [userId, params.conversationId, params.profileId, params.userText, userSeq, now],
    );

    await tx.exec(
      `INSERT INTO ai_messages
        (id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at)
       VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?)`,
      [
        assistantId,
        params.conversationId,
        params.profileId,
        params.assistantText,
        messageType,
        targetDateIso,
        assistantSeq,
        now + 1,
      ],
    );

    for (const cat of uniqueCategories) {
      await tx.exec(
        `INSERT INTO ai_message_categories (message_id, conversation_id, profile_id, category_id)
         VALUES (?, ?, ?, ?)`,
        [assistantId, params.conversationId, params.profileId, cat],
      );
    }

    await tx.exec(
      `DELETE FROM ai_conversation_categories WHERE conversation_id = ? AND profile_id = ?`,
      [params.conversationId, params.profileId],
    );
    for (const cat of uniqueCategories) {
      await tx.exec(
        `INSERT INTO ai_conversation_categories (conversation_id, profile_id, category_id)
         VALUES (?, ?, ?)`,
        [params.conversationId, params.profileId, cat],
      );
    }

    await tx.exec(
      `UPDATE ai_conversations SET updated_at = ? WHERE id = ? AND profile_id = ?`,
      [now + 1, params.conversationId, params.profileId],
    );

    return {
      userMessage: {
        id: userId,
        conversationId: params.conversationId,
        profileId: params.profileId,
        role: 'user',
        content: params.userText,
        messageType: 'text',
        targetDateIso: null,
        seq: userSeq,
        createdAt: now,
        queryCategories: [],
      },
      assistantMessage: {
        id: assistantId,
        conversationId: params.conversationId,
        profileId: params.profileId,
        role: 'assistant',
        content: params.assistantText,
        messageType,
        targetDateIso,
        seq: assistantSeq,
        createdAt: now + 1,
        queryCategories: uniqueCategories,
      },
    };
  });
}

export async function appendSingleMessage(params: {
  conversationId: string;
  profileId: string;
  role: PersistedMessageRecord['role'];
  content: string;
  messageType: PersistedMessageRecord['messageType'];
  targetDateIso?: string | null;
  categories?: PredictionCategoryId[];
}): Promise<PersistedMessageRecord> {
  const now = Date.now();
  const id = `msg_${now}_${++chatSeq}`;
  const targetDateIso = params.targetDateIso ?? null;
  const uniqueCategories = Array.from(new Set(params.categories ?? []));

  return runInTransaction(async tx => {
    const conv = await tx.queryFirst<{ profile_id: string }>(
      `SELECT profile_id FROM ai_conversations WHERE id = ?`,
      [params.conversationId],
    );
    if (!conv) throw new Error('CONVERSATION_NOT_FOUND');
    if (conv.profile_id !== params.profileId) {
      throw new Error('PROFILE_ISOLATION_VIOLATION');
    }
    const maxSeqRow = await tx.queryFirst<{ max_seq: number | null }>(
      `SELECT MAX(seq) AS max_seq FROM ai_messages WHERE conversation_id = ?`,
      [params.conversationId],
    );
    const seq = Number(maxSeqRow?.max_seq ?? 0) + 1;

    await tx.exec(
      `INSERT INTO ai_messages
        (id, conversation_id, profile_id, role, content, message_type, target_date_iso, seq, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        params.conversationId,
        params.profileId,
        params.role,
        params.content,
        params.messageType,
        targetDateIso,
        seq,
        now,
      ],
    );
    for (const cat of uniqueCategories) {
      await tx.exec(
        `INSERT INTO ai_message_categories (message_id, conversation_id, profile_id, category_id)
         VALUES (?, ?, ?, ?)`,
        [id, params.conversationId, params.profileId, cat],
      );
    }
    if (uniqueCategories.length > 0) {
      await tx.exec(
        `DELETE FROM ai_conversation_categories WHERE conversation_id = ? AND profile_id = ?`,
        [params.conversationId, params.profileId],
      );
      for (const cat of uniqueCategories) {
        await tx.exec(
          `INSERT INTO ai_conversation_categories (conversation_id, profile_id, category_id)
           VALUES (?, ?, ?)`,
          [params.conversationId, params.profileId, cat],
        );
      }
    }
    await tx.exec(
      `UPDATE ai_conversations SET updated_at = ? WHERE id = ? AND profile_id = ?`,
      [now, params.conversationId, params.profileId],
    );
    return {
      id,
      conversationId: params.conversationId,
      profileId: params.profileId,
      role: params.role,
      content: params.content,
      messageType: params.messageType,
      targetDateIso,
      seq,
      createdAt: now,
      queryCategories: uniqueCategories,
    };
  });
}
