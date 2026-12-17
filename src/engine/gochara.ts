import {
  PLANET_ABBR,
  PLANET_NAMES,
} from '../data/astroConstants';
import {
  DashaTransitionItem,
  GocharaReport,
  GocharaTransitEntry,
  NodeMode,
  AyanamsaSystem,
  TagTone,
} from '../types/astro';
import {
  computeInstantPositions,
  computeTransitScan,
} from '../services/nativeEngine';
import { dateToJd, formatJdInOffset } from '../utils/timeNormalization';
import { degInSign, nakshatraOf, signName, signOf } from './core';

// Classical Parashara Gochara auspicious houses from Moon & opposing Vedha pairs
const GOCHARA_FAVORABLE_FROM_MOON: Record<string, Record<number, number>> = {
  Sun: { 3: 9, 6: 12, 10: 4, 11: 5 },
  Moon: { 1: 5, 3: 9, 6: 12, 7: 2, 10: 4, 11: 8 },
  Mars: { 3: 12, 6: 9, 11: 5 },
  Mercury: { 2: 5, 4: 3, 6: 9, 8: 1, 10: 8, 11: 12 },
  Jupiter: { 2: 12, 5: 4, 7: 3, 9: 10, 11: 8 },
  Venus: { 1: 8, 2: 7, 3: 1, 4: 10, 5: 9, 8: 5, 9: 11, 11: 6, 12: 3 },
  Saturn: { 3: 12, 6: 9, 11: 5 },
  Rahu: { 3: 12, 6: 9, 11: 5 },
  Ketu: { 3: 12, 6: 9, 11: 5 },
};

const TARA_NAMES = [
  'Janma',
  'Sampat',
  'Vipat',
  'Kshema',
  'Pratyari',
  'Sadhaka',
  'Vadha',
  'Mitra',
  'Parama Mitra',
];

const FAVORABLE_TARAS = new Set([2, 4, 6, 8, 9]);

