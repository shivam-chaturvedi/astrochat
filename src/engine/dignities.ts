import { SIGN_LORDS } from '../data/astroConstants';
import { PlanetPosition } from '../types/astro';
import { isKendra, shortestArc } from './core';

// Exaltation peak longitudes (sidereal deg) and debilitation (+180 deg)
export const EXALTATION_DEG: Record<string, number> = {
  Sun: 10,       // Aries 10
  Moon: 33,      // Taurus 3
  Mars: 298,     // Capricorn 28
  Mercury: 165,  // Virgo 15
  Jupiter: 95,   // Cancer 5
  Venus: 357,    // Pisces 27
  Saturn: 200,   // Libra 20
};

export const OWN_SIGNS: Record<string, number[]> = {
  Sun: [4],
  Moon: [3],
  Mars: [0, 7],
  Mercury: [2, 5],
  Jupiter: [8, 11],
  Venus: [1, 6],
  Saturn: [9, 10],
  Rahu: [10],
  Ketu: [7],
};

export const MOOLATRIKONA: Record<
  string,
  { sign: number; minDeg: number; maxDeg: number }
> = {
  Sun: { sign: 4, minDeg: 0, maxDeg: 20 },
  Moon: { sign: 1, minDeg: 3, maxDeg: 30 },
  Mars: { sign: 0, minDeg: 0, maxDeg: 12 },
  Mercury: { sign: 5, minDeg: 15, maxDeg: 20 },
  Jupiter: { sign: 8, minDeg: 0, maxDeg: 10 },
  Venus: { sign: 6, minDeg: 0, maxDeg: 15 },
  Saturn: { sign: 10, minDeg: 0, maxDeg: 20 },
};

// Parashara Naisargika Maitri (Natural Relationships)
const NATURAL_FRIENDS: Record<string, string[]> = {
  Sun: ['Moon', 'Mars', 'Jupiter'],
  Moon: ['Sun', 'Mercury'],
  Mars: ['Sun', 'Moon', 'Jupiter'],
  Mercury: ['Sun', 'Venus'],
  Jupiter: ['Sun', 'Moon', 'Mars'],
  Venus: ['Mercury', 'Saturn'],
  Saturn: ['Mercury', 'Venus'],
  Rahu: ['Mercury', 'Venus', 'Saturn'],
  Ketu: ['Mars', 'Jupiter'],
};

const NATURAL_ENEMIES: Record<string, string[]> = {
  Sun: ['Venus', 'Saturn'],
  Moon: [],
  Mars: ['Mercury'],
  Mercury: ['Moon'],
  Jupiter: ['Mercury', 'Venus'],
  Venus: ['Sun', 'Moon'],
  Saturn: ['Sun', 'Moon', 'Mars'],
  Rahu: ['Sun', 'Moon', 'Mars'],
  Ketu: ['Sun', 'Moon'],
};

// Combustion orbs from Sun (degrees, direct / retrograde for inner planets)
const COMBUSTION_ORB: Record<string, { direct: number; retro: number }> = {
  Moon: { direct: 12, retro: 12 },
  Mars: { direct: 17, retro: 17 },
  Mercury: { direct: 14, retro: 12 },
  Jupiter: { direct: 11, retro: 11 },
  Venus: { direct: 10, retro: 8 },
  Saturn: { direct: 15, retro: 15 },
};

export function checkCombustion(
  planetName: string,
  planetLon: number,
  sunLon: number,
  isRetrograde: boolean,
): boolean {
  const cfg = COMBUSTION_ORB[planetName];
  if (!cfg) return false;
  const dist = shortestArc(planetLon, sunLon);
  const orb = isRetrograde ? cfg.retro : cfg.direct;
  return dist < orb;
}

export function getNaturalRelation(
  p1: string,
  p2: string,
): 'Friend' | 'Neutral' | 'Enemy' {
  if (p1 === p2) return 'Friend';
  if ((NATURAL_FRIENDS[p1] ?? []).includes(p2)) return 'Friend';
  if ((NATURAL_ENEMIES[p1] ?? []).includes(p2)) return 'Enemy';
  return 'Neutral';
}

export function getPanchadhaRelation(
  planet: string,
  planetSignIdx: number,
  otherPlanet: string,
  otherSignIdx: number,
): 'Great Friend' | 'Friend' | 'Neutral' | 'Enemy' | 'Great Enemy' {
  if (planet === otherPlanet) return 'Great Friend';
  const nat = getNaturalRelation(planet, otherPlanet);
  const diff = (otherSignIdx - planetSignIdx + 12) % 12;
  // Houses 2,3,4,10,11,12 from planet (0-based diffs: 1,2,3,9,10,11) -> Temporary Friend
  const isTempFriend =
    diff === 1 || diff === 2 || diff === 3 || diff === 9 || diff === 10 || diff === 11;

  if (nat === 'Friend') return isTempFriend ? 'Great Friend' : 'Neutral';
  if (nat === 'Neutral') return isTempFriend ? 'Friend' : 'Enemy';
  return isTempFriend ? 'Neutral' : 'Great Enemy';
}

export function evaluateDignity(
  planetName: string,
  signIndex: number,
  degInSignVal: number,
  allSignMap: Record<string, number>,
): PlanetPosition['dignity'] {
  const exDeg = EXALTATION_DEG[planetName];
  if (exDeg !== undefined) {
    const exSign = Math.floor(exDeg / 30);
    const debSign = (exSign + 6) % 12;
    if (signIndex === exSign) return 'Exalted';
    if (signIndex === debSign) return 'Debilitated';
  }
  const mt = MOOLATRIKONA[planetName];
  if (mt && signIndex === mt.sign && degInSignVal >= mt.minDeg && degInSignVal <= mt.maxDeg) {
    return 'Moolatrikona';
  }
  if ((OWN_SIGNS[planetName] ?? []).includes(signIndex)) {
    return 'Own Sign';
  }
  const dispositor = SIGN_LORDS[signIndex];
  const dispSign = allSignMap[dispositor] ?? signIndex;
  return getPanchadhaRelation(planetName, signIndex, dispositor, dispSign);
}

export function evaluateFunctionalNature(
  planetName: string,
  ownedHouses: number[],
): PlanetPosition['functionalNature'] {
  if (planetName === 'Rahu' || planetName === 'Ketu') return 'Neutral';
  const hasKendra = ownedHouses.some(h => isKendra(h) && h !== 1);
  const hasStrictTrikona = ownedHouses.some(h => h === 5 || h === 9);
  const hasLagna = ownedHouses.includes(1);
  const hasTrika = ownedHouses.some(h => h === 6 || h === 8 || h === 12);

  if (hasKendra && hasStrictTrikona) return 'Yogakaraka';
  if (hasLagna || (hasStrictTrikona && !hasTrika)) return 'Benefic';
  if (hasTrika && !hasLagna && !hasStrictTrikona) return 'Malefic';
  return 'Neutral';
}
