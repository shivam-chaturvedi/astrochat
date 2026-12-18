import {
  AshtakavargaMatrix,
  ComputedKundliBundle,
  DashaNode,
  KundliProfile,
  PlanetPosition,
} from '../types/astro';
import { HoroscopeCategoryId, HoroscopeFactor } from '../types/horoscope';
import { isDusthana, isKendra, isTrikona, isUpachaya, signName } from './core';
import { getNaturalRelation } from './dignities';
import { computeAshtakavarga } from './ashtakavarga';
import { buildDivisionalChart } from './vargas';
import { resolveUncertaintyMinutes } from '../utils/timeNormalization';

// Unapproved experimental cap preventing Antardasha from double-counting its active transit planet
export const AD_TRANSIT_OVERLAP_CAP = 0.5;

export interface BirthUncertaintyFlags {
  uncertaintyMinutes: number;
  d1LagnaReliable: boolean;
  d9LagnaReliable: boolean;
  d10LagnaReliable: boolean;
  moonNakshatraReliable: boolean;
}

export interface CategoryDomainConfig {
  id: HoroscopeCategoryId;
  primaryHouses: number[]; // first house receives house-lord + SAV focus; equal weight for dual-lord planets
  karakas: string[];
  vargaKey?: 'D9' | 'D10';
  vargaLabel?: string;
}

export const CATEGORY_DOMAIN_CONFIG: Record<HoroscopeCategoryId, CategoryDomainConfig> = {
  career: {
    id: 'career',
    primaryHouses: [10, 6, 1, 11],
    karakas: ['Sun', 'Saturn', 'Jupiter', 'Mercury'],
    vargaKey: 'D10',
    vargaLabel: 'Dashamsha (D10)',
  },
  finance: {
    id: 'finance',
    primaryHouses: [2, 11, 5, 9],
    karakas: ['Jupiter', 'Venus'],
  },
  relationships: {
    id: 'relationships',
    primaryHouses: [7, 2, 4, 5],
    karakas: ['Venus', 'Jupiter'],
    vargaKey: 'D9',
    vargaLabel: 'Navamsha (D9)',
  },
  health: {
    id: 'health',
    primaryHouses: [1, 6, 8],
    karakas: ['Sun', 'Moon', 'Mars', 'Saturn'],
  },
};

const DIGNITY_EFFECT: Record<PlanetPosition['dignity'], number> = {
  Exalted: 0.8,
  Moolatrikona: 0.65,
  'Own Sign': 0.55,
  'Great Friend': 0.4,
  Friend: 0.25,
  Neutral: 0,
  Enemy: -0.25,
  'Great Enemy': -0.45,
  Debilitated: -0.7,
};

