import { SIGN_LORDS, SIGNS } from '../data/astroConstants';
import {
  AshtakootaItem,
  AyanamsaSystem,
  BirthTimeConfidence,
  ManglikRefResult,
  MilanComparisonResult,
  MilanMatchSettings,
  MilanPartnerRole,
  MilanUncertaintyRange,
  NodeMode,
  PlanetPosition,
  TagTone,
} from '../types/astro';
import { degInSign, nakshatraOf, norm360, signOf } from './core';
import {
  BAD_TARA_REMAINDERS,
  DUAL_SIGN_NAKSHATRA_INDICES,
  GANA_DIRECTIONAL_MATRIX,
  GANA_NAMES,
  KUJA_HOUSE_SIGN_EXEMPTIONS,
  KUJA_HOUSES_FULL,
  KUJA_HOUSES_NO_H2,
  NADI_NAMES,
  NAKSHATRA_MILAN_META,
  TARA_NAMES,
  VARNA_NAMES,
  VASHYA_MATRIX_ASTROYOGI,
  VASHYA_MATRIX_SARAVALI,
  VASHYA_NAMES,
  YONI_MATRIX,
  computeGrahaMaitriScore,
  getVarnaRankFromSign,
  getVashyaCategory,
} from './milanTables';
import { computeVargaLongitude } from './vargas';

export const DEFAULT_MILAN_SETTINGS: MilanMatchSettings = {
  symmetricMode: false,
  vashyaVariant: 'astroyogi',
  bhakootStrictD9: false,
  nadiLenientPada: false,
  includeHouse2InKuja: true,
  streeDeerghaThreshold: 13,
};

export const MILAN_DISCLAIMER =
  'Compatibility calculations reflect classical Jyotish Ashtakoota and Kuja Dosha conventions for informational reference only — not relationship, marital, or medical advice.';

export const MILAN_BAND_CONVENTION_NOTE =
  'Score bands (<18 Review, 18–24.5 Average, 25–32.5 Good, 33–36 High) follow modern counseling conventions rather than canonical BPHS scripture thresholds.';

interface MoonStateSnapshot {
  lon: number;
  signIndex: number;
  nakIndex: number;
  pada: number;
  degInSignVal: number;
  vashyaCat: number;
}

function buildMoonState(lonDeg: number): MoonStateSnapshot {
  const lon = norm360(lonDeg);
  const signIndex = signOf(lon);
  const degInSignVal = degInSign(lon);
  const nak = nakshatraOf(lon);
  return {
    lon,
    signIndex,
    nakIndex: nak.index,
    pada: nak.pada,
    degInSignVal,
    vashyaCat: getVashyaCategory(signIndex, degInSignVal),
  };
}

/**
 * Enumerate every distinct (sign, nakshatra, pada, half-sign Vashya) Moon state
 * reachable within [moonLon - deltaDeg, moonLon + deltaDeg].
 */
