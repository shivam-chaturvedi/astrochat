import { dbQuery, dbQueryFirst, runInTransaction } from '../client';
import { PersistedKundliSource } from '../../types/persistence';
import { BirthTimeConfidence } from '../../types/astro';
import {
  parseStrictCoords,
  resolveUncertaintyMinutes,
  toCanonicalDateYmd,
  toCanonicalTimeHms,
} from '../../utils/timeNormalization';

interface RawProfileRow {
  id: string;
  name: string;
  date_of_birth: string;
  time_of_birth: string;
  birthplace_name: string;
  region: string;
  country_code: string | null;
  latitude: number;
  longitude: number;
  timezone_iana: string;
  birth_time_confidence: BirthTimeConfidence;
  birth_time_uncertainty_min: number;
  manual_utc_offset_min: number | null;
  dst_fold: number;
  is_active: number;
  created_at: number;
  updated_at: number;
}

export interface CreateOrUpdateProfileSourceInput {
  id?: string;
  name: string;
  dateOfBirth: string;
  timeOfBirth: string;
  birthplaceName: string;
  region?: string;
  countryCode?: string | null;
  latitude: number;
  longitude: number;
  timezoneIana: string;
  birthTimeConfidence?: BirthTimeConfidence;
  birthTimeUncertaintyMin?: number;
  manualUtcOffsetMin?: number | null;
  dstFold?: 0 | 1;
}

let profileSeq = 0;