function clampEffect(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

export function evaluateBirthUncertainty(
  profile: Pick<KundliProfile, 'birthTimeConfidence' | 'birthTimeUncertaintyMinutes'>,
  bundle: Pick<ComputedKundliBundle, 'timeMeta'>,
): BirthUncertaintyFlags {
  const uncertaintyMinutes = resolveUncertaintyMinutes(
    profile.birthTimeConfidence,
    profile.birthTimeUncertaintyMinutes,
  );
  const margins = bundle.timeMeta.marginsMinutes;
  const known = profile.birthTimeConfidence !== 'unknown';
  const d1LagnaReliable = known && uncertaintyMinutes <= margins.d1Lagna;
  return {
    uncertaintyMinutes,
    d1LagnaReliable,
    d9LagnaReliable: d1LagnaReliable && uncertaintyMinutes <= margins.d9Lagna,
    d10LagnaReliable: d1LagnaReliable && uncertaintyMinutes <= margins.d10Lagna,
    moonNakshatraReliable:
      profile.birthTimeConfidence === 'unknown'
        ? uncertaintyMinutes <= margins.moonNakshatra
        : uncertaintyMinutes <= margins.moonNakshatra,
  };
}

function planetBaseEffect(p: PlanetPosition, includeHousePlacement: boolean): number {
  let e = DIGNITY_EFFECT[p.dignity] ?? 0;
  if (includeHousePlacement) {
    if (isKendra(p.house) || isTrikona(p.house)) {
      e += 0.15;
    } else if (isUpachaya(p.house)) {
      e += 0.08;
    } else if (isDusthana(p.house)) {
      // H6 or H8 lord sitting in own dusthana softens harshness (Vipareeta theme)
      const ownsDusthana = p.lordOfHouses.some(h => isDusthana(h));
      e += ownsDusthana ? -0.05 : -0.2;
    }
  }
  if (p.isCombust) {
    e += p.name === 'Mercury' ? -0.05 : -0.15;
  }
  if (p.isVargottama) {
    e += 0.1;
  }
  return clampEffect(e);
}

function savHouseEffect(savValue: number): number {
  if (savValue >= 32) return 0.65;
  if (savValue >= 29) return 0.4;
  if (savValue >= 26) return 0.15;
  if (savValue >= 23) return -0.15;
  return -0.45;
}

/**
 * Resolves equal dual-house weight for planets owning two houses in D1 (Q-DualLord: equal weight).
 * Returns fraction in [0, 1] showing how strongly `planet` rules houses in `categoryHouses`.
 */
export function computeDualLordRelevance(
  lordOfHouses: number[],
  categoryHouses: number[],
): { matchedHouses: number[]; equalShareWeight: number } {
  if (lordOfHouses.length === 0) {
    return { matchedHouses: [], equalShareWeight: 0 };
  }
  const matched = lordOfHouses.filter(h => categoryHouses.includes(h));
  if (matched.length === 0) {
    return { matchedHouses: [], equalShareWeight: 0 };
  }
  // Equal weight across owned signs (single-sign planet: 1.0 when its house matches; dual-sign planet: 0.5 per matching house)
  return {
    matchedHouses: matched,
    equalShareWeight: matched.length / lordOfHouses.length,
  };
}

/**
 * Builds Slot A (Natal Domain Baseline) factors evaluated ONCE per category and horizon.
 * Never injects natal Kuja Dosha / Manglik or Kaal Sarp into Horoscope scoring.
 */
export function computeSlotANatalFactors(params: {
  profile: Pick<KundliProfile, 'birthTimeConfidence' | 'birthTimeUncertaintyMinutes'>;
  bundle: ComputedKundliBundle;
  category: HoroscopeCategoryId;
}): HoroscopeFactor[] {
  const { profile, bundle, category } = params;
  const cfg = CATEGORY_DOMAIN_CONFIG[category];
  const flags = evaluateBirthUncertainty(profile, bundle);
  const planetByName = new Map(bundle.planets.map(p => [p.name, p]));
  const factors: HoroscopeFactor[] = [];

  // 1. Primary House Lords (evaluated with equal weight to both owned houses per Q-DualLord)
  // Gated strictly on d1LagnaReliable.
  const seenLords = new Set<string>();
  for (let i = 0; i < cfg.primaryHouses.length; i++) {
    const targetHouse = cfg.primaryHouses[i];
    const lord = bundle.planets.find(p => p.lordOfHouses.includes(targetHouse));
    if (!lord || seenLords.has(lord.name)) continue;
    seenLords.add(lord.name);

    const dual = computeDualLordRelevance(lord.lordOfHouses, cfg.primaryHouses);
    // Primary domain houses H10 (career), H2/H11 (finance), H7 (relationships), H1 (health) have base weight 1.0,
    // scaled gently by dual-house equal share [0.5 .. 1.0] so both owned signs carry equal voice.
    const uWeight = Number((0.6 + 0.4 * dual.equalShareWeight).toFixed(3));
    const houseOwnedText =
      lord.lordOfHouses.length > 1
        ? `H${lord.lordOfHouses.join(' & H')} (equal dual-house weight)`
        : `H${lord.lordOfHouses[0]}`;

    factors.push({
      id: `slotA-${category}-lord-${lord.name}`,
      slot: 'A',
      category,
      label: `${lord.name} as ${houseOwnedText} lord`,
      sourceRule: 'BPHS / Laghu Parashari house lordship (Q-DualLord equal weight)',
      weight: uWeight,
      tau: 1,
      effect: flags.d1LagnaReliable ? planetBaseEffect(lord, true) : 0,
      available: flags.d1LagnaReliable,
      detail: flags.d1LagnaReliable
        ? `${lord.name} (${lord.dignity}) placed in H${lord.house} (${lord.sign}).`
        : `Omitted: birth-time uncertainty (${flags.uncertaintyMinutes}m) exceeds D1 Lagna margin (${bundle.timeMeta.marginsMinutes.d1Lagna.toFixed(1)}m).`,
    });
  }

  // 2. Natural Karakas (valid even if birth-time Lagna is uncertain; placement stays Lagna-agnostic when !d1LagnaReliable)
  for (const kName of cfg.karakas) {
    const kp = planetByName.get(kName);
    if (!kp) continue;
    // Skip duplicate double-weighting if Karaka is already the main H-lord with d1Reliable,
    // wait: instead evaluate Karaka dignity with modest u=0.8 so natal Baseline remains distinct.
    const alreadyLord = flags.d1LagnaReliable && seenLords.has(kName);
    factors.push({
      id: `slotA-${category}-karaka-${kName}`,
      slot: 'A',
      category,
      label: `Natural Karaka ${kName}`,
      sourceRule: 'BPHS natural Karaka dignity',
      weight: alreadyLord ? 0.55 : 0.85,
      tau: 1,
      effect: planetBaseEffect(kp, flags.d1LagnaReliable),
      available: true,
      detail: `${kName} in ${kp.sign} (${kp.dignity})${kp.isCombust ? ', combust' : ''}${kp.isVargottama ? ', Vargottama' : ''}.`,
    });
  }

  // 3. SAV Domain Strength (gated on d1LagnaReliable since savByHouse shifts with Lagna)
  const ak: AshtakavargaMatrix =
    bundle.ashtakavarga ?? computeAshtakavarga(bundle.planets, bundle.lagnaSignIndex);
  if (category === 'finance') {
    const h11 = ak.savByHouse[10] ?? 28;
    const h12 = ak.savByHouse[11] ?? 28;
    const diff = h11 - h12;
    const eff = clampEffect(diff >= 5 ? 0.65 : diff >= 2 ? 0.35 : diff <= -5 ? -0.6 : diff <= -2 ? -0.3 : 0);
    factors.push({
      id: `slotA-finance-sav-spread`,
      slot: 'A',
      category,
      label: `Ashtakavarga H11 vs H12 SAV (${h11} vs ${h12})`,
      sourceRule: 'BPHS Sarvashtakavarga Income vs Expenditure balance',
      weight: 0.75,
      tau: 1,
      effect: flags.d1LagnaReliable ? eff : 0,
      available: flags.d1LagnaReliable,
      detail: flags.d1LagnaReliable
        ? `H11 gains SAV ${h11} vs H12 outlay SAV ${h12} (net spread ${diff >= 0 ? `+${diff}` : diff}).`
        : 'Omitted: house-indexed SAV requires confirmed D1 Lagna.',
    });
  } else {
    const hNum = category === 'career' ? 10 : category === 'relationships' ? 7 : 1;
    const savVal = ak.savByHouse[hNum - 1] ?? 28;
    factors.push({
      id: `slotA-${category}-sav-h${hNum}`,
      slot: 'A',
      category,
      label: `H${hNum} Sarvashtakavarga (${savVal} bindus)`,
      sourceRule: 'BPHS Sarvashtakavarga house baseline',
      weight: 0.7,
      tau: 1,
      effect: flags.d1LagnaReliable ? savHouseEffect(savVal) : 0,
      available: flags.d1LagnaReliable,
      detail: flags.d1LagnaReliable
        ? `H${hNum} carries ${savVal} SAV bindus (mean ~28).`
        : `Omitted: H${hNum} SAV requires confirmed D1 Lagna.`,
    });
  }

  // 4. Divisional Chart Confirmations (D10 Career, D9 Relationships) strictly gated by varga margin
  if (cfg.vargaKey) {
    const vargaReliable =
      cfg.vargaKey === 'D10' ? flags.d10LagnaReliable : flags.d9LagnaReliable;
    const vargaChart =
      bundle.divisionalCharts?.[cfg.vargaKey] ??
      buildDivisionalChart(
        cfg.vargaKey === 'D10' ? 10 : 9,
        bundle.lagnaLon,
        bundle.planets,
        'classical',
      );
    const focusName = cfg.vargaKey === 'D10' ? 'Sun' : 'Venus';
    const focusPlanet = vargaChart?.planets?.find(p => p.name === focusName);
    const marginLimit =
      cfg.vargaKey === 'D10'
        ? bundle.timeMeta.marginsMinutes.d10Lagna
        : bundle.timeMeta.marginsMinutes.d9Lagna;

    let vEffect = 0;
    let vDetail = `Omitted: birth-time uncertainty (${flags.uncertaintyMinutes}m) exceeds ${cfg.vargaKey} Lagna margin (${marginLimit.toFixed(1)}m).`;
    if (vargaReliable && focusPlanet) {
      if (isKendra(focusPlanet.house) || isTrikona(focusPlanet.house)) {
        vEffect = 0.45;
      } else if (isDusthana(focusPlanet.house)) {
        vEffect = -0.3;
      } else {
        vEffect = 0.1;
      }
      vDetail = `${focusName} occupies ${cfg.vargaKey} H${focusPlanet.house} (${signName(focusPlanet.signIndex)}).`;
    }

    factors.push({
      id: `slotA-${category}-${cfg.vargaKey.toLowerCase()}`,
      slot: 'A',
      category,
      label: `${cfg.vargaLabel} alignment`,
      sourceRule: `BPHS ${cfg.vargaKey} dignity (strictly margin-gated)`,
      weight: 0.65,
      tau: 1,
      effect: vargaReliable ? vEffect : 0,
      available: Boolean(vargaReliable && focusPlanet),
      detail: vDetail,
    });
  }

  return factors;
}

export interface DashaOverlapSpan {
  mdLord: string;
  adLord: string;
  startJd: number;
  endJd: number;
  tau: number;
}

export function collectOverlappingDashaSpans(
  vimshottariTree: DashaNode[],
  periodStartJd: number,
  periodEndJd: number,
): DashaOverlapSpan[] {
  const totalDur = periodEndJd - periodStartJd;
  if (totalDur <= 0 || !vimshottariTree.length) return [];

  const spans: DashaOverlapSpan[] = [];
  for (const md of vimshottariTree) {
    const mdStart = md.startJd ?? 0;
    const mdEnd = md.endJd ?? 0;
    if (mdEnd <= periodStartJd || mdStart >= periodEndJd) continue;

    if (md.children && md.children.length > 0) {
      for (const ad of md.children) {
        const adStart = ad.startJd ?? 0;
        const adEnd = ad.endJd ?? 0;
        const ovStart = Math.max(periodStartJd, adStart);
        const ovEnd = Math.min(periodEndJd, adEnd);
        if (ovEnd > ovStart) {
          spans.push({
            mdLord: md.planet,
            adLord: ad.planet,
            startJd: ovStart,
            endJd: ovEnd,
            tau: (ovEnd - ovStart) / totalDur,
          });
        }
      }
    } else {
      const ovStart = Math.max(periodStartJd, mdStart);
      const ovEnd = Math.min(periodEndJd, mdEnd);
      if (ovEnd > ovStart) {
        spans.push({
          mdLord: md.planet,
          adLord: md.planet,
          startJd: ovStart,
          endJd: ovEnd,
          tau: (ovEnd - ovStart) / totalDur,
        });
      }
    }
  }
  return spans;
}

function dashaPairMutualSpacingEffect(mdPlanet: PlanetPosition, adPlanet: PlanetPosition): {
  effect: number;
  note: string;
} {
  const houseFromMd = ((adPlanet.signIndex - mdPlanet.signIndex + 12) % 12) + 1;
  const rel = getNaturalRelation(mdPlanet.name, adPlanet.name);
  let effect = 0;
  let relNote = `mutual ${houseFromMd}H spacing`;

  if ([1, 4, 5, 7, 9, 10, 11].includes(houseFromMd)) {
    effect += 0.35;
    relNote = `harmonious ${houseFromMd}th-from-MD spacing`;
  } else if (houseFromMd === 6 || houseFromMd === 8) {
    effect -= 0.4;
    relNote = `Shadashtaka (${houseFromMd}/8) friction from MD`;
  } else if (houseFromMd === 2 || houseFromMd === 12) {
    effect -= 0.2;
    relNote = `Dwidwadasha (${houseFromMd}/12) adjustment from MD`;
  }

  if (rel === 'Friend') effect += 0.15;
  else if (rel === 'Enemy') effect -= 0.15;

  return { effect: clampEffect(effect), note: relNote };
}

/**
 * Builds Slot B (Vimshottari MD/AD Trigger) factors across all [periodStartJd, periodEndJd) overlaps.
 * - Uses equal weight when AD/MD lords own dual category houses.
 * - Caps Antardasha factor weight via AD_TRANSIT_OVERLAP_CAP (0.50x) if `adLord` is already in Slot C.
 */
export function computeSlotBDashaFactors(params: {
  profile: Pick<KundliProfile, 'birthTimeConfidence' | 'birthTimeUncertaintyMinutes'>;
  bundle: ComputedKundliBundle;
  category: HoroscopeCategoryId;
  periodStartJd: number;
  periodEndJd: number;
  activeTransitPlanetsInSlotC?: Set<string>;
}): HoroscopeFactor[] {
  const {
    profile,
    bundle,
    category,
    periodStartJd,
    periodEndJd,
    activeTransitPlanetsInSlotC = new Set(),
  } = params;
  const flags = evaluateBirthUncertainty(profile, bundle);
  const cfg = CATEGORY_DOMAIN_CONFIG[category];
  const spans = collectOverlappingDashaSpans(
    bundle.vimshottariTree,
    periodStartJd,
    periodEndJd,
  );
  if (spans.length === 0) return [];

  const planetByName = new Map(bundle.planets.map(p => [p.name, p]));
  const factors: HoroscopeFactor[] = [];

  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i];
    const mdP = planetByName.get(sp.mdLord);
    const adP = planetByName.get(sp.adLord);
    if (!mdP || !adP) continue;

    // 1. Inter-lord spacing & relationship (valid even if Lagna uncertain, provided Moon Nakshatra is reliable)
    const spacing = dashaPairMutualSpacingEffect(mdP, adP);
    const adOverlapScale = activeTransitPlanetsInSlotC.has(sp.adLord)
      ? AD_TRANSIT_OVERLAP_CAP
      : 1.0;

    // 2. Domain activation of AD lord (dignity + house ownership)
    let domainEff = DIGNITY_EFFECT[adP.dignity] * 0.65;
    let domainNote = `${sp.adLord} (${adP.dignity})`;

    if (flags.d1LagnaReliable) {
      const dual = computeDualLordRelevance(adP.lordOfHouses, cfg.primaryHouses);
      if (dual.matchedHouses.length > 0) {
        // Equal dual-house weight applied cleanly
        domainEff += 0.35 * dual.equalShareWeight;
        domainNote += `, rules H${dual.matchedHouses.join(' & H')}`;
      }
      if (adP.functionalNature === 'Yogakaraka') {
        domainEff += 0.2;
      } else if (isDusthana(adP.house) && !adP.lordOfHouses.some(h => isDusthana(h))) {
        domainEff -= 0.15;
      }
    } else if (cfg.karakas.includes(sp.adLord)) {
      domainEff += 0.2;
      domainNote += ' (natural Karaka)';
    }

    const combinedEff = flags.moonNakshatraReliable
      ? clampEffect(0.55 * spacing.effect + 0.45 * domainEff)
      : 0;

    factors.push({
      id: `slotB-${category}-${sp.mdLord}-${sp.adLord}-${i}`,
      slot: 'B',
      category,
      label: `${sp.mdLord}-${sp.adLord} Dasha`,
      sourceRule: 'Phaladeepika Ch. 20 to 21 / Laghu Parashari MD-AD trigger',
      weight: Number((1.0 * adOverlapScale).toFixed(3)),
      tau: sp.tau,
      effect: combinedEff,
      available: flags.moonNakshatraReliable,
      detail: flags.moonNakshatraReliable
        ? `${domainNote}; ${spacing.note}${adOverlapScale < 1 ? ' (AD weight capped 0.5x vs Slot C)' : ''}.`
        : `Omitted: birth-time uncertainty (${flags.uncertaintyMinutes}m) exceeds Moon Nakshatra boundary (${bundle.timeMeta.marginsMinutes.moonNakshatra.toFixed(1)}m).`,
    });
  }

  return factors;
}
