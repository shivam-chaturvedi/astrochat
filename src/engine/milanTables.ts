import { getNaturalRelation } from './dignities';

/**
 * Pure classical Jyotish Ashtakoota, Manglik, and South Porutham tables.
 * Authored independently from classical texts (BPHS, Muhurta Chintamani,
 * Brihat Daivajna Ranjana / Saravali / B.V. Raman) with explicit regional
 * convention notes. Zero code copied from external repositories.
 */

export type YoniGender = 'M' | 'F';
export type GanaIdx = 0 | 1 | 2; // 0=Deva, 1=Manushya, 2=Rakshasa
export type NadiIdx = 0 | 1 | 2; // 0=Adi (Vata), 1=Madhya (Pitta), 2=Antya (Kapha)
export type RajjuBody = 'Pada' | 'Kati' | 'Nabhi' | 'Kanta' | 'Shira';
export type RajjuDir = 'Aroha' | 'Avaroha' | 'Apex';
export type VashyaCategory = 0 | 1 | 2 | 3 | 4; // 0=Chatushpada, 1=Manava, 2=Jalachara, 3=Vanachara, 4=Keeta

export const GANA_NAMES = ['Deva', 'Manushya', 'Rakshasa'] as const;
export const NADI_NAMES = ['Adi', 'Madhya', 'Antya'] as const;
export const VARNA_NAMES = ['Shudra', 'Vaishya', 'Kshatriya', 'Brahmin'] as const;
export const VASHYA_NAMES = [
  'Chatushpada',
  'Manava',
  'Jalachara',
  'Vanachara',
  'Keeta',
] as const;

export const TARA_NAMES = [
  'Janma',
  'Sampat',
  'Vipat',
  'Kshema',
  'Pratyari',
  'Sadhaka',
  'Vadha',
  'Mitra',
  'Ati-Mitra',
] as const;

// Inauspicious Tara remainders (1-based cycle 1..9): Vipat(3), Pratyari(5), Vadha(7)
export const BAD_TARA_REMAINDERS = new Set<number>([3, 5, 7]);

export const YONI_ANIMALS = [
  'Horse', // 0
  'Elephant', // 1
  'Sheep', // 2
  'Serpent', // 3
  'Dog', // 4
  'Cat', // 5
  'Rat', // 6
  'Cow', // 7
  'Buffalo', // 8
  'Tiger', // 9
  'Deer', // 10
  'Monkey', // 11
  'Mongoose', // 12
  'Lion', // 13
] as const;

// 7 classical North Indian sworn Yoni enemy pairs (0 points in Yoni matrix)
export const SWORN_YONI_ENEMIES: ReadonlyArray<readonly [number, number]> = [
  [0, 8], // Horse vs Buffalo
  [1, 13], // Elephant vs Lion
  [2, 11], // Sheep vs Monkey
  [3, 12], // Serpent vs Mongoose
  [4, 10], // Dog vs Deer
  [5, 6], // Cat vs Rat
  [7, 9], // Cow vs Tiger
];

// Additional South-tradition Yoni incompatibility (Serpent 3 vs Rat 6)
export const SOUTH_EXTRA_YONI_ENEMY: readonly [number, number] = [3, 6];

/**
 * Full 14x14 Muhurta Chintamani symmetric Yoni compatibility matrix (0..4).
 * Diagonal = 4 (same animal), sworn enemies = 0, neutral/friendly = 1..3.
 */
