import type { AiTurnDebugTrace } from '../engine/llm/aiPipelineDebugLogger';
import {
  AspectRelation,
  AshtakavargaMatrix,
  AyanamsaSystem,
  BhavaBalaEntry,
  BirthTimeConfidence,
  ComputedPanchanga,
  ComputedYogaItem,
  GocharaReport,
  GocharaTransitEntry,
  KpCuspEntry,
  KpPlanetSignificator,
  NodeMode,
  PlanetPosition,
  ShadbalaEntry,
  TimeSensitivityMeta,
  VarshaphalReport,
  VargaMethod,
} from './astro';

export const PREDICTION_INPUT_SCHEMA_VERSION = '1.0.0' as const;
export const PREDICTION_REPORT_SCHEMA_VERSION = '1.0' as const;
export const PREDICTION_RULESET_VERSION = '1.0.0-parashari' as const;

/**
 * Unified AvailabilityStatus contract used consistently across:
 * PredictionInputPayload, Payload Builder, Fallback Adapter, Rules,
 * StructuredPredictionReport, Diagnostics, and Jest Suites.
 */
export type AvailabilityStatus =
  | 'available'
  | 'partial'
  | 'omitted_in_source'
  | 'lazy_pending'
  | 'suppressed_uncertainty'
  | 'unsupported'
  | 'failed';

export interface AvailabilityEntry {
  status: AvailabilityStatus;
  sourceModule: string;
  detail?: string;
  depth?: string[];
  reason?: string;
}

export type PredictionCategoryId =
  | 'personality'
  | 'career'
  | 'finance'
  | 'relationships'
  | 'education'
  | 'health'
  | 'family_property'
  | 'current_period'
  | 'upcoming_periods';

export type AvailabilityPath =
  | 'birthData'
  | 'natalChart'
  | 'natalHouseFrame'
  | 'planetaryPositions'
  | 'planetaryStrengths'
  | 'bhavaBala'
  | 'ashtakavarga'
  | 'yogasAndDoshas'
  | 'aspects'
  | 'planetaryRelationships'
  | 'dashaSystems.vimshottari'
  | 'dashaSystems.yogini'
  | 'dashaSystems.ashtottari'
  | 'gochara'
  | 'transitEvents'
  | 'kpData'
  | 'varshaphal'
  | 'panchanga'
  | `divisionalCharts.${string}`
  | `divisionalChartComponents.${string}.ascendantAndHouses`
  | `divisionalChartComponents.${string}.planetarySigns`;

export type AnalyticalLayer =
  | 'L1_NATAL_PROMISE'
  | 'L2_STRENGTH_MODIFIER'
  | 'L3_VARGA_CONFIRMATION'
  | 'L4_DASHA_ACTIVATION'
  | 'L5_TRANSIT_ACTIVATION'
  | 'L6_CONTRADICTION_CANCELLATION';

export interface SerializedDashaPeriod {
  id: string;
  planet: string;
  level: 'Mahadasha' | 'Antardasha' | 'Pratyantar' | 'Sookshma' | 'Prana';
  active: boolean;
  expansionDepth: 1 | 2 | 3 | 4 | 5;
  startJd: number;
  endJd: number;
  startUtcIso: string;
  endUtcIso: string;
  durationDays: number;
  elapsedFraction: number;
  children?: SerializedDashaPeriod[];
}

export interface SerializedDivisionalChartEntry {
  vargaNumber: number;
  id: string;
  title: string;
  purpose: string;
  isClassicalParashara: boolean;
  methodUsed: VargaMethod;
  houseAssignmentsReliable: boolean;
  ascendantUncertaintyGate: {
    requiredMarginKey:
      | 'd1Lagna'
      | 'd9Lagna'
      | 'd10Lagna'
      | 'd60Lagna'
      | 'vargaAscendantBoundary';
    exactBoundaryMarginMinutes: number | null;
    marginSource: 'cpp_exact_bisection' | 'varga_boundary_bisection' | 'unmeasured';
    suppressed: boolean;
    thresholdReason: string;
  };
  componentStatus: {
    ascendantAndHouses: AvailabilityStatus;
    planetarySigns: AvailabilityStatus;
  };
  ascendant: {
    signIndex: number;
    signName: string;
    degInSignFloat: number;
  } | null;
  planets: Array<{
    name: string;
    abbr: string;
    signIndex: number | null;
    signName: string | null;
    degInSignFloat: number | null;
    house: number | null;
    isRetrograde: boolean;
    isCombust: boolean;
    planetVargaSignMarginMinutes: number | null;
    planetVargaSignReliable: boolean;
    suppressedReason?: string;
  }>;
}

