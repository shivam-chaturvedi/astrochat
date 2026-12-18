import { dbExec, dbQuery, runInTransaction, TxContext } from '../client';
import {
  AyanamsaSystem,
  BirthTimeConfidence,
  HouseSystem,
  NodeMode,
  TagTone,
} from '../../types/astro';
import {
  PersistedMilanComparison,
  PersistedMilanPartner,
} from '../../types/persistence';
import {
  resolveUncertaintyMinutes,
  toCanonicalDateYmd,
  toCanonicalTimeHms,
} from '../../utils/timeNormalization';

interface RawComparisonRow {
  id: string;
  cache_key: string;
  ayanamsa: AyanamsaSystem;
  node_mode: NodeMode;
  house_system: HouseSystem;
  symmetric_mode: number;
  vashya_variant: 'astroyogi' | 'saravali';
  bhakoot_strict_d9: number;
  nadi_lenient_pada: number;
  include_house2_in_kuja: number;
  raw_total_score: number;
  adjusted_total_score: number;
  max_score: number;
  verdict_label: string;
  verdict_tone: TagTone;
  created_at: number;
  updated_at: number;
}

interface RawPartnerJoinRow {
  comparison_id: string;
  slot: 1 | 2;
  role: 'groom' | 'bride';
  profile_id: string | null;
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
  live_name: string | null;
  live_dob: string | null;
  live_tob: string | null;
  live_birthplace: string | null;
  live_lat: number | null;
  live_lon: number | null;
  live_tz: string | null;
  live_conf: BirthTimeConfidence | null;
  live_offset: number | null;
  live_fold: number | null;
}

