import {
  AnalyticalLayer,
  AvailabilityEntry,
  AvailabilityPath,
  AvailabilityStatus,
  PredictionCategoryId,
  PredictionCategoryOutput,
  PredictionInputPayload,
  PredictionItem,
  PredictionRuleSpec,
  PREDICTION_REPORT_SCHEMA_VERSION,
  PREDICTION_RULESET_VERSION,
  StructuredPredictionReport,
} from '../types/prediction';
import { PARASHARI_PREDICTION_RULES } from './predictionRules';
import {
  ALL_PREDICTION_CATEGORIES,
  CATEGORY_TITLES,
  EVIDENCE_LABELS,
  NON_ADVISORY_DISCLAIMER,
  renderToneLabel,
} from './predictionTemplates';

export const PREDICTION_ENGINE_VERSION = '1.0.0' as const;

export function resolveAvailabilityPath(
  payload: PredictionInputPayload,
  path: AvailabilityPath,
): AvailabilityEntry {
  const av = payload.availability;
  if (path.startsWith('divisionalCharts.')) {
    const id = path.slice('divisionalCharts.'.length);
    return (
      av.divisionalCharts[id] ?? {
        status: 'unsupported',
        sourceModule: 'vargas.ts',
        reason: `Divisional chart ${id} not built for vargaScope`,
      }
    );
  }
  if (path.startsWith('divisionalChartComponents.')) {
    const rest = path.slice('divisionalChartComponents.'.length);
    const [chartId, comp] = rest.split('.') as [
      string,
      'ascendantAndHouses' | 'planetarySigns',
    ];
    const entry = av.divisionalChartComponents[chartId];
    if (!entry || !entry[comp]) {
      return {
        status: 'unsupported',
        sourceModule: 'vargas.ts',
        reason: `Divisional chart component ${chartId}.${comp} missing`,
      };
    }
    return entry[comp];
  }
  switch (path) {
    case 'birthData':
      return av.birthData;
    case 'natalChart':
      return av.natalChart;
    case 'natalHouseFrame':
      return av.natalHouseFrame;
    case 'planetaryPositions':
      return av.planetaryPositions;
    case 'planetaryStrengths':
      return av.planetaryStrengths;
    case 'bhavaBala':
      return av.bhavaBala;
    case 'ashtakavarga':
      return av.ashtakavarga;
    case 'yogasAndDoshas':
      return av.yogasAndDoshas;
    case 'aspects':
      return av.aspects;
    case 'planetaryRelationships':
      return av.planetaryRelationships;
    case 'dashaSystems.vimshottari':
      return av.dashaSystems.vimshottari;
    case 'dashaSystems.yogini':
      return av.dashaSystems.yogini;
    case 'dashaSystems.ashtottari':
      return av.dashaSystems.ashtottari;
    case 'gochara':
      return av.gochara;
    case 'transitEvents':
      return av.transitEvents;
    case 'kpData':
      return av.kpData;
    case 'varshaphal':
      return av.varshaphal;
    case 'panchanga':
      return av.panchanga;
    default:
      return { status: 'unsupported', sourceModule: 'predictionEngine.ts' };
  }
}

function isStatusAllowed(
  status: AvailabilityStatus,
  allowPartial?: boolean,
): boolean {
  if (status === 'available') return true;
  if (status === 'partial') return Boolean(allowPartial);
  return false;
}

function canExecuteRule(
  rule: PredictionRuleSpec,
  payload: PredictionInputPayload,
): {
  ok: boolean;
  missing: Array<{ path: AvailabilityPath; status: AvailabilityStatus; reason: string }>;
} {
  const missing: Array<{
    path: AvailabilityPath;
    status: AvailabilityStatus;
    reason: string;
  }> = [];

  for (const path of rule.requiredInputs) {
    const entry = resolveAvailabilityPath(payload, path);
    if (!isStatusAllowed(entry.status, rule.allowPartial)) {
      missing.push({
        path,
        status: entry.status,
        reason: entry.reason || entry.detail || `${path} is ${entry.status}`,
      });
    }
  }

  if (rule.requiredVargaComponent) {
    const { chartId, scope, targetPlanets } = rule.requiredVargaComponent;
    const chart = payload.divisionalCharts[chartId];
    const compAv = payload.availability.divisionalChartComponents[chartId];
    const key = scope === 'ascendant_and_houses' ? 'ascendantAndHouses' : 'planetarySigns';
    const avStatus = compAv?.[key]?.status ?? 'unsupported';
    if (!chart || !isStatusAllowed(avStatus, rule.allowPartial)) {
      if (
        !missing.some(
          m => m.path === `divisionalChartComponents.${chartId}.${key}`,
        )
      ) {
        missing.push({
          path: `divisionalChartComponents.${chartId}.${key}`,
          status: avStatus,
          reason:
            compAv?.[key]?.reason ||
            `${chartId} ${scope} unavailable (${avStatus})`,
        });
      }
    } else if (scope === 'planet_varga_signs' && targetPlanets?.length) {
      const hasReliable = targetPlanets.some(tp =>
        chart.planets.some(
          p => p.name === tp && p.planetVargaSignReliable && p.signIndex !== null,
        ),
      );
      if (!hasReliable) {
        missing.push({
          path: `divisionalChartComponents.${chartId}.planetarySigns`,
          status: 'suppressed_uncertainty',
          reason: `Target planet(s) [${targetPlanets.join(', ')}] in ${chartId} cross cusp under birth-time uncertainty`,
        });
      }
    }
  }

  if (rule.requiredPlanetSigns?.length) {
    for (const pName of rule.requiredPlanetSigns) {
      const pl = payload.planetaryPositions.find(p => p.name === pName);
      if (!pl || !pl.uncertainty.signReliable || pl.signIndex === null) {
        missing.push({
          path: 'planetaryPositions',
          status: 'suppressed_uncertainty',
          reason: `${pName} D1 sign suppressed near boundary`,
        });
      }
    }
  }

  return { ok: missing.length === 0, missing };
}