function rowToSource(r: RawProfileRow): PersistedKundliSource {
  return {
    id: r.id,
    name: r.name,
    dateOfBirth: r.date_of_birth,
    timeOfBirth: r.time_of_birth,
    birthplaceName: r.birthplace_name,
    region: r.region ?? '',
    countryCode: r.country_code ?? null,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    timezoneIana: r.timezone_iana,
    birthTimeConfidence: r.birth_time_confidence,
    birthTimeUncertaintyMin: Number(r.birth_time_uncertainty_min),
    manualUtcOffsetMin:
      r.manual_utc_offset_min === null || r.manual_utc_offset_min === undefined
        ? null
        : Number(r.manual_utc_offset_min),
    dstFold: r.dst_fold === 1 ? 1 : 0,
    isActive: r.is_active === 1,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function validateAndNormalizeInput(input: CreateOrUpdateProfileSourceInput) {
  const name = (input.name || '').trim();
  if (!name) throw new Error('Profile name is required.');
  const birthplaceName = (input.birthplaceName || '').trim();
  if (!birthplaceName) throw new Error('Birthplace is required.');
  const timezoneIana = (input.timezoneIana || '').trim();
  if (!timezoneIana) throw new Error('Timezone is required.');
  const dateOfBirth = toCanonicalDateYmd(input.dateOfBirth);
  const timeOfBirth = toCanonicalTimeHms(input.timeOfBirth);
  const coords = parseStrictCoords('', input.latitude, input.longitude);
  if (!coords.ok) throw new Error(coords.error);
  const confidence: BirthTimeConfidence = input.birthTimeConfidence ?? 'exact';
  const uncertaintyMin =
    typeof input.birthTimeUncertaintyMin === 'number'
      ? Math.max(0, Math.min(720, Math.round(input.birthTimeUncertaintyMin)))
      : resolveUncertaintyMinutes(confidence);
  const manualOffset =
    typeof input.manualUtcOffsetMin === 'number'
      ? Math.max(-840, Math.min(840, Math.round(input.manualUtcOffsetMin)))
      : null;
  const dstFold: 0 | 1 = input.dstFold === 1 ? 1 : 0;

  return {
    name,
    dateOfBirth,
    timeOfBirth,
    birthplaceName,
    region: (input.region || '').trim(),
    countryCode: input.countryCode?.trim() || null,
    latitude: coords.value.latitude,
    longitude: coords.value.longitude,
    timezoneIana,
    confidence,
    uncertaintyMin,
    manualOffset,
    dstFold,
  };
}

export async function listProfiles(): Promise<PersistedKundliSource[]> {
  const rows = await dbQuery<RawProfileRow>(
    `SELECT * FROM kundli_profiles ORDER BY is_active DESC, updated_at DESC, created_at DESC`,
  );
  return rows.map(rowToSource);
}

export async function getProfileById(
  id: string,
): Promise<PersistedKundliSource | null> {
  const row = await dbQueryFirst<RawProfileRow>(
    `SELECT * FROM kundli_profiles WHERE id = ?`,
    [id],
  );
  return row ? rowToSource(row) : null;
}

export async function getActiveProfile(): Promise<PersistedKundliSource | null> {
  const row = await dbQueryFirst<RawProfileRow>(
    `SELECT * FROM kundli_profiles WHERE is_active = 1 LIMIT 1`,
  );
  if (row) return rowToSource(row);
  const fallback = await dbQueryFirst<RawProfileRow>(
    `SELECT * FROM kundli_profiles ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
  );
  return fallback ? rowToSource(fallback) : null;
}

export async function createAndActivate(
  input: CreateOrUpdateProfileSourceInput,
): Promise<PersistedKundliSource> {
  const norm = validateAndNormalizeInput(input);
  const now = Date.now();
  const id = input.id?.trim() || `p_${now}_${++profileSeq}`;

  return runInTransaction(async tx => {
    // Enforce two-step swap so idx_kundli_profiles_single_active never conflicts
    await tx.exec('UPDATE kundli_profiles SET is_active = 0 WHERE is_active = 1');
    await tx.exec(
      `INSERT INTO kundli_profiles (
        id, name, date_of_birth, time_of_birth, birthplace_name, region, country_code,
        latitude, longitude, timezone_iana, birth_time_confidence, birth_time_uncertainty_min,
        manual_utc_offset_min, dst_fold, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        id,
        norm.name,
        norm.dateOfBirth,
        norm.timeOfBirth,
        norm.birthplaceName,
        norm.region,
        norm.countryCode,
        norm.latitude,
        norm.longitude,
        norm.timezoneIana,
        norm.confidence,
        norm.uncertaintyMin,
        norm.manualOffset,
        norm.dstFold,
        now,
        now,
      ],
    );
    const created = await tx.queryFirst<RawProfileRow>(
      `SELECT * FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    if (!created) throw new Error('Failed to load newly created profile.');
    return rowToSource(created);
  });
}

export async function updateProfile(
  id: string,
  input: CreateOrUpdateProfileSourceInput,
): Promise<PersistedKundliSource | null> {
  const norm = validateAndNormalizeInput(input);
  const now = Date.now();

  return runInTransaction(async tx => {
    const existing = await tx.queryFirst<RawProfileRow>(
      `SELECT * FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    if (!existing) return null;

    await tx.exec(
      `UPDATE kundli_profiles SET
        name = ?,
        date_of_birth = ?,
        time_of_birth = ?,
        birthplace_name = ?,
        region = ?,
        country_code = ?,
        latitude = ?,
        longitude = ?,
        timezone_iana = ?,
        birth_time_confidence = ?,
        birth_time_uncertainty_min = ?,
        manual_utc_offset_min = ?,
        dst_fold = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        norm.name,
        norm.dateOfBirth,
        norm.timeOfBirth,
        norm.birthplaceName,
        norm.region,
        norm.countryCode,
        norm.latitude,
        norm.longitude,
        norm.timezoneIana,
        norm.confidence,
        norm.uncertaintyMin,
        norm.manualOffset,
        norm.dstFold,
        now,
        id,
      ],
    );
    const updated = await tx.queryFirst<RawProfileRow>(
      `SELECT * FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    return updated ? rowToSource(updated) : null;
  });
}

export async function setActiveProfile(
  id: string | null,
): Promise<PersistedKundliSource | null> {
  return runInTransaction(async tx => {
    if (!id) {
      await tx.exec('UPDATE kundli_profiles SET is_active = 0 WHERE is_active = 1');
      return null;
    }
    const target = await tx.queryFirst<RawProfileRow>(
      `SELECT * FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    if (!target) return null;
    await tx.exec('UPDATE kundli_profiles SET is_active = 0 WHERE is_active = 1');
    await tx.exec(
      `UPDATE kundli_profiles SET is_active = 1 WHERE id = ?`,
      [id],
    );
    const activated = await tx.queryFirst<RawProfileRow>(
      `SELECT * FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    return activated ? rowToSource(activated) : null;
  });
}

export async function deleteProfile(id: string): Promise<{
  deleted: boolean;
  nextActiveProfileId: string | null;
}> {
  return runInTransaction(async tx => {
    const existing = await tx.queryFirst<{ is_active: number }>(
      `SELECT is_active FROM kundli_profiles WHERE id = ?`,
      [id],
    );
    if (!existing) {
      const currentActive = await tx.queryFirst<{ id: string }>(
        `SELECT id FROM kundli_profiles WHERE is_active = 1 LIMIT 1`,
      );
      return {
        deleted: false,
        nextActiveProfileId: currentActive?.id ?? null,
      };
    }

    await tx.exec(`DELETE FROM kundli_profiles WHERE id = ?`, [id]);

    if (existing.is_active === 1) {
      const nextBest = await tx.queryFirst<{ id: string }>(
        `SELECT id FROM kundli_profiles ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
      );
      if (nextBest) {
        await tx.exec(`UPDATE kundli_profiles SET is_active = 1 WHERE id = ?`, [
          nextBest.id,
        ]);
        return { deleted: true, nextActiveProfileId: nextBest.id };
      }
      return { deleted: true, nextActiveProfileId: null };
    }

    const activeRow = await tx.queryFirst<{ id: string }>(
      `SELECT id FROM kundli_profiles WHERE is_active = 1 LIMIT 1`,
    );
    return { deleted: true, nextActiveProfileId: activeRow?.id ?? null };
  });
}

export async function hasLinkedMilanSnapshots(profileId: string): Promise<boolean> {
  const row = await dbQueryFirst<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM milan_comparison_partners WHERE profile_id = ?`,
    [profileId],
  );
  return Number(row?.cnt ?? 0) > 0;
}