export interface PredictionInputPayload {
  schemaVersion: typeof PREDICTION_INPUT_SCHEMA_VERSION;
  payloadHash: string;
  sourceMode: 'full_bundle' | 'ai_context_fallback';

  calculationMeta: {
    engineVersion: string;
    swephVersion: string;
    tzdataVersion: string;
    ephemModeUsed: 'SEFLG_SWIEPH' | 'SEFLG_MOSEPH';
    ayanamsaSystem: AyanamsaSystem;
    ayanamsaDeg: number;
    nodeMode: NodeMode;
    houseSystemNatal: 'whole_sign';
    houseSystemCusps: 'placidus';
    vimshottariYearDays: 365.2425;
    vargaScope: 'd1_to_d16_plus_classical' | 'all_d1_to_d60';
    computedAtUtcIso: string;
    targetQueryUtcIso: string;
    targetQueryJdUt1: number;
  };

  birthData: {
    dateNormalizedIso: string;
    timeNormalizedIso: string;
    latitude: number | null;
    longitude: number | null;
    timezoneIana: string | null;
    tzOffsetMinutes: number | null;
    dstStatus: TimeSensitivityMeta['dstStatus'];
    isHistoricalPre1950India: boolean;
    utcISO: string | null;
    jdUt1: number | null;
    jdTt: number | null;
    deltaTSec: number | null;
  };

  houses: {
    natalHouseFrameReliable: boolean;
    ascendant: {
      lonDeg: number;
      signIndex: number;
      signName: string;
      degInSign: number;
      nakshatraIndex: number;
      nakshatraName: string;
      nakshatraLord: string;
      pada: number;
    } | null;
    mcLonDeg: number | null;
    bhavaCuspsPlacidusDeg: number[] | null;
    wholeSignHouseLords: Array<{
      house: number;
      signIndex: number;
      signName: string;
      lordPlanet: string;
    }> | null;
  };

  natalChart: {
    ayanamsaDeg: number;
    lagnaSignIndex: number | null;
    moonSignIndex: number | null;
    sunSignIndex: number | null;
    houseOccupantsWholeSign: Record<number, string[]> | null;
  };

  planetaryPositions: Array<{
    name: string;
    abbr: string;
    lonDeg: number | null;
    degInSign: number | null;
    latDeg: number | null;
    distAu: number | null;
    speedLonDegPerDay: number | null;
    signIndex: number | null;
    signName: string | null;
    signLord: string | null;
    wholeSignHouse: number | null;
    placidusCuspHouse: number | null;
    nakshatraIndex: number | null;
    nakshatraName: string | null;
    nakshatraLord: string | null;
    pada: number | null;
    isRetrograde: boolean;
    isCombust: boolean;
    dignity: PlanetPosition['dignity'] | null;
    functionalNature: PlanetPosition['functionalNature'] | null;
    lordOfHouses: number[] | null;
    isVargottama: boolean | null;
    uncertainty: {
      signMarginMinutes: number | null;
      signReliable: boolean;
      nakshatraMarginMinutes: number | null;
      nakshatraReliable: boolean;
      padaMarginMinutes: number | null;
      padaReliable: boolean;
      wholeSignHouseReliable: boolean;
    };
  }>;

  divisionalCharts: Record<string, SerializedDivisionalChartEntry>;