function summarizeAvailabilityGroups(
  payload: PredictionInputPayload,
): StructuredPredictionReport['availabilitySummary'] {
  const availableGroups: string[] = [];
  const partialGroups: string[] = [];
  const omittedOrPendingGroups: string[] = [];
  const suppressedUncertaintyGroups: string[] = [];
  const unsupportedOrFailedGroups: string[] = [];

  const record = (name: string, status: AvailabilityStatus) => {
    if (status === 'available') availableGroups.push(name);
    else if (status === 'partial') partialGroups.push(name);
    else if (status === 'omitted_in_source' || status === 'lazy_pending') {
      omittedOrPendingGroups.push(name);
    } else if (status === 'suppressed_uncertainty') {
      suppressedUncertaintyGroups.push(name);
    } else {
      unsupportedOrFailedGroups.push(name);
    }
  };

  const av = payload.availability;
  record('birthData', av.birthData.status);
  record('natalChart', av.natalChart.status);
  record('natalHouseFrame', av.natalHouseFrame.status);
  record('planetaryPositions', av.planetaryPositions.status);
  record('dasha.vimshottari', av.dashaSystems.vimshottari.status);
  record('dasha.yogini', av.dashaSystems.yogini.status);
  record('dasha.ashtottari', av.dashaSystems.ashtottari.status);
  record('shadbala', av.planetaryStrengths.status);
  record('bhavaBala', av.bhavaBala.status);
  record('ashtakavarga', av.ashtakavarga.status);
  record('yogasAndDoshas', av.yogasAndDoshas.status);
  record('aspects', av.aspects.status);
  record('planetaryRelationships', av.planetaryRelationships.status);
  record('gochara', av.gochara.status);
  record('transitEvents', av.transitEvents.status);
  record('kpData', av.kpData.status);
  record('varshaphal', av.varshaphal.status);
  record('panchanga', av.panchanga.status);
  record('jaiminiKarakas', av.jaiminiKarakas.status);
  for (const [k, v] of Object.entries(av.divisionalCharts)) {
    record(`varga.${k}`, v.status);
  }

  return {
    availableGroups,
    partialGroups,
    omittedOrPendingGroups,
    suppressedUncertaintyGroups,
    unsupportedOrFailedGroups,
  };
}

function collectSuppressedChartComponents(
  payload: PredictionInputPayload,
): StructuredPredictionReport['birthTimeMeta']['suppressedChartComponents'] {
  const out: StructuredPredictionReport['birthTimeMeta']['suppressedChartComponents'] = [];
  if (!payload.houses.natalHouseFrameReliable) {
    out.push({
      chartId: 'D1',
      scope: 'natal_house_frame',
      thresholdReason:
        payload.availability.natalHouseFrame.reason ||
        'D1 Lagna uncertainty exceeds margin',
    });
  }
  for (const chart of Object.values(payload.divisionalCharts)) {
    if (chart.ascendantUncertaintyGate.suppressed) {
      out.push({
        chartId: chart.id,
        scope: 'ascendant_and_houses',
        thresholdReason: chart.ascendantUncertaintyGate.thresholdReason,
      });
    }
    const suppressedPlanets = chart.planets
      .filter(p => !p.planetVargaSignReliable)
      .map(p => p.name);
    if (suppressedPlanets.length > 0) {
      out.push({
        chartId: chart.id,
        scope: 'planet_varga_signs',
        suppressedPlanets,
        thresholdReason: `${suppressedPlanets.join(', ')} close to ${chart.id} sign boundary under ±${payload.timeUncertainty.uncertaintyMinutes}m uncertainty`,
      });
    }
  }
  return out;
}

