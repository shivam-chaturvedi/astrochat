import { dbExec, dbQuery, dbQueryFirst, runInTransaction } from '../client';
import {
  NotificationDeliveryStatus,
  NotificationRecord,
  NotificationType,
} from '../../types/persistence';
import { RootTabParamList } from '../../types/navigation';

interface RawNotificationRow {
  id: string;
  profile_id: string | null;
  notification_type: NotificationType;
  title: string;
  body: string;
  target_tab: keyof RootTabParamList | null;
  target_profile_id: string | null;
  target_date_iso: string | null;
  target_event_jd: number | null;
  dedupe_key: string;
  scheduled_at: number | null;
  delivered_at: number | null;
  delivery_status: NotificationDeliveryStatus;
  is_read: number;
  read_at: number | null;
  created_at: number;
}

export interface UpsertNotificationInput {
  id?: string;
  profileId?: string | null;
  notificationType: NotificationType;
  title: string;
  body: string;
  targetTab?: keyof RootTabParamList | null;
  targetProfileId?: string | null;
  targetDateIso?: string | null;
  targetEventJd?: number | null;
  dedupeKey?: string;
  scheduledAt?: number | null;
  deliveredAt?: number | null;
  deliveryStatus: NotificationDeliveryStatus;
}

let notifSeq = 0;

function rowToNotification(r: RawNotificationRow): NotificationRecord {
  return {
    id: r.id,
    profileId: r.profile_id ?? null,
    notificationType: r.notification_type,
    title: r.title,
    body: r.body,
    targetTab: r.target_tab ?? null,
    targetProfileId: r.target_profile_id ?? null,
    targetDateIso: r.target_date_iso ?? null,
    targetEventJd:
      r.target_event_jd === null || r.target_event_jd === undefined
        ? null
        : Number(r.target_event_jd),
    dedupeKey: r.dedupe_key,
    scheduledAt:
      r.scheduled_at === null || r.scheduled_at === undefined
        ? null
        : Number(r.scheduled_at),
    deliveredAt:
      r.delivered_at === null || r.delivered_at === undefined
        ? null
        : Number(r.delivered_at),
    deliveryStatus: r.delivery_status,
    isRead: Number(r.is_read) === 1,
    readAt: r.read_at === null || r.read_at === undefined ? null : Number(r.read_at),
    createdAt: Number(r.created_at),
  };
}

export async function upsertNotificationByDedupeKey(
  input: UpsertNotificationInput,
): Promise<{ inserted: boolean; record: NotificationRecord }> {
  const now = Date.now();
  const id = input.id?.trim() || `notif_${now}_${++notifSeq}`;
  const title = input.title.trim();
  if (!title) throw new Error('Notification title is required.');
  const dedupeKey =
    input.dedupeKey?.trim() ||
    (input.notificationType === 'system'
      ? `system:${id}:${new Date(now).toISOString().slice(0, 10)}`
      : `${input.notificationType}:${input.profileId ?? 'global'}:${id}`);

  return runInTransaction(async tx => {
    const res = await tx.exec(
      `INSERT INTO notifications (
        id, profile_id, notification_type, title, body,
        target_tab, target_profile_id, target_date_iso, target_event_jd,
        dedupe_key, scheduled_at, delivered_at, delivery_status,
        is_read, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
      ON CONFLICT(dedupe_key) DO NOTHING`,
      [
        id,
        input.profileId ?? null,
        input.notificationType,
        title,
        input.body,
        input.targetTab ?? null,
        input.targetProfileId ?? null,
        input.targetDateIso ?? null,
        input.targetEventJd ?? null,
        dedupeKey,
        input.scheduledAt ?? null,
        input.deliveredAt ?? null,
        input.deliveryStatus,
        now,
      ],
    );
    const row = await tx.queryFirst<RawNotificationRow>(
      `SELECT * FROM notifications WHERE dedupe_key = ?`,
      [dedupeKey],
    );
    if (!row) {
      throw new Error('Failed reading upserted notification record.');
    }
    return {
      inserted: res.changes > 0,
      record: rowToNotification(row),
    };
  });
}