export async function computeGocharaReport(params: {
  natalMoonSignIdx: number;
  natalMoonNakIdx: number;
  natalLagnaSignIdx: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude: number;
  longitude: number;
  offsetMin: number;
  refDate?: Date;
  includeSlowIngresses?: boolean;
}): Promise<GocharaReport> {
  const {
    natalMoonSignIdx,
    natalMoonNakIdx,
    natalLagnaSignIdx,
    ayanamsa,
    nodeMode,
    latitude,
    longitude,
    offsetMin,
  } = params;

  const now = params.refDate ?? new Date();
  const jdNow = dateToJd(now);
  const inst = computeInstantPositions(jdNow, ayanamsa, nodeMode, latitude, longitude);

  // inst layout: [0]=ayanamsa, then 9 bodies * 2 (lon, speed)
  const houseFromMoonByName: Record<string, number> = {};
  const signIdxByName: Record<string, number> = {};
  const degByName: Record<string, number> = {};
  const speedByName: Record<string, number> = {};

  for (let i = 0; i < PLANET_NAMES.length; i++) {
    const pName = PLANET_NAMES[i];
    const lon = inst[1 + i * 2];
    const spd = inst[1 + i * 2 + 1];
    const sIdx = signOf(lon);
    signIdxByName[pName] = sIdx;
    degByName[pName] = degInSign(lon);
    speedByName[pName] = spd;
    houseFromMoonByName[pName] = ((sIdx - natalMoonSignIdx + 12) % 12) + 1;
  }

  const transits: GocharaTransitEntry[] = PLANET_NAMES.map(pName => {
    const sIdx = signIdxByName[pName];
    const hMoon = houseFromMoonByName[pName];
    const hLagna = ((sIdx - natalLagnaSignIdx + 12) % 12) + 1;
    const isRetro = pName !== 'Rahu' && pName !== 'Ketu' && pName !== 'Sun' && pName !== 'Moon'
      ? speedByName[pName] < 0
      : false;

    const favMap = GOCHARA_FAVORABLE_FROM_MOON[pName] ?? {};
    const vedhaHouse = favMap[hMoon];
    const isFavPos = vedhaHouse !== undefined;
    let vedhaBlocked = false;
    let vedhaSign: number | null = null;

    if (isFavPos && vedhaHouse) {
      vedhaBlocked = PLANET_NAMES.some(other => {
        if (other === pName) return false;
        // Classical exemption: Sun <-> Saturn and Moon <-> Mercury do not cast Vedha on each other
        if (
          (pName === 'Sun' && other === 'Saturn') ||
          (pName === 'Saturn' && other === 'Sun') ||
          (pName === 'Moon' && other === 'Mercury') ||
          (pName === 'Mercury' && other === 'Moon')
        ) {
          return false;
        }
        return houseFromMoonByName[other] === vedhaHouse;
      });
      if (vedhaBlocked) vedhaSign = (natalMoonSignIdx + vedhaHouse - 1) % 12;
    }

    let effectTone: TagTone = 'default';
    let summary = `House ${hMoon} from Moon (${signName(sIdx)}).`;
    if (isFavPos && !vedhaBlocked) {
      effectTone = 'good';
      summary = `Supportive transit through H${hMoon} from Moon with clear Vedha.`;
    } else if (isFavPos && vedhaBlocked) {
      effectTone = 'warn';
      summary = `Favorable H${hMoon} from Moon, moderated by Vedha obstruction.`;
    } else if (hMoon === 8 || hMoon === 12) {
      effectTone = 'warn';
      summary = `Testing passage in H${hMoon} from Moon — favor measured pace.`;
    }

    return {
      planet: pName,
      abbr: PLANET_ABBR[pName],
      currentSignIndex: sIdx,
      currentSign: signName(sIdx),
      currentDegree: Number(degByName[pName].toFixed(2)),
      houseFromMoon: hMoon,
      houseFromLagna: hLagna,
      isRetrograde: isRetro,
      vedhaFromSignIndex: vedhaSign,
      vedhaBlocked,
      effectTone,
      summary,
    };
  });

  // Sade Sati (Saturn in 12th, 1st, or 2nd sign from Natal Moon)
  const satHouseMoon = houseFromMoonByName.Saturn;
  const satSign = signName(signIdxByName.Saturn);
  let sadePhase: GocharaReport['sadeSati']['phase'] = 'Inactive';
  let sadeSummary = `Saturn transits H${satHouseMoon} (${satSign}) from natal Moon — outside Sade Sati.`;
  if (satHouseMoon === 12) {
    sadePhase = 'Rising';
    sadeSummary = `Rising phase of Sade Sati (Saturn in H12 from Moon, ${satSign}) — restructuring habits and expenditure.`;
  } else if (satHouseMoon === 1) {
    sadePhase = 'Peak';
    sadeSummary = `Peak phase of Sade Sati (Saturn over natal Moon in ${satSign}) — steady composure and accountability.`;
  } else if (satHouseMoon === 2) {
    sadePhase = 'Setting';
    sadeSummary = `Setting phase of Sade Sati (Saturn in H2 from Moon, ${satSign}) — consolidation of finances and family plans.`;
  }

  // Tarabala (counting 1..27 from natal Moon Nakshatra to today's Moon Nakshatra modulo 9)
  const transitMoonLon = inst[1 + 1 * 2];
  const dayNak = nakshatraOf(transitMoonLon);
  const countFromNatal = ((dayNak.index - natalMoonNakIdx + 27) % 27) + 1;
  const taraNumber = ((countFromNatal - 1) % 9) + 1;
  const taraName = TARA_NAMES[taraNumber - 1];

  // Chandrabala (house of transit Moon from natal Moon: 1,3,6,7,10,11 favorable)
  const chandraHouse = houseFromMoonByName.Moon;
  const chandraFavorable = [1, 3, 6, 7, 10, 11].includes(chandraHouse);

  // Compute upcoming real sign ingresses for Jupiter (index 4), Saturn (index 6), Rahu (index 7)
  // over next 400 days using 10-day C++ batch scan
  const upcomingIngresses: DashaTransitionItem[] = [];
  if (params.includeSlowIngresses !== false) {
    const scanArr = await computeTransitScan(jdNow, jdNow + 400, 10, ayanamsa, nodeMode);
    const stepFloats = 19; // jd + 9*(lon, speed)
    const steps = Math.floor(scanArr.length / stepFloats);
    const watchIndices: Array<{ idx: number; name: string }> = [
      { idx: 4, name: 'Jupiter' },
      { idx: 6, name: 'Saturn' },
      { idx: 7, name: 'Rahu' },
    ];
    for (const w of watchIndices) {
      let prevSign = signIdxByName[w.name];
      for (let s = 1; s < steps; s++) {
        const base = s * stepFloats;
        const stepJd = scanArr[base];
        const lon = scanArr[base + 1 + w.idx * 2];
        const curSign = signOf(lon);
        if (curSign !== prevSign) {
          upcomingIngresses.push({
            id: `ing-${w.name}-${curSign}-${s}`,
            title: `${w.name} enters ${signName(curSign)}`,
            subtitle: `Slow planetary ingress into H${((curSign - natalMoonSignIdx + 12) % 12) + 1} from Moon`,
            dateLabel: formatJdInOffset(stepJd, offsetMin, 'date'),
            daysUntil: Math.max(1, Math.round(stepJd - jdNow)),
            jd: stepJd,
          });
          prevSign = curSign;
          break;
        }
      }
    }
    upcomingIngresses.sort((a, b) => a.jd - b.jd);
  }

  return {
    computedAtIso: now.toISOString(),
    transits,
    sadeSati: {
      active: sadePhase !== 'Inactive',
      phase: sadePhase,
      summary: sadeSummary,
      saturnSign: satSign,
    },
    tarabala: {
      dayNakshatra: dayNak.name,
      taraNumber,
      taraName,
      favorable: FAVORABLE_TARAS.has(taraNumber),
    },
    chandrabala: {
      transitMoonSign: signName(signIdxByName.Moon),
      houseFromNatalMoon: chandraHouse,
      favorable: chandraFavorable,
    },
    upcomingIngresses,
  };
}
