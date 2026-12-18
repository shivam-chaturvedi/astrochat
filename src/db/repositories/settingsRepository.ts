import { SqlPrimitive, runInTransaction } from '../client';
import { AppSettings } from '../../types/persistence';

interface RawAppSettingsRow {
  id: number;
  ayanamsa: AppSettings['ayanamsa'];
  node_mode: AppSettings['nodeMode'];
  week_mode: AppSettings['weekMode'];
  use_astronomical_sunrise: number;
  min_panchanga_overlap_min: number;
  theme_preference: AppSettings['themePreference'];
  daily_horoscope: number;
  dasha_transitions: number;
  planetary_transits: number;
  significant_periods: number;
  other_chart_events: number;
  quiet_hours_start_min: number;
  quiet_hours_end_min: number;
  updated_at: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  ayanamsa: 'lahiri',
  nodeMode: 'mean',
  weekMode: 'iso_mon',
  useAstronomicalSunrise: true,
  minPanchangaOverlapMin: 60,
  themePreference: 'dark',
  dailyHoroscope: true,
  dashaTransitions: true,
  planetaryTransits: false,
  significantPeriods: true,
  otherChartEvents: false,
  quietHoursStartMin: 1320,
  quietHoursEndMin: 420,
  updatedAt: 0,
};

function rowToSettings(row: RawAppSettingsRow): AppSettings {
  return {
    ayanamsa: row.ayanamsa,
    nodeMode: row.node_mode,
    weekMode: row.week_mode,
    useAstronomicalSunrise: Number(row.use_astronomical_sunrise) === 1,
    minPanchangaOverlapMin: Number(row.min_panchanga_overlap_min) === 0 ? 0 : 60,
    themePreference: row.theme_preference,
    dailyHoroscope: Number(row.daily_horoscope) === 1,
    dashaTransitions: Number(row.dasha_transitions) === 1,
    planetaryTransits: Number(row.planetary_transits) === 1,
    significantPeriods: Number(row.significant_periods) === 1,
    otherChartEvents: Number(row.other_chart_events) === 1,
    quietHoursStartMin: Number(row.quiet_hours_start_min),
    quietHoursEndMin: Number(row.quiet_hours_end_min),
    updatedAt: Number(row.updated_at),
  };
}

function validatePatch(patch: Partial<Omit<AppSettings, 'updatedAt'>>): void {
  if (
    patch.ayanamsa !== undefined &&
    patch.ayanamsa !== 'lahiri' &&
    patch.ayanamsa !== 'raman' &&
    patch.ayanamsa !== 'kp'
  ) {
    throw new Error(`Invalid ayanamsa: ${String(patch.ayanamsa)}`);
  }
  if (
    patch.nodeMode !== undefined &&
    patch.nodeMode !== 'mean' &&
    patch.nodeMode !== 'true'
  ) {
    throw new Error(`Invalid nodeMode: ${String(patch.nodeMode)}`);
  }
  if (
    patch.weekMode !== undefined &&
    patch.weekMode !== 'iso_mon' &&
    patch.weekMode !== 'rolling_7d'
  ) {
    throw new Error(`Invalid weekMode: ${String(patch.weekMode)}`);
  }
  if (
    patch.minPanchangaOverlapMin !== undefined &&
    patch.minPanchangaOverlapMin !== 0 &&
    patch.minPanchangaOverlapMin !== 60
  ) {
    throw new Error(
      `Invalid minPanchangaOverlapMin: ${String(patch.minPanchangaOverlapMin)}`,
    );
  }
  if (
    patch.themePreference !== undefined &&
    patch.themePreference !== 'dark' &&
    patch.themePreference !== 'light' &&
    patch.themePreference !== 'system'
  ) {
    throw new Error(`Invalid themePreference: ${String(patch.themePreference)}`);
  }
  if (
    patch.quietHoursStartMin !== undefined &&
    (!Number.isInteger(patch.quietHoursStartMin) ||
      patch.quietHoursStartMin < 0 ||
      patch.quietHoursStartMin > 1439)
  ) {
    throw new Error(`Invalid quietHoursStartMin: ${String(patch.quietHoursStartMin)}`);
  }
  if (
    patch.quietHoursEndMin !== undefined &&
    (!Number.isInteger(patch.quietHoursEndMin) ||
      patch.quietHoursEndMin < 0 ||
      patch.quietHoursEndMin > 1439)
  ) {
    throw new Error(`Invalid quietHoursEndMin: ${String(patch.quietHoursEndMin)}`);
  }
}