export const YONI_MATRIX: ReadonlyArray<ReadonlyArray<number>> = [
  [4, 2, 2, 3, 2, 2, 2, 1, 0, 1, 1, 3, 2, 1], // 0 Horse
  [2, 4, 3, 3, 2, 2, 2, 2, 3, 1, 2, 3, 2, 0], // 1 Elephant
  [2, 3, 4, 2, 1, 2, 1, 3, 3, 1, 2, 0, 3, 1], // 2 Sheep
  [3, 3, 2, 4, 2, 1, 1, 1, 1, 2, 2, 2, 0, 2], // 3 Serpent
  [2, 2, 1, 2, 4, 2, 1, 2, 2, 1, 0, 2, 1, 1], // 4 Dog
  [2, 2, 2, 1, 2, 4, 0, 2, 2, 1, 3, 3, 2, 1], // 5 Cat
  [2, 2, 1, 1, 1, 0, 4, 2, 2, 2, 2, 2, 1, 2], // 6 Rat
  [1, 2, 3, 1, 2, 2, 2, 4, 3, 0, 3, 2, 2, 1], // 7 Cow
  [0, 3, 3, 1, 2, 2, 2, 3, 4, 1, 2, 2, 2, 1], // 8 Buffalo
  [1, 1, 1, 2, 1, 1, 2, 0, 1, 4, 1, 1, 2, 1], // 9 Tiger
  [1, 2, 2, 2, 0, 3, 2, 3, 2, 1, 4, 2, 2, 1], // 10 Deer
  [3, 3, 0, 2, 2, 3, 2, 2, 2, 1, 2, 4, 3, 2], // 11 Monkey
  [2, 2, 3, 0, 1, 2, 1, 2, 2, 2, 2, 3, 4, 2], // 12 Mongoose
  [1, 0, 1, 2, 1, 1, 2, 1, 1, 1, 1, 2, 2, 4], // 13 Lion
];

export interface NakshatraMilanMeta {
  index: number; // 0..26
  name: string;
  yoniIndex: number; // 0..13
  yoniAnimal: string;
  yoniGender: YoniGender;
  gana: GanaIdx;
  nadi: NadiIdx;
  rajju: RajjuBody;
  rajjuDir: RajjuDir;
}

const RAW_NAK_SPEC: Array<
  [string, number, YoniGender, GanaIdx, NadiIdx, RajjuBody, RajjuDir]
> = [
  ['Ashwini', 0, 'M', 0, 0, 'Pada', 'Aroha'], // 0 (1)
  ['Bharani', 1, 'M', 1, 1, 'Kati', 'Aroha'], // 1 (2)
  ['Krittika', 2, 'F', 2, 2, 'Nabhi', 'Aroha'], // 2 (3)
  ['Rohini', 3, 'M', 1, 2, 'Kanta', 'Aroha'], // 3 (4)
  ['Mrigashira', 3, 'F', 0, 1, 'Shira', 'Apex'], // 4 (5)
  ['Ardra', 4, 'F', 1, 0, 'Kanta', 'Avaroha'], // 5 (6)
  ['Punarvasu', 5, 'F', 0, 0, 'Nabhi', 'Avaroha'], // 6 (7)
  ['Pushya', 2, 'M', 0, 1, 'Kati', 'Avaroha'], // 7 (8)
  ['Ashlesha', 5, 'M', 2, 2, 'Pada', 'Avaroha'], // 8 (9)
  ['Magha', 6, 'M', 2, 2, 'Pada', 'Aroha'], // 9 (10)
  ['Purva Phalguni', 6, 'F', 1, 1, 'Kati', 'Aroha'], // 10 (11)
  ['Uttara Phalguni', 7, 'M', 1, 0, 'Nabhi', 'Aroha'], // 11 (12)
  ['Hasta', 8, 'F', 0, 0, 'Kanta', 'Aroha'], // 12 (13)
  ['Chitra', 9, 'F', 2, 1, 'Shira', 'Apex'], // 13 (14)
  ['Swati', 8, 'M', 0, 2, 'Kanta', 'Avaroha'], // 14 (15)
  ['Vishakha', 9, 'M', 2, 2, 'Nabhi', 'Avaroha'], // 15 (16)
  ['Anuradha', 10, 'F', 0, 1, 'Kati', 'Avaroha'], // 16 (17)
  ['Jyeshtha', 10, 'M', 2, 0, 'Pada', 'Avaroha'], // 17 (18)
  ['Mula', 4, 'M', 2, 0, 'Pada', 'Aroha'], // 18 (19)
  ['Purva Ashadha', 11, 'M', 1, 1, 'Kati', 'Aroha'], // 19 (20)
  ['Uttara Ashadha', 12, 'M', 1, 2, 'Nabhi', 'Aroha'], // 20 (21)
  ['Shravana', 11, 'F', 0, 2, 'Kanta', 'Aroha'], // 21 (22)
  ['Dhanishta', 13, 'F', 2, 1, 'Shira', 'Apex'], // 22 (23)
  ['Shatabhisha', 0, 'F', 2, 0, 'Kanta', 'Avaroha'], // 23 (24)
  ['Purva Bhadrapada', 13, 'M', 1, 0, 'Nabhi', 'Avaroha'], // 24 (25)
  ['Uttara Bhadrapada', 7, 'F', 1, 1, 'Kati', 'Avaroha'], // 25 (26)
  ['Revati', 1, 'F', 0, 2, 'Pada', 'Avaroha'], // 26 (27)
];