export interface UpsertMilanPartnerInput {
  slot: 1 | 2;
  role: 'groom' | 'bride';
  profileId?: string | null;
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

export interface UpsertMilanComparisonInput {
  id?: string;
  cacheKey: string;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  houseSystem: HouseSystem;
  symmetricMode: boolean;
  vashyaVariant: 'astroyogi' | 'saravali';
  bhakootStrictD9: boolean;
  nadiLenientPada: boolean;
  includeHouse2InKuja: boolean;
  rawTotalScore: number;
  adjustedTotalScore: number;
  verdictLabel: string;
  verdictTone: TagTone;
  partners: [UpsertMilanPartnerInput, UpsertMilanPartnerInput];
}

let milanSeq = 0;

function rowToPartner(r: RawPartnerJoinRow): {
  partner: PersistedMilanPartner;
  profileUpdated: boolean;
} {
  const partner: PersistedMilanPartner = {
    comparisonId: r.comparison_id,
    slot: Number(r.slot) === 2 ? 2 : 1,
    role: r.role,
    profileId: r.profile_id ?? null,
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
    dstFold: Number(r.dst_fold) === 1 ? 1 : 0,
  };

  let profileUpdated = false;
  if (r.profile_id && r.live_dob !== null) {
    profileUpdated =
      r.live_name !== partner.name ||
      r.live_dob !== partner.dateOfBirth ||
      r.live_tob !== partner.timeOfBirth ||
      r.live_birthplace !== partner.birthplaceName ||
      Math.abs(Number(r.live_lat) - partner.latitude) > 1e-6 ||
      Math.abs(Number(r.live_lon) - partner.longitude) > 1e-6 ||
      r.live_tz !== partner.timezoneIana ||
      r.live_conf !== partner.birthTimeConfidence ||
      (r.live_offset ?? null) !== partner.manualUtcOffsetMin ||
      Number(r.live_fold ?? 0) !== partner.dstFold;
  }

  return { partner, profileUpdated };
}

function hydrateComparisons(
  compRows: RawComparisonRow[],
  partnerRows: RawPartnerJoinRow[],
): PersistedMilanComparison[] {
  const partnerMap: Record<
    string,
    { list: PersistedMilanPartner[]; updated: boolean }
  > = {};
  for (const pr of partnerRows) {
    const { partner, profileUpdated } = rowToPartner(pr);
    if (!partnerMap[pr.comparison_id]) {
      partnerMap[pr.comparison_id] = { list: [], updated: false };
    }
    partnerMap[pr.comparison_id].list.push(partner);
    if (profileUpdated) partnerMap[pr.comparison_id].updated = true;
  }

  const out: PersistedMilanComparison[] = [];
  for (const c of compRows) {
    const entry = partnerMap[c.id];
    if (!entry || entry.list.length !== 2) continue;
    entry.list.sort((a, b) => a.slot - b.slot);
    out.push({
      id: c.id,
      cacheKey: c.cache_key,
      ayanamsa: c.ayanamsa,
      nodeMode: c.node_mode,
      houseSystem: c.house_system,
      symmetricMode: Number(c.symmetric_mode) === 1,
      vashyaVariant: c.vashya_variant,
      bhakootStrictD9: Number(c.bhakoot_strict_d9) === 1,
      nadiLenientPada: Number(c.nadi_lenient_pada) === 1,
      includeHouse2InKuja: Number(c.include_house2_in_kuja) === 1,
      rawTotalScore: Number(c.raw_total_score),
      adjustedTotalScore: Number(c.adjusted_total_score),
      maxScore: Number(c.max_score),
      verdictLabel: c.verdict_label,
      verdictTone: c.verdict_tone,
      createdAt: Number(c.created_at),
      updatedAt: Number(c.updated_at),
      partners: [entry.list[0], entry.list[1]],
      profileUpdated: entry.updated,
    });
  }
  return out;
}

async function getComparisonByIdWithTx(
  tx: TxContext,
  id: string,
): Promise<PersistedMilanComparison | null> {
  const compRows = await tx.query<RawComparisonRow>(
    `SELECT * FROM milan_comparisons WHERE id = ?`,
    [id],
  );
  if (compRows.length === 0) return null;
  const partnerRows = await tx.query<RawPartnerJoinRow>(
    `SELECT p.*,
            kp.name AS live_name, kp.date_of_birth AS live_dob, kp.time_of_birth AS live_tob,
            kp.birthplace_name AS live_birthplace, kp.latitude AS live_lat, kp.longitude AS live_lon,
            kp.timezone_iana AS live_tz, kp.birth_time_confidence AS live_conf,
            kp.manual_utc_offset_min AS live_offset, kp.dst_fold AS live_fold
     FROM milan_comparison_partners p
     LEFT JOIN kundli_profiles kp ON kp.id = p.profile_id
     WHERE p.comparison_id = ?
     ORDER BY p.slot ASC`,
    [id],
  );
  return hydrateComparisons(compRows, partnerRows)[0] ?? null;
}

function normalizePartner(p: UpsertMilanPartnerInput) {
  const confidence: BirthTimeConfidence = p.birthTimeConfidence ?? 'exact';
  return {
    slot: p.slot,
    role: p.role,
    profileId: p.profileId ?? null,
    name: p.name.trim() || `Partner ${p.slot}`,
    dateOfBirth: toCanonicalDateYmd(p.dateOfBirth),
    timeOfBirth: toCanonicalTimeHms(p.timeOfBirth),
    birthplaceName: p.birthplaceName.trim(),
    region: (p.region || '').trim(),
    countryCode: p.countryCode?.trim() || null,
    latitude: p.latitude,
    longitude: p.longitude,
    timezoneIana: p.timezoneIana.trim() || 'UTC',
    confidence,
    uncertaintyMin:
      typeof p.birthTimeUncertaintyMin === 'number'
        ? p.birthTimeUncertaintyMin
        : resolveUncertaintyMinutes(confidence),
    manualOffset:
      typeof p.manualUtcOffsetMin === 'number' ? p.manualUtcOffsetMin : null,
    dstFold: p.dstFold === 1 ? 1 : 0,
  };
}

export async function upsertComparison(
  input: UpsertMilanComparisonInput,
): Promise<PersistedMilanComparison> {
  const now = Date.now();
  const p1 = normalizePartner(input.partners[0]);
  const p2 = normalizePartner(input.partners[1]);

  return runInTransaction(async tx => {
    // Adjustment 2: Check cache_key first; on conflict reuse existing ID and skip partner inserts cleanly.
    const existing = await tx.queryFirst<{ id: string }>(
      `SELECT id FROM milan_comparisons WHERE cache_key = ?`,
      [input.cacheKey],
    );
    if (existing) {
      await tx.exec(
        `UPDATE milan_comparisons SET updated_at = ? WHERE id = ?`,
        [now, existing.id],
      );
      const found = await getComparisonByIdWithTx(tx, existing.id);
      if (!found) {
        throw new Error('Failed loading existing Milan comparison.');
      }
      return found;
    }

    const id = input.id?.trim() || `milan_${now}_${++milanSeq}`;
    await tx.exec(
      `INSERT INTO milan_comparisons (
        id, cache_key, ayanamsa, node_mode, house_system,
        symmetric_mode, vashya_variant, bhakoot_strict_d9, nadi_lenient_pada, include_house2_in_kuja,
        raw_total_score, adjusted_total_score, max_score, verdict_label, verdict_tone,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 36, ?, ?, ?, ?)`,
      [
        id,
        input.cacheKey,
        input.ayanamsa,
        input.nodeMode,
        input.houseSystem,
        input.symmetricMode ? 1 : 0,
        input.vashyaVariant,
        input.bhakootStrictD9 ? 1 : 0,
        input.nadiLenientPada ? 1 : 0,
        input.includeHouse2InKuja ? 1 : 0,
        input.rawTotalScore,
        input.adjustedTotalScore,
        input.verdictLabel.trim() || 'Match',
        input.verdictTone,
        now,
        now,
      ],
    );

    for (const p of [p1, p2]) {
      await tx.exec(
        `INSERT INTO milan_comparison_partners (
          comparison_id, slot, role, profile_id, name,
          date_of_birth, time_of_birth, birthplace_name, region, country_code,
          latitude, longitude, timezone_iana, birth_time_confidence,
          birth_time_uncertainty_min, manual_utc_offset_min, dst_fold
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          p.slot,
          p.role,
          p.profileId,
          p.name,
          p.dateOfBirth,
          p.timeOfBirth,
          p.birthplaceName,
          p.region,
          p.countryCode,
          p.latitude,
          p.longitude,
          p.timezoneIana,
          p.confidence,
          p.uncertaintyMin,
          p.manualOffset,
          p.dstFold,
        ],
      );
    }

    // FIFO cap at 50 comparisons (cascades partner rows via ON DELETE CASCADE)
    await tx.exec(
      `DELETE FROM milan_comparisons
       WHERE id NOT IN (
         SELECT id FROM milan_comparisons ORDER BY updated_at DESC, created_at DESC LIMIT 50
       )`,
    );

    const created = await getComparisonByIdWithTx(tx, id);
    if (!created) throw new Error('Failed reading saved Milan comparison.');
    return created;
  });
}

export async function listRecentComparisons(
  limit = 50,
): Promise<PersistedMilanComparison[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const compRows = await dbQuery<RawComparisonRow>(
    `SELECT * FROM milan_comparisons ORDER BY updated_at DESC, created_at DESC LIMIT ?`,
    [safeLimit],
  );
  if (compRows.length === 0) return [];

  const partnerRows = await dbQuery<RawPartnerJoinRow>(
    `SELECT p.*,
            kp.name AS live_name, kp.date_of_birth AS live_dob, kp.time_of_birth AS live_tob,
            kp.birthplace_name AS live_birthplace, kp.latitude AS live_lat, kp.longitude AS live_lon,
            kp.timezone_iana AS live_tz, kp.birth_time_confidence AS live_conf,
            kp.manual_utc_offset_min AS live_offset, kp.dst_fold AS live_fold
     FROM milan_comparison_partners p
     LEFT JOIN kundli_profiles kp ON kp.id = p.profile_id
     WHERE p.comparison_id IN (
       SELECT id FROM milan_comparisons ORDER BY updated_at DESC, created_at DESC LIMIT ?
     )
     ORDER BY p.comparison_id ASC, p.slot ASC`,
    [safeLimit],
  );

  return hydrateComparisons(compRows, partnerRows);
}

export async function getComparisonById(
  id: string,
): Promise<PersistedMilanComparison | null> {
  return runInTransaction(tx => getComparisonByIdWithTx(tx, id));
}

export async function recalculateAndUpdateComparison(
  id: string,
  input: UpsertMilanComparisonInput,
): Promise<PersistedMilanComparison | null> {
  const now = Date.now();
  const p1 = normalizePartner(input.partners[0]);
  const p2 = normalizePartner(input.partners[1]);

  return runInTransaction(async tx => {
    const existing = await tx.queryFirst<{ id: string }>(
      `SELECT id FROM milan_comparisons WHERE id = ?`,
      [id],
    );
    if (!existing) return null;

    await tx.exec(
      `UPDATE milan_comparisons SET
        cache_key = ?, ayanamsa = ?, node_mode = ?, house_system = ?,
        symmetric_mode = ?, vashya_variant = ?, bhakoot_strict_d9 = ?,
        nadi_lenient_pada = ?, include_house2_in_kuja = ?,
        raw_total_score = ?, adjusted_total_score = ?,
        verdict_label = ?, verdict_tone = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.cacheKey,
        input.ayanamsa,
        input.nodeMode,
        input.houseSystem,
        input.symmetricMode ? 1 : 0,
        input.vashyaVariant,
        input.bhakootStrictD9 ? 1 : 0,
        input.nadiLenientPada ? 1 : 0,
        input.includeHouse2InKuja ? 1 : 0,
        input.rawTotalScore,
        input.adjustedTotalScore,
        input.verdictLabel.trim() || 'Match',
        input.verdictTone,
        now,
        id,
      ],
    );

    for (const p of [p1, p2]) {
      await tx.exec(
        `UPDATE milan_comparison_partners SET
          role = ?, profile_id = ?, name = ?,
          date_of_birth = ?, time_of_birth = ?, birthplace_name = ?,
          region = ?, country_code = ?, latitude = ?, longitude = ?,
          timezone_iana = ?, birth_time_confidence = ?,
          birth_time_uncertainty_min = ?, manual_utc_offset_min = ?, dst_fold = ?
         WHERE comparison_id = ? AND slot = ?`,
        [
          p.role,
          p.profileId,
          p.name,
          p.dateOfBirth,
          p.timeOfBirth,
          p.birthplaceName,
          p.region,
          p.countryCode,
          p.latitude,
          p.longitude,
          p.timezoneIana,
          p.confidence,
          p.uncertaintyMin,
          p.manualOffset,
          p.dstFold,
          id,
          p.slot,
        ],
      );
    }

    return getComparisonByIdWithTx(tx, id);
  });
}

export async function deleteComparisonById(id: string): Promise<void> {
  await dbExec(`DELETE FROM milan_comparisons WHERE id = ?`, [id]);
}