export async function loadSettings(): Promise<AppSettings> {
  return runInTransaction(async tx => {
    await tx.exec(
      `INSERT OR IGNORE INTO app_settings (id, updated_at) VALUES (1, 0)`,
    );
    const row = await tx.queryFirst<RawAppSettingsRow>(
      `SELECT * FROM app_settings WHERE id = 1`,
    );
    if (!row) return { ...DEFAULT_APP_SETTINGS };
    return rowToSettings(row);
  });
}

export async function updateSettings(
  patch: Partial<Omit<AppSettings, 'updatedAt'>>,
): Promise<AppSettings> {
  validatePatch(patch);
  const now = Date.now();

  return runInTransaction(async tx => {
    await tx.exec(
      `INSERT OR IGNORE INTO app_settings (id, updated_at) VALUES (1, 0)`,
    );

    const assignments: string[] = [];
    const params: SqlPrimitive[] = [];

    if (patch.ayanamsa !== undefined) {
      assignments.push('ayanamsa = ?');
      params.push(patch.ayanamsa);
    }
    if (patch.nodeMode !== undefined) {
      assignments.push('node_mode = ?');
      params.push(patch.nodeMode);
    }
    if (patch.weekMode !== undefined) {
      assignments.push('week_mode = ?');
      params.push(patch.weekMode);
    }
    if (patch.useAstronomicalSunrise !== undefined) {
      assignments.push('use_astronomical_sunrise = ?');
      params.push(patch.useAstronomicalSunrise ? 1 : 0);
    }
    if (patch.minPanchangaOverlapMin !== undefined) {
      assignments.push('min_panchanga_overlap_min = ?');
      params.push(patch.minPanchangaOverlapMin);
    }
    if (patch.themePreference !== undefined) {
      assignments.push('theme_preference = ?');
      params.push(patch.themePreference);
    }
    if (patch.dailyHoroscope !== undefined) {
      assignments.push('daily_horoscope = ?');
      params.push(patch.dailyHoroscope ? 1 : 0);
    }
    if (patch.dashaTransitions !== undefined) {
      assignments.push('dasha_transitions = ?');
      params.push(patch.dashaTransitions ? 1 : 0);
    }
    if (patch.planetaryTransits !== undefined) {
      assignments.push('planetary_transits = ?');
      params.push(patch.planetaryTransits ? 1 : 0);
    }
    if (patch.significantPeriods !== undefined) {
      assignments.push('significant_periods = ?');
      params.push(patch.significantPeriods ? 1 : 0);
    }
    if (patch.otherChartEvents !== undefined) {
      assignments.push('other_chart_events = ?');
      params.push(patch.otherChartEvents ? 1 : 0);
    }
    if (patch.quietHoursStartMin !== undefined) {
      assignments.push('quiet_hours_start_min = ?');
      params.push(patch.quietHoursStartMin);
    }
    if (patch.quietHoursEndMin !== undefined) {
      assignments.push('quiet_hours_end_min = ?');
      params.push(patch.quietHoursEndMin);
    }

    if (assignments.length > 0) {
      assignments.push('updated_at = ?');
      params.push(now);
      await tx.exec(
        `UPDATE app_settings SET ${assignments.join(', ')} WHERE id = 1`,
        params,
      );
    }

    const row = await tx.queryFirst<RawAppSettingsRow>(
      `SELECT * FROM app_settings WHERE id = 1`,
    );
    return row ? rowToSettings(row) : { ...DEFAULT_APP_SETTINGS };
  });
}

export function hasCalculationSettingsChange(
  patch: Partial<Omit<AppSettings, 'updatedAt'>>,
): boolean {
  return (
    patch.ayanamsa !== undefined ||
    patch.nodeMode !== undefined ||
    patch.weekMode !== undefined ||
    patch.useAstronomicalSunrise !== undefined ||
    patch.minPanchangaOverlapMin !== undefined
  );
}