export const NAKSHATRA_MILAN_META: ReadonlyArray<NakshatraMilanMeta> =
  RAW_NAK_SPEC.map((entry, index) => ({
    index,
    name: entry[0],
    yoniIndex: entry[1],
    yoniAnimal: YONI_ANIMALS[entry[1]],
    yoniGender: entry[2],
    gana: entry[3],
    nadi: entry[4],
    rajju: entry[5],
    rajjuDir: entry[6],
  }));

// Dual-sign Nakshatras (0-based): same Nakshatra spans two signs => eligible for N1 exemption
export const DUAL_SIGN_NAKSHATRA_INDICES = new Set<number>([
  2, // Krittika (Aries 26°40' - Taurus 10°00')
  4, // Mrigashira (Taurus 23°20' - Gemini 06°40')
  6, // Punarvasu (Gemini 20°00' - Cancer 03°20')
  11, // Uttara Phalguni (Leo 26°40' - Virgo 10°00')
  13, // Chitra (Virgo 23°20' - Libra 06°40')
  15, // Vishakha (Libra 20°00' - Scorpio 03°20')
  20, // Uttara Ashadha (Sagittarius 26°40' - Capricorn 10°00')
  22, // Dhanishta (Capricorn 23°20' - Aquarius 06°40')
  24, // Purva Bhadrapada (Aquarius 20°00' - Pisces 03°20')
]);

// Varna rank by Moon sign element: 3=Brahmin (Water), 2=Kshatriya (Fire), 1=Vaishya (Earth), 0=Shudra (Air)
export function getVarnaRankFromSign(signIndex: number): number {
  const s = ((signIndex % 12) + 12) % 12;
  const element = s % 4; // 0=Fire, 1=Earth, 2=Air, 3=Water
  if (element === 3) return 3; // Brahmin
  if (element === 0) return 2; // Kshatriya
  if (element === 1) return 1; // Vaishya
  return 0; // Shudra
}

/**
 * Floating-point 15.0° half-sign split on Sagittarius (8) and Capricorn (9):
 * - Chatushpada (0): Aries, Taurus, Sag >= 15.0, Cap < 15.0
 * - Manava/Dwipada (1): Gemini, Virgo, Libra, Sag < 15.0, Aquarius
 * - Jalachara (2): Cancer, Cap >= 15.0, Pisces
 * - Vanachara (3): Leo
 * - Keeta (4): Scorpio
 */
export function getVashyaCategory(
  signIndex: number,
  degInSignVal: number,
): VashyaCategory {
  const s = ((signIndex % 12) + 12) % 12;
  switch (s) {
    case 0: // Aries
    case 1: // Taurus
      return 0;
    case 2: // Gemini
    case 5: // Virgo
    case 6: // Libra
    case 10: // Aquarius
      return 1;
    case 3: // Cancer
    case 11: // Pisces
      return 2;
    case 4: // Leo
      return 3;
    case 7: // Scorpio
      return 4;
    case 8: // Sagittarius: 0..<15 Manava, 15..<30 Chatushpada
      return degInSignVal < 15.0 ? 1 : 0;
    case 9: // Capricorn: 0..<15 Chatushpada, 15..<30 Jalachara
      return degInSignVal < 15.0 ? 0 : 2;
    default:
      return 1;
  }
}

