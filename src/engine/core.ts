import {
  NAKSHATRAS,
  NAKSHATRA_LORDS,
  SIGN_LORDS,
  SIGNS,
} from '../data/astroConstants';

export function norm360(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function shortestArc(aDeg: number, bDeg: number): number {
  const d = Math.abs(norm360(aDeg) - norm360(bDeg));
  return d > 180 ? 360 - d : d;
}

export function signOf(lonDeg: number): number {
  return Math.floor(norm360(lonDeg) / 30) % 12;
}

export function degInSign(lonDeg: number): number {
  return norm360(lonDeg) % 30;
}

export function dmsParts(degVal: number): {
  degree: number;
  minute: number;
  second: number;
  dms: string;
} {
  const clamped = ((degVal % 30) + 30) % 30;
  const totalSec = Math.round(clamped * 3600);
  const degree = Math.floor(totalSec / 3600) % 30;
  const rem = totalSec % 3600;
  const minute = Math.floor(rem / 60);
  const second = rem % 60;
  const dms = `${String(degree).padStart(2, '0')}°${String(minute).padStart(2, '0')}'${String(second).padStart(2, '0')}"`;
  return { degree, minute, second, dms };
}

export function nakshatraOf(lonDeg: number): {
  index: number;
  name: string;
  lord: string;
  pada: number;
  fractionElapsed: number;
  degInNakshatra: number;
} {
  const nLon = norm360(lonDeg);
  const span = 360 / 27; // 13°20'
  const idx = Math.floor(nLon / span) % 27;
  const within = nLon - idx * span;
  const fractionElapsed = within / span;
  const pada = Math.min(4, Math.floor(fractionElapsed * 4) + 1);
  return {
    index: idx,
    name: NAKSHATRAS[idx],
    lord: NAKSHATRA_LORDS[idx],
    pada,
    fractionElapsed,
    degInNakshatra: within,
  };
}

export function wholeSignHouse(planetSignIdx: number, lagnaSignIdx: number): number {
  return ((planetSignIdx - lagnaSignIdx + 12) % 12) + 1;
}

export function lordOfHouse(houseNum: number, lagnaSignIdx: number): string {
  const signIdx = (lagnaSignIdx + houseNum - 1) % 12;
  return SIGN_LORDS[signIdx];
}

export function planetOwnedHouses(planetName: string, lagnaSignIdx: number): number[] {
  const owned: number[] = [];
  for (let h = 1; h <= 12; h++) {
    if (lordOfHouse(h, lagnaSignIdx) === planetName) {
      owned.push(h);
    }
  }
  return owned;
}

export function isDusthana(houseNum: number): boolean {
  return houseNum === 6 || houseNum === 8 || houseNum === 12;
}

export function isKendra(houseNum: number): boolean {
  return houseNum === 1 || houseNum === 4 || houseNum === 7 || houseNum === 10;
}

export function isTrikona(houseNum: number): boolean {
  return houseNum === 1 || houseNum === 5 || houseNum === 9;
}

export function isUpachaya(houseNum: number): boolean {
  return houseNum === 3 || houseNum === 6 || houseNum === 10 || houseNum === 11;
}

export function signName(signIdx: number): string {
  return SIGNS[((signIdx % 12) + 12) % 12];
}
