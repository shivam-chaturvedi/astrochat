-- AstroChat 10-table clean-slate baseline schema (v1)
-- Zero key-value tables, zero *_json columns, zero derived/calculated caches.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL CHECK(version >= 1),
  name TEXT NOT NULL UNIQUE,
  checksum_sha256 TEXT NOT NULL,
  app_version TEXT NOT NULL,
  execution_ms INTEGER NOT NULL CHECK(execution_ms >= 0) DEFAULT 0,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kundli_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(LENGTH(TRIM(name)) > 0),
  date_of_birth TEXT NOT NULL CHECK(date_of_birth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  time_of_birth TEXT NOT NULL CHECK(time_of_birth GLOB '[0-9][0-9]:[0-9][0-9]:[0-9][0-9]'),
  birthplace_name TEXT NOT NULL CHECK(LENGTH(TRIM(birthplace_name)) > 0),
  region TEXT NOT NULL DEFAULT '',
  country_code TEXT,
  latitude REAL NOT NULL CHECK(latitude BETWEEN -90.0 AND 90.0),
  longitude REAL NOT NULL CHECK(longitude BETWEEN -180.0 AND 180.0),
  timezone_iana TEXT NOT NULL CHECK(LENGTH(TRIM(timezone_iana)) > 0),
  birth_time_confidence TEXT NOT NULL CHECK(birth_time_confidence IN ('exact', '5m', '15m', 'unknown')),
  birth_time_uncertainty_min INTEGER NOT NULL CHECK(birth_time_uncertainty_min >= 0 AND birth_time_uncertainty_min <= 720),
  manual_utc_offset_min INTEGER CHECK(manual_utc_offset_min IS NULL OR (manual_utc_offset_min BETWEEN -840 AND 840)),
  dst_fold INTEGER NOT NULL CHECK(dst_fold IN (0, 1)) DEFAULT 0,
  is_active INTEGER NOT NULL CHECK(is_active IN (0, 1)) DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_kundli_profiles_single_active
  ON kundli_profiles(is_active) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_kundli_profiles_updated
  ON kundli_profiles(updated_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1) DEFAULT 1,
  ayanamsa TEXT NOT NULL CHECK(ayanamsa IN ('lahiri', 'raman', 'kp')) DEFAULT 'lahiri',
  node_mode TEXT NOT NULL CHECK(node_mode IN ('mean', 'true')) DEFAULT 'mean',
  house_system TEXT NOT NULL CHECK(house_system IN ('whole_sign', 'bhava_chalit')) DEFAULT 'whole_sign',
  week_mode TEXT NOT NULL CHECK(week_mode IN ('iso_mon', 'rolling_7d')) DEFAULT 'iso_mon',
  use_astronomical_sunrise INTEGER NOT NULL CHECK(use_astronomical_sunrise IN (0, 1)) DEFAULT 1,
  min_panchanga_overlap_min INTEGER NOT NULL CHECK(min_panchanga_overlap_min IN (0, 60)) DEFAULT 60,
  theme_preference TEXT NOT NULL CHECK(theme_preference IN ('dark', 'light', 'system')) DEFAULT 'dark',
  daily_horoscope INTEGER NOT NULL CHECK(daily_horoscope IN (0, 1)) DEFAULT 1,
  dasha_transitions INTEGER NOT NULL CHECK(dasha_transitions IN (0, 1)) DEFAULT 1,
  planetary_transits INTEGER NOT NULL CHECK(planetary_transits IN (0, 1)) DEFAULT 0,
  significant_periods INTEGER NOT NULL CHECK(significant_periods IN (0, 1)) DEFAULT 1,
  other_chart_events INTEGER NOT NULL CHECK(other_chart_events IN (0, 1)) DEFAULT 0,
  quiet_hours_start_min INTEGER NOT NULL CHECK(quiet_hours_start_min >= 0 AND quiet_hours_start_min <= 1439) DEFAULT 1320,
  quiet_hours_end_min INTEGER NOT NULL CHECK(quiet_hours_end_min >= 0 AND quiet_hours_end_min <= 1439) DEFAULT 420,
  updated_at INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO app_settings (id, updated_at) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  profile_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK(LENGTH(TRIM(title)) > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES kundli_profiles(id) ON DELETE CASCADE,
  UNIQUE(id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_profile_updated
  ON ai_conversations(profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_conversation_categories (
  conversation_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  category_id TEXT NOT NULL CHECK(category_id IN (
    'personality', 'career', 'finance', 'relationships', 'education',
    'health', 'family_property', 'current_period', 'upcoming_periods'
  )),
  PRIMARY KEY (conversation_id, category_id),
  FOREIGN KEY (conversation_id, profile_id)
    REFERENCES ai_conversations(id, profile_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  message_type TEXT NOT NULL CHECK(message_type IN ('text', 'prediction_report', 'insufficient_data', 'error')),
  target_date_iso TEXT CHECK(target_date_iso IS NULL OR target_date_iso GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  seq INTEGER NOT NULL CHECK(seq >= 1),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (conversation_id, profile_id)
    REFERENCES ai_conversations(id, profile_id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id)
    REFERENCES kundli_profiles(id) ON DELETE CASCADE,
  UNIQUE(conversation_id, seq),
  UNIQUE(id, conversation_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_seq
  ON ai_messages(conversation_id, seq ASC);

CREATE TABLE IF NOT EXISTS ai_message_categories (
  message_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  category_id TEXT NOT NULL CHECK(category_id IN (
    'personality', 'career', 'finance', 'relationships', 'education',
    'health', 'family_property', 'current_period', 'upcoming_periods'
  )),
  PRIMARY KEY (message_id, category_id),
  FOREIGN KEY (message_id, conversation_id, profile_id)
    REFERENCES ai_messages(id, conversation_id, profile_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY NOT NULL,
  profile_id TEXT,
  notification_type TEXT NOT NULL CHECK(notification_type IN (
    'daily_horoscope', 'dasha_transition', 'planetary_transit',
    'significant_period', 'other_chart_event', 'system'
  )),
  title TEXT NOT NULL CHECK(LENGTH(TRIM(title)) > 0),
  body TEXT NOT NULL,
  target_tab TEXT CHECK(target_tab IS NULL OR target_tab IN (
    'KundliTab', 'AiTab', 'MilanTab', 'HoroscopeTab'
  )),
  target_profile_id TEXT,
  target_date_iso TEXT CHECK(target_date_iso IS NULL OR target_date_iso GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  target_event_jd REAL,
  dedupe_key TEXT NOT NULL UNIQUE,
  scheduled_at INTEGER,
  delivered_at INTEGER,
  delivery_status TEXT NOT NULL CHECK(delivery_status IN (
    'pending', 'scheduled', 'delivered', 'cancelled', 'failed'
  )),
  is_read INTEGER NOT NULL CHECK(is_read IN (0, 1)) DEFAULT 0,
  read_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES kundli_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (target_profile_id) REFERENCES kundli_profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_feed
  ON notifications(is_read ASC, COALESCE(delivered_at, scheduled_at, created_at) DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON notifications(is_read, delivery_status) WHERE is_read = 0 AND delivery_status = 'delivered';

CREATE INDEX IF NOT EXISTS idx_notifications_pending_profile
  ON notifications(profile_id, delivery_status) WHERE delivery_status IN ('pending', 'scheduled');

CREATE INDEX IF NOT EXISTS idx_notifications_type_delivered
  ON notifications(notification_type, delivered_at DESC);

CREATE TABLE IF NOT EXISTS milan_comparisons (
  id TEXT PRIMARY KEY NOT NULL,
  cache_key TEXT NOT NULL UNIQUE,
  ayanamsa TEXT NOT NULL CHECK(ayanamsa IN ('lahiri', 'raman', 'kp')),
  node_mode TEXT NOT NULL CHECK(node_mode IN ('mean', 'true')),
  house_system TEXT NOT NULL CHECK(house_system IN ('whole_sign', 'bhava_chalit')),
  symmetric_mode INTEGER NOT NULL CHECK(symmetric_mode IN (0, 1)) DEFAULT 0,
  vashya_variant TEXT NOT NULL CHECK(vashya_variant IN ('astroyogi', 'saravali')) DEFAULT 'astroyogi',
  bhakoot_strict_d9 INTEGER NOT NULL CHECK(bhakoot_strict_d9 IN (0, 1)) DEFAULT 1,
  nadi_lenient_pada INTEGER NOT NULL CHECK(nadi_lenient_pada IN (0, 1)) DEFAULT 0,
  include_house2_in_kuja INTEGER NOT NULL CHECK(include_house2_in_kuja IN (0, 1)) DEFAULT 1,
  raw_total_score REAL NOT NULL CHECK(raw_total_score >= 0 AND raw_total_score <= 36),
  adjusted_total_score REAL NOT NULL CHECK(adjusted_total_score >= 0 AND adjusted_total_score <= 36),
  max_score INTEGER NOT NULL CHECK(max_score = 36) DEFAULT 36,
  verdict_label TEXT NOT NULL CHECK(LENGTH(TRIM(verdict_label)) > 0),
  verdict_tone TEXT NOT NULL CHECK(verdict_tone IN ('good', 'warn', 'bad', 'default')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_milan_comparisons_updated
  ON milan_comparisons(updated_at DESC);

CREATE TABLE IF NOT EXISTS milan_comparison_partners (
  comparison_id TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot IN (1, 2)),
  role TEXT NOT NULL CHECK(role IN ('groom', 'bride')),
  profile_id TEXT,
  name TEXT NOT NULL CHECK(LENGTH(TRIM(name)) > 0),
  date_of_birth TEXT NOT NULL CHECK(date_of_birth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  time_of_birth TEXT NOT NULL CHECK(time_of_birth GLOB '[0-9][0-9]:[0-9][0-9]:[0-9][0-9]'),
  birthplace_name TEXT NOT NULL CHECK(LENGTH(TRIM(birthplace_name)) > 0),
  region TEXT NOT NULL DEFAULT '',
  country_code TEXT,
  latitude REAL NOT NULL CHECK(latitude BETWEEN -90.0 AND 90.0),
  longitude REAL NOT NULL CHECK(longitude BETWEEN -180.0 AND 180.0),
  timezone_iana TEXT NOT NULL CHECK(LENGTH(TRIM(timezone_iana)) > 0),
  birth_time_confidence TEXT NOT NULL CHECK(birth_time_confidence IN ('exact', '5m', '15m', 'unknown')),
  birth_time_uncertainty_min INTEGER NOT NULL CHECK(birth_time_uncertainty_min >= 0 AND birth_time_uncertainty_min <= 720),
  manual_utc_offset_min INTEGER CHECK(manual_utc_offset_min IS NULL OR (manual_utc_offset_min BETWEEN -840 AND 840)),
  dst_fold INTEGER NOT NULL CHECK(dst_fold IN (0, 1)) DEFAULT 0,
  PRIMARY KEY (comparison_id, slot),
  FOREIGN KEY (comparison_id) REFERENCES milan_comparisons(id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id) REFERENCES kundli_profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_milan_partners_profile
  ON milan_comparison_partners(profile_id);
