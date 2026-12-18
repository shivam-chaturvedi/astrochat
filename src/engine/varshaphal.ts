import { PLANET_NAMES, SIGN_LORDS } from '../data/astroConstants';
import { AyanamsaSystem, NodeMode, VarshaphalReport } from '../types/astro';
import { computeInstantPositions, resolveJdToLocal } from '../services/nativeEngine';
import { formatJdInOffset } from '../utils/timeNormalization';
import { norm360, signName, signOf } from './core';

const MEAN_SIDEREAL_SOLAR_YEAR_DAYS = 365.25636;
const SOLAR_RETURN_TOLERANCE_DAYS = 1e-5; // ~0.86s root-finder bracket relative to Moshier Sun curve
const MAX_SOLAR_RETURN_ITER = 60;
const MIN_SUPPORTED_YEAR = 1850;
const MAX_SUPPORTED_YEAR = 2100;

export function wrappedSiderealDiffDeg(lonA: number, lonB: number): number {
  return ((((lonA - lonB) % 360) + 540) % 360) - 180;
}

interface SolarSample {
  jd: number;
  sunLon: number;
  sunSpeed: number;
  diffDeg: number;
  inst: number[];
}

function sampleSolarDiff(
  jd: number,
  natalSunLon: number,
  ayanamsa: AyanamsaSystem,
  nodeMode: NodeMode,
  latitude: number,
  longitude: number,
): SolarSample {
  const inst = computeInstantPositions(jd, ayanamsa, nodeMode, latitude, longitude);
  const sunLon = inst[1];
  const sunSpeed = inst[2];
  if (!Number.isFinite(sunLon) || !Number.isFinite(sunSpeed)) {
    throw new Error('SOLAR_RETURN_BRACKET_FAILED: non-finite solar ephemeris sample');
  }
  return {
    jd,
    sunLon,
    sunSpeed,
    diffDeg: wrappedSiderealDiffDeg(sunLon, natalSunLon),
    inst,
  };
}

