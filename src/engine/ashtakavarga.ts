import { AshtakavargaMatrix, PlanetPosition } from '../types/astro';

// Classical Prastaraka 8-part Kakshya lord order per 3°45' (3.75°) division of each 30° sign:
// Saturn (0..3°45'), Jupiter, Mars, Sun, Venus, Mercury, Moon, Lagna (26°15'..30°)
export const KAKSHYA_LORDS = [
  'Saturn',
  'Jupiter',
  'Mars',
  'Sun',
  'Venus',
  'Mercury',
  'Moon',
  'Lagna',
] as const;

const KAKSHYA_BIT_INDEX: Record<string, number> = {
  Saturn: 0,
  Jupiter: 1,
  Mars: 2,
  Sun: 3,
  Venus: 4,
  Mercury: 5,
  Moon: 6,
  Lagna: 7,
};

// Classical BPHS Bhinnashtakavarga auspicious house offsets (1-based from each donor planet & Lagna)
// Total sum across all 7 planets: 48 + 49 + 39 + 54 + 56 + 52 + 39 = 337
const BAV_TABLES: Record<string, Record<string, number[]>> = {
  Sun: {
    Sun: [1, 2, 4, 7, 8, 9, 10, 11],
    Moon: [3, 6, 10, 11],
    Mars: [1, 2, 4, 7, 8, 9, 10, 11],
    Mercury: [3, 5, 6, 9, 10, 11, 12],
    Jupiter: [5, 6, 9, 11],
    Venus: [6, 7, 12],
    Saturn: [1, 2, 4, 7, 8, 9, 10, 11],
    Lagna: [3, 4, 6, 10, 11, 12],
  },
  Moon: {
    Sun: [3, 6, 7, 8, 10, 11],
    Moon: [1, 3, 6, 7, 10, 11],
    Mars: [2, 3, 5, 6, 9, 10, 11],
    Mercury: [1, 3, 4, 5, 7, 8, 10, 11],
    Jupiter: [1, 4, 7, 8, 10, 11, 12],
    Venus: [3, 4, 5, 7, 9, 10, 11],
    Saturn: [3, 5, 6, 11],
    Lagna: [3, 6, 10, 11],
  },
  Mars: {
    Sun: [3, 5, 6, 10, 11],
    Moon: [3, 6, 11],
    Mars: [1, 2, 4, 7, 8, 10, 11],
    Mercury: [3, 5, 6, 11],
    Jupiter: [6, 10, 11, 12],
    Venus: [6, 8, 11, 12],
    Saturn: [1, 4, 7, 8, 9, 10, 11],
    Lagna: [1, 3, 6, 10, 11],
  },
  Mercury: {
    Sun: [5, 6, 9, 11, 12],
    Moon: [2, 4, 6, 8, 10, 11],
    Mars: [1, 2, 4, 7, 8, 9, 10, 11],
    Mercury: [1, 3, 5, 6, 9, 10, 11, 12],
    Jupiter: [6, 8, 11, 12],
    Venus: [1, 2, 3, 4, 5, 8, 9, 11],
    Saturn: [1, 2, 4, 7, 8, 9, 10, 11],
    Lagna: [1, 2, 4, 6, 8, 10, 11],
  },
  Jupiter: {
    Sun: [1, 2, 3, 4, 7, 8, 9, 10, 11],
    Moon: [2, 5, 7, 9, 11],
    Mars: [1, 2, 4, 7, 8, 10, 11],
    Mercury: [1, 2, 4, 5, 6, 9, 10, 11],
    Jupiter: [1, 2, 3, 4, 7, 8, 10, 11],
    Venus: [2, 5, 6, 9, 10, 11],
    Saturn: [3, 5, 6, 12],
    Lagna: [1, 2, 4, 5, 6, 7, 9, 10, 11],
  },
  Venus: {
    Sun: [8, 11, 12],
    Moon: [1, 2, 3, 4, 5, 8, 9, 11, 12],
    Mars: [3, 5, 6, 9, 11, 12],
    Mercury: [3, 5, 6, 9, 11],
    Jupiter: [5, 8, 9, 10, 11],
    Venus: [1, 2, 3, 4, 5, 8, 9, 10, 11],
    Saturn: [3, 4, 5, 8, 9, 10, 11],
    Lagna: [1, 2, 3, 4, 5, 8, 9, 11],
  },
  Saturn: {
    Sun: [1, 2, 4, 7, 8, 10, 11],
    Moon: [3, 6, 11],
    Mars: [3, 5, 6, 10, 11, 12],
    Mercury: [6, 8, 9, 10, 11, 12],
    Jupiter: [5, 6, 11, 12],
    Venus: [6, 11, 12],
    Saturn: [3, 5, 6, 11],
    Lagna: [1, 3, 4, 6, 10, 11],
  },
};

