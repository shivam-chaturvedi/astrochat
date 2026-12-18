import { SIGN_LORDS } from '../data/astroConstants';
import {
  BhavaBalaEntry,
  ComputedYogaItem,
  ShadbalaEntry,
} from '../types/astro';
import {
  ChartFactorRef,
  PredictionInputPayload,
  PredictionRuleSpec,
  RuleEvaluationMatch,
} from '../types/prediction';
import { signName } from './core';

type PayloadPlanet = PredictionInputPayload['planetaryPositions'][number];

const KENDRA = new Set([1, 4, 7, 10]);
const TRIKONA = new Set([1, 5, 9]);
const DUSTHANA = new Set([6, 8, 12]);
const STRONG_DIGNITIES = new Set<string>([
  'Exalted',
  'Moolatrikona',
  'Own Sign',
  'Great Friend',
]);

function getPlanet(
  ctx: PredictionInputPayload,
  name: string,
): PayloadPlanet | undefined {
  return ctx.planetaryPositions.find(p => p.name === name);
}

function getHouseLordPlanet(
  ctx: PredictionInputPayload,
  house: number,
): { lordName: string; lord: PayloadPlanet } | null {
  const entry = ctx.houses.wholeSignHouseLords?.find(h => h.house === house);
  if (!entry) return null;
  const lord = getPlanet(ctx, entry.lordPlanet);
  if (!lord) return null;
  return { lordName: entry.lordPlanet, lord };
}

function getHouseOccupants(
  ctx: PredictionInputPayload,
  house: number,
): PayloadPlanet[] {
  const names = ctx.natalChart.houseOccupantsWholeSign?.[house] ?? [];
  return names
    .map(n => getPlanet(ctx, n))
    .filter((p): p is PayloadPlanet => Boolean(p));
}

function getShadbala(
  ctx: PredictionInputPayload,
  planetName: string,
): ShadbalaEntry | undefined {
  return ctx.planetaryStrengths?.find(s => s.planet === planetName);
}

function getBhavaBala(
  ctx: PredictionInputPayload,
  house: number,
): BhavaBalaEntry | undefined {
  return ctx.bhavaBala?.find(b => b.house === house);
}

function getSavForHouse(
  ctx: PredictionInputPayload,
  house: number,
): number | null {
  const arr = ctx.ashtakavarga?.savByHouse;
  if (!arr || arr.length < house) return null;
  return arr[house - 1];
}

function getYoga(
  ctx: PredictionInputPayload,
  idOrPrefix: string,
): ComputedYogaItem | undefined {
  return [...ctx.yogas, ...ctx.doshas].find(
    y => y.id === idOrPrefix || y.id.startsWith(idOrPrefix),
  );
}

function evaluateDualLordWeight(lord: PayloadPlanet, targetHouse: number): string {
  const owned = lord.lordOfHouses ?? [targetHouse];
  if (owned.length <= 1) return `${lord.name} rules H${targetHouse}`;
  const weight = (1 / owned.length).toFixed(2);
  return `${lord.name} equally co-rules H${owned.join(' & H')} (weight ${weight} each)`;
}

function formatDignityStr(p: PayloadPlanet): string {
  const mods: string[] = [];
  if (p.dignity) mods.push(p.dignity);
  if (p.isRetrograde) mods.push('Retrograde');
  if (p.isCombust) mods.push('Combust');
  return mods.join(', ') || 'Placed';
}

function getGrahaAspectsToHouse(
  ctx: PredictionInputPayload,
  house: number,
): string[] {
  if (!ctx.aspects?.grahaDrishti) return [];
  return Array.from(
    new Set(
      ctx.aspects.grahaDrishti
        .filter(a => a.toHouse === house)
        .map(a => a.fromPlanet),
    ),
  );
}

function getActiveChainString(ctx: PredictionInputPayload): {
  label: string;
  startIso?: string;
  endIso?: string;
} | null {
  const ch = ctx.dashaSystems.vimshottari.activeChainAtTarget;
  if (!ch) return null;
  return {
    label: `${ch.md} MD · ${ch.ad} AD · ${ch.pd} PD`,
    startIso: ch.adStartUtcIso ?? ch.mdStartUtcIso ?? undefined,
    endIso: ch.adEndUtcIso ?? ch.mdEndUtcIso ?? undefined,
  };
}

function planetInHouseSet(p: PayloadPlanet, houses: Set<number>): boolean {
  return p.wholeSignHouse !== null && houses.has(p.wholeSignHouse);
}

function scorePlacementPolarity(
  p: PayloadPlanet,
): 'supportive' | 'challenging' | 'mixed' | 'neutral' {
  const strongDig = p.dignity !== null && STRONG_DIGNITIES.has(p.dignity);
  const weakDig = p.dignity === 'Debilitated' || p.dignity === 'Great Enemy';
  const goodHouse =
    p.wholeSignHouse !== null &&
    (KENDRA.has(p.wholeSignHouse) || TRIKONA.has(p.wholeSignHouse));
  const dusthana = p.wholeSignHouse !== null && DUSTHANA.has(p.wholeSignHouse);

  if ((strongDig || goodHouse) && !weakDig && !dusthana && !p.isCombust) {
    return 'supportive';
  }
  if ((weakDig || dusthana) && !strongDig && !goodHouse) {
    return 'challenging';
  }
  if (weakDig || dusthana || p.isCombust) {
    return 'mixed';
  }
  return 'neutral';
}

function getDashaPlanetsMatch(
  ctx: PredictionInputPayload,
  planetsOfInterest: Set<string>,
): { matched: string[]; chLabel: { label: string; startIso?: string; endIso?: string } } | null {
  const vim = ctx.dashaSystems.vimshottari;
  if (vim.cycleRangeStatus === 'pre_birth') return null;
  const ch = vim.activeChainAtTarget;
  if (!ch) return null;
  const matched: string[] = [];
  if (planetsOfInterest.has(ch.md)) matched.push(`Mahadasha: ${ch.md}`);
  if (planetsOfInterest.has(ch.ad)) matched.push(`Antardasha: ${ch.ad}`);
  if (planetsOfInterest.has(ch.pd)) matched.push(`Pratyantar: ${ch.pd}`);
  return {
    matched,
    chLabel: {
      label: `${ch.md} MD · ${ch.ad} AD · ${ch.pd} PD`,
      startIso: ch.adStartUtcIso ?? ch.mdStartUtcIso ?? undefined,
      endIso: ch.adEndUtcIso ?? ch.mdEndUtcIso ?? undefined,
    },
  };
}

function checkVargaDignityOrOwn(
  signIndex: number | null,
  planetName: string,
): string {
  if (signIndex === null) return 'Unknown sign';
  const lord = SIGN_LORDS[signIndex];
  if (lord === planetName) return `Own Sign (${signName(signIndex)})`;
  return signName(signIndex);
}