  dashaSystems: {
    vimshottari: {
      system: 'vimshottari_120y';
      targetQueryJdUt1: number;
      targetQueryUtcIso: string;
      cycleRangeStatus: 'in_primary_120y_cycle' | 'extended_cycle' | 'pre_birth' | 'fallback_labels_only';
      cycleIndex: number;
      activeChainAtTarget: {
        md: string;
        ad: string;
        pd: string;
        sd: string | null;
        prana: string | null;
        mdStartJd: number | null;
        mdEndJd: number | null;
        adStartJd: number | null;
        adEndJd: number | null;
        pdStartJd: number | null;
        pdEndJd: number | null;
        sdStartJd: number | null;
        sdEndJd: number | null;
        pranaStartJd: number | null;
        pranaEndJd: number | null;
        mdStartUtcIso: string | null;
        mdEndUtcIso: string | null;
        adStartUtcIso: string | null;
        adEndUtcIso: string | null;
        pdStartUtcIso: string | null;
        pdEndUtcIso: string | null;
        sdStartUtcIso: string | null;
        sdEndUtcIso: string | null;
        pranaStartUtcIso: string | null;
        pranaEndUtcIso: string | null;
        mdDurationDays: number | null;
        adDurationDays: number | null;
        pdDurationDays: number | null;
        sdDurationDays: number | null;
        pranaDurationDays: number | null;
        mdRemainingDays: number | null;
        adRemainingDays: number | null;
        pdRemainingDays: number | null;
        sdRemainingDays: number | null;
        pranaRemainingDays: number | null;
      } | null;
      mahadashas: SerializedDashaPeriod[];
      upcomingTransitions: Array<{
        level: 'Mahadasha' | 'Antardasha' | 'Pratyantar' | 'Sookshma' | 'Prana';
        title: string;
        jdUt1: number;
        utcIso: string;
        daysUntilTarget: number;
      }>;
    };
    yogini: Array<{
      id: string;
      yogini: string;
      lord: string;
      active: boolean;
      rangeDisplay: string;
      startJd: number | null;
      endJd: number | null;
    }>;
    ashtottari: Array<{
      id: string;
      lord: string;
      active: boolean;
      rangeDisplay: string;
      startJd: number | null;
      endJd: number | null;
    }>;
  };

  planetaryStrengths: ShadbalaEntry[] | null;
  bhavaBala: BhavaBalaEntry[] | null;
  ashtakavarga:
    | (Omit<AshtakavargaMatrix, 'savByHouse'> & {
        savByHouse: number[] | null;
      })
    | null;

  yogas: ComputedYogaItem[];
  doshas: ComputedYogaItem[];

  aspects: {
    grahaDrishti: AspectRelation[];
    rashiDrishti: AspectRelation[];
  } | null;

  planetaryRelationships: {
    conjunctions: Array<{
      signIndex: number;
      signName: string;
      planets: string[];
      pairs: Array<{ planetA: string; planetB: string; orbDeg: number }>;
    }>;
    dispositors: Array<{
      planet: string;
      signIndex: number;
      dispositorPlanet: string;
      dispositorHouse: number | null;
      panchadhaRelation: 'Great Friend' | 'Friend' | 'Neutral' | 'Enemy' | 'Great Enemy';
    }>;
    parivartanaSigns: Array<{
      planetA: string;
      signIndexA: number;
      houseA: number | null;
      planetB: string;
      signIndexB: number;
      houseB: number | null;
    }>;
    jaiminiKarakaStatus: {
      supported: false;
      reason: 'Chara Karakas not yet implemented in src/engine/';
    };
  };

  gochara: {
    referenceUtcIso: string;
    referenceJdUt1: number;
    observerLocation: { latitude: number; longitude: number; timezoneIana: string };
    tarabala: GocharaReport['tarabala'];
    chandrabala: GocharaReport['chandrabala'];
    sadeSati: GocharaReport['sadeSati'];
    saturnPhase: NonNullable<GocharaReport['saturnPhase']> | null;
    transits: GocharaTransitEntry[];
  } | null;

