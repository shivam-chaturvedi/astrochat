import { PLANET_ABBR, SIGN_LORDS } from '../data/astroConstants';
import {
  BhavaBalaEntry,
  PlanetPosition,
  ShadbalaEntry,
} from '../types/astro';
import { norm360, shortestArc, signName } from './core';
import { EXALTATION_DEG, getPanchadhaRelation, OWN_SIGNS } from './dignities';

const NAISARGIKA_BALA: Record<string, number> = {
  Sun: 60.0,
  Moon: 51.43,
  Venus: 42.86,
  Jupiter: 34.29,
  Mercury: 25.71,
  Mars: 17.14,
  Saturn: 8.57,
};

const REQUIRED_RUPAS: Record<string, number> = {
  Sun: 6.5,
  Moon: 6.0,
  Mars: 5.0,
  Mercury: 7.0,
  Jupiter: 6.5,
  Venus: 5.5,
  Saturn: 5.0,
};

// Shortest-arc Dig Bala zero-strength longitudes relative to Lagna / MC / IC / Desc
function computeDigBala(
  planetName: string,
  planetLon: number,
  cusps: number[],
): number {
  const asc = cusps[0] ?? 0;
  const ic = cusps[3] ?? norm360(asc + 90);
  const desc = cusps[6] ?? norm360(asc + 180);
  const mc = cusps[9] ?? norm360(asc + 270);

  // Zero-strength points: Su/Ma -> H4 (IC); Me/Ju -> H7 (Desc); Mo/Ve -> H10 (MC); Sa -> H1 (Asc)
  let zeroPt = asc;
  if (planetName === 'Sun' || planetName === 'Mars') zeroPt = ic;
  else if (planetName === 'Mercury' || planetName === 'Jupiter') zeroPt = desc;
  else if (planetName === 'Moon' || planetName === 'Venus') zeroPt = mc;
  else if (planetName === 'Saturn') zeroPt = asc;

  const arc = shortestArc(planetLon, zeroPt); // [0, 180]
  return Number(((arc / 180) * 60).toFixed(2));
}

function computeUchchaBala(planetName: string, lon: number): number {
  const ex = EXALTATION_DEG[planetName];
  if (ex === undefined) return 30;
  const deb = norm360(ex + 180);
  const arc = shortestArc(lon, deb); // 0 at debilitation, 180 at exaltation
  return (arc / 180) * 60;
}

function vargajaPts(relation: PlanetPosition['dignity']): number {
  switch (relation) {
    case 'Moolatrikona':
      return 45;
    case 'Own Sign':
    case 'Exalted':
      return 30;
    case 'Great Friend':
      return 22.5;
    case 'Friend':
      return 15;
    case 'Neutral':
      return 7.5;
    case 'Enemy':
      return 3.75;
    default:
      return 1.875;
  }
}

