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
    return 'Pending';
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

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function parseStrictBirthDate(
  str: string,
): ParseResult<{ year: number; month: number; day: number }> {
  const trimmed = (str || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Date of birth is required.' };
  }
  let year = NaN;
  let month = NaN;
  let day = NaN;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const parts = trimmed.split(/\s+/);
    if (parts.length === 3) {
      day = Number(parts[0]);
      month = MONTHS_INDEX[parts[1].slice(0, 3).toLowerCase()] ?? NaN;
      year = Number(parts[2]);
    }
  }

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return {
      ok: false,
      error: 'Enter a valid date (DD Mon YYYY or YYYY-MM-DD).',
    };
  }

  // Validate calendar day count (leap years, 30-day months) via UTC
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return { ok: false, error: 'Calendar date does not exist.' };
  }

  return { ok: true, value: { year, month, day } };
}

export function parseStrictBirthTime(
  str: string,
): ParseResult<{ hour: number; minute: number; second: number }> {
  const trimmed = (str || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Time of birth is required.' };
  }
  const match = /^(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'Enter a valid 24-hour time (HH:MM or HH:MM:SS).' };
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] !== undefined ? Number(match[3]) : 0;
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return { ok: false, error: 'Birth time out of 00:00 to 23:59 range.' };
  }
  return { ok: true, value: { hour, minute, second } };
}

export function parseStrictCoords(
  coords: string,
  explicitLat?: number,
  explicitLon?: number,
): ParseResult<{ latitude: number; longitude: number }> {
  if (
    typeof explicitLat === 'number' &&
    typeof explicitLon === 'number' &&
    Number.isFinite(explicitLat) &&
    Number.isFinite(explicitLon)
  ) {
    if (explicitLat < -90 || explicitLat > 90 || explicitLon < -180 || explicitLon > 180) {
      return { ok: false, error: 'Coordinates are out of range.' };
    }
    return { ok: true, value: { latitude: explicitLat, longitude: explicitLon } };
  }
  const matches = (coords || '').match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length < 2) {
    return { ok: false, error: 'Birthplace coordinates are required.' };
  }
  let latitude = parseFloat(matches[0]);
  let longitude = parseFloat(matches[1]);
  if (/°\s*S/i.test(coords) && latitude > 0) latitude = -latitude;
  if (/°\s*W/i.test(coords) && longitude > 0) longitude = -longitude;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { ok: false, error: 'Invalid birthplace coordinates.' };
  }
  return { ok: true, value: { latitude, longitude } };
}

export function formatChatTimestamp(isoOrLabel: string): string {
  if (!isoOrLabel) return '';
  const dt = new Date(isoOrLabel);
  if (Number.isNaN(dt.getTime())) {
    return isoOrLabel;
  }
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function toCanonicalDateYmd(dateStr: string): string {
  const parsed = parseStrictBirthDate(dateStr);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const { year, month, day } = parsed.value;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatYmdToDisplay(ymd: string): string {
  const parsed = parseStrictBirthDate(ymd);
  if (!parsed.ok) return ymd;
  const { year, month, day } = parsed.value;
  return `${String(day).padStart(2, '0')} ${MONTHS_SHORT[month - 1]} ${year}`;
}

export function toCanonicalTimeHms(timeStr: string): string {
  const parsed = parseStrictBirthTime(timeStr);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const { hour, minute, second } = parsed.value;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
}

export function formatMinutesToHm(minutes: number): string {
  const clamped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatQuietHoursWindow(startMin: number, endMin: number): string {
  return `${formatMinutesToHm(startMin)} to ${formatMinutesToHm(endMin)}`;
}

export function formatHmOffset(mins: number): string {
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(mins));
  const h = String(Math.floor(abs / 60)).padStart(2, '0');
  const m = String(abs % 60).padStart(2, '0');
  return `${sign}${h}:${m}`;
}

export function parseHmOrMinutes(input: string): number | null {
  const t = input.trim();
  if (!t) return null;
  const hm = /^([+-]?)(\d{1,2}):(\d{2})$/.exec(t);
  if (hm) {
    const sign = hm[1] === '-' ? -1 : 1;
    const h = Number(hm[2]);
    const m = Number(hm[3]);
    if (h <= 14 && m < 60) {
      return sign * (h * 60 + m);
    }
    return null;
  }
  const num = Number(t);
  return Number.isInteger(num) ? num : null;
}
