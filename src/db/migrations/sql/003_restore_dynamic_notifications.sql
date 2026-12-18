-- AstroChat v3 dynamic period-based notifications restoration
-- Restores the typed notifications table and notification preference columns on app_settings
-- so dynamic, period-aware alerts stay capped and persisted cleanly across upgrades.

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

CREATE TABLE IF NOT EXISTS app_settings_v3 (
  id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1) DEFAULT 1,
  ayanamsa TEXT NOT NULL CHECK(ayanamsa IN ('lahiri', 'raman', 'kp')) DEFAULT 'lahiri',
  node_mode TEXT NOT NULL CHECK(node_mode IN ('mean', 'true')) DEFAULT 'mean',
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

INSERT INTO app_settings_v3 (
  id,
  ayanamsa,
  node_mode,
  week_mode,
  use_astronomical_sunrise,
  min_panchanga_overlap_min,
  theme_preference,
  updated_at
)
SELECT
  id,
  ayanamsa,
  node_mode,
  week_mode,
  use_astronomical_sunrise,
  min_panchanga_overlap_min,
  theme_preference,
  updated_at
FROM app_settings
WHERE id = 1;

INSERT OR IGNORE INTO app_settings_v3 (id, updated_at) VALUES (1, 0);

DROP TABLE app_settings;
ALTER TABLE app_settings_v3 RENAME TO app_settings;
