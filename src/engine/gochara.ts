import {
  PLANET_ABBR,
  PLANET_NAMES,
} from '../data/astroConstants';
import {
  AshtakavargaMatrix,
  DashaTransitionItem,
  GocharaReport,
  GocharaTransitEntry,
  NodeMode,
  AyanamsaSystem,
  TagTone,
} from '../types/astro';
import {
  computeInstantPositions,
  resolveJdToLocal,
} from '../services/nativeEngine';
import { dateToJd, formatJdInOffset } from '../utils/timeNormalization';
import { degInSign, nakshatraOf, signName, signOf } from './core';
import { getKakshyaStatus } from './ashtakavarga';
import { findSignIngressesInWindow } from './transitEvents';

// Classical Parashara Gochara auspicious houses from Moon & opposing Vedha pairs.
// Venus 11/12 uses Phaladeepika Ch. 26 order: 11->3, 12->6.
// Rahu/Ketu follow {3, 6, 11} Shanivat convention; nodes receive Vedha but never cast Vedha.
export const GOCHARA_FAVORABLE_FROM_MOON: Record<string, Record<number, number>> = {
  Sun: { 3: 9, 6: 12, 10: 4, 11: 5 },
  Moon: { 1: 5, 3: 9, 6: 12, 7: 2, 10: 4, 11: 8 },
  Mars: { 3: 12, 6: 9, 11: 5 },
  Mercury: { 2: 5, 4: 3, 6: 9, 8: 1, 10: 8, 11: 12 },
  Jupiter: { 2: 12, 5: 4, 7: 3, 9: 10, 11: 8 },
  Venus: { 1: 8, 2: 7, 3: 1, 4: 10, 5: 9, 8: 5, 9: 11, 11: 3, 12: 6 },
  Saturn: { 3: 12, 6: 9, 11: 5 },
  Rahu: { 3: 12, 6: 9, 11: 5 },
  Ketu: { 3: 12, 6: 9, 11: 5 },
};

// Nodes (Rahu/Ketu) never cast Vedha or Vipareeta Vedha; all 7 visible grahas cast Vedha.
export const VEDHA_CASTERS = new Set([
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
]);

// Vipareeta Vedha: unfavorable house relieved when a non-node, non-exempt caster occupies its paired favorable house.
export const VIPAREETA_VEDHA_RELIEVERS: Record<string, Record<number, number>> = Object.fromEntries(
  Object.entries(GOCHARA_FAVORABLE_FROM_MOON).map(([planet, favMap]) => {
    const rev: Record<number, number> = {};
    for (const [favHouseStr, vedhaHouse] of Object.entries(favMap)) {
      if (favMap[vedhaHouse] === undefined) {
        rev[vedhaHouse] = Number(favHouseStr);
      }
    }
    return [planet, rev];
  }),
);

function areVedhaExemptPair(p1: string, p2: string): boolean {
  return (
    (p1 === 'Sun' && p2 === 'Saturn') ||
    (p1 === 'Saturn' && p2 === 'Sun') ||
    (p1 === 'Moon' && p2 === 'Mercury') ||
    (p1 === 'Mercury' && p2 === 'Moon')
  );
}

function formatEventDateLabel(
  jdUt1: number,
  fallbackOffsetMin: number,
  ianaTimezone?: string,
): string {
  const MONTHS_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  if (ianaTimezone) {
    try {
      const local = resolveJdToLocal(jdUt1, ianaTimezone);
      if (local.dstStatus !== 6) {
        const mon = MONTHS_SHORT[Math.max(0, Math.min(11, local.month - 1))];
        return `${String(local.day).padStart(2, '0')} ${mon} ${local.year}`;
      }
    } catch {
      // Fallback only if explicit caller timezone failed lookup
    }
  }
  return formatJdInOffset(jdUt1, fallbackOffsetMin, 'date');
}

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

