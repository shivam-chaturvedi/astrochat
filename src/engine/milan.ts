import { NAKSHATRA_LORDS, SIGN_LORDS } from '../data/astroConstants';
import {
  AshtakootaItem,
  BirthTimeConfidence,
  MilanComparisonResult,
  PlanetPosition,
  TagTone,
} from '../types/astro';
import { nakshatraOf } from './core';
import { getNaturalRelation } from './dignities';

// Nakshatra (0..26) Ashtakoota attribute mappings from BPHS / Muhurta Chintamani
const YONI_INDEX = [
  0, 1, 2, 3, 3, 4, 5, 2, 5, 6, 6, 7, 8, 9, 8, 9, 10, 10, 4, 11, 12, 11, 13, 0, 13, 7, 1,
];
const YONI_NAMES = [
  'Ashwa (Horse)',
  'Gaja (Elephant)',
  'Mesha (Sheep)',
  'Sarpa (Serpent)',
  'Shwana (Dog)',
  'Marjara (Cat)',
  'Mushaka (Rat)',
  'Gau (Cow)',
  'Mahisha (Buffalo)',
  'Vyaghra (Tiger)',
  'Mriga (Deer)',
  'Vanara (Monkey)',
  'Nakula (Mongoose)',
  'Simha (Lion)',
];
const ENEMY_YONI_PAIRS = new Set([
  '0-8', '8-0', '1-13', '13-1', '2-11', '11-2', '3-12', '12-3',
  '4-10', '10-4', '5-6', '6-5', '7-9', '9-7',
]);

// Gana: 0=Deva, 1=Manushya, 2=Rakshasa
const GANA_MAP = [
  0, 1, 2, 1, 0, 1, 0, 0, 2, 2, 1, 1, 0, 2, 0, 2, 0, 2, 2, 1, 1, 0, 2, 2, 1, 1, 0,
];
const GANA_NAMES = ['Deva', 'Manushya', 'Rakshasa'];

// Nadi: 0=Adi, 1=Madhya, 2=Antya
const NADI_MAP = [
  0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2,
];
const NADI_NAMES = ['Adi', 'Madhya', 'Antya'];

// Varna rank by Rashi (0=Ar..11=Pi): Brahmin(3): Cancer(3),Scorpio(7),Pisces(11); Kshatriya(2): Ar(0),Le(4),Sg(8); Vaishya(1): Ta(1),Vi(5),Cp(9); Shudra(0): Ge(2),Li(6),Aq(10)
function varnaOfSign(signIdx: number): { rank: number; label: string } {
  const m = signIdx % 4;
  if (m === 3) return { rank: 3, label: 'Brahmin' };
  if (m === 0) return { rank: 2, label: 'Kshatriya' };
  if (m === 1) return { rank: 1, label: 'Vaishya' };
  return { rank: 0, label: 'Shudra' };
}

function vashyaCategory(signIdx: number, moonDegInSign: number): number {
  // 0=Chatushpada (Quadruped), 1=Dwipada (Human), 2=Jalachara (Water), 3=Vanachara (Leo), 4=Keeta (Scorpio)
  if (signIdx === 0 || signIdx === 1 || (signIdx === 8 && moonDegInSign >= 15) || (signIdx === 9 && moonDegInSign < 15)) {
    return 0;
  }
  if (signIdx === 2 || signIdx === 5 || signIdx === 6 || (signIdx === 8 && moonDegInSign < 15) || signIdx === 10) {
    return 1;
  }
  if (signIdx === 3 || (signIdx === 9 && moonDegInSign >= 15) || signIdx === 11) {
    return 2;
  }
  if (signIdx === 4) return 3;
  return 4; // Scorpio
}
const VASHYA_NAMES = ['Chatushpada', 'Dwipada', 'Jalachara', 'Vanachara', 'Keeta'];