// ---------------------------------------------------------------------------
// Complete Parashari Rule Catalog (9 Categories A..I, L1..L6)
// ---------------------------------------------------------------------------
export const PARASHARI_PREDICTION_RULES: PredictionRuleSpec[] = [
  // =========================================================================
  // A. PERSONALITY & TEMPERAMENT
  // =========================================================================
  {
    ruleId: 'PERS_L1_LAGNA_LORD',
    ruleName: 'Lagna Sign, 1st Lord & H1 Occupants',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'pers_lagna_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 100,
    sourceReference: 'BPHS Ch. 12 (Tanubhava Phala); Q-DualLord',
    exceptionsChecked: [
      'Equal dual-lordship weight for 1st lord owning second house',
      'Combustion / debility checked before declaring strength',
    ],
    limitations: ['Whole-sign Rashi house frame from confirmed Lagna sign'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const asc = ctx.houses.ascendant;
      const l1 = getHouseLordPlanet(ctx, 1);
      if (!l1) return null;
      const occ = getHouseOccupants(ctx, 1);
      const aspects = getGrahaAspectsToHouse(ctx, 1);
      const pol = scorePlacementPolarity(l1.lord);

      const sup: ChartFactorRef[] = [];
      const mod: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];

      const ascText = asc
        ? `${asc.signName} Lagna (${asc.nakshatraName} Pada ${asc.pada})`
        : `${signName(ctx.natalChart.lagnaSignIndex ?? 0)} Lagna`;
      sup.push({ code: 'LAGNA', label: ascText });
      mod.push({
        code: 'L1_LORD',
        label: `1st lord ${l1.lordName} in H${l1.lord.wholeSignHouse ?? '?'} (${l1.lord.signName ?? '?'}, ${formatDignityStr(l1.lord)}; ${evaluateDualLordWeight(l1.lord, 1)})`,
      });
      if (occ.length > 0) {
        mod.push({
          code: 'H1_OCC',
          label: `H1 occupied by ${occ.map(p => `${p.name} (${formatDignityStr(p)})`).join(', ')}`,
        });
      }
      if (aspects.length > 0) {
        mod.push({
          code: 'H1_DRISHTI',
          label: `Graha Drishti on H1 from ${aspects.join(', ')}`,
        });
      }
      if (pol === 'challenging' || pol === 'mixed') {
        contra.push({
          code: 'L1_MOD',
          label: `1st lord ${l1.lordName} navigates ${l1.lord.isCombust ? 'combustion' : `H${l1.lord.wholeSignHouse ?? '?'} / ${l1.lord.dignity ?? 'strained'} placement`}`,
        });
      }

      const occPhrase =
        occ.length > 0
          ? ` with ${occ.map(p => p.name).join(' and ')} in the 1st house`
          : '';
      const summary = `${ascText} shapes a foundational temperament anchored by ${l1.lordName} in House ${l1.lord.wholeSignHouse ?? '?'} (${l1.lord.signName ?? '?'})${occPhrase}.`;

      return {
        title: `Lagna & 1st Lord Baseline (${l1.lordName})`,
        supportingFactors: sup,
        modifyingFactors: mod,
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: summary,
        baseStrength: pol === 'supportive' ? 'strong' : 'moderate',
        polarityOverride: pol,
      };
    },
  },
  {
    ruleId: 'PERS_L1_MOON_SUN_CORE',
    ruleName: 'Moon Sign, Nakshatra & Sun Vitality Core',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'pers_luminary_core',
    requiredInputs: ['planetaryPositions'],
    requiredPlanetSigns: ['Moon', 'Sun'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 88,
    sourceReference: 'BPHS Ch. 3 & Ch. 24 (Chandra/Surya Rashi Phala)',
    exceptionsChecked: ['Evaluated independently of D1 Lagna under uncertain birth time'],
    limitations: ['Sign and Nakshatra levels follow per-body certainty margins'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const moon = getPlanet(ctx, 'Moon');
      const sun = getPlanet(ctx, 'Sun');
      if (!moon || !sun || !moon.signName || !sun.signName) return null;

      const sup: ChartFactorRef[] = [
        {
          code: 'CHANDRA',
          label: `Moon in ${moon.signName}${moon.nakshatraName ? ` (${moon.nakshatraName}${moon.pada ? ` P${moon.pada}` : ''})` : ''} · ${formatDignityStr(moon)}`,
        },
        {
          code: 'SURYA',
          label: `Sun in ${sun.signName}${sun.nakshatraName ? ` (${sun.nakshatraName})` : ''} · ${formatDignityStr(sun)}`,
        },
      ];
      const contra: ChartFactorRef[] = [];
      if (moon.dignity === 'Debilitated') {
        contra.push({ code: 'MOON_DEB', label: 'Moon debilitated in Scorpio (heightened emotional sensitivity)' });
      }
      if (sun.dignity === 'Debilitated') {
        contra.push({ code: 'SUN_DEB', label: 'Sun debilitated in Libra (diplomatic rather than assertive expression)' });
      }

      const summary = `Mental temperament reflects Moon in ${moon.signName}${moon.nakshatraName ? ` (${moon.nakshatraName})` : ''}, balanced by purposeful expression through Sun in ${sun.signName}.`;

      return {
        title: `Mind & Will Core (${moon.signName} Moon · ${sun.signName} Sun)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: summary,
        baseStrength: 'moderate',
        polarityOverride: contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'PERS_L1_YOGA_KEMADRUMA',
    ruleName: 'Classical Personality Yogas & Kemadruma Cancellation',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D1',
    analyticalLayer: 'L6_CONTRADICTION_CANCELLATION',
    correlationGroupKey: 'pers_yoga_balance',
    requiredInputs: ['yogasAndDoshas'],
    allowPartial: true,
    basePolarity: 'mixed',
    priority: 82,
    sourceReference: 'Phaladeepika Ch. 6 & BPHS Kemadruma Bhanga',
    exceptionsChecked: ['Kemadruma Kendra cancellation', 'Pancha Mahapurusha dignity/Kendra check'],
    limitations: ['Cancellation logic unavailable when running AiKundliContext fallback'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const interesting = [...ctx.yogas, ...ctx.doshas].filter(
        y =>
          y.id === 'gajakesari' ||
          y.id.startsWith('maha-') ||
          y.id === 'kemadruma',
      );
      if (interesting.length === 0) return null;

      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      const exceptions: string[] = [];

      for (const y of interesting) {
        if (y.id === 'kemadruma') {
          if (y.present && !y.cancelled) {
            contra.push({ code: 'KEMADRUMA', label: y.summary });
          } else if (y.cancelled) {
            exceptions.push('Kemadruma Yoga cancelled by strong Kendra placement');
            sup.push({ code: 'KEMADRUMA_CANCELLED', label: y.summary });
          }
        } else if (y.present) {
          sup.push({ code: y.id.toUpperCase(), label: `${y.name}: ${y.summary}` });
        }
      }

      if (sup.length === 0 && contra.length === 0) return null;

      return {
        title: contra.length > 0 ? 'Personality Yoga & Kemadruma Factor' : 'Benefic Temperament Yogas',
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        exceptionsEvaluated: exceptions,
        activePeriod: getActiveChainString(ctx),
        renderedSummary:
          contra.length > 0
            ? contra[0].label
            : sup.map(s => s.label).slice(0, 2).join(' '),
        baseStrength: sup.length > 0 && contra.length === 0 ? 'moderate' : 'weak',
        polarityOverride:
          contra.length > 0 && sup.length > 0
            ? 'mixed'
            : contra.length > 0
              ? 'challenging'
              : 'supportive',
      };
    },
  },
  {
    ruleId: 'PERS_L2_LAGNA_SHADBALA',
    ruleName: '1st Lord & Moon Shadbala Strength',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'pers_strength',
    requiredInputs: ['planetaryStrengths', 'bhavaBala', 'natalHouseFrame'],
    basePolarity: 'supportive',
    priority: 76,
    sourceReference: 'BPHS Ch. 27 (Shadbala & BhavaBala)',
    exceptionsChecked: ['Requires Rupas >= requiredRupas benchmark'],
    limitations: ['Omitted in AiKundliContext fallback'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l1 = getHouseLordPlanet(ctx, 1);
      if (!l1) return null;
      const sbL1 = getShadbala(ctx, l1.lordName);
      const sbMoon = getShadbala(ctx, 'Moon');
      const bb1 = getBhavaBala(ctx, 1);
      if (!sbL1 && !sbMoon && !bb1) return null;

      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];

      if (sbL1) {
        const ref = {
          code: 'SB_L1',
          label: `1st lord ${l1.lordName}: ${sbL1.rupas} Rupas (${sbL1.percentOfRequired}% of ${sbL1.requiredRupas} req, ${sbL1.status})`,
        };
        if (sbL1.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (sbMoon) {
        const ref = {
          code: 'SB_MOON',
          label: `Moon Shadbala: ${sbMoon.rupas} Rupas (${sbMoon.percentOfRequired}%, ${sbMoon.status})`,
        };
        if (sbMoon.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (bb1) {
        sup.push({ code: 'BB_H1', label: `H1 BhavaBala: ${bb1.totalRupas} Rupas (Rank #${bb1.rank})` });
      }

      const summary = `Lagna strength shows ${sbL1 ? `${l1.lordName} at ${sbL1.percentOfRequired}% of classical Rupas` : 'evaluated BhavaBala'}${sbMoon ? ` and Moon at ${sbMoon.percentOfRequired}%` : ''}.`;
      return {
        title: 'Constitutional Strength (Shadbala & H1 BhavaBala)',
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: summary,
        baseStrength: contra.length === 0 ? 'strong' : 'moderate',
        polarityOverride: contra.length > sup.length ? 'challenging' : contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'PERS_L3_D9_LAGNA_NAVAMSHA',
    ruleName: 'Navamsha (D9) Lagna & Inner Core',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D9',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'pers_d9_varga',
    requiredInputs: ['divisionalChartComponents.D9.ascendantAndHouses'],
    requiredVargaComponent: { chartId: 'D9', scope: 'ascendant_and_houses' },
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 72,
    sourceReference: 'BPHS Ch. 6 & Phaladeepika (Navamsha)',
    exceptionsChecked: ['Suppressed automatically if birthTimeUncertainty > D9 Lagna margin'],
    limitations: ['Gated strictly by C++ bisection D9 Lagna margin'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d9 = ctx.divisionalCharts.D9;
      if (!d9?.ascendant) return null;
      const vargottama = ctx.planetaryPositions.filter(p => p.isVargottama === true).map(p => p.name);
      return {
        title: `Navamsha (D9) Lagna in ${d9.ascendant.signName}`,
        supportingFactors: [
          {
            code: 'D9_LAGNA',
            label: `D9 Ascendant in ${d9.ascendant.signName} (${d9.ascendant.degInSignFloat.toFixed(1)}°)`,
          },
          ...(vargottama.length > 0
            ? [{ code: 'VARGOTTAMA', label: `Vargottama bodies: ${vargottama.join(', ')}` }]
            : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Inner orientation in Navamsha (D9) rises in ${d9.ascendant.signName}${vargottama.length > 0 ? `, reinforced by Vargottama ${vargottama.join(', ')}` : ''}.`,
        baseStrength: vargottama.length > 0 ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'PERS_L3_D9_MOON_VARGOTTAMA',
    ruleName: 'Navamsha (D9) Moon Placement (Decoupled)',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'D9',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'pers_d9_varga',
    requiredInputs: ['divisionalChartComponents.D9.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D9',
      scope: 'planet_varga_signs',
      targetPlanets: ['Moon'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 64,
    sourceReference: 'BPHS Ch. 6 (D9 Planetary Sign Strength)',
    exceptionsChecked: ['Evaluated even if D9 Lagna is suppressed when Moon D9 cusp margin allows'],
    limitations: ['Sign placement only when D9 Lagna houses are suppressed'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d9Moon = ctx.divisionalCharts.D9?.planets.find(p => p.name === 'Moon');
      if (!d9Moon?.signName) return null;
      const d1Moon = getPlanet(ctx, 'Moon');
      const isVarg = d1Moon?.signIndex === d9Moon.signIndex;
      return {
        title: `D9 Moon in ${d9Moon.signName}${isVarg ? ' (Vargottama)' : ''}`,
        supportingFactors: [
          {
            code: 'D9_MOON',
            label: `Moon in ${d9Moon.signName} in D9${isVarg ? ' (matches D1 sign, Vargottama)' : ''}`,
          },
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Moon occupies ${d9Moon.signName} in Navamsha${isVarg ? ', attaining Vargottama steadiness across inner and outer charts' : ''}.`,
        baseStrength: isVarg ? 'strong' : 'moderate',
        polarityOverride: isVarg ? 'supportive' : 'neutral',
      };
    },
  },
  {
    ruleId: 'PERS_L4_DASHA_TONE',
    ruleName: 'Active Dasha Interaction with Lagna Lord',
    system: 'parashari',
    category: 'personality',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'pers_dasha_tone',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 70,
    sourceReference: 'Laghu Parashari (Dasha Phala)',
    exceptionsChecked: ['Pre-birth target date guard'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l1 = getHouseLordPlanet(ctx, 1);
      const ch = ctx.dashaSystems.vimshottari.activeChainAtTarget;
      if (!l1 || !ch) return null;
      const mdPlanet = getPlanet(ctx, ch.md);
      const adPlanet = getPlanet(ctx, ch.ad);
      const disp = ctx.planetaryRelationships.dispositors.find(
        d => d.planet === ch.md,
      );
      const isL1Active = ch.md === l1.lordName || ch.ad === l1.lordName;
      return {
        title: `Active ${ch.md}-${ch.ad} Temperament Shift`,
        supportingFactors: [
          {
            code: 'ACTIVE_MD_AD',
            label: `Active ${ch.md} MD (${mdPlanet ? formatDignityStr(mdPlanet) : ''}) / ${ch.ad} AD (${adPlanet ? formatDignityStr(adPlanet) : ''})`,
          },
          ...(disp
            ? [{ code: 'MD_DISP', label: `MD lord dispositor: ${disp.dispositorPlanet} (${disp.panchadhaRelation})` }]
            : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: isL1Active
          ? `1st lord ${l1.lordName} is directly active in the current ${ch.md}-${ch.ad} cycle, bringing personal identity and self-direction to the forefront.`
          : `Current ${ch.md} Mahadasha / ${ch.ad} Antardasha shifts focus toward House ${mdPlanet?.wholeSignHouse ?? '?'} and House ${adPlanet?.wholeSignHouse ?? '?'} themes.`,
        baseStrength: isL1Active ? 'strong' : 'moderate',
        polarityOverride: isL1Active ? 'supportive' : 'neutral',
      };
    },
  },

  // =========================================================================
  // B. CAREER & PROFESSION
  // =========================================================================
  {
    ruleId: 'CAREER_L1_H10_LORD',
    ruleName: '10th House & 10th Lord Vocational Promise',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'career_h10_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 100,
    sourceReference: 'BPHS Ch. 21 (Karmabhava Phala); Q-DualLord',
    exceptionsChecked: ['Equal dual-lordship weight if 10th lord rules a second house', 'Combustion check'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l10 = getHouseLordPlanet(ctx, 10);
      if (!l10) return null;
      const h10Occ = getHouseOccupants(ctx, 10);
      const h10Sign = ctx.houses.wholeSignHouseLords?.find(h => h.house === 10)?.signName ?? '?';
      const aspects = getGrahaAspectsToHouse(ctx, 10);
      const pol = scorePlacementPolarity(l10.lord);

      const sup: ChartFactorRef[] = [
        {
          code: 'H10_SIGN',
          label: `10th house in ${h10Sign}; lord ${l10.lordName} in H${l10.lord.wholeSignHouse ?? '?'} (${l10.lord.signName ?? '?'}, ${formatDignityStr(l10.lord)}; ${evaluateDualLordWeight(l10.lord, 10)})`,
        },
      ];
      if (h10Occ.length > 0) {
        sup.push({
          code: 'H10_OCC',
          label: `10th house occupants: ${h10Occ.map(p => `${p.name} (${formatDignityStr(p)})`).join(', ')}`,
        });
      }
      if (aspects.length > 0) {
        sup.push({ code: 'H10_ASP', label: `Graha Drishti on H10: ${aspects.join(', ')}` });
      }
      const contra: ChartFactorRef[] = [];
      if (pol === 'challenging' || pol === 'mixed') {
        contra.push({
          code: 'H10_MOD',
          label: `10th lord ${l10.lordName} faces friction (${l10.lord.isCombust ? 'Combust' : `${l10.lord.dignity ?? 'H' + l10.lord.wholeSignHouse}`})`,
        });
      }

      return {
        title: `10th House Vocational Axis (${h10Sign} · Lord ${l10.lordName})`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Career expression centers on ${h10Sign} with 10th lord ${l10.lordName} placed in House ${l10.lord.wholeSignHouse ?? '?'} (${l10.lord.signName ?? '?'})${h10Occ.length > 0 ? ` and ${h10Occ.map(p => p.name).join(', ')} activating the 10th house directly` : ''}.`,
        baseStrength: pol === 'supportive' ? 'strong' : 'moderate',
        polarityOverride: pol,
      };
    },
  },
  {
    ruleId: 'CAREER_L1_RAJYOGA',
    ruleName: 'Kendra-Trikona & Vipreet Career Yogas',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'career_yoga_promise',
    requiredInputs: ['yogasAndDoshas'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 86,
    sourceReference: 'BPHS Ch. 41 (Rajayoga Adhyaya)',
    exceptionsChecked: ['Evaluated for angular-trinal lord connections'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const raj = getYoga(ctx, 'rajyoga');
      const vip = getYoga(ctx, 'vipreet');
      const active = [raj, vip].filter((y): y is ComputedYogaItem => Boolean(y && y.present));
      if (active.length === 0) return null;
      return {
        title: active.map(y => y.name).join(' & '),
        supportingFactors: active.map(y => ({
          code: y.id.toUpperCase(),
          label: y.summary,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: active.map(y => y.summary).join(' '),
        baseStrength: 'strong',
      };
    },
  },
  {
    ruleId: 'CAREER_L2_H10_STRENGTH',
    ruleName: 'H10 BhavaBala, Shadbala & SAV Work Capacity',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'career_strength',
    requiredInputs: ['planetaryStrengths', 'bhavaBala', 'ashtakavarga', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 78,
    sourceReference: 'BPHS Ch. 27 & Ch. 66 (Ashtakavarga Bindus)',
    exceptionsChecked: ['Requires confirmed H10 house frame for BhavaBala & savByHouse'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l10 = getHouseLordPlanet(ctx, 10);
      if (!l10) return null;
      const bb10 = getBhavaBala(ctx, 10);
      const sav10 = getSavForHouse(ctx, 10);
      const sb10 = getShadbala(ctx, l10.lordName);
      const sbSat = getShadbala(ctx, 'Saturn');
      if (!bb10 && sav10 === null && !sb10) return null;

      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      if (sb10) {
        const ref = { code: 'SB_L10', label: `10th lord ${l10.lordName}: ${sb10.percentOfRequired}% Shadbala (${sb10.status})` };
        if (sb10.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (sav10 !== null) {
        const ref = { code: 'SAV_H10', label: `H10 Sarvashtakavarga: ${sav10} bindus (benchmark ~28)` };
        if (sav10 >= 28) sup.push(ref);
        else contra.push(ref);
      }
      if (bb10) sup.push({ code: 'BB_H10', label: `H10 BhavaBala: ${bb10.totalRupas} Rupas (#${bb10.rank})` });
      if (sbSat && sbSat.planet !== l10.lordName) {
        sup.push({ code: 'SB_SAT', label: `Karma karaka Saturn: ${sbSat.percentOfRequired}% (${sbSat.status})` });
      }

      return {
        title: `10th House Resource Strength (${sav10 ?? '?'} SAV · ${sb10?.percentOfRequired ?? '?'}% L10)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Professional execution capacity registers ${sav10 !== null ? `${sav10} SAV bindus in H10` : 'evaluated BhavaBala'}${sb10 ? ` with 10th lord ${l10.lordName} at ${sb10.percentOfRequired}% Shadbala` : ''}.`,
        baseStrength: sup.length >= 2 && contra.length === 0 ? 'strong' : 'moderate',
        polarityOverride: contra.length > sup.length ? 'challenging' : contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'CAREER_L3_D10_LAGNA',
    ruleName: 'Dashamsha (D10) Ascendant & 10th House Frame',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D10',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'career_d10_varga',
    requiredInputs: ['divisionalChartComponents.D10.ascendantAndHouses'],
    requiredVargaComponent: { chartId: 'D10', scope: 'ascendant_and_houses' },
    basePolarity: 'supportive',
    priority: 75,
    sourceReference: 'BPHS Ch. 6 (Dashamsha Career Chart)',
    exceptionsChecked: ['Suppressed automatically if birthTimeUncertainty > C++ D10 Lagna margin'],
    limitations: ['Strictly gated by C++ bisection D10 Lagna margin'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d10 = ctx.divisionalCharts.D10;
      if (!d10?.ascendant) return null;
      const d10H10 = d10.planets.filter(p => p.house === 10).map(p => p.name);
      return {
        title: `Dashamsha (D10) Lagna in ${d10.ascendant.signName}`,
        supportingFactors: [
          { code: 'D10_ASC', label: `D10 Ascendant: ${d10.ascendant.signName}` },
          ...(d10H10.length > 0 ? [{ code: 'D10_H10', label: `D10 H10 occupied by ${d10H10.join(', ')}` }] : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Dashamsha (D10) rises in ${d10.ascendant.signName}${d10H10.length > 0 ? ` with ${d10H10.join(', ')} in D10 House 10, sharpening vocational specialization` : ', clarifying the career environment'}.`,
        baseStrength: d10H10.length > 0 ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'CAREER_L3_D10_PLANETS',
    ruleName: 'Dashamsha (D10) Saturn, Sun & Mercury Signs (Decoupled)',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D10',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'career_d10_varga',
    requiredInputs: ['divisionalChartComponents.D10.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D10',
      scope: 'planet_varga_signs',
      targetPlanets: ['Saturn', 'Sun', 'Mercury'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 66,
    sourceReference: 'BPHS Ch. 6 (D10 Karaka Placements)',
    exceptionsChecked: ['Evaluated even when D10 Lagna is suppressed due to birth-time uncertainty'],
    limitations: ['Sign-only confirmation when D10 Ascendant houses are uncertain'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d10 = ctx.divisionalCharts.D10;
      if (!d10) return null;
      const targets = ['Saturn', 'Sun', 'Mercury']
        .map(n => d10.planets.find(p => p.name === n))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.planetVargaSignReliable && p.signName));
      if (targets.length === 0) return null;

      const ownHits = targets.filter(p => SIGN_LORDS[p.signIndex!] === p.name);
      return {
        title: `D10 Career Karakas (${targets.map(p => `${p.abbr} in ${p.signName}`).join(' · ')})`,
        supportingFactors: targets.map(p => ({
          code: `D10_${p.abbr.toUpperCase()}`,
          label: `D10 ${p.name}: ${checkVargaDignityOrOwn(p.signIndex, p.name)}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Stable D10 planetary placements show ${targets.map(p => `${p.name} in ${p.signName}`).join(', ')}${ownHits.length > 0 ? ` (${ownHits.map(p => p.name).join(', ')} in Own Sign)` : ''}.`,
        baseStrength: ownHits.length > 0 ? 'strong' : 'moderate',
        polarityOverride: ownHits.length > 0 ? 'supportive' : 'neutral',
      };
    },
  },
  {
    ruleId: 'CAREER_L4_DASHA_H10',
    ruleName: 'Active Dasha Activation of Career Axis',
    system: 'parashari',
    category: 'career',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'career_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 85,
    sourceReference: 'Laghu Parashari (Karma Bhava Dasha Activation)',
    exceptionsChecked: ['Pre-birth target date check'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l10 = getHouseLordPlanet(ctx, 10);
      if (!l10) return null;
      const h10Occ = getHouseOccupants(ctx, 10).map(p => p.name);
      const l9 = getHouseLordPlanet(ctx, 9)?.lordName;
      const careerSet = new Set([l10.lordName, ...h10Occ, 'Saturn', 'Sun', ...(l9 ? [l9] : [])]);
      const match = getDashaPlanetsMatch(ctx, careerSet);
      if (!match || match.matched.length === 0) return null;

      return {
        title: `Career Dasha Activation (${match.matched.join(', ')})`,
        supportingFactors: match.matched.map((m, i) => ({
          code: `CAREER_DASHA_${i}`,
          label: `${m} directly links with 10th lord/karakas under ${match.chLabel.label}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: match.chLabel,
        renderedSummary: `Under ${match.chLabel.label}, career significators (${match.matched.join(' & ')}) are actively triggered for professional responsibility and visible work strides.`,
        baseStrength: match.matched.length >= 2 ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'CAREER_L5_GOCHARA_SATURN_JUPITER',
    ruleName: 'Saturn & Jupiter Gochara Over Work Houses',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'career_transit',
    requiredInputs: ['gochara'],
    basePolarity: 'neutral',
    priority: 74,
    sourceReference: 'Phaladeepika Ch. 26 (Gochara & Vedha)',
    exceptionsChecked: ['Vedha obstruction & Vipareeta Vedha relief applied', 'Strict Chandrabala {1,3,6,7,10,11}'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const sat = ctx.gochara?.transits.find(t => t.planet === 'Saturn');
      const jup = ctx.gochara?.transits.find(t => t.planet === 'Jupiter');
      if (!sat && !jup) return null;

      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];

      for (const tr of [jup, sat]) {
        if (!tr) continue;
        const txt = `${tr.planet} in ${tr.currentSign} (H${tr.houseFromMoon} from Moon / H${tr.houseFromLagna} from Lagna${typeof tr.bavBindus === 'number' ? `, ${tr.bavBindus} BAV` : ''}): ${tr.summary}`;
        const eff = tr.netEffect ?? 0;
        if (eff > 0 || tr.houseFromLagna === 10) {
          sup.push({ code: `TR_${tr.abbr}`, label: txt });
        } else if (eff < 0) {
          contra.push({ code: `TR_${tr.abbr}`, label: txt });
        }
      }
      if (sup.length === 0 && contra.length === 0) return null;

      return {
        title: `Slow Transit Career Rhythm (Jupiter H${jup?.houseFromLagna ?? '?'} · Saturn H${sat?.houseFromLagna ?? '?'})`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `${sup.length > 0 ? sup[0].label : ''}${contra.length > 0 ? ` ${contra[0].label}` : ''}`.trim(),
        baseStrength: 'moderate',
        polarityOverride: sup.length > 0 && contra.length > 0 ? 'mixed' : sup.length > 0 ? 'supportive' : 'challenging',
      };
    },
  },
  {
    ruleId: 'CAREER_L6_DUSTHANA_CONTRADICTION',
    ruleName: '10th Lord Friction / Uncancelled Debility Check',
    system: 'parashari',
    category: 'career',
    applicableChart: 'D1',
    analyticalLayer: 'L6_CONTRADICTION_CANCELLATION',
    correlationGroupKey: 'career_contradiction',
    requiredInputs: ['planetaryPositions', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'challenging',
    priority: 68,
    sourceReference: 'BPHS Ch. 21 & Ch. 26 (Career Obstacles)',
    exceptionsChecked: ['Neech Bhanga Raj Yoga cancellation verified before flagging debility'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l10 = getHouseLordPlanet(ctx, 10);
      if (!l10) return null;
      const nb = getYoga(ctx, `neech-bhanga-${l10.lord.abbr}`);
      const isDebUncancelled = l10.lord.dignity === 'Debilitated' && !nb?.cancelled;
      const inDusthana = l10.lord.wholeSignHouse !== null && DUSTHANA.has(l10.lord.wholeSignHouse);
      if (!isDebUncancelled && !inDusthana && !l10.lord.isCombust) return null;

      const contra: ChartFactorRef[] = [];
      if (inDusthana) {
        contra.push({ code: 'L10_DUSTHANA', label: `10th lord ${l10.lordName} occupies House ${l10.lord.wholeSignHouse} (restructuring/effortful house)` });
      }
      if (isDebUncancelled) {
        contra.push({ code: 'L10_DEB', label: `10th lord ${l10.lordName} debilitated without Kendra cancellation` });
      }
      if (l10.lord.isCombust) {
        contra.push({ code: 'L10_COMBUST', label: `10th lord ${l10.lordName} is combust` });
      }

      return {
        title: `Vocational Restructuring Factors (${l10.lordName})`,
        supportingFactors: nb?.cancelled ? [{ code: 'NB_CANCEL', label: nb.summary }] : [],
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        exceptionsEvaluated: ['Checked Neech Bhanga Raj Yoga cancellation on 10th lord'],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `10th lord ${l10.lordName} carries structural effort/restructuring conditions (${contra.map(c => c.label).join('; ')}), favoring steady persistence over abrupt pivots.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // C. FINANCE & RESOURCES (Non-Advisory Discipline Only)
  // =========================================================================
  {
    ruleId: 'FIN_L1_H2_H11_LORDS',
    ruleName: '2nd & 11th Lords + Dhana / Chandra-Mangal Yoga',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'fin_dhana_promise',
    dedupeGroupId: 'fin_wealth_lords',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions', 'yogasAndDoshas'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 100,
    sourceReference: 'BPHS Ch. 13 & Ch. 22 (Dhana & Labha Bhava); Q-DualLord',
    exceptionsChecked: ['Equal dual-lord weighting across 2nd and 11th lords'],
    limitations: ['Reflective resource patterns only; no speculative or investment advice'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l2 = getHouseLordPlanet(ctx, 2);
      const l11 = getHouseLordPlanet(ctx, 11);
      if (!l2 || !l11) return null;
      const dhana = getYoga(ctx, 'dhana');
      const cm = getYoga(ctx, 'chandra-mangal');

      const sup: ChartFactorRef[] = [
        {
          code: 'L2_PROMISE',
          label: `2nd lord ${l2.lordName} in H${l2.lord.wholeSignHouse ?? '?'} (${l2.lord.signName ?? '?'}, ${formatDignityStr(l2.lord)}; ${evaluateDualLordWeight(l2.lord, 2)})`,
        },
        {
          code: 'L11_PROMISE',
          label: `11th lord ${l11.lordName} in H${l11.lord.wholeSignHouse ?? '?'} (${l11.lord.signName ?? '?'}, ${formatDignityStr(l11.lord)}; ${evaluateDualLordWeight(l11.lord, 11)})`,
        },
      ];
      if (dhana?.present) sup.push({ code: 'DHANA', label: dhana.summary });
      if (cm?.present) sup.push({ code: 'CHANDRA_MANGAL', label: cm.summary });

      const p2 = scorePlacementPolarity(l2.lord);
      const p11 = scorePlacementPolarity(l11.lord);
      const contra: ChartFactorRef[] = [];
      if (p2 === 'challenging') contra.push({ code: 'L2_STRAIN', label: `2nd lord ${l2.lordName} placed in H${l2.lord.wholeSignHouse ?? '?'} requires deliberate savings buffering` });
      if (p11 === 'challenging') contra.push({ code: 'L11_STRAIN', label: `11th lord ${l11.lordName} placed in H${l11.lord.wholeSignHouse ?? '?'} rewards steady income structuring` });

      return {
        title: `Wealth & Savings Axis (${l2.lordName} H2 · ${l11.lordName} H11)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Resource accumulation centers on 2nd lord ${l2.lordName} (House ${l2.lord.wholeSignHouse ?? '?'}) and 11th lord ${l11.lordName} (House ${l11.lord.wholeSignHouse ?? '?'})${dhana?.present ? ', supported by Dhana Yoga links' : ''}, favoring steady budgeting and disciplined saving.`,
        baseStrength: dhana?.present || (p2 === 'supportive' && p11 === 'supportive') ? 'strong' : 'moderate',
        polarityOverride: contra.length > 0 && sup.length <= 2 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'FIN_L2_SAV_BHAVA',
    ruleName: 'H2/H11 SAV Bindus & BhavaBala Strength',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'fin_strength',
    requiredInputs: ['bhavaBala', 'ashtakavarga', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 76,
    sourceReference: 'BPHS Ashtakavarga SAV Wealth Check',
    exceptionsChecked: ['Compared against H12 expenditure bindus'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const sav2 = getSavForHouse(ctx, 2);
      const sav11 = getSavForHouse(ctx, 11);
      const sav12 = getSavForHouse(ctx, 12);
      const bb2 = getBhavaBala(ctx, 2);
      const bb11 = getBhavaBala(ctx, 11);
      if (sav2 === null && !bb2) return null;

      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      if (sav2 !== null && sav11 !== null) {
        const ref = {
          code: 'SAV_FIN',
          label: `SAV bindus: H2=${sav2}, H11=${sav11}${sav12 !== null ? `, H12 outlay=${sav12}` : ''}`,
        };
        if (sav11 >= 28 && (sav12 === null || sav11 >= sav12)) sup.push(ref);
        else contra.push(ref);
      }
      if (bb2) sup.push({ code: 'BB_H2', label: `H2 BhavaBala: ${bb2.totalRupas} Rupas` });
      if (bb11) sup.push({ code: 'BB_H11', label: `H11 BhavaBala: ${bb11.totalRupas} Rupas` });

      return {
        title: `H2/H11 Resource Balance (${sav2 ?? '?'} / ${sav11 ?? '?'} SAV)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Ashtakavarga resource balance reads ${sav11 ?? '?'} bindus in H11 (gains) vs ${sav2 ?? '?'} in H2 (reserves)${sav12 !== null ? ` and ${sav12} in H12 (outflows)` : ''}, encouraging prudent expense pacing.`,
        baseStrength: 'moderate',
        polarityOverride: contra.length > 0 && sup.length === 0 ? 'challenging' : contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'FIN_L3_D2_HORA',
    ruleName: 'Hora (D2) Jupiter, Venus & Luminaries',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'D2',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'fin_d2_varga',
    requiredInputs: ['divisionalChartComponents.D2.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D2',
      scope: 'planet_varga_signs',
      targetPlanets: ['Jupiter', 'Venus', 'Sun', 'Moon'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 65,
    sourceReference: 'BPHS Ch. 6 (Hora: Sun/Moon Wealth Allocation)',
    exceptionsChecked: ['BPHS classical Cancer/Leo Hora signs preserved even under Lagna uncertainty'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d2 = ctx.divisionalCharts.D2;
      if (!d2) return null;
      const bodies = ['Jupiter', 'Venus', 'Sun', 'Moon']
        .map(n => d2.planets.find(p => p.name === n))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.planetVargaSignReliable && p.signName));
      if (bodies.length === 0) return null;
      const moonHora = bodies.filter(p => p.signName === 'Cancer').map(p => p.name);
      const sunHora = bodies.filter(p => p.signName === 'Leo').map(p => p.name);
      return {
        title: `Hora (D2) Resource Distribution`,
        supportingFactors: [
          ...(sunHora.length ? [{ code: 'D2_SUN', label: `Sun Hora (self-effort): ${sunHora.join(', ')}` }] : []),
          ...(moonHora.length ? [{ code: 'D2_MOON', label: `Moon Hora (fluid/collaborative): ${moonHora.join(', ')}` }] : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `In the D2 Hora chart, ${sunHora.length ? `${sunHora.join(', ')} in Leo Hora favors steady self-earned initiative` : ''}${sunHora.length && moonHora.length ? ', while ' : ''}${moonHora.length ? `${moonHora.join(', ')} in Cancer Hora supports balanced reserves and collaboration` : ''}.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'FIN_L4_DASHA_DHANA',
    ruleName: 'Active Dasha Financial Signification',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'fin_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 82,
    sourceReference: 'Laghu Parashari (2nd/11th/5th/9th Lord Dasha)',
    exceptionsChecked: ['Pre-birth target date check'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l2 = getHouseLordPlanet(ctx, 2)?.lordName;
      const l11 = getHouseLordPlanet(ctx, 11)?.lordName;
      const l5 = getHouseLordPlanet(ctx, 5)?.lordName;
      const set = new Set([l2, l11, l5, 'Jupiter', 'Venus'].filter((x): x is string => Boolean(x)));
      const match = getDashaPlanetsMatch(ctx, set);
      if (!match || match.matched.length === 0) return null;
      return {
        title: `Resource Dasha Focus (${match.matched.join(', ')})`,
        supportingFactors: match.matched.map((m, i) => ({
          code: `FIN_DASHA_${i}`,
          label: `${m} connects with 2nd/11th/wealth significators under ${match.chLabel.label}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: match.chLabel,
        renderedSummary: `Current ${match.chLabel.label} activates ${match.matched.join(' and ')}, spotlighting budgeting priorities, cashflow planning, and sustainable savings habits.`,
        baseStrength: match.matched.length >= 2 ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'FIN_L5_GOCHARA_JUPITER',
    ruleName: 'Jupiter & Venus Financial Transit Support',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'fin_transit',
    requiredInputs: ['gochara'],
    basePolarity: 'neutral',
    priority: 72,
    sourceReference: 'BPHS Gochara Transit Results',
    exceptionsChecked: ['Vedha obstruction verified'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const jup = ctx.gochara?.transits.find(t => t.planet === 'Jupiter');
      if (!jup) return null;
      const wealthMoon = [2, 5, 7, 9, 11].includes(jup.houseFromMoon);
      const jupEff = jup.netEffect ?? 0;
      if (!wealthMoon && jupEff === 0) return null;
      return {
        title: `Jupiter Transit Through H${jup.houseFromMoon} From Moon`,
        supportingFactors: jupEff >= 0 ? [{ code: 'TR_JUP', label: jup.summary }] : [],
        modifyingFactors: [],
        contradictingOrCancellingFactors: jupEff < 0 ? [{ code: 'TR_JUP_CH', label: jup.summary }] : [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Jupiter in ${jup.currentSign} (H${jup.houseFromMoon} from Moon): ${jup.summary} Maintain disciplined outlay awareness.`,
        baseStrength: 'moderate',
        polarityOverride: jupEff > 0 ? 'supportive' : jupEff < 0 ? 'mixed' : 'neutral',
      };
    },
  },
  {
    ruleId: 'FIN_L6_OUTLAY_PRESSURE',
    ruleName: '12th Lord Activation / Sade Sati Outlay Caution',
    system: 'parashari',
    category: 'finance',
    applicableChart: 'D1',
    analyticalLayer: 'L6_CONTRADICTION_CANCELLATION',
    correlationGroupKey: 'fin_contradiction',
    requiredInputs: ['natalHouseFrame', 'dashaSystems.vimshottari'],
    allowPartial: true,
    basePolarity: 'challenging',
    priority: 64,
    sourceReference: 'BPHS Ch. 23 (Vyaya Bhava & Saturn Transits)',
    exceptionsChecked: ['Distinguished Vipreet 12th lord resilience vs recurring expenditure'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l12 = getHouseLordPlanet(ctx, 12)?.lordName;
      const ch = ctx.dashaSystems.vimshottari.activeChainAtTarget;
      const h12Active = Boolean(l12 && ch && (ch.md === l12 || ch.ad === l12));
      const sade = Boolean(ctx.gochara?.sadeSati.active);
      if (!h12Active && !sade) return null;
      const contra: ChartFactorRef[] = [];
      if (h12Active && l12) contra.push({ code: 'FIN_H12', label: `12th lord ${l12} active in current Dasha (${ch?.md}/${ch?.ad})` });
      if (sade && ctx.gochara) contra.push({ code: 'FIN_SADE', label: `Saturn ${ctx.gochara.sadeSati.phase} Sade Sati calls for liquidity reserves` });
      return {
        title: 'Outlay & Liquidity Discipline Indicator',
        supportingFactors: [],
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Expense-and-reserve caution is noted (${contra.map(c => c.label).join('; ')}), favoring conservative cash buffers and planned commitments.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // D. RELATIONSHIPS & MARRIAGE (Kuja Dosha Always With Exemptions)
  // =========================================================================
  {
    ruleId: 'REL_L1_H7_VENUS',
    ruleName: '7th House, 7th Lord & Venus Partnership Promise',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'rel_h7_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 100,
    sourceReference: 'BPHS Ch. 18 (Kalatra Bhava); Q-DualLord',
    exceptionsChecked: ['Equal dual-lordship weight on 7th lord', 'Venus combustion/retrograde checked'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l7 = getHouseLordPlanet(ctx, 7);
      const venus = getPlanet(ctx, 'Venus');
      if (!l7 || !venus) return null;
      const h7Occ = getHouseOccupants(ctx, 7);
      const aspects = getGrahaAspectsToHouse(ctx, 7);
      const pol = scorePlacementPolarity(l7.lord);

      const sup: ChartFactorRef[] = [
        {
          code: 'L7_PROMISE',
          label: `7th lord ${l7.lordName} in H${l7.lord.wholeSignHouse ?? '?'} (${l7.lord.signName ?? '?'}, ${formatDignityStr(l7.lord)}; ${evaluateDualLordWeight(l7.lord, 7)})`,
        },
        {
          code: 'VENUS_KARAKA',
          label: `Kalatra karaka Venus in ${venus.signName ?? '?'} H${venus.wholeSignHouse ?? '?'} (${formatDignityStr(venus)})`,
        },
      ];
      if (h7Occ.length > 0) {
        sup.push({ code: 'H7_OCC', label: `7th house occupants: ${h7Occ.map(p => p.name).join(', ')}` });
      }
      if (aspects.length > 0) {
        sup.push({ code: 'H7_ASP', label: `Aspects on H7: ${aspects.join(', ')}` });
      }
      const contra: ChartFactorRef[] = [];
      if (pol === 'challenging' || pol === 'mixed') {
        contra.push({ code: 'L7_MOD', label: `7th lord ${l7.lordName} carries H${l7.lord.wholeSignHouse ?? '?'} / ${l7.lord.dignity ?? ''} nuance` });
      }

      return {
        title: `7th House Partnership Core (Lord ${l7.lordName} · Venus in ${venus.signName ?? '?'})`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Relational dynamics center on 7th lord ${l7.lordName} in House ${l7.lord.wholeSignHouse ?? '?'} (${l7.lord.signName ?? '?'}) and Venus in ${venus.signName ?? '?'}${aspects.includes('Jupiter') ? ", softened by Jupiter's protective aspect on the 7th house" : ''}.`,
        baseStrength: pol === 'supportive' ? 'strong' : 'moderate',
        polarityOverride: pol,
      };
    },
  },
  {
    ruleId: 'REL_L2_H7_STRENGTH',
    ruleName: 'H7 BhavaBala, SAV & Venus Shadbala',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'rel_strength',
    requiredInputs: ['planetaryStrengths', 'bhavaBala', 'ashtakavarga', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 74,
    sourceReference: 'BPHS Shadbala & Ashtakavarga H7 Check',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const sbVe = getShadbala(ctx, 'Venus');
      const bb7 = getBhavaBala(ctx, 7);
      const sav7 = getSavForHouse(ctx, 7);
      if (!sbVe && !bb7 && sav7 === null) return null;
      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      if (sbVe) {
        const ref = { code: 'SB_VE', label: `Venus Shadbala: ${sbVe.percentOfRequired}% (${sbVe.status})` };
        if (sbVe.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (sav7 !== null) sup.push({ code: 'SAV_H7', label: `H7 SAV bindus: ${sav7}` });
      if (bb7) sup.push({ code: 'BB_H7', label: `H7 BhavaBala: ${bb7.totalRupas} Rupas` });
      return {
        title: `Partnership Stability Metrics (${sbVe?.percentOfRequired ?? '?'}% Venus · ${sav7 ?? '?'} SAV)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Relational steadiness registers ${sbVe ? `Venus at ${sbVe.percentOfRequired}% Shadbala` : 'evaluated H7 BhavaBala'}${sav7 !== null ? ` with ${sav7} SAV bindus in H7` : ''}.`,
        baseStrength: 'moderate',
        polarityOverride: contra.length > sup.length ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'REL_L3_D9_ASCENDANT',
    ruleName: 'Navamsha (D9) 7th House Relationship Frame',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D9',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'rel_d9_varga',
    requiredInputs: ['divisionalChartComponents.D9.ascendantAndHouses'],
    requiredVargaComponent: { chartId: 'D9', scope: 'ascendant_and_houses' },
    basePolarity: 'supportive',
    priority: 76,
    sourceReference: 'BPHS Ch. 6 (Navamsha Dharma & Kalatra)',
    exceptionsChecked: ['Gated by C++ D9 Lagna margin'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d9 = ctx.divisionalCharts.D9;
      if (!d9?.ascendant) return null;
      const d9SeventhSignIdx = (d9.ascendant.signIndex + 6) % 12;
      const d9SeventhSign = signName(d9SeventhSignIdx);
      const d9SeventhLord = SIGN_LORDS[d9SeventhSignIdx];
      const occ = d9.planets.filter(p => p.house === 7).map(p => p.name);
      return {
        title: `D9 Navamsha 7th Axis (${d9SeventhSign} · Lord ${d9SeventhLord})`,
        supportingFactors: [
          { code: 'D9_H7', label: `D9 7th house in ${d9SeventhSign} (lord ${d9SeventhLord})${occ.length ? `, occupied by ${occ.join(', ')}` : ''}` },
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `In Navamsha (D9), the 7th house falls in ${d9SeventhSign} (ruled by ${d9SeventhLord})${occ.length ? ` with ${occ.join(', ')} present` : ''}, deepening partnership commitment style.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'REL_L3_D9_KARAKA_SIGNS',
    ruleName: 'Navamsha (D9) Venus & Jupiter Signs (Decoupled)',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D9',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'rel_d9_varga',
    requiredInputs: ['divisionalChartComponents.D9.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D9',
      scope: 'planet_varga_signs',
      targetPlanets: ['Venus', 'Jupiter'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 66,
    sourceReference: 'BPHS Ch. 6 (Navamsha Karaka Dignity)',
    exceptionsChecked: ['Evaluated even when D9 Lagna houses are suppressed'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d9 = ctx.divisionalCharts.D9;
      if (!d9) return null;
      const ve = d9.planets.find(p => p.name === 'Venus');
      const ju = d9.planets.find(p => p.name === 'Jupiter');
      if (!ve?.signName && !ju?.signName) return null;
      const factors: ChartFactorRef[] = [];
      if (ve?.signName) factors.push({ code: 'D9_VE', label: `D9 Venus: ${checkVargaDignityOrOwn(ve.signIndex, 'Venus')}` });
      if (ju?.signName) factors.push({ code: 'D9_JU', label: `D9 Jupiter: ${checkVargaDignityOrOwn(ju.signIndex, 'Jupiter')}` });
      return {
        title: `D9 Relationship Karakas (${ve?.signName ?? '?'} Venus · ${ju?.signName ?? '?'} Jupiter)`,
        supportingFactors: factors,
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Navamsha planetary placements confirm ${factors.map(f => f.label).join(' and ')}.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'REL_L4_DASHA_REL',
    ruleName: 'Active Dasha Relationship Significators',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'rel_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 80,
    sourceReference: 'Laghu Parashari (7th Lord & Venus Dasha)',
    exceptionsChecked: ['Pre-birth target date guard'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l7 = getHouseLordPlanet(ctx, 7)?.lordName;
      const set = new Set([l7, 'Venus', 'Jupiter'].filter((x): x is string => Boolean(x)));
      const match = getDashaPlanetsMatch(ctx, set);
      if (!match || match.matched.length === 0) return null;
      return {
        title: `Partnership Dasha Window (${match.matched.join(', ')})`,
        supportingFactors: match.matched.map((m, i) => ({
          code: `REL_DASHA_${i}`,
          label: `${m} active in ${match.chLabel.label}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: match.chLabel,
        renderedSummary: `The running ${match.chLabel.label} highlights ${match.matched.join(' and ')}, bringing partnership communication, shared commitments, or milestone decisions into focus.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'REL_L5_GOCHARA_REL',
    ruleName: 'Jupiter & Saturn Gochara Over Partnership Axis',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'rel_transit',
    requiredInputs: ['gochara'],
    basePolarity: 'neutral',
    priority: 69,
    sourceReference: 'Phaladeepika Gochara',
    exceptionsChecked: ['Vedha check applied'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const jup = ctx.gochara?.transits.find(t => t.planet === 'Jupiter');
      if (!jup) return null;
      const jupEff = jup.netEffect ?? 0;
      const touchesRel = jup.houseFromLagna === 7 || jup.houseFromMoon === 7 || jupEff > 0;
      if (!touchesRel) return null;
      return {
        title: `Jupiter Transit Support (${jup.currentSign})`,
        supportingFactors: [{ code: 'REL_TR_JUP', label: jup.summary }],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Jupiter's current transit in ${jup.currentSign} (H${jup.houseFromMoon} from Moon / H${jup.houseFromLagna} from Lagna) encourages goodwill and constructive dialogue.`,
        baseStrength: 'moderate',
        polarityOverride: jupEff > 0 ? 'supportive' : 'neutral',
      };
    },
  },
  {
    ruleId: 'REL_L6_MANGAL_DOSHA_EXEMPTIONS',
    ruleName: 'Mangal (Kuja) Dosha & Classical Exemptions',
    system: 'parashari',
    category: 'relationships',
    applicableChart: 'D1',
    analyticalLayer: 'L6_CONTRADICTION_CANCELLATION',
    correlationGroupKey: 'rel_kuja_dosha',
    requiredInputs: ['yogasAndDoshas'],
    allowPartial: true,
    basePolarity: 'mixed',
    priority: 92,
    sourceReference: 'B.V. Raman Kuja Dosha & Brihat Jyotish Exemptions',
    exceptionsChecked: [
      'Own sign Aries/Scorpio exemption',
      'Exalted Capricorn exemption',
      'Sign-house exceptions (H2 Gemini/Virgo, H12 Taurus/Libra, H8 Sagittarius/Pisces)',
      'Jupiter aspect/conjunction cancellation',
    ],
    limitations: ['Cancellations require full bundle; AiKundliContext fallback omits detailed exemption breakdown'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const kuja = getYoga(ctx, 'mangal-dosha');
      if (!kuja) return null;
      const exemptions = kuja.conditionsChecked.filter(c =>
        c.toLowerCase().includes('exemption') && !c.endsWith('None'),
      );
      if (kuja.present && !kuja.cancelled) {
        return {
          title: 'Kuja (Mangal) Dosha Present (Check Match Context)',
          supportingFactors: [],
          modifyingFactors: kuja.conditionsChecked.map((c, i) => ({
            code: `KUJA_COND_${i}`,
            label: c,
          })),
          contradictingOrCancellingFactors: [{ code: 'KUJA_ACTIVE', label: kuja.summary }],
          exceptionsEvaluated: kuja.conditionsChecked,
          activePeriod: getActiveChainString(ctx),
          renderedSummary: `${kuja.summary} Always evaluate partner chart mutual cancellation in Kundli Milan rather than viewing single-chart Mars placement in isolation.`,
          baseStrength: 'moderate',
          polarityOverride: 'mixed',
        };
      }
      if (kuja.cancelled) {
        return {
          title: 'Kuja (Mangal) Dosha: Cancelled by Classical Exemption',
          supportingFactors: [{ code: 'KUJA_EXEMPT', label: kuja.summary }],
          modifyingFactors: [],
          contradictingOrCancellingFactors: [],
          exceptionsEvaluated: exemptions.length > 0 ? exemptions : kuja.conditionsChecked,
          activePeriod: getActiveChainString(ctx),
          renderedSummary: `${kuja.summary} Classical exemption cancels raw Kuja Dosha tension.`,
          baseStrength: 'moderate',
          polarityOverride: 'neutral',
        };
      }
      return null;
    },
  },

  // =========================================================================
  // E. EDUCATION & LEARNING
  // =========================================================================
  {
    ruleId: 'EDU_L1_H4_H5_BUDHADITYA',
    ruleName: '4th/5th Houses, Budhaditya (>=4°) & Gajakesari Learning Promise',
    system: 'parashari',
    category: 'education',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'edu_intellect_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions', 'yogasAndDoshas'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 95,
    sourceReference: 'BPHS Ch. 15 & 16 (Vidya & Buddhi Bhava); yogas.ts Budhaditya >=4°',
    exceptionsChecked: ['Budhaditya tight-combustion (<4° orb) exclusion enforced', 'Equal dual-lord weights'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l4 = getHouseLordPlanet(ctx, 4);
      const l5 = getHouseLordPlanet(ctx, 5);
      const me = getPlanet(ctx, 'Mercury');
      const ju = getPlanet(ctx, 'Jupiter');
      if (!l4 || !l5 || !me || !ju) return null;
      const budh = getYoga(ctx, 'budhaditya');
      const gaja = getYoga(ctx, 'gajakesari');

      const sup: ChartFactorRef[] = [
        { code: 'EDU_L4', label: `4th lord ${l4.lordName} in H${l4.lord.wholeSignHouse ?? '?'} (${l4.lord.signName ?? '?'}; ${evaluateDualLordWeight(l4.lord, 4)})` },
        { code: 'EDU_L5', label: `5th lord ${l5.lordName} in H${l5.lord.wholeSignHouse ?? '?'} (${l5.lord.signName ?? '?'}; ${evaluateDualLordWeight(l5.lord, 5)})` },
        { code: 'EDU_KARAKA', label: `Mercury in ${me.signName ?? '?'} (${formatDignityStr(me)}), Jupiter in ${ju.signName ?? '?'} (${formatDignityStr(ju)})` },
      ];
      if (budh?.present) sup.push({ code: 'BUDHADITYA', label: budh.summary });
      if (gaja?.present) sup.push({ code: 'GAJAKESARI', label: gaja.summary });

      return {
        title: `Learning & Analytical Foundation (${me.signName ?? '?'} Mercury · ${ju.signName ?? '?'} Jupiter)`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Educational aptitude draws from 4th lord ${l4.lordName} (foundational study) and 5th lord ${l5.lordName} (analytical grasp), with Mercury in ${me.signName ?? '?'} and Jupiter in ${ju.signName ?? '?'}${budh?.present ? ' forming Budhaditya Yoga' : ''}.`,
        baseStrength: budh?.present || gaja?.present ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'EDU_L2_INTELLECT_STRENGTH',
    ruleName: 'Mercury/Jupiter Shadbala & H4/H5 BhavaBala',
    system: 'parashari',
    category: 'education',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'edu_strength',
    requiredInputs: ['planetaryStrengths', 'bhavaBala', 'natalHouseFrame'],
    basePolarity: 'supportive',
    priority: 72,
    sourceReference: 'BPHS Shadbala',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const sbMe = getShadbala(ctx, 'Mercury');
      const sbJu = getShadbala(ctx, 'Jupiter');
      if (!sbMe && !sbJu) return null;
      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      for (const s of [sbMe, sbJu]) {
        if (!s) continue;
        const r = { code: `SB_${s.abbr.toUpperCase()}`, label: `${s.planet} Shadbala: ${s.percentOfRequired}% (${s.status})` };
        if (s.percentOfRequired >= 100) sup.push(r);
        else contra.push(r);
      }
      return {
        title: 'Cognitive Karaka Strength (Mercury & Jupiter)',
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Mercury (${sbMe?.percentOfRequired ?? '?'}% Shadbala) and Jupiter (${sbJu?.percentOfRequired ?? '?'}% Shadbala) govern analytical fluency and structured study retention.`,
        baseStrength: contra.length === 0 ? 'strong' : 'moderate',
        polarityOverride: contra.length === 2 ? 'challenging' : contra.length === 1 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'EDU_L3_D24_ASCENDANT',
    ruleName: 'Chaturvimshamsha (D24) Ascendant Frame',
    system: 'parashari',
    category: 'education',
    applicableChart: 'D24',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'edu_d24_varga',
    requiredInputs: ['divisionalChartComponents.D24.ascendantAndHouses'],
    requiredVargaComponent: { chartId: 'D24', scope: 'ascendant_and_houses' },
    basePolarity: 'supportive',
    priority: 74,
    sourceReference: 'BPHS Ch. 6 (Siddhamsha / D24 Education)',
    exceptionsChecked: ['Suppressed automatically if birthTimeUncertainty > D24 Lagna margin'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d24 = ctx.divisionalCharts.D24;
      if (!d24?.ascendant) return null;
      return {
        title: `Siddhamsha (D24) Ascendant in ${d24.ascendant.signName}`,
        supportingFactors: [{ code: 'D24_ASC', label: `D24 Lagna in ${d24.ascendant.signName}` }],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `The Siddhamsha (D24) chart rises in ${d24.ascendant.signName}, framing academic focus and higher knowledge pursuits.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'EDU_L3_D24_KARAKAS',
    ruleName: 'Siddhamsha (D24) Mercury & Jupiter Signs (Decoupled)',
    system: 'parashari',
    category: 'education',
    applicableChart: 'D24',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'edu_d24_varga',
    requiredInputs: ['divisionalChartComponents.D24.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D24',
      scope: 'planet_varga_signs',
      targetPlanets: ['Mercury', 'Jupiter'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 64,
    sourceReference: 'BPHS Ch. 6 (D24 Learning Karakas)',
    exceptionsChecked: ['Retained even if fine D24 Lagna margin is exceeded'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d24 = ctx.divisionalCharts.D24;
      if (!d24) return null;
      const me = d24.planets.find(p => p.name === 'Mercury');
      const ju = d24.planets.find(p => p.name === 'Jupiter');
      if (!me?.signName && !ju?.signName) return null;
      return {
        title: `D24 Study Karakas (${me?.signName ?? '?'} Mercury · ${ju?.signName ?? '?'} Jupiter)`,
        supportingFactors: [
          ...(me?.signName ? [{ code: 'D24_ME', label: `D24 Mercury: ${checkVargaDignityOrOwn(me.signIndex, 'Mercury')}` }] : []),
          ...(ju?.signName ? [{ code: 'D24_JU', label: `D24 Jupiter: ${checkVargaDignityOrOwn(ju.signIndex, 'Jupiter')}` }] : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `In Siddhamsha (D24), Mercury occupies ${me?.signName ?? '?'} and Jupiter occupies ${ju?.signName ?? '?'}, shaping intellectual specialization.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'EDU_L4_DASHA_EDU',
    ruleName: 'Active Dasha Learning Alignment',
    system: 'parashari',
    category: 'education',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'edu_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 75,
    sourceReference: 'Laghu Parashari (5th Lord & Mercury/Jupiter Dasha)',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l4 = getHouseLordPlanet(ctx, 4)?.lordName;
      const l5 = getHouseLordPlanet(ctx, 5)?.lordName;
      const set = new Set([l4, l5, 'Mercury', 'Jupiter'].filter((x): x is string => Boolean(x)));
      const match = getDashaPlanetsMatch(ctx, set);
      if (!match || match.matched.length === 0) return null;
      return {
        title: `Study & Skill Dasha Activation (${match.matched.join(', ')})`,
        supportingFactors: match.matched.map((m, i) => ({
          code: `EDU_DASHA_${i}`,
          label: `${m} active under ${match.chLabel.label}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: match.chLabel,
        renderedSummary: `${match.chLabel.label} activates ${match.matched.join(' and ')}, lending focus for certifications, research, or structured skill acquisition.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // F. HEALTH & VITALITY PACING (STRICTLY NON-DIAGNOSTIC)
  // =========================================================================
  {
    ruleId: 'HLTH_L1_VITALITY_FRAME',
    ruleName: 'Vitality Rhythm, 6th/8th Balance & Neech Bhanga Resilience',
    system: 'parashari',
    category: 'health',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'hlth_vitality_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 95,
    sourceReference: 'BPHS Ch. 12 & 17 (Vitality & Daily Routines)',
    exceptionsChecked: ['Non-diagnostic safety allowlist enforced'],
    limitations: ['Non-medical wellness pacing only; consult qualified healthcare professionals for medical concerns'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l1 = getHouseLordPlanet(ctx, 1);
      const l6 = getHouseLordPlanet(ctx, 6);
      const sun = getPlanet(ctx, 'Sun');
      const moon = getPlanet(ctx, 'Moon');
      if (!l1 || !l6 || !sun || !moon) return null;

      const sup: ChartFactorRef[] = [
        { code: 'VIT_L1', label: `1st lord ${l1.lordName} in H${l1.lord.wholeSignHouse ?? '?'} (${formatDignityStr(l1.lord)})` },
        { code: 'VIT_SUN', label: `Vitality karaka Sun in ${sun.signName ?? '?'} (${formatDignityStr(sun)})` },
        { code: 'VIT_MOON', label: `Mind-rest karaka Moon in ${moon.signName ?? '?'} (${formatDignityStr(moon)})` },
      ];
      const mod: ChartFactorRef[] = [
        { code: 'VIT_L6', label: `Daily-routine 6th lord ${l6.lordName} in H${l6.lord.wholeSignHouse ?? '?'} (${evaluateDualLordWeight(l6.lord, 6)})` },
      ];
      const contra: ChartFactorRef[] = [];
      if (planetInHouseSet(l1.lord, DUSTHANA) || l1.lord.dignity === 'Debilitated') {
        contra.push({ code: 'VIT_PACE', label: `1st lord ${l1.lordName} benefits from consistent sleep and steady energy pacing` });
      }
      return {
        title: `Constitutional Energy Rhythm (${l1.lordName} & Luminaries)`,
        supportingFactors: sup,
        modifyingFactors: mod,
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Energy balance centers on 1st lord ${l1.lordName} and Sun/Moon vitality indicators alongside 6th lord ${l6.lordName}, rewarding regular restorative routines, hydration, and balanced work-rest pacing.`,
        baseStrength: contra.length === 0 ? 'moderate' : 'weak',
        polarityOverride: contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'HLTH_L2_VITALITY_STRENGTH',
    ruleName: 'Sun/Moon Shadbala & H1/H6 BhavaBala',
    system: 'parashari',
    category: 'health',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'hlth_strength',
    requiredInputs: ['planetaryStrengths', 'bhavaBala', 'natalHouseFrame'],
    basePolarity: 'supportive',
    priority: 72,
    sourceReference: 'BPHS Shadbala & BhavaBala',
    exceptionsChecked: [],
    limitations: ['Non-medical wellness framing only'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const sbSu = getShadbala(ctx, 'Sun');
      const sbMo = getShadbala(ctx, 'Moon');
      const bb1 = getBhavaBala(ctx, 1);
      if (!sbSu && !sbMo && !bb1) return null;
      const sup: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];
      if (sbSu) {
        const ref = { code: 'SB_SU', label: `Sun Shadbala: ${sbSu.percentOfRequired}% (${sbSu.status})` };
        if (sbSu.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (sbMo) {
        const ref = { code: 'SB_MO', label: `Moon Shadbala: ${sbMo.percentOfRequired}% (${sbMo.status})` };
        if (sbMo.percentOfRequired >= 100) sup.push(ref);
        else contra.push(ref);
      }
      if (bb1) sup.push({ code: 'BB_1', label: `H1 BhavaBala: ${bb1.totalRupas} Rupas` });
      return {
        title: 'Energy Reserve & Recovery Indicators',
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Luminaries register Sun at ${sbSu?.percentOfRequired ?? '?'}% and Moon at ${sbMo?.percentOfRequired ?? '?'}% Shadbala, guiding daily stamina and stress-recovery balance.`,
        baseStrength: 'moderate',
        polarityOverride: contra.length > 0 ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'HLTH_L3_D6_SIGNS',
    ruleName: 'Shashtamsha (D6) Routine & Recovery Signs',
    system: 'parashari',
    category: 'health',
    applicableChart: 'D6',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'hlth_d6_varga',
    requiredInputs: ['divisionalChartComponents.D6.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D6',
      scope: 'planet_varga_signs',
      targetPlanets: ['Sun', 'Moon', 'Mars', 'Saturn'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 62,
    sourceReference: 'BPHS Ch. 6 (Shashtamsha Pacing)',
    exceptionsChecked: ['Non-diagnostic pacing copy strictly enforced'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d6 = ctx.divisionalCharts.D6;
      if (!d6) return null;
      const reliable = ['Sun', 'Moon', 'Mars', 'Saturn']
        .map(n => d6.planets.find(p => p.name === n))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.planetVargaSignReliable && p.signName));
      if (reliable.length === 0) return null;
      return {
        title: `D6 Daily Pacing Indicators (${reliable.map(p => `${p.abbr}:${p.signName}`).join(' · ')})`,
        supportingFactors: reliable.map(p => ({
          code: `D6_${p.abbr.toUpperCase()}`,
          label: `D6 ${p.name} in ${p.signName}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `In the D6 division, ${reliable.map(p => `${p.name} in ${p.signName}`).join(', ')} highlight how consistent movement, sleep regularity, and calm pacing support everyday equilibrium.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'HLTH_L4_DASHA_PACING',
    ruleName: 'Active Dasha Energy Pacing Check',
    system: 'parashari',
    category: 'health',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'hlth_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 70,
    sourceReference: 'Laghu Parashari (6th/8th Lord & Vitality Pacing)',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l6 = getHouseLordPlanet(ctx, 6)?.lordName;
      const l8 = getHouseLordPlanet(ctx, 8)?.lordName;
      const ch = ctx.dashaSystems.vimshottari.activeChainAtTarget;
      if (!ch) return null;
      const highEffort = [l6, l8, 'Saturn', 'Mars'].filter((x): x is string => Boolean(x));
      const hits = [ch.md, ch.ad].filter(p => highEffort.includes(p));
      if (hits.length === 0) return null;
      return {
        title: `Energy & Rest Pacing Reminder (${ch.md}-${ch.ad})`,
        supportingFactors: [],
        modifyingFactors: hits.map((h, i) => ({
          code: `HLTH_PACE_${i}`,
          label: `${h} active in ${ch.md} MD / ${ch.ad} AD encourages structured rest and stress management`,
        })),
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `During ${ch.md}-${ch.ad}, steady sleep schedules, moderate activity pacing, and mindful stress buffers help prevent overexertion.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'HLTH_L5_L6_GOCHARA_PACING',
    ruleName: 'Saturn Phase & Gochara Energy Pacing',
    system: 'parashari',
    category: 'health',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'hlth_transit',
    requiredInputs: ['gochara'],
    basePolarity: 'neutral',
    priority: 68,
    sourceReference: 'Phaladeepika Gochara',
    exceptionsChecked: ['Non-diagnostic language only'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const g = ctx.gochara;
      if (!g) return null;
      const satPhase = g.saturnPhase?.kind ?? 'none';
      const isHeavySat = satPhase !== 'none' || g.sadeSati.active;
      const mar = g.transits.find(t => t.planet === 'Mars');
      const marEff = mar?.netEffect ?? 0;
      if (!isHeavySat && (!mar || marEff >= 0)) return null;
      const factors: ChartFactorRef[] = [];
      if (isHeavySat) factors.push({ code: 'SAT_PACE', label: g.saturnPhase?.summary || g.sadeSati.summary });
      if (mar && marEff < 0) factors.push({ code: 'MAR_PACE', label: `Mars in H${mar.houseFromMoon} from Moon calls for calm pacing` });
      return {
        title: 'Transit Stamina & Stress-Balance Pacing',
        supportingFactors: [],
        modifyingFactors: factors,
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `${factors.map(f => f.label).join(' ')} Prioritize restorative rest and measured routines.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // G. FAMILY, HOME & PROPERTY
  // =========================================================================
  {
    ruleId: 'FAM_L1_H2_H4_PROMISE',
    ruleName: '4th House Home/Property & 2nd House Family Axis',
    system: 'parashari',
    category: 'family_property',
    applicableChart: 'D1',
    analyticalLayer: 'L1_NATAL_PROMISE',
    correlationGroupKey: 'fam_h4_promise',
    requiredInputs: ['natalHouseFrame', 'planetaryPositions'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 95,
    sourceReference: 'BPHS Ch. 15 (Sukha/Griha Bhava) & Ch. 13 (Kutumba); Q-DualLord',
    exceptionsChecked: ['Equal dual-lordship weight on 4th and 2nd lords'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l4 = getHouseLordPlanet(ctx, 4);
      const l2 = getHouseLordPlanet(ctx, 2);
      const mars = getPlanet(ctx, 'Mars');
      if (!l4 || !l2) return null;
      const h4Occ = getHouseOccupants(ctx, 4);
      const pol = scorePlacementPolarity(l4.lord);

      const sup: ChartFactorRef[] = [
        { code: 'FAM_L4', label: `4th lord ${l4.lordName} in H${l4.lord.wholeSignHouse ?? '?'} (${l4.lord.signName ?? '?'}, ${formatDignityStr(l4.lord)}; ${evaluateDualLordWeight(l4.lord, 4)})` },
        { code: 'FAM_L2', label: `2nd lord ${l2.lordName} in H${l2.lord.wholeSignHouse ?? '?'} (${l2.lord.signName ?? '?'})` },
      ];
      if (mars) sup.push({ code: 'BHOOMI_MARS', label: `Bhoomi karaka Mars in ${mars.signName ?? '?'} H${mars.wholeSignHouse ?? '?'}` });
      if (h4Occ.length > 0) sup.push({ code: 'H4_OCC', label: `H4 occupants: ${h4Occ.map(p => p.name).join(', ')}` });

      return {
        title: `Home, Domestic Roots & Assets (4th Lord ${l4.lordName})`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors:
          pol === 'challenging' ? [{ code: 'L4_EFFORT', label: `4th lord ${l4.lordName} in H${l4.lord.wholeSignHouse ?? '?'} points to self-built domestic stability` }] : [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Domestic life and property foundations center on 4th lord ${l4.lordName} (House ${l4.lord.wholeSignHouse ?? '?'}) and 2nd lord ${l2.lordName}, anchored by ${h4Occ.length > 0 ? h4Occ.map(p => p.name).join(', ') + ' in H4' : 'Moon and Mars alignment'}.`,
        baseStrength: pol === 'supportive' ? 'strong' : 'moderate',
        polarityOverride: pol,
      };
    },
  },
  {
    ruleId: 'FAM_L2_H4_SAV_STRENGTH',
    ruleName: 'H4 BhavaBala & SAV Domestic Support',
    system: 'parashari',
    category: 'family_property',
    applicableChart: 'D1',
    analyticalLayer: 'L2_STRENGTH_MODIFIER',
    correlationGroupKey: 'fam_strength',
    requiredInputs: ['bhavaBala', 'ashtakavarga', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 72,
    sourceReference: 'BPHS BhavaBala & Ashtakavarga H4',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const bb4 = getBhavaBala(ctx, 4);
      const sav4 = getSavForHouse(ctx, 4);
      if (!bb4 && sav4 === null) return null;
      return {
        title: `H4 Domestic & Asset Capacity (${sav4 ?? '?'} SAV)`,
        supportingFactors: [
          ...(sav4 !== null ? [{ code: 'SAV_H4', label: `H4 SAV: ${sav4} bindus` }] : []),
          ...(bb4 ? [{ code: 'BB_H4', label: `H4 BhavaBala: ${bb4.totalRupas} Rupas (#${bb4.rank})` }] : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `The 4th house carries ${sav4 ?? '?'} SAV bindus${bb4 ? ` and ${bb4.totalRupas} Rupas BhavaBala` : ''}, indicating steady long-term support for home stability.`,
        baseStrength: sav4 !== null && sav4 >= 28 ? 'strong' : 'moderate',
      };
    },
  },
  {
    ruleId: 'FAM_L3_D4_PROPERTY',
    ruleName: 'Chaturthamsha (D4) Property & Asset Signs',
    system: 'parashari',
    category: 'family_property',
    applicableChart: 'D4',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'fam_d4_varga',
    requiredInputs: ['divisionalChartComponents.D4.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D4',
      scope: 'planet_varga_signs',
      targetPlanets: ['Mars', 'Venus', 'Moon'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 66,
    sourceReference: 'BPHS Ch. 6 (Chaturthamsha: Residence & Assets)',
    exceptionsChecked: ['Evaluated cleanly even when D4 Lagna houses are suppressed'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d4 = ctx.divisionalCharts.D4;
      if (!d4) return null;
      const bodies = ['Mars', 'Venus', 'Moon']
        .map(n => d4.planets.find(p => p.name === n))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.planetVargaSignReliable && p.signName));
      if (bodies.length === 0) return null;
      const ascNote = d4.ascendant ? `D4 Lagna in ${d4.ascendant.signName}; ` : '';
      return {
        title: `Chaturthamsha (D4) Residence & Property Indicators`,
        supportingFactors: [
          ...(d4.ascendant ? [{ code: 'D4_ASC', label: `D4 Ascendant: ${d4.ascendant.signName}` }] : []),
          ...bodies.map(p => ({ code: `D4_${p.abbr.toUpperCase()}`, label: `D4 ${p.name}: ${checkVargaDignityOrOwn(p.signIndex, p.name)}` })),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `${ascNote}Chaturthamsha (D4) places ${bodies.map(p => `${p.name} in ${p.signName}`).join(', ')}, reflecting asset building and living-environment stability.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'FAM_L3_D12_LINEAGE',
    ruleName: 'Dwadashamsha (D12) Lineage & Parental Signification',
    system: 'parashari',
    category: 'family_property',
    applicableChart: 'D12',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'fam_d12_varga',
    requiredInputs: ['divisionalChartComponents.D12.planetarySigns'],
    requiredVargaComponent: {
      chartId: 'D12',
      scope: 'planet_varga_signs',
      targetPlanets: ['Sun', 'Moon'],
    },
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 60,
    sourceReference: 'BPHS Ch. 6 (Dwadashamsha: Parents & Roots)',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const d12 = ctx.divisionalCharts.D12;
      if (!d12) return null;
      const su = d12.planets.find(p => p.name === 'Sun');
      const mo = d12.planets.find(p => p.name === 'Moon');
      if (!su?.signName && !mo?.signName) return null;
      return {
        title: `D12 Lineage Indicators (${su?.signName ?? '?'} Sun · ${mo?.signName ?? '?'} Moon)`,
        supportingFactors: [
          ...(su?.signName ? [{ code: 'D12_SU', label: `D12 Sun in ${su.signName}` }] : []),
          ...(mo?.signName ? [{ code: 'D12_MO', label: `D12 Moon in ${mo.signName}` }] : []),
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Dwadashamsha (D12) places Sun in ${su?.signName ?? '?'} and Moon in ${mo?.signName ?? '?'}, characterizing family heritage and elder connections.`,
        baseStrength: 'moderate',
      };
    },
  },
  {
    ruleId: 'FAM_L4_DASHA_FAM',
    ruleName: 'Active Dasha Home & Family Triggers',
    system: 'parashari',
    category: 'family_property',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'fam_dasha',
    requiredInputs: ['dashaSystems.vimshottari', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'supportive',
    priority: 74,
    sourceReference: 'Laghu Parashari',
    exceptionsChecked: [],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const l4 = getHouseLordPlanet(ctx, 4)?.lordName;
      const l2 = getHouseLordPlanet(ctx, 2)?.lordName;
      const set = new Set([l4, l2, 'Moon', 'Venus', 'Mars'].filter((x): x is string => Boolean(x)));
      const match = getDashaPlanetsMatch(ctx, set);
      if (!match || match.matched.length === 0) return null;
      return {
        title: `Domestic Dasha Activation (${match.matched.join(', ')})`,
        supportingFactors: match.matched.map((m, i) => ({
          code: `FAM_DASHA_${i}`,
          label: `${m} active under ${match.chLabel.label}`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: match.chLabel,
        renderedSummary: `${match.chLabel.label} triggers ${match.matched.join(' and ')}, bringing focus to residence, family milestones, or property planning.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // H. CURRENT PERIOD SYNTHESIS (Target-Date Resolved Dasha + Gochara + Varshaphal)
  // =========================================================================
  {
    ruleId: 'CURR_L4_ACTIVE_VIMSHOTTARI',
    ruleName: 'Target-Date 5-Level Vimshottari Synthesis',
    system: 'parashari',
    category: 'current_period',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'curr_vimshottari',
    requiredInputs: ['dashaSystems.vimshottari'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 100,
    sourceReference: 'BPHS Ch. 46 (Vimshottari Dasha Phala)',
    exceptionsChecked: ['Pre-birth target date check', 'Birth-time dashaLord margin check'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const vim = ctx.dashaSystems.vimshottari;
      if (vim.cycleRangeStatus === 'pre_birth') {
        return {
          title: 'Target Date Precedes Birth',
          supportingFactors: [],
          modifyingFactors: [],
          contradictingOrCancellingFactors: [{ code: 'PRE_BIRTH', label: 'No post-birth Dasha active before birth timestamp' }],
          activePeriod: null,
          renderedSummary: 'The requested date precedes the native birth time, so no Vimshottari Dasha period is active yet.',
          baseStrength: 'weak',
          polarityOverride: 'neutral',
        };
      }
      const ch = vim.activeChainAtTarget;
      if (!ch) return null;
      const mdPl = getPlanet(ctx, ch.md);
      const adPl = getPlanet(ctx, ch.ad);
      const remAd = ch.adRemainingDays !== null ? `${Math.round(ch.adRemainingDays)}d left in AD` : '';
      const dashaUnreliable = ctx.timeUncertainty.uncertaintyMinutes > ctx.timeUncertainty.marginsMinutes.dashaLord;

      const sup: ChartFactorRef[] = [
        {
          code: 'VIM_5LVL',
          label: `${ch.md} MD → ${ch.ad} AD → ${ch.pd} PD${ch.sd ? ` → ${ch.sd} SD` : ''}${ch.prana ? ` → ${ch.prana} Prana` : ''}${remAd ? ` (${remAd})` : ''}`,
        },
        ...(mdPl ? [{ code: 'MD_LOC', label: `MD lord ${ch.md}: ${mdPl.signName ?? '?'} H${mdPl.wholeSignHouse ?? '?'} (${formatDignityStr(mdPl)})` }] : []),
        ...(adPl ? [{ code: 'AD_LOC', label: `AD lord ${ch.ad}: ${adPl.signName ?? '?'} H${adPl.wholeSignHouse ?? '?'} (${formatDignityStr(adPl)})` }] : []),
      ];
      const contra: ChartFactorRef[] = [];
      if (dashaUnreliable) {
        contra.push({
          code: 'DASHA_UNCERTAIN',
          label: `Moon Nakshatra Dasha margin (${ctx.timeUncertainty.marginsMinutes.dashaLord}m) < uncertainty (${ctx.timeUncertainty.uncertaintyMinutes}m)`,
        });
      }

      const mdPol = mdPl ? scorePlacementPolarity(mdPl) : 'neutral';
      const adPol = adPl ? scorePlacementPolarity(adPl) : 'neutral';
      const combinedPol =
        mdPol === 'supportive' && adPol === 'supportive'
          ? 'supportive'
          : mdPol === 'challenging' && adPol === 'challenging'
            ? 'challenging'
            : 'mixed';

      return {
        title: `Active Period: ${ch.md} MD / ${ch.ad} AD / ${ch.pd} PD`,
        supportingFactors: sup,
        modifyingFactors: [],
        contradictingOrCancellingFactors: contra,
        activePeriod: {
          label: `${ch.md} MD · ${ch.ad} AD · ${ch.pd} PD`,
          startIso: ch.adStartUtcIso ?? undefined,
          endIso: ch.adEndUtcIso ?? undefined,
        },
        renderedSummary: `At the requested date, ${ch.md} Mahadasha and ${ch.ad} Antardasha (${ch.pd} Pratyantar${ch.sd ? ` / ${ch.sd} Sookshma` : ''}) set the pacing${mdPl ? `, activating ${ch.md} in H${mdPl.wholeSignHouse ?? '?'}` : ''}${adPl ? ` and ${ch.ad} in H${adPl.wholeSignHouse ?? '?'}` : ''}.`,
        baseStrength: dashaUnreliable ? 'weak' : 'strong',
        polarityOverride: dashaUnreliable ? 'mixed' : combinedPol,
      };
    },
  },
  {
    ruleId: 'CURR_L4_VARSHAPHAL',
    ruleName: 'Varshaphal (Solar Return) Year Overlay',
    system: 'parashari',
    category: 'current_period',
    applicableChart: 'VARSHAPHAL',
    analyticalLayer: 'L3_VARGA_CONFIRMATION',
    correlationGroupKey: 'curr_varshaphal',
    requiredInputs: ['varshaphal', 'natalHouseFrame'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 70,
    sourceReference: 'Tajaka / Varshaphal Annual Return (Varshesha & Muntha)',
    exceptionsChecked: [],
    limitations: ['Annual return chart computed relative to targetDate year'],
    evaluate(ctx): RuleEvaluationMatch | null {
      const vp = ctx.varshaphal;
      if (!vp) return null;
      const yearDusthana = DUSTHANA.has(vp.munthaHouse);
      return {
        title: `${vp.solarReturnYear} Solar Return (Varsha Lagna ${vp.varshaLagnaSign} · Varshesha ${vp.varshesha})`,
        supportingFactors: [
          { code: 'VP_INFO', label: vp.panchadhikariSummary },
          { code: 'VP_MUNTHA', label: `Muntha in ${vp.munthaSign} (House ${vp.munthaHouse})` },
        ],
        modifyingFactors: [],
        contradictingOrCancellingFactors: yearDusthana
          ? [{ code: 'VP_MUNTHA_DUSTHANA', label: `Muntha in H${vp.munthaHouse} calls for patience and steady adaptation during this solar year` }]
          : [],
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `Solar Return ${vp.solarReturnYear} (${vp.solarReturnIso}) places Varsha Lagna in ${vp.varshaLagnaSign} with Varshesha ${vp.varshesha} and Muntha in ${vp.munthaSign} (H${vp.munthaHouse}).`,
        baseStrength: 'moderate',
        polarityOverride: yearDusthana ? 'mixed' : 'supportive',
      };
    },
  },
  {
    ruleId: 'CURR_L5_GOCHARA_SYNTHESIS',
    ruleName: 'Live Gochara (Tarabala, Chandrabala & Sade Sati)',
    system: 'parashari',
    category: 'current_period',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'curr_gochara',
    requiredInputs: ['gochara'],
    basePolarity: 'neutral',
    priority: 90,
    sourceReference: 'Muhurta Chintamani / Phaladeepika (Tarabala, Chandrabala, Gochara)',
    exceptionsChecked: [
      'Q-Tradition: Janma Tarabala treated as Mixed',
      'Q-Tradition: Strict Chandrabala {1,3,6,7,10,11} & whole-sign Chandrashtama',
      'Vedha & Vipareeta Vedha checked',
    ],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const g = ctx.gochara;
      if (!g) return null;
      const sup: ChartFactorRef[] = [];
      const mod: ChartFactorRef[] = [];
      const contra: ChartFactorRef[] = [];

      const taraLbl = `Tarabala: ${g.tarabala.taraName} (${g.tarabala.status ?? (g.tarabala.favorable ? 'supportive' : 'adverse')})`;
      if (g.tarabala.status === 'supportive' || (g.tarabala.favorable && g.tarabala.taraNumber !== 1)) {
        sup.push({ code: 'TARA', label: taraLbl });
      } else if (g.tarabala.status === 'mixed' || g.tarabala.taraNumber === 1) {
        mod.push({ code: 'TARA_JANMA', label: `${taraLbl} (Janma mixed per convention)` });
      } else {
        contra.push({ code: 'TARA_ADV', label: taraLbl });
      }

      const chandraLbl = `Chandrabala: Transit Moon in ${g.chandrabala.transitMoonSign} (H${g.chandrabala.houseFromNatalMoon} from Moon)${g.chandrabala.isChandrashtama ? ' (Chandrashtama)' : ''}`;
      if (g.chandrabala.favorable) sup.push({ code: 'CHANDRA', label: chandraLbl });
      else contra.push({ code: 'CHANDRA_ADV', label: chandraLbl });

      if (g.sadeSati.active) {
        contra.push({ code: 'SADE_SATI', label: `Sade Sati (${g.sadeSati.phase}): ${g.sadeSati.summary}` });
      } else if (g.saturnPhase && g.saturnPhase.kind !== 'none') {
        contra.push({ code: 'SAT_PHASE', label: g.saturnPhase.summary });
      } else {
        sup.push({ code: 'SAT_CLEAR', label: `Saturn in ${g.sadeSati.saturnSign}, clear of Sade Sati/Ashtama Shani` });
      }

      const favTr = g.transits.filter(t => (t.netEffect ?? 0) > 0).map(t => t.planet);
      if (favTr.length > 0) sup.push({ code: 'FAV_TR', label: `Clear supportive transits: ${favTr.join(', ')}` });

      return {
        title: `Gochara Balance (${g.tarabala.taraName} Tara · ${g.chandrabala.transitMoonSign} Moon)`,
        supportingFactors: sup,
        modifyingFactors: mod,
        contradictingOrCancellingFactors: contra,
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `${chandraLbl}. ${taraLbl}.${g.sadeSati.active ? ` ${g.sadeSati.summary}` : ''}`,
        baseStrength: 'moderate',
        polarityOverride: sup.length > contra.length ? 'supportive' : contra.length > sup.length ? 'mixed' : 'neutral',
      };
    },
  },
  {
    ruleId: 'CURR_L6_CONFLICT_CHECK',
    ruleName: 'Dasha-Gochara Divergence & Vedha Check',
    system: 'parashari',
    category: 'current_period',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L6_CONTRADICTION_CANCELLATION',
    correlationGroupKey: 'curr_conflict',
    requiredInputs: ['gochara', 'dashaSystems.vimshottari'],
    basePolarity: 'mixed',
    priority: 75,
    sourceReference: 'Phaladeepika Dasha-Gochara Coordination & Vedha',
    exceptionsChecked: ['Vedha obstruction on favorable transit positions'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const vedhaBlocked = ctx.gochara?.transits.filter(t => t.vedhaBlocked) ?? [];
      if (vedhaBlocked.length === 0) return null;
      return {
        title: `Vedha Obstruction Check (${vedhaBlocked.map(v => v.planet).join(', ')})`,
        supportingFactors: [],
        modifyingFactors: [],
        contradictingOrCancellingFactors: vedhaBlocked.map(v => ({
          code: `VEDHA_${v.abbr}`,
          label: `${v.planet} favorable H${v.houseFromMoon} transit currently muted by Vedha obstruction`,
        })),
        activePeriod: getActiveChainString(ctx),
        renderedSummary: `${vedhaBlocked.map(v => v.planet).join(', ')} transit favorable houses from Moon but experience Vedha obstruction, dampening near-term expression until the obstructing planet moves on.`,
        baseStrength: 'moderate',
      };
    },
  },

  // =========================================================================
  // I. UPCOMING TRANSITIONS & TIMING WINDOWS
  // =========================================================================
  {
    ruleId: 'UP_L4_DASHA_SHIFTS',
    ruleName: 'Upcoming Mahadasha, Antardasha & Pratyantar Windows',
    system: 'parashari',
    category: 'upcoming_periods',
    applicableChart: 'DASHA',
    analyticalLayer: 'L4_DASHA_ACTIVATION',
    correlationGroupKey: 'up_dasha_shifts',
    requiredInputs: ['dashaSystems.vimshottari'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 100,
    sourceReference: 'BPHS Vimshottari Timeline',
    exceptionsChecked: ['All transitions filtered strictly > targetQueryJdUt1'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const vim = ctx.dashaSystems.vimshottari;
      const upcoming = vim.upcomingTransitions;
      if (!upcoming || upcoming.length === 0) return null;
      const top = upcoming.slice(0, 4);
      const nextOne = top[0];
      return {
        title: `Next Dasha Transition: ${nextOne.title} (${Math.round(nextOne.daysUntilTarget)}d)`,
        supportingFactors: top.map((u, i) => ({
          code: `UP_TR_${i}`,
          label: `${u.title} on ${u.utcIso.slice(0, 10)} (in ${Math.round(u.daysUntilTarget)} days)`,
        })),
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: {
          label: `${nextOne.title} (${nextOne.utcIso.slice(0, 10)})`,
          startIso: nextOne.utcIso,
        },
        renderedSummary: `Relative to ${vim.targetQueryUtcIso.slice(0, 10)}, the next period shift is ${nextOne.title} on ${nextOne.utcIso.slice(0, 10)} (${Math.round(nextOne.daysUntilTarget)} days ahead), followed by ${top.slice(1, 3).map(u => `${u.title} (${u.utcIso.slice(0, 10)})`).join(', ') || 'subsequent Antardasha windows'}.`,
        baseStrength: 'strong',
        polarityOverride: 'supportive',
      };
    },
  },
  {
    ruleId: 'UP_L5_SLOW_INGRESSES',
    ruleName: 'Upcoming Slow Planet Sign Ingresses & Stations (450d)',
    system: 'parashari',
    category: 'upcoming_periods',
    applicableChart: 'D1_TRANSIT',
    analyticalLayer: 'L5_TRANSIT_ACTIVATION',
    correlationGroupKey: 'up_slow_transits',
    requiredInputs: ['transitEvents'],
    allowPartial: true,
    basePolarity: 'neutral',
    priority: 85,
    sourceReference: 'Swiss Ephemeris Moshier 450d Adaptive Ingress & Station Scan',
    exceptionsChecked: ['Evaluated Jupiter, Saturn, Rahu, Ketu sign crossings and Rx/Direct stations'],
    limitations: [],
    evaluate(ctx): RuleEvaluationMatch | null {
      const te = ctx.transitEvents;
      if (!te || (te.ingresses.length === 0 && te.stations.length === 0)) return null;
      const items: ChartFactorRef[] = [
        ...te.ingresses.slice(0, 3).map((ing, i) => ({
          code: `ING_${i}`,
          label: `${ing.planet} moves ${signName(ing.fromSignIndex)} → ${signName(ing.toSignIndex)} (${ing.utcIso.slice(0, 10)}${ing.houseFromMoon ? `, H${ing.houseFromMoon} from Moon` : ''})`,
        })),
        ...te.stations.slice(0, 3).map((st, i) => ({
          code: `ST_${i}`,
          label: `${st.planet} stations ${st.stationKind} in ${signName(st.signIndex)} (${st.utcIso.slice(0, 10)})`,
        })),
      ];
      return {
        title: `Upcoming Slow Transits & Stations (${te.ingresses.length} ingresses · ${te.stations.length} stations)`,
        supportingFactors: items,
        modifyingFactors: [],
        contradictingOrCancellingFactors: [],
        activePeriod: te.ingresses[0]
          ? { label: `${te.ingresses[0].planet} → ${signName(te.ingresses[0].toSignIndex)}`, startIso: te.ingresses[0].utcIso }
          : null,
        renderedSummary: `Over the ${te.windowDays}-day transit window: ${items.slice(0, 3).map(x => x.label).join('; ')}.`,
        baseStrength: 'moderate',
      };
    },
  },
];