export function evaluateGocharaBodies(params: {
  signIdxByName: Record<string, number>;
  degByName?: Record<string, number>;
  speedByName?: Record<string, number>;
  natalMoonSignIdx: number;
  natalLagnaSignIdx: number;
  ashtakavarga?: AshtakavargaMatrix;
}): {
  transits: GocharaTransitEntry[];
  houseFromMoonByName: Record<string, number>;
} {
  const {
    signIdxByName,
    degByName = {},
    speedByName = {},
    natalMoonSignIdx,
    natalLagnaSignIdx,
    ashtakavarga,
  } = params;

  const houseFromMoonByName: Record<string, number> = {};
  for (const pName of PLANET_NAMES) {
    const sIdx = signIdxByName[pName] ?? 0;
    houseFromMoonByName[pName] = ((sIdx - natalMoonSignIdx + 12) % 12) + 1;
  }

  const transits: GocharaTransitEntry[] = PLANET_NAMES.map(pName => {
    const sIdx = signIdxByName[pName] ?? 0;
    const deg = degByName[pName] ?? 0;
    const hMoon = houseFromMoonByName[pName];
    const hLagna = ((sIdx - natalLagnaSignIdx + 12) % 12) + 1;
    const isRetro =
      pName !== 'Rahu' && pName !== 'Ketu' && pName !== 'Sun' && pName !== 'Moon'
        ? (speedByName[pName] ?? 0) < 0
        : false;

    const favMap = GOCHARA_FAVORABLE_FROM_MOON[pName] ?? {};
    const vedhaHouse = favMap[hMoon];
    const isFavPos = vedhaHouse !== undefined;
    let vedhaBlocked = false;
    let vedhaSign: number | null = null;
    let vipareetaRelief = false;
    let vipareetaFromSign: number | null = null;

    if (isFavPos && vedhaHouse) {
      vedhaBlocked = Array.from(VEDHA_CASTERS).some(other => {
        if (other === pName || areVedhaExemptPair(pName, other)) return false;
        return houseFromMoonByName[other] === vedhaHouse;
      });
      if (vedhaBlocked) vedhaSign = (natalMoonSignIdx + vedhaHouse - 1) % 12;
    } else {
      const relieverHouse = VIPAREETA_VEDHA_RELIEVERS[pName]?.[hMoon];
      if (relieverHouse !== undefined) {
        vipareetaRelief = Array.from(VEDHA_CASTERS).some(other => {
          if (other === pName || areVedhaExemptPair(pName, other)) return false;
          return houseFromMoonByName[other] === relieverHouse;
        });
        if (vipareetaRelief) {
          vipareetaFromSign = (natalMoonSignIdx + relieverHouse - 1) % 12;
        }
      }
    }

    const netEffect: -1 | 0 | 1 = isFavPos
      ? (vedhaBlocked ? 0 : 1)
      : (vipareetaRelief ? 0 : -1);

    const bavBindus = ashtakavarga?.bav?.[pName]?.[sIdx];
    const kakshya = ashtakavarga ? getKakshyaStatus(ashtakavarga, pName, sIdx, deg) : null;

    let effectTone: TagTone = 'default';
    let summary = `House ${hMoon} from Moon (${signName(sIdx)}).`;
    if (isFavPos && !vedhaBlocked) {
      effectTone = 'good';
      summary = `Supportive transit through H${hMoon} from Moon with clear Vedha.`;
    } else if (isFavPos && vedhaBlocked) {
      effectTone = 'warn';
      summary = `Favorable H${hMoon} from Moon, moderated by Vedha obstruction.`;
    } else if (vipareetaRelief) {
      effectTone = 'default';
      summary = `Testing H${hMoon} from Moon cushioned by Vipareeta Vedha relief.`;
    } else if (hMoon === 8 || hMoon === 12) {
      effectTone = 'warn';
      summary = `Testing passage in H${hMoon} from Moon; favor a measured pace.`;
    }
    if (kakshya) {
      summary += ` Kakshya: ${kakshya.kakshyaLord} (${kakshya.hasBindu ? 'Bindu present' : '0 Bindu'}).`;
    }

    return {
      planet: pName,
      abbr: PLANET_ABBR[pName],
      currentSignIndex: sIdx,
      currentSign: signName(sIdx),
      currentDegree: Number(deg.toFixed(2)),
      houseFromMoon: hMoon,
      houseFromLagna: hLagna,
      isRetrograde: isRetro,
      vedhaFromSignIndex: vedhaSign,
      vedhaBlocked,
      vipareetaRelief,
      vipareetaFromSignIndex: vipareetaFromSign,
      bavBindus,
      kakshyaIndex: kakshya?.kakshyaIndex,
      kakshyaLord: kakshya?.kakshyaLord,
      kakshyaBinduPresent: kakshya?.hasBindu,
      netEffect,
      effectTone,
      summary,
    };
  });

  return { transits, houseFromMoonByName };
}