  transitEvents: {
    windowDays: number;
    ingresses: Array<{
      planet: string;
      jdUt1: number;
      utcIso: string;
      fromSignIndex: number;
      toSignIndex: number;
      houseFromMoon: number | null;
      direction: 'direct_ingress' | 'retrograde_reentry';
    }>;
    stations: Array<{
      planet: string;
      stationKind: 'retrograde' | 'direct';
      jdUt1: number;
      utcIso: string;
      signIndex: number;
      degreeInSign: number;
    }>;
  } | null;

  kpData: { cusps: KpCuspEntry[]; significators: KpPlanetSignificator[] } | null;
  varshaphal: VarshaphalReport | null;
  panchanga: {
    birth: ComputedPanchanga;
    observerCurrent: ComputedPanchanga | null;
  } | null;

  timeUncertainty: {
    confidence: BirthTimeConfidence;
    uncertaintyMinutes: number;
    marginsMinutes: TimeSensitivityMeta['marginsMinutes'];
    dstStatus: TimeSensitivityMeta['dstStatus'];
    warnings: string[];
  };

  availability: {
    birthData: AvailabilityEntry;
    natalChart: AvailabilityEntry;
    natalHouseFrame: AvailabilityEntry;
    planetaryPositions: AvailabilityEntry;
    divisionalCharts: Record<string, AvailabilityEntry>;
    divisionalChartComponents: Record<
      string,
      {
        ascendantAndHouses: AvailabilityEntry;
        planetarySigns: AvailabilityEntry;
      }
    >;
    dashaSystems: {
      vimshottari: AvailabilityEntry;
      yogini: AvailabilityEntry;
      ashtottari: AvailabilityEntry;
    };
    planetaryStrengths: AvailabilityEntry;
    bhavaBala: AvailabilityEntry;
    ashtakavarga: AvailabilityEntry;
    yogasAndDoshas: AvailabilityEntry;
    aspects: AvailabilityEntry;
    planetaryRelationships: AvailabilityEntry;
    gochara: AvailabilityEntry;
    transitEvents: AvailabilityEntry;
    kpData: AvailabilityEntry;
    varshaphal: AvailabilityEntry;
    panchanga: AvailabilityEntry;
    jaiminiKarakas: AvailabilityEntry;
  };

  limitations: string[];
}

export interface ChartFactorRef {
  code: string;
  label: string;
}

export interface RuleEvaluationMatch {
  title: string;
  supportingFactors: ChartFactorRef[];
  modifyingFactors: ChartFactorRef[];
  contradictingOrCancellingFactors: ChartFactorRef[];
  exceptionsEvaluated?: string[];
  activePeriod: { label: string; startIso?: string; endIso?: string } | null;
  renderedSummary: string;
  baseStrength: 'strong' | 'moderate' | 'weak';
  polarityOverride?: 'supportive' | 'challenging' | 'mixed' | 'neutral';
  extraLimitations?: string[];
}

export interface PredictionRuleSpec {
  ruleId: string;
  ruleName: string;
  system: 'parashari';
  category: PredictionCategoryId;
  applicableChart:
    | 'D1'
    | 'D2'
    | 'D4'
    | 'D6'
    | 'D9'
    | 'D10'
    | 'D12'
    | 'D24'
    | 'D1_TRANSIT'
    | 'DASHA'
    | 'VARSHAPHAL';
  analyticalLayer: AnalyticalLayer;
  correlationGroupKey: string;
  dedupeGroupId?: string;
  requiredVargaComponent?: {
    chartId: string;
    scope: 'ascendant_and_houses' | 'planet_varga_signs';
    targetPlanets?: string[];
  };
  requiredPlanetSigns?: string[];
  requiredInputs: AvailabilityPath[];
  allowPartial?: boolean;
  basePolarity: 'supportive' | 'challenging' | 'mixed' | 'neutral';
  priority: number;
  sourceReference: string;
  exceptionsChecked: string[];
  limitations: string[];
  evaluate: (ctx: PredictionInputPayload) => RuleEvaluationMatch | null;
}