function evaluateCategory(
  category: PredictionCategoryId,
  payload: PredictionInputPayload,
  rules: PredictionRuleSpec[],
): PredictionCategoryOutput {
  const catRules = rules
    .filter(r => r.category === category && r.system === 'parashari')
    .sort((a, b) => b.priority - a.priority);

  const missingMap = new Map<
    string,
    { path: AvailabilityPath; status: AvailabilityStatus; reason: string }
  >();
  const rawMatched: Array<{ rule: PredictionRuleSpec; item: PredictionItem }> = [];

  for (const rule of catRules) {
    const gate = canExecuteRule(rule, payload);
    if (!gate.ok) {
      for (const m of gate.missing) {
        missingMap.set(`${m.path}:${m.status}`, m);
      }
      continue;
    }

    const match = rule.evaluate(payload);
    if (!match) continue;

    const polarity = match.polarityOverride ?? rule.basePolarity;
    rawMatched.push({
      rule,
      item: {
        ruleId: rule.ruleId,
        ruleName: rule.ruleName,
        analyticalLayer: rule.analyticalLayer,
        correlationGroupKey: rule.correlationGroupKey,
        dedupeGroupId: rule.dedupeGroupId,
        polarity,
        title: match.title,
        prediction: match.renderedSummary,
        supportingFactors: match.supportingFactors.map(f => f.label),
        contradictingFactors: match.contradictingOrCancellingFactors.map(f => f.label),
        modifyingFactors: match.modifyingFactors.map(f => f.label),
        exceptionsEvaluated: match.exceptionsEvaluated ?? rule.exceptionsChecked,
        activePeriod: match.activePeriod,
        evidenceLevel: 'weak_isolated', // normalized below after anti-correlation fold
        sourceReference: rule.sourceReference,
        limitations: [
          ...rule.limitations,
          ...(match.extraLimitations ?? []),
        ],
      },
    });
  }

  // Enforce dedupeGroupId: keep highest priority match per dedupeGroupId
  const seenDedupe = new Set<string>();
  const deduped = rawMatched.filter(({ item }) => {
    if (!item.dedupeGroupId) return true;
    if (seenDedupe.has(item.dedupeGroupId)) return false;
    seenDedupe.add(item.dedupeGroupId);
    return true;
  });

  // Anti-correlation layer counting across L1..L5
  const independentLayers = new Set<AnalyticalLayer>();
  const seenCorrelationPerLayer = new Set<string>();
  let supportMass = 0;
  let challengeMass = 0;

  // Detect AD–Transit overlap on same planet (dampens independent timing pillars from 2 -> 1)
  const activeAd = payload.dashaSystems.vimshottari.activeChainAtTarget?.ad;
  let hasL4ActiveAd = false;
  let hasL5SamePlanet = false;

  for (const { item } of deduped) {
    const hasSupport =
      item.polarity === 'supportive' || item.supportingFactors.length > 0;
    const hasContra =
      item.polarity === 'challenging' ||
      item.polarity === 'mixed' ||
      item.contradictingFactors.length > 0;

    if (item.analyticalLayer === 'L6_CONTRADICTION_CANCELLATION') {
      if (item.contradictingFactors.length > 0) {
        challengeMass += 1;
      }
      continue;
    }

    const corrKey = `${item.analyticalLayer}::${item.correlationGroupKey}`;
    if (!seenCorrelationPerLayer.has(corrKey)) {
      seenCorrelationPerLayer.add(corrKey);
      independentLayers.add(item.analyticalLayer);
      if (hasSupport && item.polarity !== 'challenging') supportMass += 1;
      if (hasContra) challengeMass += 0.75;
    }

    if (item.analyticalLayer === 'L4_DASHA_ACTIVATION' && activeAd) {
      if (item.supportingFactors.some(s => s.includes(activeAd)) || item.prediction.includes(activeAd)) {
        hasL4ActiveAd = true;
      }
    }
    if (item.analyticalLayer === 'L5_TRANSIT_ACTIVATION' && activeAd) {
      if (item.supportingFactors.some(s => s.includes(activeAd)) || item.prediction.includes(activeAd)) {
        hasL5SamePlanet = true;
      }
    }
  }

  const effectivePillarCount = Math.max(
    0,
    independentLayers.size - (hasL4ActiveAd && hasL5SamePlanet ? 1 : 0),
  );

  const missingInputs = Array.from(missingMap.values());
  const predictions = deduped.map(d => d.item);

  if (hasL4ActiveAd && hasL5SamePlanet && activeAd && predictions.length > 0) {
    predictions[0].limitations.push(
      `AD-Transit overlap check: ${activeAd} contributes across both Dasha (L4) and Gochara (L5), treated as one timing synergy rather than two separate confirmations.`,
    );
  }

  if (predictions.length === 0) {
    return {
      category,
      title: CATEGORY_TITLES[category],
      status: 'insufficient_data',
      overallTone: 'neutral',
      overallEvidence: 'insufficient_data',
      independentLayersAligned: [],
      missingInputs,
      predictions: [],
    };
  }

  const hasContradictions =
    challengeMass >= 0.75 ||
    predictions.some(p => p.contradictingFactors.length > 0 && p.polarity === 'challenging');
  const hasMixed =
    (hasContradictions && supportMass >= 1) ||
    (supportMass >= 1 && predictions.some(p => p.polarity === 'mixed'));

  let overallEvidence: PredictionCategoryOutput['overallEvidence'];
  if (hasMixed) {
    overallEvidence = 'mixed_signals';
  } else if (effectivePillarCount >= 3 && !hasContradictions) {
    overallEvidence = 'strong_confluence';
  } else if (effectivePillarCount >= 2) {
    overallEvidence = 'moderate_support';
  } else {
    overallEvidence = 'weak_isolated';
  }

  let overallTone: PredictionCategoryOutput['overallTone'] = 'neutral';
  if (hasMixed) overallTone = 'mixed';
  else if (challengeMass > supportMass) overallTone = 'cautious';
  else if (supportMass > 0) overallTone = 'supportive';

  const normalizedPredictions = predictions.map(p => ({
    ...p,
    evidenceLevel: overallEvidence,
  }));

  const status: PredictionCategoryOutput['status'] =
    missingInputs.length > 0 || payload.sourceMode === 'ai_context_fallback'
      ? 'partial'
      : 'sufficient';

  return {
    category,
    title: CATEGORY_TITLES[category],
    status,
    overallTone,
    overallEvidence,
    independentLayersAligned: Array.from(independentLayers),
    missingInputs,
    predictions: normalizedPredictions,
  };
}