function validateMonotonicSpan(
  samples: SolarSample[],
  maxStepDeltaDeg: number,
): void {
  if (samples.length < 2) {
    throw new Error('SOLAR_RETURN_BRACKET_FAILED: insufficient validation checkpoints');
  }
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.sunSpeed <= 0 || Math.abs(s.diffDeg) >= 90) {
      throw new Error(
        `SOLAR_RETURN_BRACKET_FAILED: invalid solar motion or branch-cut proximity (speed=${s.sunSpeed}, diff=${s.diffDeg})`,
      );
    }
    if (i > 0) {
      const stepDelta = s.diffDeg - samples[i - 1].diffDeg;
      if (!(stepDelta > 0 && stepDelta < maxStepDeltaDeg)) {
        throw new Error(
          `SOLAR_RETURN_BRACKET_FAILED: non-monotonic solar longitude delta (${stepDelta.toFixed(4)} deg)`,
        );
      }
    }
  }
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
  ianaTimezone?: string;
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
    ianaTimezone,
  } = params;

  if (
    !Number.isFinite(natalSunLon) ||
    !Number.isFinite(birthJdUt) ||
    !Number.isFinite(birthYear) ||
    !Number.isFinite(targetYear)
  ) {
    throw new Error('SOLAR_RETURN_OUT_OF_RANGE: non-finite Solar Return input');
  }
  if (targetYear < birthYear) {
    throw new Error(
      `SOLAR_RETURN_OUT_OF_RANGE: targetYear (${targetYear}) precedes birthYear (${birthYear})`,
    );
  }
  if (
    birthYear < MIN_SUPPORTED_YEAR ||
    birthYear > MAX_SUPPORTED_YEAR ||
    targetYear < MIN_SUPPORTED_YEAR ||
    targetYear > MAX_SUPPORTED_YEAR
  ) {
    throw new Error(
      `SOLAR_RETURN_OUT_OF_RANGE: year outside supported ${MIN_SUPPORTED_YEAR}..${MAX_SUPPORTED_YEAR} range`,
    );
  }

  const elapsedYears = targetYear - birthYear;
  const targetLon = norm360(natalSunLon);
  const jdGuess = birthJdUt + elapsedYears * MEAN_SIDEREAL_SOLAR_YEAR_DAYS;

  // Candidate [jdGuess - 5d, jdGuess + 5d] validated across 5 checkpoints (2.5d apart)
  const checkpoints5: SolarSample[] = [];
  for (let i = 0; i <= 4; i++) {
    const t = jdGuess - 5.0 + i * 2.5;
    checkpoints5.push(sampleSolarDiff(t, targetLon, ayanamsa, nodeMode, latitude, longitude));
  }
  validateMonotonicSpan(checkpoints5, 45.0);

  let loSample: SolarSample | null = null;
  let hiSample: SolarSample | null = null;

  if (checkpoints5[0].diffDeg <= 0 && checkpoints5[4].diffDeg >= 0) {
    // Tighten to the single adjacent 2.5d pair where diff changes sign
    for (let i = 0; i < 4; i++) {
      if (checkpoints5[i].diffDeg <= 0 && checkpoints5[i + 1].diffDeg >= 0) {
        loSample = checkpoints5[i];
        hiSample = checkpoints5[i + 1];
        break;
      }
    }
  } else {
    // Deterministic stepped fallback over [jdGuess - 10d, jdGuess + 10d] at 2.0d steps
    const wide: SolarSample[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = jdGuess - 10.0 + i * 2.0;
      wide.push(sampleSolarDiff(t, targetLon, ayanamsa, nodeMode, latitude, longitude));
    }
    validateMonotonicSpan(wide, 45.0);

    let rootPairCount = 0;
    for (let i = 0; i < wide.length - 1; i++) {
      if (wide[i].diffDeg <= 0 && wide[i + 1].diffDeg >= 0) {
        if (!(wide[i].diffDeg === 0 && loSample !== null)) {
          loSample = wide[i];
          hiSample = wide[i + 1];
          rootPairCount++;
        }
      }
    }
    if (rootPairCount !== 1) {
      throw new Error(
        `SOLAR_RETURN_BRACKET_FAILED: expected 1 annual crossing in +-10d window, found ${rootPairCount}`,
      );
    }
  }

  if (!loSample || !hiSample || loSample.diffDeg > 0 || hiSample.diffDeg < 0) {
    throw new Error('SOLAR_RETURN_BRACKET_FAILED: unable to establish valid sign-straddling bracket');
  }

  // Safeguarded secant + bisection (always stays strictly inside [lo, hi])
  let lo = loSample;
  let hi = hiSample;
  let converged = hi.jd - lo.jd <= SOLAR_RETURN_TOLERANCE_DAYS;
  let jdReturn = 0.5 * (lo.jd + hi.jd);

  if (Math.abs(lo.diffDeg) === 0) {
    jdReturn = lo.jd;
    converged = true;
  } else if (Math.abs(hi.diffDeg) === 0) {
    jdReturn = hi.jd;
    converged = true;
  } else {
    for (let iter = 0; iter < MAX_SOLAR_RETURN_ITER; iter++) {
      if (hi.jd - lo.jd <= SOLAR_RETURN_TOLERANCE_DAYS) {
        jdReturn = 0.5 * (lo.jd + hi.jd);
        converged = true;
        break;
      }
      const denom = hi.diffDeg - lo.diffDeg;
      let candidate = 0.5 * (lo.jd + hi.jd);
      if (Math.abs(denom) > 1e-12) {
        const secant = lo.jd - (lo.diffDeg * (hi.jd - lo.jd)) / denom;
        const margin = (hi.jd - lo.jd) * 0.05;
        if (secant > lo.jd + margin && secant < hi.jd - margin) {
          candidate = secant;
        }
      }
      const midSample = sampleSolarDiff(candidate, targetLon, ayanamsa, nodeMode, latitude, longitude);
      if (midSample.sunSpeed <= 0) {
        throw new Error('SOLAR_RETURN_BRACKET_FAILED: non-positive solar speed inside root bracket');
      }
      if (midSample.diffDeg === 0) {
        jdReturn = midSample.jd;
        converged = true;
        break;
      }
      if (midSample.diffDeg < 0) {
        if (midSample.diffDeg < lo.diffDeg) {
          throw new Error('SOLAR_RETURN_BRACKET_FAILED: non-monotonic interior solar sample');
        }
        lo = midSample;
      } else {
        if (midSample.diffDeg > hi.diffDeg) {
          throw new Error('SOLAR_RETURN_BRACKET_FAILED: non-monotonic interior solar sample');
        }
        hi = midSample;
      }
      jdReturn = 0.5 * (lo.jd + hi.jd);
    }
    if (!converged && hi.jd - lo.jd <= SOLAR_RETURN_TOLERANCE_DAYS) {
      converged = true;
      jdReturn = 0.5 * (lo.jd + hi.jd);
    }
  }

  if (!converged) {
    throw new Error(
      `SOLAR_RETURN_BRACKET_FAILED: root-finder exceeded ${MAX_SOLAR_RETURN_ITER} iterations without <= ${SOLAR_RETURN_TOLERANCE_DAYS}d bracket`,
    );
  }

  const finalInst = computeInstantPositions(jdReturn, ayanamsa, nodeMode, latitude, longitude);
  const varshaAscLon = finalInst[19];
  if (!Number.isFinite(varshaAscLon)) {
    throw new Error('SOLAR_RETURN_BRACKET_FAILED: non-finite Varsha Lagna at return instant');
  }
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

  const solarReturnIso = ianaTimezone
    ? resolveJdToLocal(jdReturn, ianaTimezone).formattedDateTime
    : formatJdInOffset(jdReturn, offsetMin, 'datetime');

  return {
    solarReturnYear: targetYear,
    solarReturnJd: jdReturn,
    solarReturnIso,
    varshaLagnaSign: signName(varshaLagnaIdx),
    munthaSign: signName(munthaSignIdx),
    munthaHouse,
    varshesha,
    panchadhikariSummary: `Muntha lord ${munthaLord} · Varsha Lagna lord ${varshaLagnaLord} · Varshesha ${varshesha}`,
  };
}