function kujaHousesStatus(planets: PlanetPosition[]) {
  const mars = planets.find(p => p.name === 'Mars');
  const moon = planets.find(p => p.name === 'Moon');
  const venus = planets.find(p => p.name === 'Venus');
  if (!mars || !moon || !venus) return { active: false, label: 'Unknown', houseLagna: 0 };
  const bad = new Set([1, 2, 4, 7, 8, 12]);
  const hLagna = mars.house;
  const hMoon = ((mars.signIndex - moon.signIndex + 12) % 12) + 1;
  const inLagna = bad.has(hLagna);
  const exempt =
    mars.signIndex === 0 ||
    mars.signIndex === 7 ||
    mars.signIndex === 9 ||
    planets.some(p => p.name === 'Jupiter' && p.signIndex === mars.signIndex);
  const active = inLagna && !exempt;
  return {
    active,
    label: active
      ? `Manglik (Mars in H${hLagna})`
      : inLagna
        ? `Cancelled Manglik (H${hLagna})`
        : `Non-Manglik (H${hLagna}, Moon H${hMoon})`,
    houseLagna: hLagna,
  };
}

export function computeKundliMilan(params: {
  person1Name: string;
  person1Planets: PlanetPosition[];
  person1LagnaSignIdx: number;
  person1Confidence?: BirthTimeConfidence;
  person1ActiveMdEndJd: number;
  person2Name: string;
  person2Planets: PlanetPosition[];
  person2LagnaSignIdx: number;
  person2Confidence?: BirthTimeConfidence;
  person2ActiveMdEndJd: number;
}): MilanComparisonResult {
  const p1Moon = params.person1Planets.find(p => p.name === 'Moon')!;
  const p2Moon = params.person2Planets.find(p => p.name === 'Moon')!;

  const n1 = nakshatraOf(p1Moon.lon);
  const n2 = nakshatraOf(p2Moon.lon);
  const s1 = p1Moon.signIndex;
  const s2 = p2Moon.signIndex;

  // 1. Varna (max 1) — Groom/P2 >= Bride/P1 checked symmetrically for secular balance? Standard convention checks P1=Bride, P2=Groom or general compatibility: we score 1 when Varna ranks match or align (P2 >= P1 or identical).
  const v1 = varnaOfSign(s1);
  const v2 = varnaOfSign(s2);
  const varnaScore = v2.rank >= v1.rank ? 1 : 0;

  // 2. Vashya (max 2)
  const va1 = vashyaCategory(s1, p1Moon.degree);
  const va2 = vashyaCategory(s2, p2Moon.degree);
  const vashyaScore =
    va1 === va2
      ? 2
      : (va1 === 1 && va2 === 0) || (va2 === 1 && va1 === 0)
        ? 1
        : (va1 === 4 || va2 === 4) && va1 !== va2
          ? 0.5
          : 1;

  // 3. Tara (max 3)
  const tForward = ((((n2.index - n1.index + 27) % 27) + 1) - 1) % 9 + 1;
  const tBackward = ((((n1.index - n2.index + 27) % 27) + 1) - 1) % 9 + 1;
  const inauspiciousTaras = new Set([3, 5, 7]);
  const fBad = inauspiciousTaras.has(tForward);
  const bBad = inauspiciousTaras.has(tBackward);
  const taraScore = !fBad && !bBad ? 3 : !fBad || !bBad ? 1.5 : 0;

  // 4. Yoni (max 4)
  const y1 = YONI_INDEX[n1.index];
  const y2 = YONI_INDEX[n2.index];
  const yoniScore =
    y1 === y2 ? 4 : ENEMY_YONI_PAIRS.has(`${y1}-${y2}`) ? 0 : 2.5;

  // 5. Graha Maitri (max 5)
  const l1 = SIGN_LORDS[s1];
  const l2 = SIGN_LORDS[s2];
  const r12 = getNaturalRelation(l1, l2);
  const r21 = getNaturalRelation(l2, l1);
  let maitriScore = 0.5;
  if (l1 === l2 || (r12 === 'Friend' && r21 === 'Friend')) maitriScore = 5;
  else if (
    (r12 === 'Friend' && r21 === 'Neutral') ||
    (r21 === 'Friend' && r12 === 'Neutral')
  )
    maitriScore = 4;
  else if (r12 === 'Neutral' && r21 === 'Neutral') maitriScore = 3;
  else if (
    (r12 === 'Friend' && r21 === 'Enemy') ||
    (r21 === 'Friend' && r12 === 'Enemy')
  )
    maitriScore = 1;
  else if (r12 === 'Enemy' && r21 === 'Enemy') maitriScore = 0;

  // 6. Gana (max 6)
  const g1 = GANA_MAP[n1.index];
  const g2 = GANA_MAP[n2.index];
  let ganaScore = 0;
  if (g1 === g2) ganaScore = 6;
  else if ((g1 === 0 && g2 === 1) || (g1 === 1 && g2 === 0)) ganaScore = 6;
  else if ((g1 === 0 && g2 === 2) || (g1 === 2 && g2 === 0)) ganaScore = 1;
  else ganaScore = 0; // Manushya + Rakshasa

  // 7. Bhakoot (max 7) with classical cancellations (Same Moon Sign Lord OR Graha Maitri >= 4)
  const diff12 = ((s2 - s1 + 12) % 12) + 1;
  const diff21 = ((s1 - s2 + 12) % 12) + 1;
  const badBhakoot =
    (diff12 === 2 && diff21 === 12) ||
    (diff12 === 12 && diff21 === 2) ||
    (diff12 === 5 && diff21 === 9) ||
    (diff12 === 9 && diff21 === 5) ||
    (diff12 === 6 && diff21 === 8) ||
    (diff12 === 8 && diff21 === 6);
  const bhakootException =
    badBhakoot && (l1 === l2 || maitriScore >= 4)
      ? `Cancelled by mutual Rashi-lord friendship (${l1} & ${l2})`
      : undefined;
  const bhakootScore = !badBhakoot || bhakootException ? 7 : 0;

  // 8. Nadi (max 8) with classical cancellations (Different Rashi OR Different Pada of same Rashi/Nakshatra)
  const na1 = NADI_MAP[n1.index];
  const na2 = NADI_MAP[n2.index];
  const sameNadi = na1 === na2;
  const nadiException =
    sameNadi && (s1 !== s2 || n1.pada !== n2.pada)
      ? `Exempted (different ${s1 !== s2 ? 'Moon Rashi' : 'Nakshatra Pada'})`
      : undefined;
  const nadiScore = !sameNadi ? 8 : nadiException ? 4 : 0;

  const totalScore = Number(
    (
      varnaScore +
      vashyaScore +
      taraScore +
      yoniScore +
      maitriScore +
      ganaScore +
      bhakootScore +
      nadiScore
    ).toFixed(1),
  );

  const verdictTone: TagTone =
    totalScore >= 24 ? 'good' : totalScore >= 18 ? 'warn' : 'bad';
  const verdictLabel =
    totalScore >= 28
      ? 'Excellent Match'
      : totalScore >= 24
        ? 'Strong Match'
        : totalScore >= 18
          ? 'Acceptable Match'
          : 'Needs Careful Review';

  const ashtakoota: AshtakootaItem[] = [
    {
      id: 'varna',
      name: 'Varna Koota',
      score: varnaScore,
      max: 1,
      person1Attr: v1.label,
      person2Attr: v2.label,
      summary: `${v1.label} & ${v2.label} temperament`,
      tagLabel: varnaScore === 1 ? 'Compatible' : 'Neutral',
      tagTone: varnaScore === 1 ? 'good' : 'default',
      meaning: 'Evaluates spiritual alignment and ego balance in daily teamwork.',
      nextStep: 'Notice shared life goals rather than small stylistic differences.',
    },
    {
      id: 'vashya',
      name: 'Vashya Koota',
      score: vashyaScore,
      max: 2,
      person1Attr: VASHYA_NAMES[va1],
      person2Attr: VASHYA_NAMES[va2],
      summary: `${VASHYA_NAMES[va1]} × ${VASHYA_NAMES[va2]}`,
      tagLabel: vashyaScore >= 1.5 ? 'Strong' : 'Balanced',
      tagTone: vashyaScore >= 1.5 ? 'good' : 'default',
      meaning: 'Reflects mutual responsiveness and ease of mutual persuasion.',
      nextStep: 'Keep open two-way decision making during busy periods.',
    },
    {
      id: 'tara',
      name: 'Tara Koota',
      score: taraScore,
      max: 3,
      person1Attr: n1.name,
      person2Attr: n2.name,
      summary: `${n1.name} ↔ ${n2.name}`,
      tagLabel: taraScore === 3 ? 'Auspicious' : taraScore > 0 ? 'Mixed' : 'Caution',
      tagTone: taraScore === 3 ? 'good' : 'warn',
      meaning: 'Measures birth-star timing harmony, health, and shared resilience.',
      nextStep: 'Time major joint commitments thoughtfully.',
    },
    {
      id: 'yoni',
      name: 'Yoni Koota',
      score: yoniScore,
      max: 4,
      person1Attr: YONI_NAMES[y1],
      person2Attr: YONI_NAMES[y2],
      summary: `${YONI_NAMES[y1].split(' ')[0]} & ${YONI_NAMES[y2].split(' ')[0]}`,
      tagLabel: yoniScore >= 3 ? 'Harmonious' : yoniScore >= 2 ? 'Neutral' : 'Contrasting',
      tagTone: yoniScore >= 3 ? 'good' : yoniScore === 0 ? 'warn' : 'default',
      meaning: 'Reflects physical and instinctual temperamental compatibility.',
      nextStep: 'Respect each other’s personal rhythm and downtime.',
    },
    {
      id: 'maitri',
      name: 'Graha Maitri',
      score: maitriScore,
      max: 5,
      person1Attr: `${p1Moon.sign} (${l1})`,
      person2Attr: `${p2Moon.sign} (${l2})`,
      summary: `Moon lords ${l1} & ${l2}`,
      tagLabel: maitriScore >= 4 ? 'Warm Friendship' : maitriScore >= 3 ? 'Neutral' : 'Challenging',
      tagTone: maitriScore >= 4 ? 'good' : maitriScore <= 1 ? 'warn' : 'default',
      meaning: 'Mental wavelength and conversational ease between Moon lords.',
      nextStep: 'Sustained communication carries long-term companionship cleanly.',
    },
    {
      id: 'gana',
      name: 'Gana Koota',
      score: ganaScore,
      max: 6,
      person1Attr: GANA_NAMES[g1],
      person2Attr: GANA_NAMES[g2],
      summary: `${GANA_NAMES[g1]} & ${GANA_NAMES[g2]}`,
      tagLabel: ganaScore >= 5 ? 'Aligned' : 'Different Pace',
      tagTone: ganaScore >= 5 ? 'good' : 'warn',
      meaning: 'Core temperament style — calm, pragmatic, or intense.',
      nextStep: 'Give space to differing emotional reactions under stress.',
    },
    {
      id: 'bhakoot',
      name: 'Bhakoot Koota',
      score: bhakootScore,
      max: 7,
      person1Attr: p1Moon.sign,
      person2Attr: p2Moon.sign,
      summary: `${diff12}–${diff21} axis (${p1Moon.sign} / ${p2Moon.sign})`,
      tagLabel: bhakootException ? 'Exempted' : bhakootScore === 7 ? 'Supported' : 'Dosha',
      tagTone: bhakootScore === 7 ? 'good' : 'bad',
      meaning: 'Evaluates family stability, finances, and emotional continuity.',
      nextStep: bhakootException ?? 'Review Venus & 7th lord placements in both charts.',
      exceptionApplied: bhakootException,
    },
    {
      id: 'nadi',
      name: 'Nadi Koota',
      score: nadiScore,
      max: 8,
      person1Attr: `${NADI_NAMES[na1]} Nadi`,
      person2Attr: `${NADI_NAMES[na2]} Nadi`,
      summary: `${NADI_NAMES[na1]} & ${NADI_NAMES[na2]}`,
      tagLabel: nadiScore === 8 ? 'Distinct' : nadiException ? 'Exempted' : 'Same Nadi',
      tagTone: nadiScore === 8 ? 'good' : nadiException ? 'warn' : 'bad',
      meaning: 'Traditional constitutional vitality and complementary energy check.',
      nextStep: nadiException ?? 'Cross-check 5th/7th houses and medical compatibility.',
      exceptionApplied: nadiException,
    },
  ];

  // Mutual Kuja / Mangal cancellation
  const kuja1 = kujaHousesStatus(params.person1Planets);
  const kuja2 = kujaHousesStatus(params.person2Planets);
  const manglikBalanced = kuja1.active === kuja2.active;
  const manglikSubtitle = `${params.person1Name}: ${kuja1.label} · ${params.person2Name}: ${kuja2.label}`;

  // Dasha Sandhi check (MD change within ~365 days of each other or imminent transition)
  const sandhiDays = Math.abs(params.person1ActiveMdEndJd - params.person2ActiveMdEndJd);
  const dashaSandhiNote =
    sandhiDays < 365
      ? 'Both charts undergo major Mahadasha transitions within 12 months of each other — prioritize steady planning.'
      : 'No simultaneous Mahadasha junction conflict detected in the near window.';

  const timeUncertaintyNote =
    params.person1Confidence === 'unknown' ||
    params.person2Confidence === 'unknown' ||
    params.person1Confidence === '15m' ||
    params.person2Confidence === '15m'
      ? 'Note: One or both profiles have imprecise birth time. Ascendant-based Kuja houses (Lagna) may vary, while Moon-sign Ashtakoota remains reliable.'
      : undefined;

  const strengths: MilanComparisonResult['strengths'] = [];
  const attentions: MilanComparisonResult['attentions'] = [];

  for (const item of ashtakoota) {
    if (item.score >= item.max * 0.7) {
      strengths.push({
        title: `${item.name} (${item.score}/${item.max})`,
        sub: item.summary + (item.exceptionApplied ? ` — ${item.exceptionApplied}` : ''),
      });
    } else if (item.score <= item.max * 0.25) {
      attentions.push({
        title: `${item.name} (${item.score}/${item.max})`,
        sub: item.nextStep,
        icon: item.max >= 6 ? 'triangle-alert' : 'info',
      });
    }
  }
  if (!manglikBalanced) {
    attentions.push({
      title: 'Asymmetrical Mars (Kuja) Status',
      sub: manglikSubtitle,
      icon: 'triangle-alert',
    });
  } else {
    strengths.push({
      title: 'Kuja Dosha Balance',
      sub: manglikSubtitle,
    });
  }

  return {
    id: `${p1Moon.sign}-${n1.name}-${p2Moon.sign}-${n2.name}-${totalScore}`,
    person1Name: params.person1Name,
    person2Name: params.person2Name,
    person1Summary: `${p1Moon.sign} Moon · ${n1.name} (${NAKSHATRA_LORDS[n1.index]})`,
    person2Summary: `${p2Moon.sign} Moon · ${n2.name} (${NAKSHATRA_LORDS[n2.index]})`,
    totalScore,
    maxScore: 36,
    verdictLabel,
    verdictTone,
    ashtakoota,
    manglik: {
      subtitle: manglikSubtitle,
      tagLabel: manglikBalanced ? 'Balanced' : 'Review Needed',
      tagTone: manglikBalanced ? 'good' : 'warn',
    },
    bhakootCheck: {
      subtitle: bhakootException ?? `${p1Moon.sign} & ${p2Moon.sign} (${diff12}/${diff21})`,
      tagLabel: bhakootScore === 7 ? (bhakootException ? 'Exempted' : 'Clear') : 'Dosha',
      tagTone: bhakootScore === 7 ? 'good' : 'bad',
    },
    nadiCheck: {
      subtitle: `${NADI_NAMES[na1]} × ${NADI_NAMES[na2]}${nadiException ? ` · ${nadiException}` : ''}`,
      tagLabel: nadiScore === 8 ? 'Clear' : nadiException ? 'Exempted' : 'Dosha',
      tagTone: nadiScore === 8 ? 'good' : nadiException ? 'warn' : 'bad',
    },
    dashaSandhiNote,
    timeUncertaintyNote,
    strengths,
    attentions,
  };
}
