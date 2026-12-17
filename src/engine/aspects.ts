import { SIGN_MODALITY } from '../data/astroConstants';
import { AspectRelation, PlanetPosition } from '../types/astro';
import { signName } from './core';

export function computeGrahaDrishtiStrength(
  planetName: string,
  targetHouseOffset: number, // 1..12 where 1 = same house, 7 = 7th from planet
): { active: boolean; virupas: number; kind: AspectRelation['kind'] } {
  if (targetHouseOffset === 7) {
    return { active: true, virupas: 60, kind: 'Full (7th)' };
  }
  if (planetName === 'Mars' && (targetHouseOffset === 4 || targetHouseOffset === 8)) {
    return { active: true, virupas: 60, kind: 'Special (4th/8th)' };
  }
  if (
    (planetName === 'Jupiter' || planetName === 'Rahu' || planetName === 'Ketu') &&
    (targetHouseOffset === 5 || targetHouseOffset === 9)
  ) {
    return { active: true, virupas: 60, kind: 'Special (5th/9th)' };
  }
  if (planetName === 'Saturn' && (targetHouseOffset === 3 || targetHouseOffset === 10)) {
    return { active: true, virupas: 60, kind: 'Special (3rd/10th)' };
  }
  return { active: false, virupas: 0, kind: 'Full (7th)' };
}

export function jaiminiRashiAspectTargets(signIdx: number): number[] {
  const mod = SIGN_MODALITY[signIdx];
  const targets: number[] = [];
  for (let t = 0; t < 12; t++) {
    if (t === signIdx) continue;
    const tMod = SIGN_MODALITY[t];
    if (mod === 'Movable' && tMod === 'Fixed' && t !== (signIdx + 1) % 12) {
      targets.push(t);
    } else if (mod === 'Fixed' && tMod === 'Movable' && t !== (signIdx + 11) % 12) {
      targets.push(t);
    } else if (mod === 'Dual' && tMod === 'Dual') {
      targets.push(t);
    }
  }
  return targets;
}

export function computeAllAspects(
  planets: PlanetPosition[],
  lagnaSignIdx: number,
): { grahaDrishti: AspectRelation[]; rashiDrishti: AspectRelation[] } {
  const grahaDrishti: AspectRelation[] = [];
  const rashiDrishti: AspectRelation[] = [];

  for (const p of planets) {
    for (let offset = 2; offset <= 12; offset++) {
      const rule = computeGrahaDrishtiStrength(p.name, offset);
      if (!rule.active) continue;
      const toSignIdx = (p.signIndex + offset - 1) % 12;
      const toHouse = ((toSignIdx - lagnaSignIdx + 12) % 12) + 1;
      const residents = planets
        .filter(other => other.signIndex === toSignIdx && other.name !== p.name)
        .map(o => o.name);
      grahaDrishti.push({
        id: `gd-${p.abbr}-h${toHouse}`,
        fromPlanet: p.name,
        fromHouse: p.house,
        fromSign: p.sign,
        toHouse,
        toSign: signName(toSignIdx),
        toPlanets: residents,
        kind: rule.kind,
        strengthPct: Math.round((rule.virupas / 60) * 100),
      });
    }

    const rashiTargets = jaiminiRashiAspectTargets(p.signIndex);
    for (const toSignIdx of rashiTargets) {
      const toHouse = ((toSignIdx - lagnaSignIdx + 12) % 12) + 1;
      const residents = planets
        .filter(other => other.signIndex === toSignIdx && other.name !== p.name)
        .map(o => o.name);
      rashiDrishti.push({
        id: `rd-${p.abbr}-s${toSignIdx}`,
        fromPlanet: p.name,
        fromHouse: p.house,
        fromSign: p.sign,
        toHouse,
        toSign: signName(toSignIdx),
        toPlanets: residents,
        kind: 'Rashi Drishti',
        strengthPct: 100,
      });
    }
  }

  return { grahaDrishti, rashiDrishti };
}
