import { AyanamsaSystem, BirthTimeConfidence, VargaMethod } from '../types/astro';

export const SIGNS = [
  'Aries',
  'Taurus',
  'Gemini',
  'Cancer',
  'Leo',
  'Virgo',
  'Libra',
  'Scorpio',
  'Sagittarius',
  'Capricorn',
  'Aquarius',
  'Pisces',
] as const;

export const SIGN_ABBR = [
  'Ar',
  'Ta',
  'Ge',
  'Cn',
  'Le',
  'Vi',
  'Li',
  'Sc',
  'Sg',
  'Cp',
  'Aq',
  'Pi',
] as const;

export const SIGN_LORDS = [
  'Mars',
  'Venus',
  'Mercury',
  'Moon',
  'Sun',
  'Mercury',
  'Venus',
  'Mars',
  'Jupiter',
  'Saturn',
  'Saturn',
  'Jupiter',
] as const;

export const SIGN_MODALITY: Array<'Movable' | 'Fixed' | 'Dual'> = [
  'Movable',
  'Fixed',
  'Dual',
  'Movable',
  'Fixed',
  'Dual',
  'Movable',
  'Fixed',
  'Dual',
  'Movable',
  'Fixed',
  'Dual',
];

export const PLANET_NAMES = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
] as const;

export const PLANET_ABBR: Record<string, string> = {
  Sun: 'Su',
  Moon: 'Mo',
  Mars: 'Ma',
  Mercury: 'Me',
  Jupiter: 'Ju',
  Venus: 'Ve',
  Saturn: 'Sa',
  Rahu: 'Ra',
  Ketu: 'Ke',
  Uranus: 'Ur',
  Neptune: 'Ne',
  Pluto: 'Pl',
};

export const NAKSHATRAS = [
  'Ashwini',
  'Bharani',
  'Krittika',
  'Rohini',
  'Mrigashira',
  'Ardra',
  'Punarvasu',
  'Pushya',
  'Ashlesha',
  'Magha',
  'Purva Phalguni',
  'Uttara Phalguni',
  'Hasta',
  'Chitra',
  'Swati',
  'Vishakha',
  'Anuradha',
  'Jyeshtha',
  'Mula',
  'Purva Ashadha',
  'Uttara Ashadha',
  'Shravana',
  'Dhanishta',
  'Shatabhisha',
  'Purva Bhadrapada',
  'Uttara Bhadrapada',
  'Revati',
] as const;

export const NAKSHATRA_LORDS = [
  'Ketu',
  'Venus',
  'Sun',
  'Moon',
  'Mars',
  'Rahu',
  'Jupiter',
  'Saturn',
  'Mercury',
  'Ketu',
  'Venus',
  'Sun',
  'Moon',
  'Mars',
  'Rahu',
  'Jupiter',
  'Saturn',
  'Mercury',
  'Ketu',
  'Venus',
  'Sun',
  'Moon',
  'Mars',
  'Rahu',
  'Jupiter',
  'Saturn',
  'Mercury',
] as const;

export const VIMSHOTTARI_ORDER = [
  'Ketu',
  'Venus',
  'Sun',
  'Moon',
  'Mars',
  'Rahu',
  'Jupiter',
  'Saturn',
  'Mercury',
] as const;

export const VIMSHOTTARI_YEARS: Record<string, number> = {
  Ketu: 7,
  Venus: 20,
  Sun: 6,
  Moon: 10,
  Mars: 7,
  Rahu: 18,
  Jupiter: 16,
  Saturn: 19,
  Mercury: 17,
};

export const TITHI_NAMES = [
  'Shukla Pratipada',
  'Shukla Dwitiya',
  'Shukla Tritiya',
  'Shukla Chaturthi',
  'Shukla Panchami',
  'Shukla Shashthi',
  'Shukla Saptami',
  'Shukla Ashtami',
  'Shukla Navami',
  'Shukla Dashami',
  'Shukla Ekadashi',
  'Shukla Dwadashi',
  'Shukla Trayodashi',
  'Shukla Chaturdashi',
  'Purnima',
  'Krishna Pratipada',
  'Krishna Dwitiya',
  'Krishna Tritiya',
  'Krishna Chaturthi',
  'Krishna Panchami',
  'Krishna Shashthi',
  'Krishna Saptami',
  'Krishna Ashtami',
  'Krishna Navami',
  'Krishna Dashami',
  'Krishna Ekadashi',
  'Krishna Dwadashi',
  'Krishna Trayodashi',
  'Krishna Chaturdashi',
  'Amavasya',
] as const;

export const NITYA_YOGA_NAMES = [
  'Vishkambha',
  'Priti',
  'Ayushman',
  'Saubhagya',
  'Shobhana',
  'Atiganda',
  'Sukarma',
  'Dhriti',
  'Shoola',
  'Ganda',
  'Vriddhi',
  'Dhruva',
  'Vyaghata',
  'Harshana',
  'Vajra',
  'Siddhi',
  'Vyatipata',
  'Variyan',
  'Parigha',
  'Shiva',
  'Siddha',
  'Sadhya',
  'Shubha',
  'Shukla',
  'Brahma',
  'Indra',
  'Vaidhriti',
] as const;