// Adopted default Vashya matrix (Bride rows x Groom cols — mainstream AstroYogi / DrikPanchang)
export const VASHYA_MATRIX_ASTROYOGI: ReadonlyArray<ReadonlyArray<number>> = [
  [2.0, 1.0, 1.0, 1.5, 1.0], // Bride Chatushpada (0)
  [1.0, 2.0, 1.5, 0.0, 1.0], // Bride Manava (1)
  [1.0, 1.5, 2.0, 1.0, 1.0], // Bride Jalachara (2)
  [0.0, 0.0, 0.0, 2.0, 0.0], // Bride Vanachara (3)
  [1.0, 1.0, 1.0, 0.0, 2.0], // Bride Keeta (4)
];

// Regional Saravali variant (also PyJHora default VasiyaArray)
export const VASHYA_MATRIX_SARAVALI: ReadonlyArray<ReadonlyArray<number>> = [
  [2.0, 0.5, 1.0, 0.0, 2.0],
  [0.5, 2.0, 0.0, 0.0, 0.0],
  [1.0, 0.0, 2.0, 2.0, 2.0],
  [0.0, 0.0, 2.0, 2.0, 0.0],
  [1.0, 0.0, 1.0, 0.0, 2.0],
];

// 7 planets in published Maitri table order
export const GRAHA_MAITRI_PLANETS = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
] as const;

/**
 * Programmatic Graha Maitri score (0..5) derived from Naisargika Maitri in dignities.ts:
 * same=5, F+F=5, F+N=4, N+N=3, F+E=1, N+E=0.5, E+E=0.
 */
export function computeGrahaMaitriScore(lordA: string, lordB: string): number {
  if (lordA === lordB) return 5;
  const relAB = getNaturalRelation(lordA, lordB);
  const relBA = getNaturalRelation(lordB, lordA);
  if (relAB === 'Friend' && relBA === 'Friend') return 5;
  if (
    (relAB === 'Friend' && relBA === 'Neutral') ||
    (relAB === 'Neutral' && relBA === 'Friend')
  ) {
    return 4;
  }
  if (relAB === 'Neutral' && relBA === 'Neutral') return 3;
  if (
    (relAB === 'Friend' && relBA === 'Enemy') ||
    (relAB === 'Enemy' && relBA === 'Friend')
  ) {
    return 1;
  }
  if (
    (relAB === 'Neutral' && relBA === 'Enemy') ||
    (relAB === 'Enemy' && relBA === 'Neutral')
  ) {
    return 0.5;
  }
  return 0;
}

export const GRAHA_MAITRI_MATRIX: ReadonlyArray<ReadonlyArray<number>> =
  GRAHA_MAITRI_PLANETS.map(p1 =>
    GRAHA_MAITRI_PLANETS.map(p2 => computeGrahaMaitriScore(p1, p2)),
  );

// Directional Gana matrix (Bride rows x Groom cols: 0=Deva, 1=Manushya, 2=Rakshasa)
export const GANA_DIRECTIONAL_MATRIX: ReadonlyArray<ReadonlyArray<number>> = [
  [6, 6, 0], // Bride Deva
  [5, 6, 0], // Bride Manushya
  [1, 0, 6], // Bride Rakshasa
];

/**
 * Classical mutual Vedha pairs (0-based nakshatra indices; 1-based sums are 19, 28, or 37):
 * 1<->18, 2<->17, 3<->16, 4<->15, 6<->22, 7<->21, 8<->20, 9<->19,
 * 10<->27, 11<->26, 12<->25, 13<->24, plus triad 5 (Mrigashira), 14 (Chitra), 23 (Dhanishta).
 */
