import {
  ALL_D1_TO_D60_ITEMS,
  CLASSICAL_PARASHARA_VARGAS,
  SIGN_MODALITY,
} from '../data/astroConstants';
import {
  ComputedDivisionalChart,
  PlanetPosition,
  VargaMethod,
} from '../types/astro';
import { dmsParts, norm360, signName, signOf, wholeSignHouse } from './core';

function cyclicVargaSign(lonDeg: number, varga: number): {
  signIndex: number;
  vargaLon: number;
} {
  const nLon = norm360(lonDeg);
  const partSize = 30 / varga;
  const totalParts = Math.floor(nLon / partSize);
  const signIndex = totalParts % 12;
  const fracInPart = (nLon - totalParts * partSize) / partSize;
  return { signIndex, vargaLon: signIndex * 30 + fracInPart * 30 };
}

export function computeVargaLongitude(
  lonDeg: number,
  varga: number,
  method: VargaMethod = 'classical',
): { signIndex: number; vargaDegInSign: number } {
  const nLon = norm360(lonDeg);
  const s = signOf(nLon);
  const d = nLon % 30;
  const isOdd = s % 2 === 0; // Aries=0 (odd zodiacally)
  const mod = SIGN_MODALITY[s];
  const elem = s % 4; // 0:Fire, 1:Earth, 2:Air, 3:Water

  if (varga === 1) {
    return { signIndex: s, vargaDegInSign: d };
  }
  if (method === 'parivritti' || !CLASSICAL_PARASHARA_VARGAS.has(varga)) {
    const cyc = cyclicVargaSign(nLon, varga);
    return { signIndex: cyc.signIndex, vargaDegInSign: cyc.vargaLon % 30 };
  }

  const partSize = 30 / varga;
  const part = Math.min(varga - 1, Math.floor(d / partSize));
  const frac = (d - part * partSize) / partSize;
  let outSign = s;

  switch (varga) {
    case 2: // Hora
      if (isOdd) outSign = part === 0 ? 4 : 3;
      else outSign = part === 0 ? 3 : 4;
      break;
    case 3: // Drekkana (1, 5, 9 from sign)
      outSign = (s + part * 4) % 12;
      break;
    case 4: // Chaturthamsa (1, 4, 7, 10)
      outSign = (s + part * 3) % 12;
      break;
    case 5: { // Panchamsa
      const oddSeq = [0, 10, 8, 2, 6];
      const evenSeq = [1, 5, 11, 9, 7];
      outSign = isOdd ? oddSeq[part] : evenSeq[part];
      break;
    }
    case 6: // Shashthamsa
      outSign = ((isOdd ? 0 : 6) + part) % 12;
      break;
    case 7: // Saptamsa
      outSign = ((isOdd ? s : s + 6) + part) % 12;
      break;
    case 8: { // Ashtamsa
      const start = mod === 'Movable' ? 0 : mod === 'Fixed' ? 8 : 4;
      outSign = (start + part) % 12;
      break;
    }
    case 9: // Navamsa (continuous harmonic: Fire->Ar, Earth->Cp, Air->Li, Water->Cn)
      outSign = (Math.floor(nLon / (10 / 3))) % 12;
      break;
    case 10: // Dasamsa
      outSign = ((isOdd ? s : s + 8) + part) % 12;
      break;
    case 11: { // Rudramsa (anti-zodiacal start from Aries)
      const start = (12 - s) % 12;
      outSign = (start + part) % 12;
      break;
    }
    case 12: // Dwadasamsa
      outSign = (s + part) % 12;
      break;
    case 16: { // Shodasamsa
      const start = mod === 'Movable' ? 0 : mod === 'Fixed' ? 4 : 8;
      outSign = (start + part) % 12;
      break;
    }
    case 20: { // Vimsamsa
      const start = mod === 'Movable' ? 0 : mod === 'Fixed' ? 8 : 4;
      outSign = (start + part) % 12;
      break;
    }
    case 24: // Chaturvimsamsa
      outSign = ((isOdd ? 4 : 3) + part) % 12;
      break;
    case 27: { // Saptavimsamsa
      const start = elem === 0 ? 0 : elem === 1 ? 3 : elem === 2 ? 6 : 9;
      outSign = (start + part) % 12;
      break;
    }
    case 30: { // Trimsamsa (irregular 5-5-8-7-5)
      if (isOdd) {
        if (d < 5) outSign = 0;
        else if (d < 10) outSign = 10;
        else if (d < 18) outSign = 8;
        else if (d < 25) outSign = 2;
        else outSign = 6;
      } else {
        if (d < 5) outSign = 1;
        else if (d < 12) outSign = 5;
        else if (d < 20) outSign = 11;
        else if (d < 25) outSign = 9;
        else outSign = 7;
      }
      break;
    }
    case 40: // Khavedamsa
      outSign = ((isOdd ? 0 : 6) + part) % 12;
      break;
    case 45: { // Akshavedamsa
      const start = mod === 'Movable' ? 0 : mod === 'Fixed' ? 4 : 8;
      outSign = (start + part) % 12;
      break;
    }
    case 60: // Shashtiamsa
      outSign = (s + part) % 12;
      break;
    default:
      outSign = cyclicVargaSign(nLon, varga).signIndex;
      break;
  }

  return { signIndex: outSign, vargaDegInSign: frac * 30 };
}

export function buildDivisionalChart(
  varga: number,
  lagnaLon: number,
  planets: PlanetPosition[],
  method: VargaMethod = 'classical',
): ComputedDivisionalChart {
  const meta = ALL_D1_TO_D60_ITEMS[varga - 1] ?? ALL_D1_TO_D60_ITEMS[0];
  const effectiveMethod: VargaMethod = meta.classical ? method : 'parivritti';
  const ascV = computeVargaLongitude(lagnaLon, varga, effectiveMethod);
  const ascDmsObj = dmsParts(ascV.vargaDegInSign);

  const mappedPlanets = planets.map(p => {
    const pv = computeVargaLongitude(p.lon, varga, effectiveMethod);
    const pd = dmsParts(pv.vargaDegInSign);
    return {
      abbr: p.abbr,
      name: p.name,
      signIndex: pv.signIndex,
      house: wholeSignHouse(pv.signIndex, ascV.signIndex),
      degree: pd.degree,
      minute: pd.minute,
      degInSignFloat: pv.vargaDegInSign,
      isRetrograde: p.isRetrograde,
      isCombust: p.isCombust,
    };
  });

  return {
    id: meta.id,
    vargaNumber: varga,
    title: meta.title,
    purpose: meta.classical
      ? meta.purpose
      : `${meta.purpose} · ${signName(ascV.signIndex)} Lagna`,
    isClassicalParashara: meta.classical,
    methodUsed: effectiveMethod,
    ascSignIndex: ascV.signIndex,
    ascDegree: ascDmsObj.degree,
    ascMinute: ascDmsObj.minute,
    ascDegInSignFloat: ascV.vargaDegInSign,
    ascDms: ascDmsObj.dms,
    planets: mappedPlanets,
  };
}