function applyTrikonaShodhana(arr: number[]): number[] {
  const out = [...arr];
  // Four elemental trines: Fire (0,4,8), Earth (1,5,9), Air (2,6,10), Water (3,7,11)
  for (let start = 0; start < 4; start++) {
    const idxs = [start, start + 4, start + 8];
    const minVal = Math.min(out[idxs[0]], out[idxs[1]], out[idxs[2]]);
    if (minVal > 0) {
      out[idxs[0]] -= minVal;
      out[idxs[1]] -= minVal;
      out[idxs[2]] -= minVal;
    }
  }
  return out;
}

function applyEkadhipatyaShodhana(
  arr: number[],
  occupiedSigns: Set<number>,
): number[] {
  const out = [...arr];
  // Dual-lord sign pairs: Mars (0,7), Venus (1,6), Mercury (2,5), Jupiter (8,11), Saturn (9,10)
  const pairs: Array<[number, number]> = [
    [0, 7],
    [1, 6],
    [2, 5],
    [8, 11],
    [9, 10],
  ];
  for (const [a, b] of pairs) {
    const occA = occupiedSigns.has(a);
    const occB = occupiedSigns.has(b);
    if (occA && occB) continue;
    if (!occA && !occB) {
      const m = Math.min(out[a], out[b]);
      out[a] -= m;
      out[b] -= m;
    } else if (occA && !occB && out[b] > out[a]) {
      out[b] = out[a];
    } else if (!occA && occB && out[a] > out[b]) {
      out[a] = out[b];
    }
  }
  return out;
}

export function computeAshtakavarga(
  planets: PlanetPosition[],
  lagnaSignIdx: number,
): AshtakavargaMatrix {
  const donorSign: Record<string, number> = { Lagna: lagnaSignIdx };
  const occupiedSigns = new Set<number>();
  for (const p of planets) {
    donorSign[p.name] = p.signIndex;
    if (BAV_TABLES[p.name]) occupiedSigns.add(p.signIndex);
  }

  const bav: Record<string, number[]> = {};
  const bavDonorMasks: Record<string, number[]> = {};
  const trikonaReduced: Record<string, number[]> = {};
  const ekadhipatyaReduced: Record<string, number[]> = {};
  const sav = new Array<number>(12).fill(0);

  for (const planetKey of Object.keys(BAV_TABLES)) {
    const counts = new Array<number>(12).fill(0);
    const masks = new Array<number>(12).fill(0);
    const donors = BAV_TABLES[planetKey];
    for (const [donor, offsets] of Object.entries(donors)) {
      const dSign = donorSign[donor] ?? 0;
      const bit = KAKSHYA_BIT_INDEX[donor];
      for (const offset of offsets) {
        const targetSign = (dSign + offset - 1) % 12;
        counts[targetSign] += 1;
        sav[targetSign] += 1;
        if (bit !== undefined) {
          masks[targetSign] |= 1 << bit;
        }
      }
    }
    bav[planetKey] = counts;
    bavDonorMasks[planetKey] = masks;
    const tRed = applyTrikonaShodhana(counts);
    trikonaReduced[planetKey] = tRed;
    ekadhipatyaReduced[planetKey] = applyEkadhipatyaShodhana(tRed, occupiedSigns);
  }

  const savByHouse = Array.from(
    { length: 12 },
    (_, hIdx) => sav[(lagnaSignIdx + hIdx) % 12],
  );

  let strongestSignIndex = 0;
  let weakestSignIndex = 0;
  for (let i = 1; i < 12; i++) {
    if (sav[i] > sav[strongestSignIndex]) strongestSignIndex = i;
    if (sav[i] < sav[weakestSignIndex]) weakestSignIndex = i;
  }

  return {
    bav,
    bavDonorMasks,
    sav,
    savByHouse,
    trikonaReduced,
    ekadhipatyaReduced,
    strongestSignIndex,
    weakestSignIndex,
  };
}

export function getKakshyaStatus(
  matrix: AshtakavargaMatrix | undefined,
  planet: string,
  signIndex: number,
  degInSign: number,
): { kakshyaIndex: number; kakshyaLord: string; hasBindu: boolean } | null {
  const kIdx = Math.min(7, Math.max(0, Math.floor(degInSign / 3.75)));
  const lord = KAKSHYA_LORDS[kIdx];
  const mask = matrix?.bavDonorMasks?.[planet]?.[signIndex];
  if (mask === undefined) {
    return null;
  }
  return {
    kakshyaIndex: kIdx,
    kakshyaLord: lord,
    hasBindu: (mask & (1 << kIdx)) !== 0,
  };
}