export function computeShadbalaAndBhavaBala(params: {
  planets: PlanetPosition[];
  lagnaLon: number;
  bhavaCusps: number[];
  jdUt1: number;
  sunriseJd: number;
  sunsetJd: number;
  ayanamsaDeg: number;
  offsetMin: number;
}): { shadbala: ShadbalaEntry[]; bhavaBala: BhavaBalaEntry[] } {
  const { planets, bhavaCusps, jdUt1, sunriseJd, sunsetJd } = params;
  const signMap: Record<string, number> = {};
  for (const p of planets) signMap[p.name] = p.signIndex;

  const sevenPlanets = planets.filter(p => NAISARGIKA_BALA[p.name] !== undefined);
  const sun = sevenPlanets.find(p => p.name === 'Sun');
  const moon = sevenPlanets.find(p => p.name === 'Moon');
  const sunLon = sun?.lon ?? 0;
  const moonLon = moon?.lon ?? 0;

  // Day/Night & Paksha fractions
  const isDay =
    Number.isFinite(sunriseJd) && Number.isFinite(sunsetJd)
      ? jdUt1 >= sunriseJd && jdUt1 <= sunsetJd
      : true;
  const elongation = norm360(moonLon - sunLon);
  const pakshaRatio = elongation <= 180 ? elongation / 180 : (360 - elongation) / 180; // 0 Amavasya -> 1 Purnima

  const localDay = Math.floor(jdUt1 + 0.5 + params.offsetMin / 1440);
  const weekdayIdx = ((localDay + 1) % 7 + 7) % 7; // 0 Sun..6 Sat
  const varaLords = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
  const varaLord = varaLords[weekdayIdx];

  const shadbala: ShadbalaEntry[] = sevenPlanets.map(p => {
    // 1. Sthana Bala: Uchcha + Sapta-Vargaja (approx scaled D1/D9) + Ojayugma + Kendradi + Drekkana
    const uchcha = computeUchchaBala(p.name, p.lon);
    const dispositor = SIGN_LORDS[p.signIndex];
    const rel =
      (OWN_SIGNS[p.name] ?? []).includes(p.signIndex)
        ? 'Own Sign'
        : p.dignity === 'Exalted'
          ? 'Own Sign'
          : getPanchadhaRelation(p.name, p.signIndex, dispositor, signMap[dispositor] ?? p.signIndex);
    const vargaComponent = vargajaPts(rel) * 1.65;
    const isOddSign = p.signIndex % 2 === 0;
    const ojayugma =
      p.name === 'Moon' || p.name === 'Venus'
        ? (!isOddSign ? 15 : 0)
        : isOddSign
          ? 15
          : 0;
    const kendradi =
      p.house % 3 === 1 ? 60 : p.house % 3 === 2 ? 30 : 15;
    const dec = Math.floor(p.degree / 10);
    const drekkana =
      (dec === 0 && (p.name === 'Sun' || p.name === 'Mars' || p.name === 'Jupiter')) ||
      (dec === 1 && (p.name === 'Moon' || p.name === 'Venus')) ||
      (dec === 2 && (p.name === 'Mercury' || p.name === 'Saturn'))
        ? 15
        : 0;
    const sthana = Number((uchcha + vargaComponent + ojayugma + kendradi + drekkana).toFixed(1));

    // 2. Dig Bala
    const dig = computeDigBala(p.name, p.lon, bhavaCusps);

    // 3. Kala Bala (Nathonnatha + Paksha + Vara + Ayana)
    const nathonnatha =
      p.name === 'Mercury'
        ? 60
        : (isDay && (p.name === 'Sun' || p.name === 'Jupiter' || p.name === 'Venus')) ||
            (!isDay && (p.name === 'Moon' || p.name === 'Mars' || p.name === 'Saturn'))
          ? 48
          : 15;
    const isNaturalBenefic = p.name === 'Jupiter' || p.name === 'Venus' || p.name === 'Mercury' || p.name === 'Moon';
    const paksha = isNaturalBenefic ? pakshaRatio * 60 : (1 - pakshaRatio) * 60;
    const varaBala = p.name === varaLord ? 45 : 0;
    // Ayana Bala proportional to solar declination phase
    const declinationProxy = Math.sin((p.lon * Math.PI) / 180) * 23.44;
    const ayanaBala =
      p.name === 'Mercury'
        ? 30
        : p.name === 'Moon' || p.name === 'Saturn'
          ? 30 * (1 - declinationProxy / 24)
          : 30 * (1 + declinationProxy / 24);
    const kala = Number((nathonnatha + paksha + varaBala + Math.max(0, ayanaBala)).toFixed(1));

    // 4. Cheshta Bala (Retrograde & slow/fast motion)
    let cheshta = 30;
    if (p.name === 'Sun') cheshta = Math.max(5, Math.min(60, 30 + declinationProxy * 1.2));
    else if (p.name === 'Moon') cheshta = Number((pakshaRatio * 60).toFixed(1));
    else if (p.isRetrograde) cheshta = 60;
    else {
      const avgSpeeds: Record<string, number> = {
        Mars: 0.524,
        Mercury: 1.383,
        Jupiter: 0.083,
        Venus: 1.2,
        Saturn: 0.033,
      };
      const avg = avgSpeeds[p.name] ?? 0.5;
      const ratio = Math.min(1.5, Math.max(0.1, Math.abs(p.speedLon) / avg));
      cheshta = Number((30 * ratio).toFixed(1));
    }

    // 5. Naisargika Bala
    const naisargika = NAISARGIKA_BALA[p.name];

    // 6. Drig Bala (net benefic - malefic aspect balance scaled to [-30, +45])
    let drigNet = 0;
    for (const other of sevenPlanets) {
      if (other.name === p.name) continue;
      const offset = ((p.signIndex - other.signIndex + 12) % 12) + 1;
      const aspects =
        offset === 7 ||
        (other.name === 'Mars' && (offset === 4 || offset === 8)) ||
        (other.name === 'Jupiter' && (offset === 5 || offset === 9)) ||
        (other.name === 'Saturn' && (offset === 3 || offset === 10));
      if (!aspects) continue;
      const benefic =
        other.name === 'Jupiter' ||
        other.name === 'Venus' ||
        (other.name === 'Moon' && pakshaRatio >= 0.4) ||
        other.name === 'Mercury';
      drigNet += benefic ? 12 : -10;
    }
    const drig = Number(Math.max(-30, Math.min(45, drigNet)).toFixed(1));

    const totalShashtiamsas = Number(
      Math.max(60, sthana + dig + kala + cheshta + naisargika + drig).toFixed(1),
    );
    const rupas = Number((totalShashtiamsas / 60).toFixed(2));
    const req = REQUIRED_RUPAS[p.name];
    const pct = Math.round((rupas / req) * 100);
    const status: ShadbalaEntry['status'] =
      pct >= 110 ? 'Strong' : pct >= 90 ? 'Moderate' : 'Weak';

    // Ishta Phala & Kashta Phala: sqrt(Uchcha * Cheshta)
    const ishtaPhala = Number(Math.sqrt(Math.max(0, uchcha * cheshta)).toFixed(1));
    const kashtaPhala = Number(
      Math.sqrt(Math.max(0, (60 - uchcha) * (60 - cheshta))).toFixed(1),
    );

    return {
      planet: p.name,
      abbr: PLANET_ABBR[p.name] ?? p.abbr,
      sthana,
      dig,
      kala,
      cheshta,
      naisargika,
      drig,
      totalShashtiamsas,
      rupas,
      requiredRupas: req,
      percentOfRequired: pct,
      status,
      ishtaPhala,
      kashtaPhala,
    };
  });

  // Bhava Bala per house 1..12
  const lagnaSignIdx = Math.floor(norm360(params.lagnaLon) / 30);
  const shadbalaMap: Record<string, number> = {};
  for (const s of shadbala) shadbalaMap[s.planet] = s.totalShashtiamsas;

  const rawBhavas = Array.from({ length: 12 }, (_, idx) => {
    const house = idx + 1;
    const sIdx = (lagnaSignIdx + idx) % 12;
    const lord = SIGN_LORDS[sIdx];
    const bhavadhipatiBala = Number(((shadbalaMap[lord] ?? 300) / 60).toFixed(2));
    const bhavaDigBala =
      house === 1 || house === 4 || house === 7 || house === 10
        ? 1.0
        : house === 2 || house === 5 || house === 8 || house === 11
          ? 0.65
          : 0.35;
    // Aspect balance onto house sign
    let drishtiSum = 0;
    for (const p of sevenPlanets) {
      const offset = ((sIdx - p.signIndex + 12) % 12) + 1;
      if (offset === 7) {
        const benefic = p.name === 'Jupiter' || p.name === 'Venus';
        drishtiSum += benefic ? 0.5 : -0.35;
      }
    }
    const totalRupas = Number(
      Math.max(1.5, bhavadhipatiBala + bhavaDigBala + drishtiSum).toFixed(2),
    );
    return {
      house,
      sign: signName(sIdx),
      lord,
      bhavadhipatiBala,
      bhavaDigBala,
      bhavaDrishtiBala: Number(drishtiSum.toFixed(2)),
      totalRupas,
      rank: 1,
    };
  });

  const sortedIds = [...rawBhavas]
    .sort((a, b) => b.totalRupas - a.totalRupas)
    .map(b => b.house);
  for (const entry of rawBhavas) {
    entry.rank = sortedIds.indexOf(entry.house) + 1;
  }

  return { shadbala, bhavaBala: rawBhavas };
}
