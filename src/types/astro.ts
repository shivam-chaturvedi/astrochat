export type TagTone = 'default' | 'good' | 'warn' | 'bad';

export type KundliDetailTab =
  | 'chart'
  | 'planets'
  | 'dasha'
  | 'analysis'
  | 'panchang'
  | 'birthDetails';

export type AnalysisSubTab = 'analysis' | 'shadbala' | 'akv' | 'aspects' | 'kp';

export type AyanamsaSystem = 'lahiri' | 'raman' | 'kp';
export type NodeMode = 'mean' | 'true';
export type BirthTimeConfidence = 'exact' | '5m' | '15m' | 'unknown';
export type VargaMethod = 'classical' | 'parivritti';

export type HouseSystem = 'whole_sign' | 'bhava_chalit';

export interface CalculationSettings {
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  houseSystem: HouseSystem;
}

export interface BirthPlace {
  geonameId?: number;
  city: string;
  region: string;
  countryCode?: string;
  coords: string;
  latitude?: number;
  longitude?: number;
  timezone: string;
  population?: number;
  matchedAlias?: string;
}

export interface KundliProfile {
  id: string;
  initials: string;
  name: string;
  dateOfBirth: string;
  timeOfBirth: string;
  birthplace: string;
  region: string;
  countryCode?: string;
  coords: string;
  latitude: number;
  longitude: number;
  timezone: string;
  birthTimeConfidence: BirthTimeConfidence;
  birthTimeUncertaintyMinutes: number;
  manualUtcOffsetMinutes?: number | null;
  dstFold?: 0 | 1;
  settings?: CalculationSettings;
  // Computed summary fields (populated dynamically by C++/TS engine, never hardcoded)
  moonSignIndex: number;
  moonSign: string;
  lagnaSign: string;
  lagnaDegree: string;
  lagnaNakshatra: string;
  moonNakshatra: string;
  sunSign: string;
  sunNakshatra: string;
  dashaSummary: string;
  inputHash?: string;
}

export interface TimeSensitivityMeta {
  jdUt1: number;
  jdTt: number;
  deltaTSec: number;
  ayanamsaDeg: number;
  tzOffsetMin: number;
  dstStatus: -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6;
  ephemModeUsed: 'SEFLG_SWIEPH' | 'SEFLG_MOSEPH';
  utcISO: string;
  tzdataVersion: string;
  swephVersion: string;
  isHistoricalPre1950India: boolean;
  marginsMinutes: {
    d1Lagna: number;
    d9Lagna: number;
    d10Lagna: number;
    d60Lagna: number;
    moonNakshatra: number;
    moonPada: number;
    dashaLord: number;
  };
  warnings: string[];
}

export interface PlanetPosition {
  id: string;
  name: string;
  abbr: string;
  lon: number;
  lat: number;
  distAu: number;
  speedLon: number;
  signIndex: number;
  sign: string;
  degree: number;
  minute: number;
  second: number;
  dms: string;
  nakshatra: string;
  nakshatraLord: string;
  pada: number;
  house: number;
  status: '' | 'R' | 'C';
  isRetrograde: boolean;
  isCombust: boolean;
  dignity:
    | 'Exalted'
    | 'Moolatrikona'
    | 'Own Sign'
    | 'Great Friend'
    | 'Friend'
    | 'Neutral'
    | 'Enemy'
    | 'Great Enemy'
    | 'Debilitated';
  functionalNature: 'Benefic' | 'Malefic' | 'Neutral' | 'Yogakaraka';
  lordOfHouses: number[];
  isVargottama?: boolean;
}

export interface DivisionalChartPlanet {
  abbr: string;
  name: string;
  signIndex: number;
  house: number;
  degree: number;
  minute: number;
  degInSignFloat?: number;
  isRetrograde: boolean;
  isCombust: boolean;
}

export interface ComputedDivisionalChart {
  id: string;
  vargaNumber: number;
  title: string;
  purpose: string;
  isClassicalParashara: boolean;
  methodUsed: VargaMethod;
  ascSignIndex: number;
  ascDegree: number;
  ascMinute: number;
  ascDegInSignFloat?: number;
  ascDms: string;
  planets: DivisionalChartPlanet[];
}