export function enumerateMoonStates(
  moonLon: number,
  moonSpeedDegPerDay: number,
  uncertaintyMinutes: number,
): MoonStateSnapshot[] {
  const nominal = buildMoonState(moonLon);
  const minAbs = Math.max(0, uncertaintyMinutes);
  if (minAbs <= 0) return [nominal];

  const effectiveSpeed =
    Number.isFinite(moonSpeedDegPerDay) && Math.abs(moonSpeedDegPerDay) > 1
      ? Math.abs(moonSpeedDegPerDay)
      : 13.17636;
  const deltaDeg = (effectiveSpeed / 1440) * minAbs;
  if (deltaDeg < 1e-6) return [nominal];

  const low = moonLon - deltaDeg;
  const high = moonLon + deltaDeg;
  const samples: number[] = [low, moonLon, high];

  // Include every 10/3° Pada cusp (which covers Nakshatra & Sign cusps) and 15° Vashya cusp
  const padaWidth = 10 / 3;
  const startPadaIdx = Math.ceil(low / padaWidth);
  const endPadaIdx = Math.floor(high / padaWidth);
  for (let idx = startPadaIdx; idx <= endPadaIdx; idx += 1) {
    const boundary = idx * padaWidth;
    if (boundary - 1e-5 > low) samples.push(boundary - 1e-5);
    if (boundary + 1e-5 < high) samples.push(boundary + 1e-5);
  }

  const startHalfIdx = Math.ceil(low / 15);
  const endHalfIdx = Math.floor(high / 15);
  for (let idx = startHalfIdx; idx <= endHalfIdx; idx += 1) {
    const boundary = idx * 15;
    if (boundary - 1e-5 > low) samples.push(boundary - 1e-5);
    if (boundary + 1e-5 < high) samples.push(boundary + 1e-5);
  }

  const seen = new Set<string>();
  const out: MoonStateSnapshot[] = [];
  for (const s of samples) {
    const st = buildMoonState(s);
    const key = `${st.signIndex}|${st.nakIndex}|${st.pada}|${st.vashyaCat}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(st);
    }
  }
  return out;
}

interface KootaEvalOutput {
  items: AshtakootaItem[];
  rawTotal: number;
  adjustedTotal: number;
  firedExceptions: string[];
  bhakootSubtitle: string;
  bhakootTag: string;
  bhakootTone: TagTone;
  nadiSubtitle: string;
  nadiTag: string;
  nadiTone: TagTone;
}

/**
 * Evaluate all 8 Ashtakoota factors for two Moon states without ever mutating raw scores.
 */
export function evaluateAshtakootaPair(params: {
  p1Moon: MoonStateSnapshot;
  p2Moon: MoonStateSnapshot;
  p1Name: string;
  p2Name: string;
  partner1Role: MilanPartnerRole;
  settings: MilanMatchSettings;
}): KootaEvalOutput {
  const { p1Moon, p2Moon, p1Name, p2Name, partner1Role, settings } = params;
  const p1IsBride = partner1Role === 'bride';
  const brideMoon = p1IsBride ? p1Moon : p2Moon;
  const groomMoon = p1IsBride ? p2Moon : p1Moon;

  const p1Meta = NAKSHATRA_MILAN_META[p1Moon.nakIndex];
  const p2Meta = NAKSHATRA_MILAN_META[p2Moon.nakIndex];
  const brideMeta = p1IsBride ? p1Meta : p2Meta;
  const groomMeta = p1IsBride ? p2Meta : p1Meta;

  const brideSign = brideMoon.signIndex;
  const groomSign = groomMoon.signIndex;
  const brideLord = SIGN_LORDS[brideSign];
  const groomLord = SIGN_LORDS[groomSign];

  const firedExceptions: string[] = [];

  // 1. Varna (max 1)
  const varna1 = getVarnaRankFromSign(p1Moon.signIndex);
  const varna2 = getVarnaRankFromSign(p2Moon.signIndex);
  const bVarna = getVarnaRankFromSign(brideSign);
  const gVarna = getVarnaRankFromSign(groomSign);
  const varnaRaw = settings.symmetricMode ? 1 : gVarna >= bVarna ? 1 : 0;
  const varnaAdj = varnaRaw;

  // 2. Vashya (max 2) — exact float 15.0° split
  const vashyaMat =
    settings.vashyaVariant === 'saravali'
      ? VASHYA_MATRIX_SARAVALI
      : VASHYA_MATRIX_ASTROYOGI;
  const vashyaRaw = settings.symmetricMode
    ? Math.max(
        vashyaMat[brideMoon.vashyaCat][groomMoon.vashyaCat],
        vashyaMat[groomMoon.vashyaCat][brideMoon.vashyaCat],
      )
    : vashyaMat[brideMoon.vashyaCat][groomMoon.vashyaCat];
  const vashyaAdj = vashyaRaw;

  // 3. Tara (max 3) — bidirectional 9-star cycle
  const countB2G = ((groomMoon.nakIndex - brideMoon.nakIndex + 27) % 27) + 1;
  const countG2B = ((brideMoon.nakIndex - groomMoon.nakIndex + 27) % 27) + 1;
  const taraIdxB2G = ((countB2G - 1) % 9) + 1;
  const taraIdxG2B = ((countG2B - 1) % 9) + 1;
  const taraGoodB2G = !BAD_TARA_REMAINDERS.has(taraIdxB2G);
  const taraGoodG2B = !BAD_TARA_REMAINDERS.has(taraIdxG2B);
  const taraRaw =
    (taraGoodB2G ? 1.5 : 0) + (taraGoodG2B ? 1.5 : 0);
  const taraAdj = taraRaw;

  // 4. Yoni (max 4) — full 14x14 matrix
  const yoniRaw = YONI_MATRIX[p1Meta.yoniIndex][p2Meta.yoniIndex];
  const yoniAdj = yoniRaw;

  // 5. Graha Maitri (max 5) — programmatic Naisargika relation from dignities.ts
  const p1Lord = SIGN_LORDS[p1Moon.signIndex];
  const p2Lord = SIGN_LORDS[p2Moon.signIndex];
  const maitriRaw = computeGrahaMaitriScore(brideLord, groomLord);
  const maitriAdj = maitriRaw;

  // 6. Gana (max 6) — directional Bride x Groom grid + Parihara if Maitri >= 4
  const ganaRaw = settings.symmetricMode
    ? Math.max(
        GANA_DIRECTIONAL_MATRIX[brideMeta.gana][groomMeta.gana],
        GANA_DIRECTIONAL_MATRIX[groomMeta.gana][brideMeta.gana],
      )
    : GANA_DIRECTIONAL_MATRIX[brideMeta.gana][groomMeta.gana];
  let ganaAdj = ganaRaw;
  let ganaExc: string | undefined;
  if (ganaRaw === 0 && maitriRaw >= 4) {
    ganaAdj = 6;
    ganaExc = `Gana Dosha Parihara (${brideLord}/${groomLord} Maitri ${maitriRaw}/5 >= 4).`;
    firedExceptions.push(ganaExc);
  }

  // 7. Bhakoot (max 7) — sign distance 2-12 / 5-9 / 6-8 -> raw 0, mainstream exemptions
  const bDist1 = ((groomSign - brideSign + 12) % 12) + 1;
  const bDist2 = ((brideSign - groomSign + 12) % 12) + 1;
  const isBadBhakoot =
    (bDist1 === 2 && bDist2 === 12) ||
    (bDist1 === 12 && bDist2 === 2) ||
    (bDist1 === 5 && bDist2 === 9) ||
    (bDist1 === 9 && bDist2 === 5) ||
    (bDist1 === 6 && bDist2 === 8) ||
    (bDist1 === 8 && bDist2 === 6);
  const bhakootRaw = isBadBhakoot ? 0 : 7;
  let bhakootAdj = bhakootRaw;
  let bhakootExc: string | undefined;
  let bhakootNote: string | undefined;
  if (isBadBhakoot) {
    if (brideLord === groomLord) {
      bhakootAdj = 7;
      bhakootExc = `Same Moon sign lord (${brideLord}) exempts ${bDist1}-${bDist2} Bhakoot.`;
      firedExceptions.push(bhakootExc);
    } else if (maitriRaw >= 4) {
      if (settings.bhakootStrictD9) {
        const d9SignB = computeVargaLongitude(brideMoon.lon, 9, 'classical').signIndex;
        const d9SignG = computeVargaLongitude(groomMoon.lon, 9, 'classical').signIndex;
        const d9Maitri = computeGrahaMaitriScore(
          SIGN_LORDS[d9SignB],
          SIGN_LORDS[d9SignG],
        );
        if (d9Maitri >= 4) {
          bhakootAdj = 7;
          bhakootExc = `Friendly D1 (${brideLord}/${groomLord}) and Navamsa Moon lords exempt Bhakoot.`;
          firedExceptions.push(bhakootExc);
        } else {
          bhakootNote = `Strict D9 mode active: D1 lords ${brideLord}/${groomLord} are friendly (${maitriRaw}), but D9 lords (${SIGN_LORDS[d9SignB]}/${SIGN_LORDS[d9SignG]}) lack friendship (${d9Maitri}).`;
        }
      } else {
        bhakootAdj = 7;
        bhakootExc = `Friendly Moon sign lords (${brideLord} & ${groomLord}, Maitri ${maitriRaw}/5) exempt ${bDist1}-${bDist2} Bhakoot.`;
        firedExceptions.push(bhakootExc);
      }
    }
  }

  // 8. Nadi (max 8) — same Nadi raw 0 + transparent N1/N2/contested N3 rules
  const sameNadi = p1Meta.nadi === p2Meta.nadi;
  const nadiRaw = sameNadi ? 0 : 8;
  let nadiAdj = nadiRaw;
  let nadiExc: string | undefined;
  let nadiContested: string | undefined;
  if (sameNadi) {
    if (
      p1Moon.nakIndex === p2Moon.nakIndex &&
      p1Moon.signIndex !== p2Moon.signIndex &&
      DUAL_SIGN_NAKSHATRA_INDICES.has(p1Moon.nakIndex)
    ) {
      nadiAdj = 8;
      nadiExc = `N1 Exemption: Same Nakshatra (${p1Meta.name}) across different Moon Rashis (${SIGNS[p1Moon.signIndex]} / ${SIGNS[p2Moon.signIndex]}).`;
      firedExceptions.push(nadiExc);
    } else if (
      p1Moon.signIndex === p2Moon.signIndex &&
      p1Moon.nakIndex !== p2Moon.nakIndex
    ) {
      nadiAdj = 8;
      nadiExc = `N2 Exemption: Same Moon Rashi (${SIGNS[p1Moon.signIndex]}) with distinct Nakshatras (${p1Meta.name} / ${p2Meta.name}).`;
      firedExceptions.push(nadiExc);
    } else if (
      p1Moon.signIndex === p2Moon.signIndex &&
      p1Moon.nakIndex === p2Moon.nakIndex &&
      p1Moon.pada !== p2Moon.pada
    ) {
      nadiContested = `Contested N3 Pada Rule: Same ${SIGNS[p1Moon.signIndex]} Rashi and ${p1Meta.name} star, different Padas (${p1Moon.pada} vs ${p2Moon.pada}) — treated as non-exempt by default (some traditions mark partially exempt).`;
      if (settings.nadiLenientPada) {
        nadiAdj = 8;
        nadiExc = `Lenient N3 Pada Exemption applied (Padas ${p1Moon.pada} vs ${p2Moon.pada}).`;
        firedExceptions.push(nadiExc);
      }
    }
  }

  const bhakootSubtitle = !isBadBhakoot
    ? `${bDist1}-${bDist2} axis (${SIGNS[brideSign]} & ${SIGNS[groomSign]})`
    : bhakootExc
      ? `${bDist1}-${bDist2} Dosha present (Raw 0) · Exempted`
      : `${bDist1}-${bDist2} Bhakoot Dosha (unexempted)`;
  const bhakootTag = !isBadBhakoot
    ? 'Clear'
    : bhakootExc
      ? 'Exempted'
      : 'Dosha';
  const bhakootTone: TagTone = !isBadBhakoot
    ? 'good'
    : bhakootExc
      ? 'warn'
      : 'bad';

  const nadiSubtitle = !sameNadi
    ? `${NADI_NAMES[p1Meta.nadi]} & ${NADI_NAMES[p2Meta.nadi]}`
    : nadiExc
      ? `Same ${NADI_NAMES[p1Meta.nadi]} Nadi (Raw 0) · Exempted`
      : nadiContested
        ? `Same ${NADI_NAMES[p1Meta.nadi]} Nadi (Padas ${p1Moon.pada}/${p2Moon.pada}, contested)`
        : `Same ${NADI_NAMES[p1Meta.nadi]} Nadi (${p1Meta.name} / ${p2Meta.name})`;
  const nadiTag = !sameNadi ? 'Clear' : nadiExc ? 'Exempted' : 'Dosha';
  const nadiTone: TagTone = !sameNadi ? 'good' : nadiExc ? 'warn' : 'bad';

  const scoreTag = (
    raw: number,
    adj: number,
    max: number,
    exc?: string,
  ): { tagLabel: string; tagTone: TagTone } => {
    if (exc) return { tagLabel: 'Exempted', tagTone: 'warn' };
    if (adj >= max * 0.75) return { tagLabel: 'Strong', tagTone: 'good' };
    if (adj >= max * 0.5) return { tagLabel: 'Balanced', tagTone: 'good' };
    if (raw > 0) return { tagLabel: 'Moderate', tagTone: 'warn' };
    return { tagLabel: 'Mismatch', tagTone: 'bad' };
  };

  const items: AshtakootaItem[] = [
    {
      id: 'varna',
      name: 'Varna',
      score: varnaAdj,
      rawScore: varnaRaw,
      adjustedScore: varnaAdj,
      max: 1,
      person1Attr: VARNA_NAMES[varna1],
      person2Attr: VARNA_NAMES[varna2],
      summary: settings.symmetricMode
        ? 'Symmetric mode ignores Varna rank asymmetry'
        : varnaAdj === 1
          ? `Groom Varna (${VARNA_NAMES[gVarna]}) >= Bride (${VARNA_NAMES[bVarna]})`
          : `Groom Varna (${VARNA_NAMES[gVarna]}) < Bride (${VARNA_NAMES[bVarna]})`,
      ...scoreTag(varnaRaw, varnaAdj, 1),
      meaning:
        'Varna compares elemental temperament and outlook from Moon sign elements.',
      nextStep: 'Minor factor (1 point out of 36).',
    },
    {
      id: 'vashya',
      name: 'Vashya',
      score: vashyaAdj,
      rawScore: vashyaRaw,
      adjustedScore: vashyaAdj,
      max: 2,
      person1Attr: `${VASHYA_NAMES[p1Moon.vashyaCat]} (${SIGNS[p1Moon.signIndex]} ${p1Moon.degInSignVal.toFixed(1)}°)`,
      person2Attr: `${VASHYA_NAMES[p2Moon.vashyaCat]} (${SIGNS[p2Moon.signIndex]} ${p2Moon.degInSignVal.toFixed(1)}°)`,
      summary: `${VASHYA_NAMES[brideMoon.vashyaCat]} (B) × ${VASHYA_NAMES[groomMoon.vashyaCat]} (G) · ${settings.vashyaVariant === 'saravali' ? 'Saravali' : 'AstroYogi'} table`,
      ...scoreTag(vashyaRaw, vashyaAdj, 2),
      meaning:
        'Vashya evaluates mutual attraction using exact 15.0° half-sign divisions in Sagittarius and Capricorn.',
      nextStep: 'Observe natural communication styles across differing Vashya groups.',
    },
    {
      id: 'tara',
      name: 'Tara',
      score: taraAdj,
      rawScore: taraRaw,
      adjustedScore: taraAdj,
      max: 3,
      person1Attr: `${p1Meta.name} (Count ${p1IsBride ? countB2G : countG2B} → ${TARA_NAMES[(p1IsBride ? taraIdxB2G : taraIdxG2B) - 1]})`,
      person2Attr: `${p2Meta.name} (Count ${p1IsBride ? countG2B : countB2G} → ${TARA_NAMES[(p1IsBride ? taraIdxG2B : taraIdxB2G) - 1]})`,
      summary: `B→G: ${TARA_NAMES[taraIdxB2G - 1]} (${taraGoodB2G ? '1.5' : '0'}) · G→B: ${TARA_NAMES[taraIdxG2B - 1]} (${taraGoodG2B ? '1.5' : '0'})`,
      ...scoreTag(taraRaw, taraAdj, 3),
      meaning:
        'Tara checks reciprocal 9-star Nakshatra rhythms in both directions, avoiding Vipat (3), Pratyari (5), and Vadha (7).',
      nextStep: 'Split Tara (1.5) is common and typically stabilizes over time.',
    },
    {
      id: 'yoni',
      name: 'Yoni',
      score: yoniAdj,
      rawScore: yoniRaw,
      adjustedScore: yoniAdj,
      max: 4,
      person1Attr: `${p1Meta.yoniAnimal} (${p1Meta.yoniGender})`,
      person2Attr: `${p2Meta.yoniAnimal} (${p2Meta.yoniGender})`,
      summary: `${p1Meta.yoniAnimal} (${p1Meta.yoniGender}) × ${p2Meta.yoniAnimal} (${p2Meta.yoniGender}) · 14×14 matrix = ${yoniRaw}/4`,
      ...scoreTag(yoniRaw, yoniAdj, 4),
      meaning:
        'Yoni measures physical and instinctive compatibility from the classical 14-animal matrix.',
      nextStep: yoniRaw === 0
        ? 'Sworn Yoni enemies require conscious mutual patience.'
        : 'Natural instinctive rapport is well supported.',
    },
    {
      id: 'maitri',
      name: 'Graha Maitri',
      score: maitriAdj,
      rawScore: maitriRaw,
      adjustedScore: maitriAdj,
      max: 5,
      person1Attr: `${p1Lord} (${SIGNS[p1Moon.signIndex]})`,
      person2Attr: `${p2Lord} (${SIGNS[p2Moon.signIndex]})`,
      summary: `${p1Name}: ${p1Lord} · ${p2Name}: ${p2Lord} (Naisargika Maitri ${maitriRaw}/5)`,
      ...scoreTag(maitriRaw, maitriAdj, 5),
      meaning:
        'Graha Maitri evaluates mental affinity via classical planetary friendship of Moon sign rulers.',
      nextStep: maitriRaw >= 4
        ? 'Friendly sign lords provide resilience even against Bhakoot or Gana friction.'
        : 'Mental alignment benefits from explicit communication.',
    },
    {
      id: 'gana',
      name: 'Gana',
      score: ganaAdj,
      rawScore: ganaRaw,
      adjustedScore: ganaAdj,
      max: 6,
      person1Attr: GANA_NAMES[p1Meta.gana],
      person2Attr: GANA_NAMES[p2Meta.gana],
      summary: ganaExc
        ? `Raw ${ganaRaw}/6 (${GANA_NAMES[brideMeta.gana]} × ${GANA_NAMES[groomMeta.gana]}) → Exempted (${ganaAdj}/6)`
        : `${GANA_NAMES[brideMeta.gana]} (B) × ${GANA_NAMES[groomMeta.gana]} (G) = ${ganaRaw}/6`,
      ...scoreTag(ganaRaw, ganaAdj, 6, ganaExc),
      meaning:
        'Gana compares Deva, Manushya, and Rakshasa temperaments using the directional Bride × Groom table.',
      nextStep: ganaExc
        ? 'Gana friction is cancelled by friendly Moon sign lords.'
        : 'Align lifestyle pace and boundaries openly.',
      exceptionApplied: ganaExc,
    },
    {
      id: 'bhakoot',
      name: 'Bhakoot',
      score: bhakootAdj,
      rawScore: bhakootRaw,
      adjustedScore: bhakootAdj,
      max: 7,
      person1Attr: `${SIGNS[p1Moon.signIndex]} (${p1Lord})`,
      person2Attr: `${SIGNS[p2Moon.signIndex]} (${p2Lord})`,
      summary: bhakootSubtitle,
      tagLabel: bhakootTag,
      tagTone: bhakootTone,
      meaning:
        'Bhakoot examines sign-to-sign Rashi distance, flagging 2-12, 5-9, and 6-8 axes unless Moon lords are identical or friendly.',
      nextStep:
        bhakootExc || !isBadBhakoot
          ? 'Sign distance axis is supportive or validly exempted.'
          : 'Unexempted 2-12, 5-9, or 6-8 sign axis warrants conscious shared planning.',
      exceptionApplied: bhakootExc,
      contestedNote: bhakootNote,
    },
    {
      id: 'nadi',
      name: 'Nadi',
      score: nadiAdj,
      rawScore: nadiRaw,
      adjustedScore: nadiAdj,
      max: 8,
      person1Attr: `${NADI_NAMES[p1Meta.nadi]} (${p1Meta.name} P${p1Moon.pada})`,
      person2Attr: `${NADI_NAMES[p2Meta.nadi]} (${p2Meta.name} P${p2Moon.pada})`,
      summary: nadiSubtitle,
      tagLabel: nadiTag,
      tagTone: nadiTone,
      meaning:
        'Nadi reflects constitutional prana (Adi/Vata, Madhya/Pitta, Antya/Kapha) across 8 points.',
      nextStep: nadiExc
        ? 'Classical N1/N2 exemption applies; raw score remains recorded transparently.'
        : nadiContested
          ? 'Different Padas within same Rashi/star are not exempted by default; review full natal charts.'
          : sameNadi
            ? 'Review Lagna strength, Jupiter aspect, and family health context.'
            : 'Complementary Nadi constitution.',
      exceptionApplied: nadiExc,
      contestedNote: nadiContested,
    },
  ];

  const rawTotal = items.reduce((s, k) => s + k.rawScore, 0);
  const adjustedTotal = items.reduce((s, k) => s + k.adjustedScore, 0);

  return {
    items,
    rawTotal,
    adjustedTotal,
    firedExceptions,
    bhakootSubtitle,
    bhakootTag,
    bhakootTone,
    nadiSubtitle,
    nadiTag,
    nadiTone,
  };
}

function evaluateSingleReferenceKuja(params: {
  reference: 'Lagna' | 'Moon' | 'Venus';
  refSignIdx: number;
  marsSignIdx: number;
  jupiterSignIdx: number;
  // 3. Yogakaraka Mars for Cancer (3) or Leo (4) Lagna applies across the chart when Lagna is reliable
  // (skipped if Lagna itself is unreliable due to unknown/uncertain birth time)
  yogakarakaLagnaReliable: boolean;
  lagnaSignIdx: number;
  includeHouse2: boolean;
  unreliableDueToUncertainty: boolean;
}): ManglikRefResult {
  const {
    reference,
    refSignIdx,
    marsSignIdx,
    jupiterSignIdx,
    lagnaSignIdx,
    yogakarakaLagnaReliable,
    includeHouse2,
    unreliableDueToUncertainty,
  } = params;

  const marsHouse = ((marsSignIdx - refSignIdx + 12) % 12) + 1;
  const doshaSet = includeHouse2 ? KUJA_HOUSES_FULL : KUJA_HOUSES_NO_H2;
  const inDoshaHouse = doshaSet.has(marsHouse);

  const exemptionsFired: string[] = [];
  if (inDoshaHouse) {
    // 1. Mars in own or exalted sign (Aries 0, Scorpio 7, Capricorn 9)
    if (marsSignIdx === 0 || marsSignIdx === 7 || marsSignIdx === 9) {
      exemptionsFired.push(
        `Mars in own/exalted sign (${SIGNS[marsSignIdx]})`,
      );
    }
    // 2. Explicit (house, sign) classical exemptions
    const hsMatch = KUJA_HOUSE_SIGN_EXEMPTIONS.find(
      row => row.house === marsHouse && row.signIndex === marsSignIdx,
    );
    if (hsMatch) {
      exemptionsFired.push(`Classical house-sign rule: ${hsMatch.label}`);
    }
    // 3. Yogakaraka for Cancer (3) or Leo (4) Lagna
    if (yogakarakaLagnaReliable && (lagnaSignIdx === 3 || lagnaSignIdx === 4)) {
      exemptionsFired.push(
        `Mars is Yogakaraka for ${SIGNS[lagnaSignIdx]} Lagna`,
      );
    }
    // 4. Jupiter conjunction (diff 0) or 5th/7th/9th aspect (diff 4, 6, 8)
    const jupToMars = (marsSignIdx - jupiterSignIdx + 12) % 12;
    if (jupToMars === 0 || jupToMars === 4 || jupToMars === 6 || jupToMars === 8) {
      const aspectLabel =
        jupToMars === 0
          ? 'conjunct Mars'
          : jupToMars === 4
            ? '5th aspect on Mars'
            : jupToMars === 6
              ? '7th aspect on Mars'
              : '9th aspect on Mars';
      exemptionsFired.push(`Benefic Jupiter ${aspectLabel}`);
    }
  }

  const exempted = inDoshaHouse && exemptionsFired.length > 0;
  const active =
    inDoshaHouse && !exempted && !unreliableDueToUncertainty;

  let statusText: string;
  if (unreliableDueToUncertainty) {
    statusText = `H${marsHouse} (${SIGNS[marsSignIdx]}) · Unreliable (birth time uncertain)`;
  } else if (!inDoshaHouse) {
    statusText = `H${marsHouse} (${SIGNS[marsSignIdx]}) · Clear`;
  } else if (exempted) {
    statusText = `H${marsHouse} (${SIGNS[marsSignIdx]}) · Exempted (${exemptionsFired[0]})`;
  } else {
    statusText = `H${marsHouse} (${SIGNS[marsSignIdx]}) · Active`;
  }

  return {
    reference,
    signIndex: marsSignIdx,
    sign: SIGNS[marsSignIdx],
    marsHouse,
    inDoshaHouse,
    exempted,
    exemptionsFired,
    active,
    unreliableDueToUncertainty,
    statusText,
  };
}

function evaluatePartnerKuja3Refs(params: {
  planets: PlanetPosition[];
  lagnaSignIdx: number;
  confidence?: BirthTimeConfidence;
  uncertaintyMinutes?: number;
  d1LagnaMarginMinutes?: number;
  includeHouse2: boolean;
}): { refs: ManglikRefResult[]; effectiveActive: boolean; lagnaUnreliable: boolean } {
  const moon = params.planets.find(p => p.name === 'Moon');
  const mars = params.planets.find(p => p.name === 'Mars');
  const venus = params.planets.find(p => p.name === 'Venus');
  const jupiter = params.planets.find(p => p.name === 'Jupiter');

  const marsSign = mars?.signIndex ?? 0;
  const moonSign = moon?.signIndex ?? 0;
  const venusSign = venus?.signIndex ?? 0;
  const jupiterSign = jupiter?.signIndex ?? 0;

  const unc = params.uncertaintyMinutes ?? 0;
  const lagnaUnreliable =
    params.confidence === 'unknown' ||
    (typeof params.d1LagnaMarginMinutes === 'number' &&
      unc > params.d1LagnaMarginMinutes);

  const lagnaRef = evaluateSingleReferenceKuja({
    reference: 'Lagna',
    refSignIdx: params.lagnaSignIdx,
    marsSignIdx: marsSign,
    jupiterSignIdx: jupiterSign,
    lagnaSignIdx: params.lagnaSignIdx,
    yogakarakaLagnaReliable: !lagnaUnreliable,
    includeHouse2: params.includeHouse2,
    unreliableDueToUncertainty: lagnaUnreliable,
  });
  const moonRef = evaluateSingleReferenceKuja({
    reference: 'Moon',
    refSignIdx: moonSign,
    marsSignIdx: marsSign,
    jupiterSignIdx: jupiterSign,
    lagnaSignIdx: params.lagnaSignIdx,
    yogakarakaLagnaReliable: !lagnaUnreliable,
    includeHouse2: params.includeHouse2,
    unreliableDueToUncertainty: false,
  });
  const venusRef = evaluateSingleReferenceKuja({
    reference: 'Venus',
    refSignIdx: venusSign,
    marsSignIdx: marsSign,
    jupiterSignIdx: jupiterSign,
    lagnaSignIdx: params.lagnaSignIdx,
    yogakarakaLagnaReliable: !lagnaUnreliable,
    includeHouse2: params.includeHouse2,
    unreliableDueToUncertainty: false,
  });

  const refs = [lagnaRef, moonRef, venusRef];
  const effectiveActive = refs.some(r => r.active);
  return { refs, effectiveActive, lagnaUnreliable };
}

export function computeKundliMilan(params: {
  person1Name: string;
  person1Planets: PlanetPosition[];
  person1LagnaSignIdx: number;
  person1Role?: MilanPartnerRole;
  person1Confidence?: BirthTimeConfidence;
  person1UncertaintyMinutes?: number;
  person1D1LagnaMargin?: number;
  person1ActiveMdEndJd?: number;
  person2Name: string;
  person2Planets: PlanetPosition[];
  person2LagnaSignIdx: number;
  person2Role?: MilanPartnerRole;
  person2Confidence?: BirthTimeConfidence;
  person2UncertaintyMinutes?: number;
  person2D1LagnaMargin?: number;
  person2ActiveMdEndJd?: number;
  ayanamsa?: AyanamsaSystem;
  nodeMode?: NodeMode;
  engineVersion?: string;
  tzdataVersion?: string;
  ephemModeUsed?: string;
  settings?: Partial<MilanMatchSettings>;
  comparisonId?: string;
}): MilanComparisonResult {
  const settings: MilanMatchSettings = {
    ...DEFAULT_MILAN_SETTINGS,
    ...(params.settings ?? {}),
  };

  const partner1Role: MilanPartnerRole = params.person1Role ?? 'groom';
  const partner2Role: MilanPartnerRole =
    params.person2Role ?? (partner1Role === 'groom' ? 'bride' : 'groom');

  const m1Planet = params.person1Planets.find(p => p.name === 'Moon');
  const m2Planet = params.person2Planets.find(p => p.name === 'Moon');
  if (!m1Planet || !m2Planet) {
    throw new Error('Moon position missing from computed chart.');
  }

  const m1Nominal = buildMoonState(m1Planet.lon);
  const m2Nominal = buildMoonState(m2Planet.lon);

  const nominal = evaluateAshtakootaPair({
    p1Moon: m1Nominal,
    p2Moon: m2Nominal,
    p1Name: params.person1Name,
    p2Name: params.person2Name,
    partner1Role,
    settings,
  });

  // Birth-time uncertainty score range enumeration across reachable Moon states
  const unc1 = params.person1UncertaintyMinutes ?? 0;
  const unc2 = params.person2UncertaintyMinutes ?? 0;
  let scoreRange: MilanUncertaintyRange | undefined;
  let timeUncertaintyNote: string | undefined;

  if (
    unc1 > 0 ||
    unc2 > 0 ||
    params.person1Confidence === 'unknown' ||
    params.person2Confidence === 'unknown'
  ) {
    const effUnc1 =
      params.person1Confidence === 'unknown' ? Math.max(unc1, 720) : unc1;
    const effUnc2 =
      params.person2Confidence === 'unknown' ? Math.max(unc2, 720) : unc2;
    const states1 = enumerateMoonStates(m1Planet.lon, m1Planet.speedLon, effUnc1);
    const states2 = enumerateMoonStates(m2Planet.lon, m2Planet.speedLon, effUnc2);

    let minRaw = nominal.rawTotal;
    let maxRaw = nominal.rawTotal;
    let minAdjusted = nominal.adjustedTotal;
    let maxAdjusted = nominal.adjustedTotal;
    const kootaDiffSet = new Set<string>();

    if (states1.length > 1 || states2.length > 1) {
      for (const s1 of states1) {
        for (const s2 of states2) {
          const ev = evaluateAshtakootaPair({
            p1Moon: s1,
            p2Moon: s2,
            p1Name: params.person1Name,
            p2Name: params.person2Name,
            partner1Role,
            settings,
          });
          if (ev.rawTotal < minRaw) minRaw = ev.rawTotal;
          if (ev.rawTotal > maxRaw) maxRaw = ev.rawTotal;
          if (ev.adjustedTotal < minAdjusted) minAdjusted = ev.adjustedTotal;
          if (ev.adjustedTotal > maxAdjusted) maxAdjusted = ev.adjustedTotal;
          ev.items.forEach((it, idx) => {
            if (it.adjustedScore !== nominal.items[idx].adjustedScore) {
              kootaDiffSet.add(it.name);
            }
          });
        }
      }
      const sensitiveKootas = Array.from(kootaDiffSet);
      scoreRange = {
        minRaw,
        maxRaw,
        nominalRaw: nominal.rawTotal,
        minAdjusted,
        maxAdjusted,
        nominalAdjusted: nominal.adjustedTotal,
        sensitiveKootas,
        person1States: states1.length,
        person2States: states2.length,
      };
      timeUncertaintyNote =
        sensitiveKootas.length > 0
          ? `Moon movement across the birth-time uncertainty window varies ${sensitiveKootas.join(', ')}. Adjusted score spans ${minAdjusted.toFixed(1)} to ${maxAdjusted.toFixed(1)} / 36 (Nominal ${nominal.adjustedTotal.toFixed(1)}).`
          : `All 8 Kootas remain stable across reachable Moon states (${states1.length}×${states2.length} combinations checked).`;
    } else {
      timeUncertaintyNote =
        'Moon nakshatra, pada, and half-sign remain invariant within the birth-time uncertainty window.';
    }
  }

  // Manglik 3-reference analysis (Lagna, Moon, Venus) without invented severity adjectives
  const kuja1 = evaluatePartnerKuja3Refs({
    planets: params.person1Planets,
    lagnaSignIdx: params.person1LagnaSignIdx,
    confidence: params.person1Confidence,
    uncertaintyMinutes: unc1,
    d1LagnaMarginMinutes: params.person1D1LagnaMargin,
    includeHouse2: settings.includeHouse2InKuja,
  });
  const kuja2 = evaluatePartnerKuja3Refs({
    planets: params.person2Planets,
    lagnaSignIdx: params.person2LagnaSignIdx,
    confidence: params.person2Confidence,
    uncertaintyMinutes: unc2,
    d1LagnaMarginMinutes: params.person2D1LagnaMargin,
    includeHouse2: settings.includeHouse2InKuja,
  });

  const mutuallyCancelled = kuja1.effectiveActive && kuja2.effectiveActive;
  let cancellationReason: string | undefined;
  let manglikSub: string;
  let manglikTag: string;
  let manglikTone: TagTone;

  if (!kuja1.effectiveActive && !kuja2.effectiveActive) {
    const anyLagnaUnreliable = kuja1.lagnaUnreliable || kuja2.lagnaUnreliable;
    manglikSub = anyLagnaUnreliable
      ? 'Moon & Venus references clear; Lagna reference marked unreliable due to birth-time uncertainty'
      : 'No uncancelled Kuja Dosha active across Lagna, Moon, or Venus charts';
    manglikTag = anyLagnaUnreliable ? 'Clear (Moon/Ve)' : 'Clear';
    manglikTone = 'good';
  } else if (mutuallyCancelled) {
    cancellationReason =
      'Both partners hold active Kuja placements; reciprocal Mars balance cancels the Dosha.';
    manglikSub = cancellationReason;
    manglikTag = 'Cancelled';
    manglikTone = 'good';
  } else {
    const activePartnerName = kuja1.effectiveActive
      ? params.person1Name
      : params.person2Name;
    const activeRefs = (kuja1.effectiveActive ? kuja1.refs : kuja2.refs)
      .filter(r => r.active)
      .map(r => `${r.reference} H${r.marsHouse}`)
      .join(', ');
    manglikSub = `${activePartnerName}: unexempted Mars placement (${activeRefs})`;
    manglikTag = 'Active';
    manglikTone = 'warn';
  }

  // Dasha Sandhi check: Mahadasha ends within 12 months (~365.25 days) of each other
  let dashaSandhiNote = 'Mahadasha transitions are well staggered across both charts.';
  const end1 = params.person1ActiveMdEndJd ?? 0;
  const end2 = params.person2ActiveMdEndJd ?? 0;
  if (end1 > 0 && end2 > 0) {
    const gapDays = Math.abs(end1 - end2);
    if (gapDays < 365.25) {
      dashaSandhiNote = `Close Mahadasha transition window (${Math.round(gapDays)} days apart) — Dasha Sandhi warrants patience during phase changes.`;
    }
  }

  // Band label by adjusted score (explicitly captioned as convention)
  const score = nominal.adjustedTotal;
  let verdictLabel = 'Review closely';
  let verdictTone: TagTone = 'warn';
  if (score >= 33) {
    verdictLabel = 'Excellent match';
    verdictTone = 'good';
  } else if (score >= 25) {
    verdictLabel = 'Good compatibility';
    verdictTone = 'good';
  } else if (score >= 18) {
    verdictLabel = 'Average compatibility';
    verdictTone = 'warn';
  } else {
    verdictLabel = 'Low Ashtakoota score';
    verdictTone = 'bad';
  }

  const strengths: Array<{ title: string; sub: string }> = [];
  const attentions: Array<{
    title: string;
    sub: string;
    icon: 'triangle-alert' | 'info';
  }> = [];

  for (const k of nominal.items) {
    if (k.adjustedScore >= k.max * 0.75 && !k.exceptionApplied) {
      strengths.push({ title: `${k.name} (${k.adjustedScore}/${k.max})`, sub: k.summary });
    } else if (k.exceptionApplied) {
      strengths.push({
        title: `${k.name} exempted (${k.rawScore} → ${k.adjustedScore}/${k.max})`,
        sub: k.exceptionApplied,
      });
    } else if (k.adjustedScore === 0 || k.contestedNote) {
      attentions.push({
        title: `${k.name} (${k.adjustedScore}/${k.max})`,
        sub: k.contestedNote ?? k.nextStep,
        icon: k.adjustedScore === 0 ? 'triangle-alert' : 'info',
      });
    }
  }

  if (mutuallyCancelled) {
    strengths.push({
      title: 'Manglik balanced bilaterally',
      sub: cancellationReason ?? manglikSub,
    });
  } else if (kuja1.effectiveActive || kuja2.effectiveActive) {
    attentions.push({
      title: 'Active Kuja Dosha check',
      sub: manglikSub,
      icon: 'triangle-alert',
    });
  }

  if (timeUncertaintyNote && scoreRange && scoreRange.sensitiveKootas.length > 0) {
    attentions.push({
      title: 'Birth-time sensitivity in Koota scores',
      sub: timeUncertaintyNote,
      icon: 'info',
    });
  }

  const p1Meta = NAKSHATRA_MILAN_META[m1Nominal.nakIndex];
  const p2Meta = NAKSHATRA_MILAN_META[m2Nominal.nakIndex];

  return {
    id: params.comparisonId ?? `milan_${Date.now()}`,
    person1Name: params.person1Name,
    person2Name: params.person2Name,
    person1Role: partner1Role,
    person2Role: partner2Role,
    symmetricMode: settings.symmetricMode,
    person1Summary: `${SIGNS[m1Nominal.signIndex]} Moon · ${p1Meta.name} P${m1Nominal.pada}`,
    person2Summary: `${SIGNS[m2Nominal.signIndex]} Moon · ${p2Meta.name} P${m2Nominal.pada}`,
    rawTotalScore: nominal.rawTotal,
    adjustedTotalScore: nominal.adjustedTotal,
    totalScore: nominal.adjustedTotal,
    maxScore: 36,
    verdictLabel,
    verdictTone,
    scoreRange,
    ashtakoota: nominal.items,
    manglik: {
      subtitle: manglikSub,
      tagLabel: manglikTag,
      tagTone: manglikTone,
    },
    manglikDetail: {
      person1Refs: kuja1.refs,
      person2Refs: kuja2.refs,
      person1EffectiveActive: kuja1.effectiveActive,
      person2EffectiveActive: kuja2.effectiveActive,
      mutuallyCancelled,
      cancellationReason,
    },
    bhakootCheck: {
      subtitle: nominal.bhakootSubtitle,
      tagLabel: nominal.bhakootTag,
      tagTone: nominal.bhakootTone,
    },
    nadiCheck: {
      subtitle: nominal.nadiSubtitle,
      tagLabel: nominal.nadiTag,
      tagTone: nominal.nadiTone,
    },
    dashaSandhiNote,
    timeUncertaintyNote,
    firedExceptions: nominal.firedExceptions,
    ayanamsa: params.ayanamsa ?? 'lahiri',
    nodeMode: params.nodeMode ?? 'mean',
    engineVersion: params.engineVersion ?? '1.0.0',
    tzdataVersion: params.tzdataVersion ?? '2026f',
    ephemModeUsed: params.ephemModeUsed ?? 'SEFLG_MOSEPH',
    disclaimer: MILAN_DISCLAIMER,
    bandConventionNote: MILAN_BAND_CONVENTION_NOTE,
    strengths,
    attentions,
  };
}