export function evaluatePredictionReport(params: {
  payload: PredictionInputPayload;
  jatakId: string;
  categories?: PredictionCategoryId[];
  rules?: PredictionRuleSpec[];
}): StructuredPredictionReport {
  const {
    payload,
    jatakId,
    categories = ALL_PREDICTION_CATEGORIES,
    rules = PARASHARI_PREDICTION_RULES,
  } = params;

  const uniqueCats = Array.from(new Set(categories));
  const categoryOutputs = uniqueCats.map(cat =>
    evaluateCategory(cat, payload, rules),
  );

  const suppressedComponents = collectSuppressedChartComponents(payload);
  const warnings = [...payload.timeUncertainty.warnings, ...payload.limitations];

  const activeDasha = payload.dashaSystems.vimshottari.activeChainAtTarget;
  const dashaTag = activeDasha
    ? `${activeDasha.md} MD · ${activeDasha.ad} AD · ${activeDasha.pd} PD`
    : payload.dashaSystems.vimshottari.cycleRangeStatus === 'pre_birth'
      ? 'Pre-birth query date'
      : 'Dasha unavailable';

  const topCat = categoryOutputs[0];
  const summaryBanner = topCat
    ? `${topCat.title}: ${EVIDENCE_LABELS[topCat.overallEvidence]} (${renderToneLabel(topCat.overallTone)}) · ${dashaTag}`
    : dashaTag;

  return {
    schemaVersion: PREDICTION_REPORT_SCHEMA_VERSION,
    reportId: `rep_${payload.payloadHash.replace(/[^a-z0-9]/gi, '').slice(0, 12)}_${uniqueCats.join('-').slice(0, 20)}`,
    jatakId,
    payloadSchemaVersion: payload.schemaVersion,
    inputHash: payload.payloadHash,
    generatedAtIso: new Date().toISOString(),
    targetDateIso: payload.calculationMeta.targetQueryUtcIso,
    engineVersion: PREDICTION_ENGINE_VERSION,
    ruleSetVersion: PREDICTION_RULESET_VERSION,
    ruleSystem: 'parashari',
    sourceMode: payload.sourceMode,
    availabilitySummary: summarizeAvailabilityGroups(payload),
    birthTimeMeta: {
      confidence: payload.timeUncertainty.confidence,
      uncertaintyMinutes: payload.timeUncertainty.uncertaintyMinutes,
      suppressedChartComponents: suppressedComponents,
    },
    summaryBanner,
    categories: categoryOutputs,
    warnings: Array.from(new Set(warnings)),
    disclaimer: NON_ADVISORY_DISCLAIMER,
  };
}