export const VARA_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const VARA_LORDS = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
] as const;

export const CLASSICAL_PARASHARA_VARGAS = new Set<number>([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 20, 24, 27, 30, 40, 45, 60,
]);

export const ALL_D1_TO_D60_ITEMS: Array<{
  id: string;
  varga: number;
  title: string;
  purpose: string;
  classical: boolean;
}> = Array.from({ length: 60 }, (_, idx) => {
  const n = idx + 1;
  const meta: Record<number, { title: string; purpose: string }> = {
    1: { title: 'D1 · Rashi Chart', purpose: 'Core life path, physique & Lagna' },
    2: { title: 'D2 · Hora', purpose: 'Wealth, resources & liquidity' },
    3: { title: 'D3 · Drekkana', purpose: 'Siblings, courage & initiative' },
    4: { title: 'D4 · Chaturthamsa', purpose: 'Property, home & fixed assets' },
    5: { title: 'D5 · Panchamsa', purpose: 'Fame, authority & spiritual merit' },
    6: { title: 'D6 · Shashthamsa', purpose: 'Health, resilience & obstacles' },
    7: { title: 'D7 · Saptamsa', purpose: 'Children, lineage & creative fruit' },
    8: { title: 'D8 · Ashtamsa', purpose: 'Longevity, crises & sudden shifts' },
    9: { title: 'D9 · Navamsa', purpose: 'Marriage, dharma & inner strength' },
    10: { title: 'D10 · Dasamsa', purpose: 'Career, karma & public standing' },
    11: { title: 'D11 · Rudramsa', purpose: 'Gains, conflicts & breakthroughs' },
    12: { title: 'D12 · Dwadasamsa', purpose: 'Parents, ancestry & heritage' },
    16: { title: 'D16 · Shodasamsa', purpose: 'Vehicles, comforts & inner joy' },
    20: { title: 'D20 · Vimsamsa', purpose: 'Spiritual devotion & upasana' },
    24: { title: 'D24 · Chaturvimsamsa', purpose: 'Education, scholarship & skill' },
    27: { title: 'D27 · Saptavimsamsa', purpose: 'Physical & mental stamina' },
    30: { title: 'D30 · Trimsamsa', purpose: 'Adversity, doshas & hidden trials' },
    40: { title: 'D40 · Khavedamsa', purpose: 'Maternal lineage & auspiciousness' },
    45: { title: 'D45 · Akshavedamsa', purpose: 'Paternal lineage & character' },
    60: { title: 'D60 · Shashtiamsa', purpose: 'Subtle karmic root & twin differentiation' },
  };
  const classical = CLASSICAL_PARASHARA_VARGAS.has(n);
  const found = meta[n];
  return {
    id: `D${n}`,
    varga: n,
    title: found ? found.title : `D${n} · Division ${n}`,
    purpose: found
      ? found.purpose
      : 'Extended Parivritti harmonic division (non-BPHS)',
    classical,
  };
});

export const HOUSE_MEANINGS: Record<number, { topic: string; summary: string }> = {
  1: { topic: 'Self, Body & Vitality', summary: 'Personality, temperament, health foundation, and overall life direction.' },
  2: { topic: 'Wealth, Speech & Family', summary: 'Accumulated savings, voice, early family environment, and food habits.' },
  3: { topic: 'Courage, Siblings & Effort', summary: 'Self-effort, communication, short travels, siblings, and artistic skills.' },
  4: { topic: 'Home, Mother & Peace', summary: 'Inner contentment, maternal bond, real estate, vehicles, and education.' },
  5: { topic: 'Intellect, Children & Merit', summary: 'Creativity, romance, children, speculative insight, and past-life merit.' },
  6: { topic: 'Health, Service & Rivals', summary: 'Daily routine, service, immunity against illness, debts, and competition.' },
  7: { topic: 'Marriage & Partnerships', summary: 'Spouse, committed partnerships, diplomacy, and public-facing agreements.' },
  8: { topic: 'Transformation & Longevity', summary: 'Deep research, shared assets, occult insight, inheritance, and sudden shifts.' },
  9: { topic: 'Dharma, Fortune & Mentors', summary: 'Higher wisdom, long journeys, father, grace, and ethical compass.' },
  10: { topic: 'Career, Action & Status', summary: 'Profession, reputation, leadership, public achievement, and karmic impact.' },
  11: { topic: 'Gains, Networks & Goals', summary: 'Income flows, elder siblings, influential circles, and fulfilled ambitions.' },
  12: { topic: 'Release, Foreign & Rest', summary: 'Expenditure, solitude, sleep, foreign residence, and spiritual liberation.' },
};

export const AYANAMSA_CODES: Record<AyanamsaSystem, number> = {
  lahiri: 1, // SE_SIDM_LAHIRI
  raman: 3,  // SE_SIDM_RAMAN
  kp: 5,     // SE_SIDM_KRISHNAMURTI
};

export const CONFIDENCE_TO_MINUTES: Record<BirthTimeConfidence, number> = {
  exact: 1,
  '5m': 5,
  '15m': 15,
  unknown: 720,
};

export const DEFAULT_VARGA_METHOD: VargaMethod = 'classical';

export const AI_CONVERSATION_LIMIT = 40;