export interface PredictionItem {
  ruleId: string;
  ruleName: string;
  analyticalLayer: AnalyticalLayer;
  correlationGroupKey: string;
  dedupeGroupId?: string;
  polarity: 'supportive' | 'challenging' | 'mixed' | 'neutral';
  title: string;
  prediction: string;
  supportingFactors: string[];
  contradictingFactors: string[];
  modifyingFactors: string[];
  exceptionsEvaluated: string[];
  activePeriod: { label: string; startIso?: string; endIso?: string } | null;
  evidenceLevel: 'strong_confluence' | 'moderate_support' | 'mixed_signals' | 'weak_isolated';
  sourceReference: string;
  limitations: string[];
}

export interface PredictionCategoryOutput {
  category: PredictionCategoryId;
  title: string;
  status: 'sufficient' | 'partial' | 'insufficient_data';
  overallTone: 'supportive' | 'mixed' | 'cautious' | 'neutral';
  overallEvidence:
    | 'strong_confluence'
    | 'moderate_support'
    | 'mixed_signals'
    | 'weak_isolated'
    | 'insufficient_data';
  independentLayersAligned: AnalyticalLayer[];
  missingInputs: Array<{ path: AvailabilityPath; status: AvailabilityStatus; reason: string }>;
  predictions: PredictionItem[];
}

export interface StructuredPredictionReport {
  schemaVersion: typeof PREDICTION_REPORT_SCHEMA_VERSION;
  reportId: string;
  jatakId: string;
  payloadSchemaVersion: typeof PREDICTION_INPUT_SCHEMA_VERSION;
  inputHash: string;
  generatedAtIso: string;
  targetDateIso: string;
  engineVersion: string;
  ruleSetVersion: string;
  ruleSystem: 'parashari';
  sourceMode: 'full_bundle' | 'ai_context_fallback';
  availabilitySummary: {
    availableGroups: string[];
    partialGroups: string[];
    omittedOrPendingGroups: string[];
    suppressedUncertaintyGroups: string[];
    unsupportedOrFailedGroups: string[];
  };
  birthTimeMeta: {
    confidence: BirthTimeConfidence;
    uncertaintyMinutes: number;
    suppressedChartComponents: Array<{
      chartId: string;
      scope: 'ascendant_and_houses' | 'planet_varga_signs' | 'natal_house_frame';
      suppressedPlanets?: string[];
      thresholdReason: string;
    }>;
  };
  summaryBanner: string;
  categories: PredictionCategoryOutput[];
  warnings: string[];
  disclaimer: string;
}

export interface ConversationRecord {
  id: string;
  jatakId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export type PersistedChatMessageType =
  | 'text'
  | 'prediction_report'
  | 'insufficient_data'
  | 'error';

export interface AiEvidenceUiMeta {
  resolvedType: 'SAFETY' | 'A' | 'B' | 'C' | 'D' | 'E';
  subTopic?: string;
  packsUsed?: string[];
  hideDrawer: boolean;
  showBirthDetailsCaption: boolean;
  showComparisonBasisOnly?: boolean;
  isSafetyTurn?: boolean;
  horizonDays?: number;
  legacyTopicChipOnly?: boolean;
  rulesVersion?: string;
  releaseStatus?: string;
}

export interface PersistedChatMessage {
  id: string;
  conversationId: string;
  jatakId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  messageType: PersistedChatMessageType;
  targetDateIso?: string | null;
  queryCategories?: PredictionCategoryId[];
  report: StructuredPredictionReport | null;
  seq: number;
  createdAt: number;
  /** Runtime/UI-only scoping derived in memory or after generation; NEVER persisted to SQLite. */
  evidenceMeta?: AiEvidenceUiMeta;
  /** Runtime/UI-only model-written clarifying options under latest message; NEVER persisted to SQLite. */
  suggestedReplies?: string[];
  /** __DEV__-only telemetry trace in memory; NEVER persisted to SQLite. */
  debugTrace?: AiTurnDebugTrace;
}