export interface DashaNode {
  id: string;
  planet: string;
  lordAbbr: string;
  range: string;
  startIso: string;
  endIso: string;
  startJd: number;
  endJd: number;
  level: 'Mahadasha' | 'Antardasha' | 'Pratyantar' | 'Sookshma' | 'Prana';
  active?: boolean;
  children?: DashaNode[];
}

export interface DashaTransitionItem {
  id: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  daysUntil: number;
  jd: number;
}

export interface PanchangaLimb {
  name: string;
  index: number;
  endTimeLabel: string;
  endJd: number;
  meta?: string;
}

export interface ComputedPanchanga {
  dateLabel: string;
  locationLabel: string;
  vara: string;
  varaLord: string;
  tithi: PanchangaLimb & { paksha: 'Shukla' | 'Krishna' };
  nakshatra: PanchangaLimb & { pada: number };
  yoga: PanchangaLimb;
  karana: PanchangaLimb;
  sunrise: string;
  sunset: string;
  moonrise: string;
  moonset: string;
  rahuKaal: string;
  yamaganda: string;
  gulika: string;
  abhijitMuhurta: string;
  lunarPhasePct: number;
  sunriseJd?: number;
  sunsetJd?: number;
  nextSunriseJd?: number;
  solarDayStatus?: 'astronomical' | 'polar_midnight_sun' | 'polar_night';
}

export interface ShadbalaEntry {
  planet: string;
  abbr: string;
  sthana: number;
  dig: number;
  kala: number;
  cheshta: number;
  naisargika: number;
  drig: number;
  totalShashtiamsas: number;
  rupas: number;
  requiredRupas: number;
  percentOfRequired: number;
  status: 'Strong' | 'Moderate' | 'Weak';
  ishtaPhala: number;
  kashtaPhala: number;
}

export interface BhavaBalaEntry {
  house: number;
  sign: string;
  lord: string;
  bhavadhipatiBala: number;
  bhavaDigBala: number;
  bhavaDrishtiBala: number;
  totalRupas: number;
  rank: number;
}

export interface AshtakavargaMatrix {
  bav: Record<string, number[]>; // 7 planets (Su..Sa) -> 12 sign counts
  bavDonorMasks?: Record<string, number[]>; // 7 planets (Su..Sa) -> 12 sign 8-bit donor masks (KAKSHYA_LORDS bit 0..7)
  sav: number[]; // 12 house/sign totals, sum strictly == 337
  savByHouse: number[]; // ordered H1..H12 from natal Lagna
  trikonaReduced: Record<string, number[]>;
  ekadhipatyaReduced: Record<string, number[]>;
  strongestSignIndex: number;
  weakestSignIndex: number;
}

export interface AspectRelation {
  id: string;
  fromPlanet: string;
  fromHouse: number;
  fromSign: string;
  toHouse: number;
  toSign: string;
  toPlanets: string[];
  kind:
    | 'Full (7th)'
    | 'Special (4th/8th)'
    | 'Special (5th/9th)'
    | 'Special (3rd/10th)'
    | 'Rashi Drishti';
  strengthPct: number;
}

export interface KpCuspEntry {
  house: number;
  cuspLon: number;
  sign: string;
  dms: string;
  signLord: string;
  starLord: string;
  subLord: string;
  subSubLord: string;
}

export interface KpPlanetSignificator {
  planet: string;
  abbr: string;
  signLord: string;
  starLord: string;
  subLord: string;
  level1Houses: number[];
  level2Houses: number[];
  level3Houses: number[];
  level4Houses: number[];
  allSignifiedHouses: number[];
}

export interface ComputedYogaItem {
  id: string;
  name: string;
  category:
    | 'Benefic Yoga'
    | 'Mahapurusha'
    | 'Wealth & Status'
    | 'Dosha'
    | 'Challenging';
  present: boolean;
  cancelled?: boolean;
  statusLabel: string;
  statusTone: TagTone;
  involvedPlanets: string[];
  summary: string;
  conditionsChecked: string[];
}