export async function expirePreviousDailyNotifications(
  profileId: string,
  keepDateIso: string,
): Promise<number> {
  const res = await dbExec(
    `DELETE FROM notifications
     WHERE profile_id = ?
       AND notification_type = 'daily_horoscope'
       AND target_date_iso IS NOT NULL
       AND target_date_iso <> ?`,
    [profileId, keepDateIso],
  );
  return res.changes;
}

export async function capDeliveredForProfile(
  profileId: string,
  maxPerProfile = 3,
): Promise<number> {
  const cap = Math.max(1, maxPerProfile);
  const res = await dbExec(
    `DELETE FROM notifications
     WHERE profile_id = ?
       AND id IN (
         SELECT id FROM notifications
         WHERE profile_id = ? AND delivery_status = 'delivered'
         ORDER BY COALESCE(delivered_at, created_at) DESC
         LIMIT -1 OFFSET ?
       )`,
    [profileId, profileId, cap],
  );
  return res.changes;
}

export async function listFeed(limit = 20): Promise<NotificationRecord[]> {
  const safeLimit = Math.max(1, Math.min(250, Math.round(limit)));
  const rows = await dbQuery<RawNotificationRow>(
    `SELECT * FROM notifications
     WHERE delivery_status IN ('delivered', 'scheduled', 'pending')
     ORDER BY is_read ASC, COALESCE(delivered_at, scheduled_at, created_at) DESC
     LIMIT ?`,
    [safeLimit],
  );
  return rows.map(rowToNotification);
}

export async function getUnreadCount(): Promise<number> {
  const row = await dbQueryFirst<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM notifications
     WHERE is_read = 0 AND delivery_status = 'delivered'`,
  );
  return Number(row?.cnt ?? 0);
}

export async function markRead(id: string): Promise<void> {
  await dbExec(
    `UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?) WHERE id = ?`,
    [Date.now(), id],
  );
}

export async function markAllRead(): Promise<void> {
  await dbExec(
    `UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?)
     WHERE is_read = 0 AND delivery_status = 'delivered'`,
    [Date.now(), ],
  );
}

export async function deleteNotification(id: string): Promise<void> {
  await dbExec(`DELETE FROM notifications WHERE id = ?`, [id]);
}

export async function clearRead(): Promise<void> {
  await dbExec(`DELETE FROM notifications WHERE is_read = 1`);
}

export async function cancelPendingForProfile(profileId: string): Promise<number> {
  const res = await dbExec(
    `UPDATE notifications SET delivery_status = 'cancelled'
     WHERE profile_id = ? AND delivery_status IN ('pending', 'scheduled')`,
    [profileId],
  );
  return res.changes;
}

export async function cancelPendingForCalcChange(): Promise<number> {
  const res = await dbExec(
    `UPDATE notifications SET delivery_status = 'cancelled'
     WHERE delivery_status IN ('pending', 'scheduled')
       AND notification_type IN (
         'daily_horoscope', 'dasha_transition', 'planetary_transit',
         'significant_period', 'other_chart_event'
       )`,
  );
  return res.changes;
}

export async function cancelPendingByType(
  notificationType: NotificationType,
): Promise<number> {
  const res = await dbExec(
    `UPDATE notifications SET delivery_status = 'cancelled'
     WHERE notification_type = ? AND delivery_status IN ('pending', 'scheduled')`,
    [notificationType],
  );
  return res.changes;
}

export async function pruneDeliveredOlderThan(
  maxAgeDays = 30,
  maxDeliveredCount = 6,
): Promise<number> {
  const cutoffMs = Date.now() - Math.max(1, maxAgeDays) * 86400 * 1000;
  return runInTransaction(async tx => {
    const ageRes = await tx.exec(
      `DELETE FROM notifications
       WHERE delivery_status IN ('delivered', 'cancelled', 'failed')
         AND COALESCE(delivered_at, created_at) < ?`,
      [cutoffMs],
    );
    const capRes = await tx.exec(
      `DELETE FROM notifications
       WHERE id IN (
         SELECT id FROM notifications
         WHERE delivery_status = 'delivered'
         ORDER BY COALESCE(delivered_at, created_at) DESC
         LIMIT -1 OFFSET ?
       )`,
      [Math.max(1, maxDeliveredCount)],
    );
    return ageRes.changes + capRes.changes;
  });
}
