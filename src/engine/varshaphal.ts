import { PLANET_NAMES, SIGN_LORDS } from '../data/astroConstants';
import { AyanamsaSystem, NodeMode, VarshaphalReport } from '../types/astro';
import { computeInstantPositions } from '../services/nativeEngine';
import { formatJdInOffset } from '../utils/timeNormalization';
import { norm360, signName, signOf } from './core';

function signedArcDiff(a: number, b: number): number {
  let d = norm360(a - b);
  if (d > 180) d -= 360;
  return d;
}

export function computeVarshaphal(params: {
  natalSunLon: number;
  natalLagnaSignIdx: number;
  birthYear: number;
  birthJdUt: number;
  targetYear: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude: number;
  longitude: number;
  offsetMin: number;
}): VarshaphalReport {
  const {
    natalSunLon,
    natalLagnaSignIdx,
    birthYear,
    birthJdUt,
    targetYear,
    ayanamsa,
    nodeMode,
    latitude,
    longitude,
    offsetMin,
  } = params;

  const elapsedYears = Math.max(0, targetYear - birthYear);
  let jdGuess = birthJdUt + elapsedYears * 365.24219;

  // 4 secant/Newton steps targeting exact sidereal Sun longitude match via C++ probe
  for (let i = 0; i < 4; i++) {
    const inst = computeInstantPositions(jdGuess, ayanamsa, nodeMode, latitude, longitude);
    const sunLon = inst[1];
    const sunSpd = Math.abs(inst[2]) > 0.5 ? inst[2] : 0.9856;
    const diff = signedArcDiff(natalSunLon, sunLon);
    if (Math.abs(diff) < 1e-5) break;
    jdGuess += diff / sunSpd;
  }

  const finalInst = computeInstantPositions(jdGuess, ayanamsa, nodeMode, latitude, longitude);
  const varshaAscLon = finalInst[19];
  const varshaLagnaIdx = signOf(varshaAscLon);

  // Muntha advances 1 sign per completed solar year from natal Lagna
  const munthaSignIdx = (natalLagnaSignIdx + (elapsedYears % 12)) % 12;
  const munthaHouse = ((munthaSignIdx - varshaLagnaIdx + 12) % 12) + 1;

  // Panchadhikari candidates -> Muntha lord, Varsha Lagna lord, Natal Lagna lord
  const munthaLord = SIGN_LORDS[munthaSignIdx];
  const varshaLagnaLord = SIGN_LORDS[varshaLagnaIdx];
  const natalLagnaLord = SIGN_LORDS[natalLagnaSignIdx];

  // Simplified classical selection among Muntha/Varsha/Natal lords based on kendra/trikona strength in return chart
  const signByPlanet: Record<string, number> = {};
  for (let i = 0; i < PLANET_NAMES.length; i++) {
    signByPlanet[PLANET_NAMES[i]] = signOf(finalInst[1 + i * 2]);
  }
  const candidates = [munthaLord, varshaLagnaLord, natalLagnaLord];
  let varshesha = varshaLagnaLord;
  for (const c of candidates) {
    const h = ((signByPlanet[c] - varshaLagnaIdx + 12) % 12) + 1;
    if (h === 1 || h === 4 || h === 7 || h === 10 || h === 5 || h === 9) {
      varshesha = c;
      break;
    }
  }

  return {
    solarReturnYear: targetYear,
    solarReturnIso: formatJdInOffset(jdGuess, offsetMin, 'datetime'),
    varshaLagnaSign: signName(varshaLagnaIdx),
    munthaSign: signName(munthaSignIdx),
    munthaHouse,
    varshesha,
    panchadhikariSummary: `Muntha lord ${munthaLord} · Varsha Lagna lord ${varshaLagnaLord} · Varshesha ${varshesha}`,
  };
}