export interface GocharaTransitEntry {
  planet: string;
  abbr: string;
  currentSignIndex: number;
  currentSign: string;
  currentDegree: number;
  houseFromMoon: number;
  houseFromLagna: number;
  isRetrograde: boolean;
  vedhaFromSignIndex: number | null;
  vedhaBlocked: boolean;
  vipareetaRelief?: boolean;
  vipareetaFromSignIndex?: number | null;
  bavBindus?: number;
  kakshyaIndex?: number;
  kakshyaLord?: string;
  kakshyaBinduPresent?: boolean;
  netEffect?: -1 | 0 | 1;
  effectTone: TagTone;
  summary: string;
}

export interface GocharaReport {
  computedAtIso: string;
  transits: GocharaTransitEntry[];
  sadeSati: {
    active: boolean;
    phase: 'Rising' | 'Peak' | 'Setting' | 'Inactive';
    summary: string;
    saturnSign: string;
  };
  saturnPhase?: {
    kind:
      | 'sade_sati_rising'
      | 'sade_sati_peak'
      | 'sade_sati_setting'
      | 'ashtama_shani'
      | 'ardhashtama_shani'
      | 'none';
    houseFromMoon: number;
    saturnSign: string;
    summary: string;
  };
  tarabala: {
    dayNakshatra: string;
    taraNumber: number;
    taraName: string;
    favorable: boolean;
    status?: 'supportive' | 'mixed' | 'adverse';
  };
  chandrabala: {
    transitMoonSign: string;
    houseFromNatalMoon: number;
    favorable: boolean;
    isChandrashtama?: boolean;
  };
  upcomingIngresses: DashaTransitionItem[];
  upcomingStations?: DashaTransitionItem[];
}

export interface VarshaphalReport {
  solarReturnYear: number;
  solarReturnJd?: number;
  solarReturnIso: string;
  varshaLagnaSign: string;
  munthaSign: string;
  munthaHouse: number;
  varshesha: string;
  panchadhikariSummary: string;
}

export interface ComputedKundliBundle {
  profileId: string;
  inputHash: string;
  computedAtMs: number;
  timeMeta: TimeSensitivityMeta;
  lagnaLon: number;
  lagnaSignIndex: number;
  lagnaSign: string;
  lagnaDms: string;
  lagnaNakshatra: string;
  lagnaPada: number;
  mcLon: number;
  bhavaCusps: number[]; // 12 Placidus cusps
  planets: PlanetPosition[];
  divisionalCharts: Record<string, ComputedDivisionalChart>;
  dashaSummary: string;
  activeMahadashaPlanet: string;
  activeAntardashaPlanet: string;
  activePratyantarPlanet: string;
  vimshottariTree: DashaNode[];
  yoginiSummary: Array<{
    id: string;
    yogini: string;
    lord: string;
    range: string;
    active: boolean;
  }>;
  ashtottariSummary: Array<{
    id: string;
    lord: string;
    range: string;
    active: boolean;
  }>;
  upcomingDashaTransitions: DashaTransitionItem[];
  birthPanchanga: ComputedPanchanga;
  // Lazy-computed heavy sections (computed on tab visit and cached by inputHash)
  shadbala?: ShadbalaEntry[];
  bhavaBala?: BhavaBalaEntry[];
  ashtakavarga?: AshtakavargaMatrix;
  yogasAndDoshas?: ComputedYogaItem[];
  aspects?: {
    grahaDrishti: AspectRelation[];
    rashiDrishti: AspectRelation[];
  };
  kp?: { cusps: KpCuspEntry[]; significators: KpPlanetSignificator[] };
  varshaphal?: VarshaphalReport;
}

export type MilanPartnerRole = 'bride' | 'groom';

export interface MilanMatchSettings {
  symmetricMode: boolean;
  vashyaVariant: 'astroyogi' | 'saravali';
  bhakootStrictD9: boolean;
  nadiLenientPada: boolean;
  includeHouse2InKuja: boolean;
}

export interface AshtakootaItem {
  id: string;
  name: string;
  score: number;
  rawScore: number;
  adjustedScore: number;
  max: number;
  person1Attr: string;
  person2Attr: string;
  summary: string;
  tagLabel: string;
  tagTone: TagTone;
  meaning: string;
  nextStep: string;
  exceptionApplied?: string;
  contestedNote?: string;
}

