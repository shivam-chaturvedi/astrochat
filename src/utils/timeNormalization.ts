import { BirthTimeConfidence, KundliProfile } from '../types/astro';
import { CONFIDENCE_TO_MINUTES } from '../data/astroConstants';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTHS_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function parseBirthDateString(str: string): {
  year: number;
  month: number;
  day: number;
} {
  const trimmed = (str || '').trim();
  // Format 1: "YYYY-MM-DD"
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return {
      year: Number(isoMatch[1]),
      month: Number(isoMatch[2]),
      day: Number(isoMatch[3]),
    };
  }
  // Format 2: "DD Mon YYYY" e.g. "08 Mar 1967"
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 3) {
    const day = parseInt(parts[0], 10);
    const mon = MONTHS_INDEX[parts[1].slice(0, 3).toLowerCase()];
    const year = parseInt(parts[2], 10);
    if (Number.isFinite(day) && Number.isFinite(mon) && Number.isFinite(year)) {
      return { year, month: mon, day };
    }
  }
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}

export function parseBirthTimeString(str: string): {
  hour: number;
  minute: number;
  second: number;
} {
  const trimmed = (str || '').trim();
  const match = /^(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*(\d{1,2}))?/.exec(trimmed);
  if (match) {
    const hour = Math.max(0, Math.min(23, parseInt(match[1], 10)));
    const minute = Math.max(0, Math.min(59, parseInt(match[2], 10)));
    const second = match[3] ? Math.max(0, Math.min(59, parseInt(match[3], 10))) : 0;
    return { hour, minute, second };
  }
  return { hour: 12, minute: 0, second: 0 };
}

export function parseCoordsString(coords: string): {
  latitude: number;
  longitude: number;
} {
  // Supports "26.91° N, 75.79° E" or "26.91, 75.79"
  const matches = coords.match(/-?\d+(?:\.\d+)?/g);
  if (matches && matches.length >= 2) {
    let lat = parseFloat(matches[0]);
    let lon = parseFloat(matches[1]);
    if (/°\s*S/i.test(coords) && lat > 0) lat = -lat;
    if (/°\s*W/i.test(coords) && lon > 0) lon = -lon;
    return { latitude: lat, longitude: lon };
  }
  return { latitude: 28.6139, longitude: 77.209 };
}

export function formatCoordsDisplay(latitude: number, longitude: number): string {
  const latStr = `${Math.abs(latitude).toFixed(4)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(longitude).toFixed(4)}° ${longitude >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}

export function formatOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(offsetMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
}

export function formatDateDisplay(year: number, month: number, day: number): string {
  const monName = MONTHS_SHORT[Math.max(0, Math.min(11, month - 1))];
  return `${String(day).padStart(2, '0')} ${monName} ${year}`;
}

export function jdToDate(jdUt: number): Date {
  // Unix epoch JD = 2440587.5
  const ms = (jdUt - 2440587.5) * 86400000;
  return new Date(ms);
}

export function dateToJd(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

export function formatJdInOffset(
  jdUt: number,
  offsetMinutes: number,
  mode: 'time' | 'date' | 'datetime' = 'time',
): string {
  if (!Number.isFinite(jdUt) || Number.isNaN(jdUt) || jdUt <= 0) {
    return '—';
  }
  const utcMs = (jdUt - 2440587.5) * 86400000;
  const local = new Date(utcMs + offsetMinutes * 60000);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth() + 1;
  const d = local.getUTCDate();
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  if (mode === 'time') return `${hh}:${mm}`;
  if (mode === 'date') return formatDateDisplay(y, m, d);
  return `${formatDateDisplay(y, m, d)} · ${hh}:${mm}`;
}

export function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function resolveUncertaintyMinutes(
  confidence?: BirthTimeConfidence,
  explicitMinutes?: number,
): number {
  if (typeof explicitMinutes === 'number' && Number.isFinite(explicitMinutes)) {
    return Math.max(0, explicitMinutes);
  }
  return CONFIDENCE_TO_MINUTES[confidence ?? 'exact'];
}

export function buildProfileInputHash(
  profile: Pick<
    KundliProfile,
    | 'dateOfBirth'
    | 'timeOfBirth'
    | 'latitude'
    | 'longitude'
    | 'timezone'
    | 'manualUtcOffsetMinutes'
    | 'dstFold'
    | 'settings'
  >,
  engineVersion: string,
  tzdataVersion: string,
): string {
  const ay = profile.settings?.ayanamsa ?? 'lahiri';
  const node = profile.settings?.nodeMode ?? 'mean';
  const off =
    typeof profile.manualUtcOffsetMinutes === 'number'
      ? String(profile.manualUtcOffsetMinutes)
      : 'auto';
  return [
    engineVersion,
    tzdataVersion,
    profile.dateOfBirth,
    profile.timeOfBirth,
    profile.latitude.toFixed(5),
    profile.longitude.toFixed(5),
    profile.timezone,
    off,
    String(profile.dstFold ?? 0),
    ay,
    node,
  ].join('|');
}