export const VEDHA_MUTUAL_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 17],
  [1, 16],
  [2, 15],
  [3, 14],
  [5, 21],
  [6, 20],
  [7, 19],
  [8, 18],
  [9, 26],
  [10, 25],
  [11, 24],
  [12, 23],
];
export const VEDHA_SHIRA_TRIAD: readonly [number, number, number] = [4, 13, 22];

export function isVedhaObstructed(nakA: number, nakB: number): boolean {
  if (
    VEDHA_SHIRA_TRIAD.includes(nakA) &&
    VEDHA_SHIRA_TRIAD.includes(nakB) &&
    nakA !== nakB
  ) {
    return true;
  }
  return VEDHA_MUTUAL_PAIRS.some(
    ([x, y]) => (x === nakA && y === nakB) || (x === nakB && y === nakA),
  );
}

// Classical B.V. Raman / Saravali (house, signIndex) Kuja Dosha exemptions
export const KUJA_HOUSE_SIGN_EXEMPTIONS: ReadonlyArray<{
  house: number;
  signIndex: number;
  label: string;
}> = [
  { house: 1, signIndex: 0, label: 'H1 in Aries (Mesha)' },
  { house: 1, signIndex: 4, label: 'H1 in Leo (Simha)' },
  { house: 1, signIndex: 10, label: 'H1 in Aquarius (Kumbha)' },
  { house: 2, signIndex: 2, label: 'H2 in Gemini (Mithuna)' },
  { house: 2, signIndex: 5, label: 'H2 in Virgo (Kanya)' },
  { house: 4, signIndex: 0, label: 'H4 in Aries (Mesha)' },
  { house: 4, signIndex: 7, label: 'H4 in Scorpio (Vrishchika)' },
  { house: 7, signIndex: 3, label: 'H7 in Cancer (Karkataka)' },
  { house: 7, signIndex: 9, label: 'H7 in Capricorn (Makara)' },
  { house: 8, signIndex: 8, label: 'H8 in Sagittarius (Dhanu)' },
  { house: 8, signIndex: 11, label: 'H8 in Pisces (Meena)' },
  { house: 12, signIndex: 1, label: 'H12 in Taurus (Vrishabha)' },
  { house: 12, signIndex: 6, label: 'H12 in Libra (Tula)' },
];

export const KUJA_HOUSES_FULL = new Set<number>([1, 2, 4, 7, 8, 12]);
export const KUJA_HOUSES_NO_H2 = new Set<number>([1, 4, 7, 8, 12]);

// South Indian 10-Porutham lookup sets (verified cleanly against oracle in Phase 8)
export const SOUTH_DINA_GOOD_COUNTS = new Set<number>([
  2, 4, 6, 8, 9, 11, 13, 15, 18, 20, 24, 26,
]);
export const SOUTH_DINA_PARTIAL_COUNTS = new Set<number>([1, 17, 22, 27]);
export const SOUTH_MAHENDRA_COUNTS = new Set<number>([
  4, 7, 10, 13, 16, 19, 22, 25,
]);
// Tamil classical Vasya sign map (Bride sign 0..11 -> compatible Groom sign indices)
export const SOUTH_VASYA_MAP: Readonly<Record<number, ReadonlyArray<number>>> = {
  0: [4, 7], // Aries -> Leo, Scorpio
  1: [3, 6], // Taurus -> Cancer, Libra
  2: [5], // Gemini -> Virgo
  3: [7, 8], // Cancer -> Scorpio, Sagittarius
  4: [6], // Leo -> Libra
  5: [2, 11], // Virgo -> Gemini, Pisces
  6: [5, 9], // Libra -> Virgo, Capricorn
  7: [3], // Scorpio -> Cancer
  8: [11], // Sagittarius -> Pisces
  9: [0, 10], // Capricorn -> Aries, Aquarius
  10: [0], // Aquarius -> Aries
  11: [9], // Pisces -> Capricorn
};