export interface ManglikRefResult {
  reference: 'Lagna' | 'Moon' | 'Venus';
  signIndex: number;
  sign: string;
  marsHouse: number;
  inDoshaHouse: boolean;
  exempted: boolean;
  exemptionsFired: string[];
  active: boolean;
  unreliableDueToUncertainty?: boolean;
  statusText: string;
}

export interface MilanUncertaintyRange {
  minRaw: number;
  maxRaw: number;
  nominalRaw: number;
  minAdjusted: number;
  maxAdjusted: number;
  nominalAdjusted: number;
  sensitiveKootas: string[];
  person1States: number;
  person2States: number;
}

export interface MilanPersonInput {
  mode: 'saved' | 'enter';
  savedProfileId: string | null;
  name: string;
  dateOfBirth: string;
  timeOfBirth: string;
  birthplace: string;
  region: string;
  countryCode?: string;
  coords: string;
  latitude?: number;
  longitude?: number;
  timezone: string;
  birthTimeConfidence?: BirthTimeConfidence;
  manualUtcOffsetMinutes?: number | null;
  dstFold?: 0 | 1;
  role?: MilanPartnerRole;
}

export interface MilanComparisonResult {
  id: string;
  person1Name: string;
  person2Name: string;
  person1Role: MilanPartnerRole;
  person2Role: MilanPartnerRole;
  symmetricMode: boolean;
  person1Summary: string;
  person2Summary: string;
  rawTotalScore: number;
  adjustedTotalScore: number;
  totalScore: number;
  maxScore: number;
  verdictLabel: string;
  verdictTone: TagTone;
  scoreRange?: MilanUncertaintyRange;
  ashtakoota: AshtakootaItem[];
  manglik: {
    subtitle: string;
    tagLabel: string;
    tagTone: TagTone;
  };
  manglikDetail: {
    person1Refs: ManglikRefResult[];
    person2Refs: ManglikRefResult[];
    person1EffectiveActive: boolean;
    person2EffectiveActive: boolean;
    mutuallyCancelled: boolean;
    cancellationReason?: string;
  };
  bhakootCheck: {
    subtitle: string;
    tagLabel: string;
    tagTone: TagTone;
  };
  nadiCheck: {
    subtitle: string;
    tagLabel: string;
    tagTone: TagTone;
  };
  dashaSandhiNote: string;
  timeUncertaintyNote?: string;
  firedExceptions: string[];
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  engineVersion: string;
  tzdataVersion: string;
  ephemModeUsed: string;
  disclaimer: string;
  bandConventionNote: string;
  strengths: Array<{ title: string; sub: string }>;
  attentions: Array<{
    title: string;
    sub: string;
    icon: 'triangle-alert' | 'info';
  }>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface AiKundliContext {
  // Strictly PII-free: no name, no exact birthdate string, no birthplace city name
  ayanamsaSystem: AyanamsaSystem;
  lagnaSign: string;
  lagnaDms: string;
  moonSign: string;
  moonNakshatra: string;
  sunSign: string;
  currentDashaChain: string;
  planetsSummary: Array<{
    abbr: string;
    sign: string;
    house: number;
    dms: string;
    nakshatra: string;
    dignity: string;
    retrograde: boolean;
    combust: boolean;
  }>;
  vargaHighlights: {
    d9LagnaSign: string;
    d10LagnaSign: string;
    vargottamaPlanets: string[];
  };
  activeYogas: string[];
  activeDoshas: string[];
  shadbalaStrongWeak: string;
  currentGocharaSummary: string;
  sadeSatiStatus: string;
  birthTimeConfidence: BirthTimeConfidence;
  uncertaintyMarginsMinutes: TimeSensitivityMeta['marginsMinutes'];
  sensitivityWarning: string | null;
}

export interface NotificationSettings {
  dailyHoroscope: boolean;
  dashaTransitions: boolean;
  planetaryTransits: boolean;
  significantPeriods: boolean;
  otherChartEvents: boolean;
  quietHours: string;
}
