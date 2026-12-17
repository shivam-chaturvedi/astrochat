import { PlanetPosition } from '../types/astro';
import { norm360 } from './core';
import { computeGrahaDrishtiStrength } from './aspects';

export function checkGrahaConjunctionOrAspect(
  a: PlanetPosition,
  b: PlanetPosition,
): boolean {
  if (a.signIndex === b.signIndex) return true;
  const offAB = ((b.signIndex - a.signIndex + 12) % 12) + 1;
  const offBA = ((a.signIndex - b.signIndex + 12) % 12) + 1;
  return (
    computeGrahaDrishtiStrength(a.name, offAB).active ||
    computeGrahaDrishtiStrength(b.name, offBA).active
  );
}

export function countKaalSarpArc(
  rahuLonDeg: number,
  ketuLonDeg: number,
  planetLons: number[],
): {
  isFull: boolean;
  direction: 'Rahu->Ketu' | 'Ketu->Rahu' | 'Mixed';
  sideACount: number;
  sideBCount: number;
} {
  const rLon = norm360(rahuLonDeg);
  const kLon = norm360(ketuLonDeg);
  const arcRK = norm360(kLon - rLon);
  let sideA = 0; // Inside forward zodiac arc Rahu -> Ketu
  let sideB = 0; // Inside forward zodiac arc Ketu -> Rahu

  for (const pLon of planetLons) {
    const dFromR = norm360(pLon - rLon);
    if (dFromR > 0 && dFromR < arcRK) {
      sideA++;
    } else {
      sideB++;
    }
  }
  const n = planetLons.length;
  if (sideA === n) return { isFull: true, direction: 'Rahu->Ketu', sideACount: sideA, sideBCount: sideB };
  if (sideB === n) return { isFull: true, direction: 'Ketu->Rahu', sideACount: sideA, sideBCount: sideB };
  return { isFull: false, direction: 'Mixed', sideACount: sideA, sideBCount: sideB };
}