export async function computeGocharaReport(params: {
  natalMoonSignIdx: number;
  natalMoonNakIdx: number;
  natalLagnaSignIdx: number;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  latitude: number;
  longitude: number;
  offsetMin: number;
  ianaTimezone?: string;
  ashtakavarga?: AshtakavargaMatrix;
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
    ianaTimezone,
    ashtakavarga,
  } = params;

  const now = params.refDate ?? new Date();
  const jdNow = dateToJd(now);
  const inst = computeInstantPositions(jdNow, ayanamsa, nodeMode, latitude, longitude);

  // inst layout: [0]=ayanamsa, then 9 bodies * 2 (lon, speed)
  const signIdxByName: Record<string, number> = {};
  const degByName: Record<string, number> = {};
  const speedByName: Record<string, number> = {};

  for (let i = 0; i < PLANET_NAMES.length; i++) {
    const pName = PLANET_NAMES[i];
    const lon = inst[1 + i * 2];
    const spd = inst[1 + i * 2 + 1];
    signIdxByName[pName] = signOf(lon);
    degByName[pName] = degInSign(lon);
    speedByName[pName] = spd;
  }

  const { transits, houseFromMoonByName } = evaluateGocharaBodies({
    signIdxByName,
    degByName,
    speedByName,
    natalMoonSignIdx,
    natalLagnaSignIdx,
    ashtakavarga,
  });

  // Sade Sati (12/1/2), Ashtama Shani (8), and Ardhashtama Shani (4) from Natal Moon
  const satHouseMoon = houseFromMoonByName.Saturn;
  const satSign = signName(signIdxByName.Saturn);
  let sadePhase: GocharaReport['sadeSati']['phase'] = 'Inactive';
  let satPhaseKind: NonNullable<GocharaReport['saturnPhase']>['kind'] = 'none';
  let sadeSummary = `Saturn transits H${satHouseMoon} (${satSign}) from natal Moon, outside Sade Sati.`;
  if (satHouseMoon === 12) {
    sadePhase = 'Rising';
    satPhaseKind = 'sade_sati_rising';
    sadeSummary = `Rising phase of Sade Sati (Saturn in H12 from Moon, ${satSign}), restructuring habits and expenditure.`;
  } else if (satHouseMoon === 1) {
    sadePhase = 'Peak';
    satPhaseKind = 'sade_sati_peak';
    sadeSummary = `Peak phase of Sade Sati (Saturn over natal Moon in ${satSign}), steady composure and accountability.`;
  } else if (satHouseMoon === 2) {
    sadePhase = 'Setting';
    satPhaseKind = 'sade_sati_setting';
    sadeSummary = `Setting phase of Sade Sati (Saturn in H2 from Moon, ${satSign}), consolidation of finances and family plans.`;
  } else if (satHouseMoon === 8) {
    satPhaseKind = 'ashtama_shani';
    sadeSummary = `Ashtama Shani (Saturn in H8 from Moon, ${satSign}), prioritize steady buffers and long-term patience.`;
  } else if (satHouseMoon === 4) {
    satPhaseKind = 'ardhashtama_shani';
    sadeSummary = `Ardhashtama Shani (Saturn in H4 from Moon, ${satSign}), deliberate pacing around home and foundations.`;
  }

  // Tarabala (counting 1..27 from natal Moon Nakshatra to today's Moon Nakshatra modulo 9; Janma=Mixed)
  const transitMoonLon = inst[1 + 1 * 2];
  const dayNak = nakshatraOf(transitMoonLon);
  const countFromNatal = ((dayNak.index - natalMoonNakIdx + 27) % 27) + 1;
  const taraNumber = ((countFromNatal - 1) % 9) + 1;
  const taraName = TARA_NAMES[taraNumber - 1];
  const taraStatus: 'supportive' | 'mixed' | 'adverse' =
    FAVORABLE_TARAS.has(taraNumber)
      ? 'supportive'
      : taraNumber === 1
        ? 'mixed'
        : 'adverse';

  // Chandrabala (1,3,6,7,10,11 favorable; 8 is Chandrashtama)
  const chandraHouse = houseFromMoonByName.Moon;
  const chandraFavorable = [1, 3, 6, 7, 10, 11].includes(chandraHouse);

  // Compute all bisected upcoming slow ingresses & stations over next 450 days via transitEvents.ts
  const upcomingIngresses: DashaTransitionItem[] = [];
  const upcomingStations: DashaTransitionItem[] = [];
  if (params.includeSlowIngresses !== false) {
    const scanRes = await findSignIngressesInWindow({
      startJd: jdNow,
      endJd: jdNow + 450,
      planets: ['Jupiter', 'Saturn', 'Rahu', 'Ketu'],
      ayanamsa,
      nodeMode,
      latitude,
      longitude,
      ianaTimezone,
    });

    for (let idx = 0; idx < scanRes.ingresses.length; idx++) {
      const ing = scanRes.ingresses[idx];
      const hFromMoon = ((ing.toSignIndex - natalMoonSignIdx + 12) % 12) + 1;
      upcomingIngresses.push({
        id: `ing-${ing.planet}-${ing.toSignIndex}-${idx}`,
        title: `${ing.planet} ${ing.direction === 'retrograde_reentry' ? 'retrogrades into' : 'enters'} ${ing.toSignName}`,
        subtitle: `Slow planetary ingress into H${hFromMoon} from Moon`,
        dateLabel: formatEventDateLabel(ing.jdUt1, offsetMin, ianaTimezone),
        daysUntil: Math.max(0, Math.round(ing.jdUt1 - jdNow)),
        jd: ing.jdUt1,
      });
    }

    for (let idx = 0; idx < scanRes.stations.length; idx++) {
      const st = scanRes.stations[idx];
      upcomingStations.push({
        id: `stat-${st.planet}-${st.stationKind}-${idx}`,
        title: `${st.planet} turns ${st.stationKind === 'retrograde' ? 'Retrograde' : 'Direct'}`,
        subtitle: `At ${st.degreeInSign.toFixed(1)}° ${st.signName}`,
        dateLabel: formatEventDateLabel(st.jdUt1, offsetMin, ianaTimezone),
        daysUntil: Math.max(0, Math.round(st.jdUt1 - jdNow)),
        jd: st.jdUt1,
      });
    }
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
    saturnPhase: {
      kind: satPhaseKind,
      houseFromMoon: satHouseMoon,
      saturnSign: satSign,
      summary: sadeSummary,
    },
    tarabala: {
      dayNakshatra: dayNak.name,
      taraNumber,
      taraName,
      favorable: FAVORABLE_TARAS.has(taraNumber),
      status: taraStatus,
    },
    chandrabala: {
      transitMoonSign: signName(signIdxByName.Moon),
      houseFromNatalMoon: chandraHouse,
      favorable: chandraFavorable,
      isChandrashtama: chandraHouse === 8,
    },
    upcomingIngresses,
    upcomingStations,
  };
}
