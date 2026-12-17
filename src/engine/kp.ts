import {
  PLANET_ABBR,
  SIGN_LORDS,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
} from '../data/astroConstants';
import {
  KpCuspEntry,
  KpPlanetSignificator,
  PlanetPosition,
} from '../types/astro';
import { dmsParts, nakshatraOf, norm360, signName, signOf } from './core';

const NAK_SPAN = 360 / 27; // 13.3333333°

export function computeKpSubHierarchy(lonDeg: number): {
  signLord: string;
  starLord: string;
  subLord: string;
  subSubLord: string;
} {
  const nLon = norm360(lonDeg);
  const sIdx = signOf(nLon);
  const signLord = SIGN_LORDS[sIdx];
  const nak = nakshatraOf(nLon);
  const starLord = nak.lord;

  const startIdx = VIMSHOTTARI_ORDER.indexOf(
    starLord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  let cursor = 0;
  let subLord = starLord;
  let subStart = 0;
  let subSpan = NAK_SPAN;

  const posInNak = nak.degInNakshatra;
  for (let i = 0; i < 9; i++) {
    const candidate = VIMSHOTTARI_ORDER[(startIdx + i) % 9];
    const span = (NAK_SPAN * VIMSHOTTARI_YEARS[candidate]) / 120;
    if (posInNak <= cursor + span + 1e-11 || i === 8) {
      subLord = candidate;
      subStart = cursor;
      subSpan = span;
      break;
    }
    cursor += span;
  }

  // Sub-sub lord inside [subStart, subStart + subSpan]
  const subIdx = VIMSHOTTARI_ORDER.indexOf(
    subLord as (typeof VIMSHOTTARI_ORDER)[number],
  );
  const posInSub = Math.max(0, posInNak - subStart);
  let ssCursor = 0;
  let subSubLord = subLord;
  for (let i = 0; i < 9; i++) {
    const cand = VIMSHOTTARI_ORDER[(subIdx + i) % 9];
    const ssSpan = (subSpan * VIMSHOTTARI_YEARS[cand]) / 120;
    if (posInSub <= ssCursor + ssSpan + 1e-11 || i === 8) {
      subSubLord = cand;
      break;
    }
    ssCursor += ssSpan;
  }

  return { signLord, starLord, subLord, subSubLord };
}

export function houseOfLongitudeCusps(lonDeg: number, cusps: number[]): number {
  const target = norm360(lonDeg);
  for (let h = 0; h < 12; h++) {
    const c1 = norm360(cusps[h]);
    const c2 = norm360(cusps[(h + 1) % 12]);
    if (c1 < c2) {
      if (target >= c1 && target < c2) return h + 1;
    } else {
      if (target >= c1 || target < c2) return h + 1;
    }
  }
  return 1;
}

export function computeKpTable(
  bhavaCusps: number[],
  planets: PlanetPosition[],
): { cusps: KpCuspEntry[]; significators: KpPlanetSignificator[] } {
  const cusps: KpCuspEntry[] = bhavaCusps.slice(0, 12).map((cuspLon, idx) => {
    const nLon = norm360(cuspLon);
    const sIdx = signOf(nLon);
    const dmsObj = dmsParts(nLon % 30);
    const kp = computeKpSubHierarchy(nLon);
    return {
      house: idx + 1,
      cuspLon: nLon,
      sign: signName(sIdx),
      dms: dmsObj.dms,
      signLord: kp.signLord,
      starLord: kp.starLord,
      subLord: kp.subLord,
      subSubLord: kp.subSubLord,
    };
  });

  // Occupants & Cusp Owners for Placidus houses
  const occupantsByHouse: Record<number, string[]> = {};
  const ownedByPlanet: Record<string, number[]> = {};
  const cuspHouseOfPlanet: Record<string, number> = {};

  for (let h = 1; h <= 12; h++) {
    occupantsByHouse[h] = [];
  }
  for (const c of cusps) {
    if (!ownedByPlanet[c.signLord]) ownedByPlanet[c.signLord] = [];
    ownedByPlanet[c.signLord].push(c.house);
  }
  for (const p of planets) {
    const h = houseOfLongitudeCusps(p.lon, bhavaCusps);
    cuspHouseOfPlanet[p.name] = h;
    occupantsByHouse[h].push(p.name);
  }

  const significators: KpPlanetSignificator[] = planets.map(p => {
    const kp = computeKpSubHierarchy(p.lon);
    const starOcc = cuspHouseOfPlanet[kp.starLord];
    const pOcc = cuspHouseOfPlanet[p.name];

    // KP 4-Fold Significators (Strongest -> Mildest):
    // L1: Houses occupied by the planet's Nakshatra lord (Star Lord)
    // L2: Houses occupied by the planet itself
    // L3: Houses owned by the planet's Nakshatra lord
    // L4: Houses owned by the planet itself
    const level1Houses = starOcc ? [starOcc] : [];
    const level2Houses = pOcc ? [pOcc] : [];
    const level3Houses = [...(ownedByPlanet[kp.starLord] ?? [])];
    const level4Houses = [...(ownedByPlanet[p.name] ?? [])];
    const all = Array.from(
      new Set([...level1Houses, ...level2Houses, ...level3Houses, ...level4Houses]),
    ).sort((a, b) => a - b);

    return {
      planet: p.name,
      abbr: PLANET_ABBR[p.name] ?? p.abbr,
      signLord: kp.signLord,
      starLord: kp.starLord,
      subLord: kp.subLord,
      level1Houses,
      level2Houses,
      level3Houses,
      level4Houses,
      allSignifiedHouses: all,
    };
  });

  return { cusps, significators };
}
