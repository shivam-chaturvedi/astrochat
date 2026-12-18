-- AstroChat v2 stabilization cleanup migration
-- Drops unused local notification inbox table and removes unscheduled notification columns
-- + unused house_system column from app_settings while preserving all user profiles,
-- AI consultations, Kundli Milan comparisons, and active astronomical/appearance settings.

DROP TABLE IF EXISTS notifications;

CREATE TABLE IF NOT EXISTS app_settings_v2 (
  id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1) DEFAULT 1,
  ayanamsa TEXT NOT NULL CHECK(ayanamsa IN ('lahiri', 'raman', 'kp')) DEFAULT 'lahiri',
  node_mode TEXT NOT NULL CHECK(node_mode IN ('mean', 'true')) DEFAULT 'mean',
  week_mode TEXT NOT NULL CHECK(week_mode IN ('iso_mon', 'rolling_7d')) DEFAULT 'iso_mon',
  use_astronomical_sunrise INTEGER NOT NULL CHECK(use_astronomical_sunrise IN (0, 1)) DEFAULT 1,
  min_panchanga_overlap_min INTEGER NOT NULL CHECK(min_panchanga_overlap_min IN (0, 60)) DEFAULT 60,
  theme_preference TEXT NOT NULL CHECK(theme_preference IN ('dark', 'light', 'system')) DEFAULT 'dark',
  updated_at INTEGER NOT NULL DEFAULT 0
);

INSERT INTO app_settings_v2 (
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

INSERT OR IGNORE INTO app_settings_v2 (id, updated_at) VALUES (1, 0);

DROP TABLE app_settings;
ALTER TABLE app_settings_v2 RENAME TO app_settings;
