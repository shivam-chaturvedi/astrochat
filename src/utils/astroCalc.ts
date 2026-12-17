import {
  computeInitials,
  formatDateDisplay,
  parseBirthDateString,
  parseBirthTimeString,
} from './timeNormalization';

export { computeInitials };

export function parseDisplayDate(str: string): Date {
  const parsed = parseBirthDateString(str);
  return new Date(parsed.year, parsed.month - 1, parsed.day);
}

export function formatDateToDisplay(d: Date): string {
  return formatDateDisplay(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function parseDisplayTime(str: string): Date {
  const parsed = parseBirthTimeString(str);
  const d = new Date();
  d.setHours(parsed.hour, parsed.minute, parsed.second, 0);
  return d;
}

export function formatTimeToDisplay(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
