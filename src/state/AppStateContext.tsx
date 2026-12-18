import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import {
  AnalysisSubTab,
  BirthPlace,
  BirthTimeConfidence,
  CalculationSettings,
  ComputedDivisionalChart,
  ComputedKundliBundle,
  ComputedPanchanga,
  GocharaReport,
  KundliProfile,
  MilanComparisonResult,
  MilanMatchSettings,
  MilanPersonInput,
  NotificationSettings,
  VargaMethod,
} from '../types/astro';
import {
  ConversationRecord,
  PersistedChatMessage,
  PredictionCategoryId,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../types/prediction';
import {
  HoroscopeHorizon,
  HoroscopeOverviewReport,
  HoroscopeWeekMode,
  ObserverLocation,
} from '../types/horoscope';
import {
  AppSettings,
  DatabaseBootstrapResult,
  NotificationRecord,
  PersistedKundliSource,
  PersistedMilanComparison,
  PersistedMilanPartner,
} from '../types/persistence';
import { CONFIDENCE_TO_MINUTES } from '../data/astroConstants';
import {
  ENGINE_VERSION,
  EngineRuntimeInfo,
  ensureNativeEngineInitialized,
  getEngineRuntimeMeta,
} from '../services/nativeEngine';
import { ensureDatabaseReady } from '../db/migrations/migrationRunner';
import { dbCheckpointWal } from '../db/client';
import {
  exportAllUserDataJson,
  purgeAllUserData,
} from '../db/exportAndPurge';
import * as profileRepo from '../db/repositories/profileRepository';
import * as settingsRepo from '../db/repositories/settingsRepository';
import * as chatRepo from '../db/repositories/chatRepository';
import * as notificationRepo from '../db/repositories/notificationRepository';
import * as milanRepo from '../db/repositories/milanRepository';
import {
  invalidatePendingNotificationsForCalculationChange,
  invalidatePendingNotificationsForProfile,
  syncNotificationsForActiveProfile,
} from '../services/notificationSyncService';
import { evaluatePredictionReport } from '../engine/predictionEngine';
import { buildPredictionInputPayload } from '../engine/predictionInput';
import {
  routeChatIntent,
  RoutedTurnHistoryEntry,
} from '../engine/predictionIntentRouter';
import {
  buildSafetyReply,
  isSafetyAssistantContent,
} from '../engine/llm/safetyResponder';
import { recordAiPipelineDebugTrace } from '../engine/llm/aiPipelineDebugLogger';
import {
  ModelStateSnapshot,
  getActiveModelProvider,
} from '../engine/llm/modelProvider';
import {
  DEFAULT_OFFLINE_MODEL_ID,
  getModelConfig,
} from '../engine/llm/modelConfig';
import {
  getLlmRuntime,
  releaseLlmRuntime,
  stopActiveLlmGeneration,
  warmUpLlmRuntime,
} from '../engine/llm/llmRuntime';
import { runChatGenerationPipeline } from '../engine/llm/chatGenerationPipeline';
import { derivePersistedMessageUiMeta } from '../engine/llm/contextPackBuilder';
import {
  findSignIngressesInWindow,
  findStationsInWindow,
  SignIngressEvent,
  StationEvent,
} from '../engine/transitEvents';
import {
  computeBundleVarshaphal,
  computeCoreKundli,
  computeMinimalMilanChartData,
  computeTodayPanchanga,
  ensureAnalysisSubTabComputed,
  ensureFullPredictionBundle,
  getOrComputeVarga,
} from '../engine/kundliEngine';
import { computeGocharaReport } from '../engine/gochara';
import { computeHoroscopeForHorizon } from '../engine/horoscopeEngine';
import { computeKundliMilan, DEFAULT_MILAN_SETTINGS } from '../engine/milan';
import {
  buildProfileInputHash,
  computeInitials,
  dateToJd,
  formatCoordsDisplay,
  formatQuietHoursWindow,
  formatYmdToDisplay,
  parseBirthDateString,
  parseCoordsString,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
  resolveUncertaintyMinutes,
} from '../utils/timeNormalization';
import { useTheme } from '../theme/ThemeContext';

type RepoListedMessage = Awaited<ReturnType<typeof chatRepo.listMessages>>['messages'][number];

function mapRepoMessagesWithUiMeta(
  rows: ReadonlyArray<RepoListedMessage>,
): PersistedChatMessage[] {
  return derivePersistedMessageUiMeta(
    rows.map(m => ({
      id: m.id,
      conversationId: m.conversationId,
      jatakId: m.profileId,
      role: m.role,
      content: m.content,
      messageType: m.messageType,
      targetDateIso: m.targetDateIso,
      queryCategories: m.queryCategories,
      report: null,
      seq: m.seq,
      createdAt: m.createdAt,
    })),
  );
}

export type LocationTarget = 'profileForm' | 'milan1' | 'milan2';

export type AiRuntimeStatus =
  | 'idle'
  | 'initializing_runtime'
  | 'runtime_ready'
  | 'error_runtime';

export interface HoroscopePreferences {
  weekMode: HoroscopeWeekMode;
  sunriseFlags: 768 | 0;
  minPanchangaOverlapMinutes: 0 | 60;
}

export interface ProfileDraftInput {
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
}

const EMPTY_MILAN_PERSON = (
  role: 'groom' | 'bride' = 'groom',
): MilanPersonInput => ({
  mode: 'enter',
  savedProfileId: null,
  name: '',
  dateOfBirth: '',
  timeOfBirth: '',
  birthplace: '',
  region: '',
  countryCode: '',
  coords: '',
  timezone: '',
  birthTimeConfidence: 'exact',
  manualUtcOffsetMinutes: null,
  dstFold: 0,
  role,
});

function sourceToKundliProfile(
  src: PersistedKundliSource,
  settings: CalculationSettings,
  prevComputed?: KundliProfile,
): KundliProfile {
  return {
    id: src.id,
    initials: computeInitials(src.name),
    name: src.name,
    dateOfBirth: formatYmdToDisplay(src.dateOfBirth),
    timeOfBirth: src.timeOfBirth,
    birthplace: src.birthplaceName,
    region: src.region,
    countryCode: src.countryCode ?? undefined,
    coords: formatCoordsDisplay(src.latitude, src.longitude),
    latitude: src.latitude,
    longitude: src.longitude,
    timezone: src.timezoneIana,
    birthTimeConfidence: src.birthTimeConfidence,
    birthTimeUncertaintyMinutes: src.birthTimeUncertaintyMin,
    manualUtcOffsetMinutes: src.manualUtcOffsetMin,
    dstFold: src.dstFold,
    settings,
    moonSignIndex: prevComputed?.moonSignIndex ?? 0,
    moonSign: prevComputed?.moonSign ?? '',
    lagnaSign: prevComputed?.lagnaSign ?? '',
    lagnaDegree: prevComputed?.lagnaDegree ?? '',
    lagnaNakshatra: prevComputed?.lagnaNakshatra ?? '',
    moonNakshatra: prevComputed?.moonNakshatra ?? '',
    sunSign: prevComputed?.sunSign ?? '',
    sunNakshatra: prevComputed?.sunNakshatra ?? '',
    dashaSummary: prevComputed?.dashaSummary ?? '',
    inputHash: prevComputed?.inputHash,
  };
}

function partnerRowToTempProfile(
  partner: PersistedMilanPartner,
  settings: CalculationSettings,
): KundliProfile {
  return {
    id: partner.profileId ?? `milan_slot_${partner.slot}`,
    initials: computeInitials(partner.name),
    name: partner.name,
    dateOfBirth: formatYmdToDisplay(partner.dateOfBirth),
    timeOfBirth: partner.timeOfBirth,
    birthplace: partner.birthplaceName,
    region: partner.region,
    countryCode: partner.countryCode ?? undefined,
    coords: formatCoordsDisplay(partner.latitude, partner.longitude),
    latitude: partner.latitude,
    longitude: partner.longitude,
    timezone: partner.timezoneIana,
    birthTimeConfidence: partner.birthTimeConfidence,
    birthTimeUncertaintyMinutes: partner.birthTimeUncertaintyMin,
    manualUtcOffsetMinutes: partner.manualUtcOffsetMin,
    dstFold: partner.dstFold,
    settings,
    moonSignIndex: 0,
    moonSign: '',
    lagnaSign: '',
    lagnaDegree: '',
    lagnaNakshatra: '',
    moonNakshatra: '',
    sunSign: '',
    sunNakshatra: '',
    dashaSummary: '',
  };
}

function comparisonToMilanPersonInput(
  partner: PersistedMilanPartner,
): MilanPersonInput {
  return {
    mode: partner.profileId ? 'saved' : 'enter',
    savedProfileId: partner.profileId,
    name: partner.name,
    dateOfBirth: formatYmdToDisplay(partner.dateOfBirth),
    timeOfBirth: partner.timeOfBirth,
    birthplace: partner.birthplaceName,
    region: partner.region,
    countryCode: partner.countryCode ?? undefined,
    coords: formatCoordsDisplay(partner.latitude, partner.longitude),
    latitude: partner.latitude,
    longitude: partner.longitude,
    timezone: partner.timezoneIana,
    birthTimeConfidence: partner.birthTimeConfidence,
    manualUtcOffsetMinutes: partner.manualUtcOffsetMin,
    dstFold: partner.dstFold,
    role: partner.role,
  };
}

interface AppStateContextValue {
  engineReady: boolean;
  engineMeta: EngineRuntimeInfo;
  dbBootstrap: DatabaseBootstrapResult | null;
  profiles: KundliProfile[];
  activeProfileId: string | null;
  activeProfile: KundliProfile | null;
  setActiveProfileId: (id: string | null) => void;
  activeBundle: ComputedKundliBundle | null;
  isComputingKundli: boolean;
  kundliError: string | null;
  refreshActiveKundli: (bypassCache?: boolean) => Promise<void>;
  ensureAnalysisTab: (subTab: AnalysisSubTab) => ComputedKundliBundle | null;
  getVargaChart: (
    vargaNum: number,
    method?: VargaMethod,
  ) => ComputedDivisionalChart | null;
  refreshVarshaphalYear: (targetYear: number) => void;
  activeGochara: GocharaReport | null;
  todayPanchanga: ComputedPanchanga | null;
  createProfile: (input: ProfileDraftInput) => Promise<KundliProfile>;
  updateProfile: (
    id: string,
    input: ProfileDraftInput,
  ) => Promise<KundliProfile | null>;
  deleteProfile: (id: string) => Promise<void>;
  checkProfileLinkedToMilan: (profileId: string) => Promise<boolean>;
  appSettings: AppSettings;
  calcSettings: CalculationSettings;
  updateCalcSettings: (next: Partial<CalculationSettings>) => void;
  selectedPlace: BirthPlace | null;
  locationTarget: LocationTarget;
  setSelectedLocationTarget: (t: LocationTarget) => void;
  applyLocationSelection: (place: BirthPlace, target?: LocationTarget) => void;
  clearSelectedPlace: () => void;
  milanPerson1: MilanPersonInput;
  milanPerson2: MilanPersonInput;
  milanSettings: MilanMatchSettings;
  updateMilanSettings: (patch: Partial<MilanMatchSettings>) => void;
  updateMilanPerson: (num: 1 | 2, patch: Partial<MilanPersonInput>) => void;
  selectMilanSavedProfile: (num: 1 | 2, p: KundliProfile) => void;
  swapMilanRoles: () => void;
  milanResult: MilanComparisonResult | null;
  activeComparisonId: string | null;
  activeComparisonProfileUpdated: boolean;
  milanHistory: PersistedMilanComparison[];
  deleteMilanHistoryEntry: (id: string) => Promise<void>;
  selectMilanHistoryEntry: (
    entry: PersistedMilanComparison,
  ) => Promise<MilanComparisonResult | null>;
  recalculateActiveMilanWithUpdatedProfiles: () => Promise<MilanComparisonResult | null>;
  lastMilanPerf: {
    totalMs: number;
    mode: 'cached-pair' | 'saved-bundles' | 'uncached-manual';
  } | null;
  isComparingMilan: boolean;
  compareMilan: () => Promise<MilanComparisonResult>;
  notificationSettings: NotificationSettings;
  toggleNotificationSetting: (
    key: Exclude<keyof NotificationSettings, 'quietHours'>,
  ) => void;
  updateQuietHours: (startMin: number, endMin: number) => void;
  notificationsFeed: NotificationRecord[];
  unreadNotificationCount: number;
  refreshNotificationsFeed: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotificationItem: (id: string) => Promise<void>;
  clearReadNotifications: () => Promise<void>;
  horoscopeHorizon: HoroscopeHorizon;
  setHoroscopeHorizon: (h: HoroscopeHorizon) => void;
  horoscopePrefs: HoroscopePreferences;
  updateHoroscopePrefs: (patch: Partial<HoroscopePreferences>) => void;
  horoscopeReports: Partial<Record<HoroscopeHorizon, HoroscopeOverviewReport>>;
  activeHoroscopeReport: HoroscopeOverviewReport | null;
  isComputingHoroscope: boolean;
  horoscopeError: string | null;
  refreshHoroscope: (
    horizonOverride?: HoroscopeHorizon,
    bypassCache?: boolean,
  ) => Promise<HoroscopeOverviewReport | null>;
  exportUserData: () => Promise<string>;
  deleteAllUserData: () => Promise<void>;
  resetDatabaseFromRecovery: () => Promise<void>;
  conversationsByJatak: Record<string, ConversationRecord[]>;
  activeConversationId: string | null;
  activeMessages: PersistedChatMessage[];
  isSendingChat: boolean;
  chatStatusStage: string | null;
  pendingUserQuestion: string | null;
  revealMessageId: string | null;
  clearRevealMessage: () => void;
  stopActiveAiGeneration: () => void;
  modelState: ModelStateSnapshot;
  aiRuntimeState: AiRuntimeStatus;
  aiRuntimeError: string | null;
  retryAiSetup: () => Promise<void>;
  refreshModelState: () => Promise<ModelStateSnapshot>;
  lastPredictionPayload: PredictionInputPayload | null;
  lastPredictionReport: StructuredPredictionReport | null;
  startNewConversation: (title?: string) => Promise<ConversationRecord | null>;
  switchConversation: (conversationId: string) => void;
  clearActiveConversation: () => Promise<void>;
  deleteActiveConversation: (conversationId?: string) => Promise<void>;
  sendAiQuestion: (
    text: string,
    opts?: { targetDate?: Date; categories?: PredictionCategoryId[] },
  ) => Promise<PersistedChatMessage | null>;
  buildActivePredictionDebugBundle: () => Promise<{
    payload: PredictionInputPayload;
    report: StructuredPredictionReport;
  } | null>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { preference, setPreference } = useTheme();
  const [engineReady, setEngineReady] = useState(false);
  const [engineMeta, setEngineMeta] = useState<EngineRuntimeInfo>(() =>
    getEngineRuntimeMeta(),
  );
  const [dbBootstrap, setDbBootstrap] =
    useState<DatabaseBootstrapResult | null>(null);
  const [profiles, setProfiles] = useState<KundliProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(
    null,
  );
  const [bundlesByProfile, setBundlesByProfile] = useState<
    Record<string, ComputedKundliBundle>
  >({});
  const [isComputingKundli, setIsComputingKundli] = useState(false);
  const [kundliError, setKundliError] = useState<string | null>(null);
  const [activeGochara, setActiveGochara] = useState<GocharaReport | null>(null);
  const [todayPanchanga, setTodayPanchanga] =
    useState<ComputedPanchanga | null>(null);

  const [appSettings, setAppSettings] = useState<AppSettings>(
    settingsRepo.DEFAULT_APP_SETTINGS,
  );
  const themeHydratedRef = useRef(false);
  const lastSavedThemeRef = useRef(
    settingsRepo.DEFAULT_APP_SETTINGS.themePreference,
  );

  const calcSettings: CalculationSettings = useMemo(
    () => ({
      ayanamsa: appSettings.ayanamsa,
      nodeMode: appSettings.nodeMode,
      houseSystem: 'whole_sign' as const,
    }),
    [appSettings.ayanamsa, appSettings.nodeMode],
  );

  const notificationSettings: NotificationSettings = useMemo(
    () => ({
      dailyHoroscope: appSettings.dailyHoroscope,
      dashaTransitions: appSettings.dashaTransitions,
      planetaryTransits: appSettings.planetaryTransits,
      significantPeriods: appSettings.significantPeriods,
      otherChartEvents: appSettings.otherChartEvents,
      quietHours: formatQuietHoursWindow(
        appSettings.quietHoursStartMin,
        appSettings.quietHoursEndMin,
      ),
    }),
    [
      appSettings.dailyHoroscope,
      appSettings.dashaTransitions,
      appSettings.planetaryTransits,
      appSettings.significantPeriods,
      appSettings.otherChartEvents,
      appSettings.quietHoursStartMin,
      appSettings.quietHoursEndMin,
    ],
  );

  const horoscopePrefs: HoroscopePreferences = useMemo(
    () => ({
      weekMode: appSettings.weekMode,
      sunriseFlags: appSettings.useAstronomicalSunrise ? 768 : 0,
      minPanchangaOverlapMinutes: appSettings.minPanchangaOverlapMin,
    }),
    [
      appSettings.weekMode,
      appSettings.useAstronomicalSunrise,
      appSettings.minPanchangaOverlapMin,
    ],
  );

  const [selectedPlace, setSelectedPlace] = useState<BirthPlace | null>(null);
  const [locationTarget, setSelectedLocationTarget] =
    useState<LocationTarget>('profileForm');

  const [milanPerson1, setMilanPerson1] = useState<MilanPersonInput>(() =>
    EMPTY_MILAN_PERSON('groom'),
  );
  const [milanPerson2, setMilanPerson2] = useState<MilanPersonInput>(() =>
    EMPTY_MILAN_PERSON('bride'),
  );
  const [milanSettings, setMilanSettings] = useState<MilanMatchSettings>(
    DEFAULT_MILAN_SETTINGS,
  );
  const [milanResult, setMilanResult] =
    useState<MilanComparisonResult | null>(null);
  const [activeComparisonId, setActiveComparisonId] = useState<string | null>(
    null,
  );
  const [
    activeComparisonProfileUpdated,
    setActiveComparisonProfileUpdated,
  ] = useState(false);
  const [milanHistory, setMilanHistory] = useState<PersistedMilanComparison[]>(
    [],
  );
  const [lastMilanPerf, setLastMilanPerf] = useState<{
    totalMs: number;
    mode: 'cached-pair' | 'saved-bundles' | 'uncached-manual';
  } | null>(null);
  const [isComparingMilan, setIsComparingMilan] = useState(false);

  const [notificationsFeed, setNotificationsFeed] = useState<
    NotificationRecord[]
  >([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  const [horoscopeHorizon, setHoroscopeHorizon] =
    useState<HoroscopeHorizon>('day');
  const [horoscopeReports, setHoroscopeReports] = useState<
    Partial<Record<HoroscopeHorizon, HoroscopeOverviewReport>>
  >({});
  const [isComputingHoroscope, setIsComputingHoroscope] = useState(false);
  const [horoscopeError, setHoroscopeError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [conversationsByJatak, setConversationsByJatak] = useState<
    Record<string, ConversationRecord[]>
  >({});
  const [activeConversationIdByJatak, setActiveConversationIdByJatak] =
    useState<Record<string, string | null>>({});
  const [messagesByConvId, setMessagesByConvId] = useState<
    Record<string, PersistedChatMessage[]>
  >({});
  const [lastCategoriesByConvId, setLastCategoriesByConvId] = useState<
    Record<string, PredictionCategoryId[]>
  >({});
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatStatusStage, setChatStatusStage] = useState<string | null>(null);
  const [pendingUserQuestion, setPendingUserQuestion] = useState<string | null>(
    null,
  );
  const [revealMessageId, setRevealMessageId] = useState<string | null>(null);
  const [modelState, setModelState] = useState<ModelStateSnapshot>(() => {
    const cfg = getModelConfig(DEFAULT_OFFLINE_MODEL_ID);
    return {
      status: 'not_downloaded',
      modelId: cfg.id,
      modelPath: null,
      downloadedBytes: 0,
      totalBytes: cfg.expectedByteSize,
      progressPct: 0,
      source: 'dev_local',
    };
  });
  const [aiRuntimeState, setAiRuntimeState] = useState<AiRuntimeStatus>('idle');
  const [aiRuntimeError, setAiRuntimeError] = useState<string | null>(null);
  const [warmUpNonce, setWarmUpNonce] = useState(0);
  const [lastPredictionPayload, setLastPredictionPayload] =
    useState<PredictionInputPayload | null>(null);
  const [lastPredictionReport, setLastPredictionReport] =
    useState<StructuredPredictionReport | null>(null);
  const activeRequestSeqRef = useRef(0);
  const activeJatakIdRef = useRef<string | null>(null);
  const activeConversationIdRef = useRef<string | null>(null);
  const activeAbortFlagRef = useRef<{ aborted: boolean }>({ aborted: false });
  const lastStyleVariantByConvRef = useRef<Record<string, number>>({});
  const lastTurnByConvRef = useRef<Record<string, RoutedTurnHistoryEntry>>({});
  const transitEventsCacheRef = useRef<
    Map<string, { ingresses: SignIngressEvent[]; stations: StationEvent[] }>
  >(new Map());
  const MAX_TRANSIT_CACHE_ENTRIES = 16;

  const refreshModelState = useCallback(async () => {
    const snap = await getActiveModelProvider().getState(DEFAULT_OFFLINE_MODEL_ID);
    setModelState(snap);
    return snap;
  }, []);

  const clearRevealMessage = useCallback(() => {
    setRevealMessageId(null);
  }, []);

  const stopActiveAiGeneration = useCallback(() => {
    activeRequestSeqRef.current += 1;
    activeAbortFlagRef.current.aborted = true;
    void stopActiveLlmGeneration().catch(() => {});
    setIsSendingChat(false);
    setChatStatusStage(null);
    setPendingUserQuestion(null);
  }, []);

  useEffect(() => {
    const unsubscribe = getActiveModelProvider().subscribe(snap => {
      setModelState(snap);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (engineReady) {
      void refreshModelState().catch(() => {});
    }
  }, [engineReady, refreshModelState]);

  useEffect(() => {
    if (!engineReady || modelState.status !== 'ready' || !modelState.modelPath) {
      setAiRuntimeState('idle');
      setAiRuntimeError(null);
      return;
    }

    const runtime = getLlmRuntime();
    if (runtime.isLoaded()) {
      setAiRuntimeState('runtime_ready');
      setAiRuntimeError(null);
      return;
    }

    let cancelled = false;
    setAiRuntimeState('initializing_runtime');
    setAiRuntimeError(null);
    void warmUpLlmRuntime(
      modelState.modelPath,
      getModelConfig(modelState.modelId),
    ).then(res => {
      if (cancelled) return;
      if (res.ok) {
        setAiRuntimeState('runtime_ready');
        setAiRuntimeError(null);
      } else {
        setAiRuntimeState('error_runtime');
        setAiRuntimeError(
          res.error || 'Unable to initialize offline AI model runtime.',
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    engineReady,
    modelState.status,
    modelState.modelPath,
    modelState.modelId,
    warmUpNonce,
  ]);

  const retryAiSetup = useCallback(async () => {
    setAiRuntimeError(null);
    const provider = getActiveModelProvider();
    const snap = await provider.getState(DEFAULT_OFFLINE_MODEL_ID);
    setModelState(snap);
    if (snap.status !== 'ready') {
      await provider.requestInstall(DEFAULT_OFFLINE_MODEL_ID);
      return;
    }
    setWarmUpNonce(n => n + 1);
  }, []);

  useEffect(() => {
    if (typeof AppState?.addEventListener !== 'function') return;
    let unloadTimer: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'background') {
        void dbCheckpointWal().catch(() => {});
        if (unloadTimer) clearTimeout(unloadTimer);
        unloadTimer = setTimeout(() => {
          void releaseLlmRuntime()
            .then(() => {
              setAiRuntimeState('idle');
            })
            .catch(() => {});
        }, 30_000);
      } else if (nextState === 'active') {
        if (unloadTimer) {
          clearTimeout(unloadTimer);
          unloadTimer = null;
        }
        if (engineReady) {
          void refreshModelState().catch(() => {});
          setWarmUpNonce(n => n + 1);
        }
      }
    });
    return () => {
      if (unloadTimer) clearTimeout(unloadTimer);
      sub?.remove?.();
    };
  }, [engineReady, refreshModelState]);

  // Disabled globally so toast banners never overlay screen content or input controls.
  const showToast = useCallback((_msg: string) => {
    setToastMessage(null);
  }, []);

  const refreshNotificationsFeed = useCallback(async () => {
    const [feed, unread] = await Promise.all([
      notificationRepo.listFeed(20),
      notificationRepo.getUnreadCount(),
    ]);
    setNotificationsFeed(feed);
    setUnreadNotificationCount(unread);
  }, []);

  // Initialize C++ native engine & strictly typed 10-table SQLite database
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const info = await ensureNativeEngineInitialized();
        const bootstrap = await ensureDatabaseReady();
        if (cancelled) return;
        setDbBootstrap(bootstrap);
        setEngineMeta(info);

        if (bootstrap.status === 'recovery_required') {
          setKundliError(
            bootstrap.recoveryDetail ??
              'Database recovery required before reading saved data.',
          );
          setEngineReady(true);
          return;
        }

        if (bootstrap.status === 'recovered_corrupt') {
          showToast(
            'Corrupted local database quarantined and recreated cleanly.',
          );
        }

        const [loadedSettings, loadedSources, loadedMilan, feed, unread] =
          await Promise.all([
            settingsRepo.loadSettings(),
            profileRepo.listProfiles(),
            milanRepo.listRecentComparisons(50),
            notificationRepo.listFeed(20),
            notificationRepo.getUnreadCount(),
          ]);

        if (cancelled) return;

        lastSavedThemeRef.current = loadedSettings.themePreference;
        themeHydratedRef.current = true;
        setPreference(loadedSettings.themePreference);
        setAppSettings(loadedSettings);

        const loadedCalc: CalculationSettings = {
          ayanamsa: loadedSettings.ayanamsa,
          nodeMode: loadedSettings.nodeMode,
          houseSystem: 'whole_sign',
        };
        const mappedProfiles = loadedSources.map(s =>
          sourceToKundliProfile(s, loadedCalc),
        );
        const activeSrc =
          loadedSources.find(s => s.isActive) ?? loadedSources[0] ?? null;
        const validActive = activeSrc?.id ?? null;

        setProfiles(mappedProfiles);
        setMilanHistory(loadedMilan);
        setNotificationsFeed(feed);
        setUnreadNotificationCount(unread);
        activeJatakIdRef.current = validActive;
        setActiveProfileIdState(validActive);
        setEngineReady(true);

        if (validActive) {
          const convs = await chatRepo.listConversationsForProfile(validActive);
          if (cancelled) return;
          setConversationsByJatak(prev => ({
            ...prev,
            [validActive]: convs.map(c => ({
              id: c.id,
              jatakId: c.profileId,
              title: c.title,
              createdAt: c.createdAt,
              updatedAt: c.updatedAt,
              messageCount: c.messageCount,
            })),
          }));
          const firstConv = convs[0] ?? null;
          setActiveConversationIdByJatak(prev => ({
            ...prev,
            [validActive]: firstConv?.id ?? null,
          }));
          if (firstConv) {
            setLastCategoriesByConvId(prev => ({
              ...prev,
              [firstConv.id]: firstConv.lastCategories,
            }));
            const loaded = await chatRepo.listMessages(
              firstConv.id,
              validActive,
            );
            if (!cancelled) {
              setMessagesByConvId(prev => ({
                ...prev,
                [firstConv.id]: mapRepoMessagesWithUiMeta(loaded.messages),
              }));
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setKundliError(
            err instanceof Error ? err.message : 'Native engine init failed',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setPreference, showToast, stopActiveAiGeneration, refreshModelState]);

  // Persist user theme changes back to app_settings.theme_preference
  useEffect(() => {
    if (
      !engineReady ||
      !themeHydratedRef.current ||
      dbBootstrap?.status === 'recovery_required'
    ) {
      return;
    }
    if (preference === lastSavedThemeRef.current) return;
    lastSavedThemeRef.current = preference;
    void settingsRepo
      .updateSettings({ themePreference: preference })
      .then(updated => setAppSettings(updated))
      .catch(() => {});
  }, [preference, engineReady, dbBootstrap?.status]);

  const patchSettings = useCallback(
    async (patch: Partial<Omit<AppSettings, 'updatedAt'>>) => {
      const calcChanged = settingsRepo.hasCalculationSettingsChange(patch);
      const updated = await settingsRepo.updateSettings(patch);
      setAppSettings(updated);
      if (calcChanged) {
        await invalidatePendingNotificationsForCalculationChange();
        await refreshNotificationsFeed();
      }
      return updated;
    },
    [refreshNotificationsFeed],
  );

  const setActiveProfileId = useCallback(
    (id: string | null) => {
      stopActiveAiGeneration();
      activeJatakIdRef.current = id;
      setRevealMessageId(null);
      setHoroscopeReports({});
      setActiveProfileIdState(id);
      void profileRepo.setActiveProfile(id).catch(() => {});
    },
    [stopActiveAiGeneration],
  );

  const activeProfile = useMemo(() => {
    if (!activeProfileId) return profiles[0] ?? null;
    return profiles.find(p => p.id === activeProfileId) ?? profiles[0] ?? null;
  }, [profiles, activeProfileId]);

  const activeBundle = useMemo(() => {
    if (!activeProfile) return null;
    return bundlesByProfile[activeProfile.id] ?? null;
  }, [activeProfile, bundlesByProfile]);

  const computeAndAttachProfileBundle = useCallback(
    async (
      profile: KundliProfile,
      bypassCache = false,
    ): Promise<{ updatedProfile: KundliProfile; bundle: ComputedKundliBundle }> => {
      const mergedProfile: KundliProfile = {
        ...profile,
        settings: calcSettings,
      };
      const bundle = await computeCoreKundli(mergedProfile, { bypassCache });
      const sun = bundle.planets[0];
      const moon = bundle.planets[1];
      const updatedProfile: KundliProfile = {
        ...mergedProfile,
        moonSignIndex: moon.signIndex,
        moonSign: moon.sign,
        lagnaSign: bundle.lagnaSign,
        lagnaDegree: bundle.lagnaDms,
        lagnaNakshatra: bundle.lagnaNakshatra,
        moonNakshatra: `${moon.nakshatra}, Pada ${moon.pada}`,
        sunSign: sun.sign,
        sunNakshatra: `${sun.nakshatra}, Pada ${sun.pada}`,
        dashaSummary: bundle.dashaSummary,
        inputHash: bundle.inputHash,
      };
      return { updatedProfile, bundle };
    },
    [calcSettings],
  );

  const activeProfileKey = activeProfile?.id ?? null;
  const activeProfileObjRef = useRef<KundliProfile | null>(null);
  activeProfileObjRef.current = activeProfile;

  useEffect(() => {
    const prof = activeProfileObjRef.current;
    if (
      !engineReady ||
      dbBootstrap?.status === 'recovery_required' ||
      !prof ||
      !activeProfileKey
    ) {
      return;
    }
    let cancelled = false;
    (async () => {
      setIsComputingKundli(true);
      setKundliError(null);
      try {
        const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
          prof,
          false,
        );
        if (cancelled) return;
        setBundlesByProfile(prev => ({
          ...prev,
          [updatedProfile.id]: bundle,
        }));
        setProfiles(prev =>
          prev.map(p => (p.id === updatedProfile.id ? updatedProfile : p)),
        );
        const enriched = ensureAnalysisSubTabComputed(bundle, 'akv');
        const moonPlanet = enriched.planets[1];
        const moonNakIdx = Math.floor((moonPlanet.lon % 360) / (360 / 27)) % 27;
        const [gochara, livePanchanga] = await Promise.all([
          computeGocharaReport({
            natalMoonSignIdx: moonPlanet.signIndex,
            natalMoonNakIdx: moonNakIdx,
            natalLagnaSignIdx: enriched.lagnaSignIndex,
            ayanamsa: calcSettings.ayanamsa,
            nodeMode: calcSettings.nodeMode,
            latitude: updatedProfile.latitude,
            longitude: updatedProfile.longitude,
            offsetMin: enriched.timeMeta.tzOffsetMin,
            ianaTimezone: updatedProfile.timezone,
            ashtakavarga: enriched.ashtakavarga,
            includeSlowIngresses: true,
          }),
          computeTodayPanchanga({
            latitude: updatedProfile.latitude,
            longitude: updatedProfile.longitude,
            timezone: updatedProfile.timezone,
            locationLabel: updatedProfile.birthplace,
            ayanamsa: calcSettings.ayanamsa,
            nodeMode: calcSettings.nodeMode,
            sunriseFlags: appSettings.useAstronomicalSunrise ? 768 : 0,
          }),
        ]);
        if (!cancelled) {
          setActiveGochara(gochara);
          setTodayPanchanga(livePanchanga);
          void syncNotificationsForActiveProfile({
            profile: updatedProfile,
            bundle: enriched,
            gochara,
            settings: appSettings,
          }).then(() => refreshNotificationsFeed());
        }
      } catch (err) {
        if (!cancelled) {
          setKundliError(
            err instanceof Error ? err.message : 'Kundli computation failed',
          );
        }
      } finally {
        if (!cancelled) setIsComputingKundli(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    engineReady,
    dbBootstrap?.status,
    activeProfileKey,
    calcSettings,
    appSettings,
    computeAndAttachProfileBundle,
    refreshNotificationsFeed,
  ]);

  const refreshActiveKundli = useCallback(
    async (bypassCache = true) => {
      if (!activeProfile) return;
      setIsComputingKundli(true);
      setKundliError(null);
      try {
        const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
          activeProfile,
          bypassCache,
        );
        setBundlesByProfile(prev => ({
          ...prev,
          [updatedProfile.id]: bundle,
        }));
        setProfiles(prev =>
          prev.map(p => (p.id === updatedProfile.id ? updatedProfile : p)),
        );
      } catch (err) {
        setKundliError(
          err instanceof Error ? err.message : 'Recalculation failed',
        );
      } finally {
        setIsComputingKundli(false);
      }
    },
    [activeProfile, computeAndAttachProfileBundle],
  );

  const ensureAnalysisTab = useCallback(
    (subTab: AnalysisSubTab): ComputedKundliBundle | null => {
      if (!activeBundle) return null;
      const alreadyDone =
        (subTab === 'analysis' &&
          Boolean(activeBundle.yogasAndDoshas) &&
          Boolean(activeBundle.shadbala)) ||
        (subTab === 'shadbala' && Boolean(activeBundle.shadbala)) ||
        (subTab === 'akv' && Boolean(activeBundle.ashtakavarga)) ||
        (subTab === 'aspects' && Boolean(activeBundle.aspects)) ||
        (subTab === 'kp' && Boolean(activeBundle.kp));
      if (alreadyDone) return activeBundle;
      const updated = ensureAnalysisSubTabComputed(activeBundle, subTab);
      setBundlesByProfile(prev => ({
        ...prev,
        [updated.profileId]: { ...updated },
      }));
      return updated;
    },
    [activeBundle],
  );

  const getVargaChart = useCallback(
    (
      vargaNum: number,
      method: VargaMethod = 'classical',
    ): ComputedDivisionalChart | null => {
      if (!activeBundle) return null;
      return getOrComputeVarga(activeBundle, vargaNum, method);
    },
    [activeBundle],
  );

  const refreshVarshaphalYear = useCallback(
    (targetYear: number) => {
      if (!activeBundle || !activeProfile) return;
      const updated = computeBundleVarshaphal(
        activeBundle,
        activeProfile,
        targetYear,
      );
      setBundlesByProfile(prev => ({
        ...prev,
        [updated.profileId]: { ...updated },
      }));
    },
    [activeBundle, activeProfile],
  );

  const createProfile = useCallback(
    async (input: ProfileDraftInput): Promise<KundliProfile> => {
      const parsedCoords = parseCoordsString(input.coords);
      const latitude = input.latitude ?? parsedCoords.latitude;
      const longitude = input.longitude ?? parsedCoords.longitude;
      const confidence = input.birthTimeConfidence ?? 'exact';
      const createdSrc = await profileRepo.createAndActivate({
        name: input.name,
        dateOfBirth: input.dateOfBirth,
        timeOfBirth: input.timeOfBirth,
        birthplaceName: input.birthplace,
        region: input.region,
        countryCode: input.countryCode ?? null,
        latitude,
        longitude,
        timezoneIana: input.timezone || 'Asia/Kolkata',
        birthTimeConfidence: confidence,
        birthTimeUncertaintyMin: resolveUncertaintyMinutes(confidence),
        manualUtcOffsetMin: input.manualUtcOffsetMinutes ?? null,
        dstFold: input.dstFold ?? 0,
      });

      const hydratedProfile = sourceToKundliProfile(createdSrc, calcSettings);
      setHoroscopeReports({});
      const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
        hydratedProfile,
        true,
      );
      setProfiles(prev => [updatedProfile, ...prev]);
      setBundlesByProfile(prev => ({
        ...prev,
        [updatedProfile.id]: bundle,
      }));
      activeRequestSeqRef.current += 1;
      activeJatakIdRef.current = updatedProfile.id;
      setActiveProfileIdState(updatedProfile.id);
      const freshMilan = await milanRepo.listRecentComparisons(50);
      setMilanHistory(freshMilan);
      return updatedProfile;
    },
    [calcSettings, computeAndAttachProfileBundle],
  );

  const updateProfile = useCallback(
    async (
      id: string,
      input: ProfileDraftInput,
    ): Promise<KundliProfile | null> => {
      const existing = profiles.find(p => p.id === id);
      if (!existing) return null;
      const parsedCoords = parseCoordsString(input.coords);
      const latitude = input.latitude ?? parsedCoords.latitude;
      const longitude = input.longitude ?? parsedCoords.longitude;
      const confidence =
        input.birthTimeConfidence ?? existing.birthTimeConfidence;

      const updatedSrc = await profileRepo.updateProfile(id, {
        name: input.name,
        dateOfBirth: input.dateOfBirth,
        timeOfBirth: input.timeOfBirth,
        birthplaceName: input.birthplace,
        region: input.region,
        countryCode: input.countryCode ?? existing.countryCode ?? null,
        latitude,
        longitude,
        timezoneIana: input.timezone || existing.timezone,
        birthTimeConfidence: confidence,
        birthTimeUncertaintyMin: CONFIDENCE_TO_MINUTES[confidence],
        manualUtcOffsetMin: input.manualUtcOffsetMinutes ?? null,
        dstFold: input.dstFold ?? 0,
      });
      if (!updatedSrc) return null;

      await invalidatePendingNotificationsForProfile(id);
      setHoroscopeReports({});

      const draft = sourceToKundliProfile(updatedSrc, calcSettings);
      const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
        draft,
        true,
      );
      setProfiles(prev =>
        prev.map(p => (p.id === id ? updatedProfile : p)),
      );
      setBundlesByProfile(prev => ({
        ...prev,
        [id]: bundle,
      }));
      const freshMilan = await milanRepo.listRecentComparisons(50);
      setMilanHistory(freshMilan);
      await refreshNotificationsFeed();
      return updatedProfile;
    },
    [
      profiles,
      calcSettings,
      computeAndAttachProfileBundle,
      refreshNotificationsFeed,
    ],
  );

  const deleteProfile = useCallback(
    async (id: string) => {
      const res = await profileRepo.deleteProfile(id);
      setHoroscopeReports({});
      setConversationsByJatak(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setActiveConversationIdByJatak(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setBundlesByProfile(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setProfiles(prev => prev.filter(p => p.id !== id));

      if (activeProfileId === id) {
        activeRequestSeqRef.current += 1;
        activeJatakIdRef.current = res.nextActiveProfileId;
        setActiveProfileIdState(res.nextActiveProfileId);
      }

      const [freshMilan] = await Promise.all([
        milanRepo.listRecentComparisons(50),
        refreshNotificationsFeed(),
      ]);
      setMilanHistory(freshMilan);
    },
    [activeProfileId, refreshNotificationsFeed],
  );

  const checkProfileLinkedToMilan = useCallback(
    (profileId: string) => profileRepo.hasLinkedMilanSnapshots(profileId),
    [],
  );

  const updateCalcSettings = useCallback(
    (patch: Partial<CalculationSettings>) => {
      setHoroscopeReports({});
      transitEventsCacheRef.current.clear();
      void patchSettings(patch).catch(() => {});
    },
    [patchSettings],
  );

  const applyLocationSelection = useCallback(
    (place: BirthPlace, explicitTarget?: LocationTarget) => {
      const target = explicitTarget ?? locationTarget;
      const lat = place.latitude ?? parseCoordsString(place.coords).latitude;
      const lon = place.longitude ?? parseCoordsString(place.coords).longitude;
      if (target === 'profileForm') {
        setSelectedPlace({ ...place, latitude: lat, longitude: lon });
      } else {
        const num = target === 'milan1' ? 1 : 2;
        const patch: Partial<MilanPersonInput> = {
          birthplace: place.city,
          region: place.region,
          countryCode: place.countryCode,
          coords: place.coords,
          latitude: lat,
          longitude: lon,
          timezone: place.timezone,
        };
        if (num === 1) setMilanPerson1(prev => ({ ...prev, ...patch }));
        else setMilanPerson2(prev => ({ ...prev, ...patch }));
      }
    },
    [locationTarget],
  );

  const clearSelectedPlace = useCallback(() => setSelectedPlace(null), []);

  const updateMilanPerson = useCallback(
    (num: 1 | 2, patch: Partial<MilanPersonInput>) => {
      if (num === 1) setMilanPerson1(prev => ({ ...prev, ...patch }));
      else setMilanPerson2(prev => ({ ...prev, ...patch }));
    },
    [],
  );

  const updateMilanSettings = useCallback(
    (patch: Partial<MilanMatchSettings>) => {
      setMilanSettings(prev => ({ ...prev, ...patch }));
    },
    [],
  );

  const swapMilanRoles = useCallback(() => {
    setMilanPerson1(prev => ({
      ...prev,
      role: prev.role === 'bride' ? 'groom' : 'bride',
    }));
    setMilanPerson2(prev => ({
      ...prev,
      role: prev.role === 'groom' ? 'bride' : 'groom',
    }));
  }, []);

  const computeMilanFromTwoProfiles = useCallback(
    async (
      p1: KundliProfile,
      p2: KundliProfile,
      role1: 'groom' | 'bride',
      role2: 'groom' | 'bride',
      settingsUsed: MilanMatchSettings,
      compSettings: CalculationSettings,
    ): Promise<{
      result: MilanComparisonResult;
      d1Cache: boolean;
      d2Cache: boolean;
    }> => {
      const p1WithSettings: KundliProfile = { ...p1, settings: compSettings };
      const p2WithSettings: KundliProfile = { ...p2, settings: compSettings };
      const b1Mem =
        bundlesByProfile[p1.id]?.inputHash ===
        buildProfileInputHash(
          p1WithSettings,
          ENGINE_VERSION,
          getEngineRuntimeMeta().tzdataVersion || '2026f',
        )
          ? bundlesByProfile[p1.id]
          : null;
      const b2Mem =
        bundlesByProfile[p2.id]?.inputHash ===
        buildProfileInputHash(
          p2WithSettings,
          ENGINE_VERSION,
          getEngineRuntimeMeta().tzdataVersion || '2026f',
        )
          ? bundlesByProfile[p2.id]
          : null;

      const d1 = await computeMinimalMilanChartData(p1WithSettings, {
        cachedBundle: b1Mem,
      });
      const d2 = await computeMinimalMilanChartData(p2WithSettings, {
        cachedBundle: b2Mem,
      });

      const res = computeKundliMilan({
        person1Name: p1.name,
        person1Planets: d1.planets,
        person1LagnaSignIdx: d1.lagnaSignIndex,
        person1Role: role1,
        person1Confidence: p1.birthTimeConfidence,
        person1UncertaintyMinutes: p1.birthTimeUncertaintyMinutes,
        person1D1LagnaMargin: d1.d1LagnaMargin,
        person1ActiveMdEndJd: d1.activeMdEndJd,
        person2Name: p2.name,
        person2Planets: d2.planets,
        person2LagnaSignIdx: d2.lagnaSignIndex,
        person2Role: role2,
        person2Confidence: p2.birthTimeConfidence,
        person2UncertaintyMinutes: p2.birthTimeUncertaintyMinutes,
        person2D1LagnaMargin: d2.d1LagnaMargin,
        person2ActiveMdEndJd: d2.activeMdEndJd,
        ayanamsa: d1.ayanamsa,
        nodeMode: d1.nodeMode,
        engineVersion: d1.engineVersion,
        tzdataVersion: d1.tzdataVersion,
        ephemModeUsed: d1.ephemModeUsed,
        settings: settingsUsed,
      });

      return {
        result: res,
        d1Cache: d1.fromBundleCache,
        d2Cache: d2.fromBundleCache,
      };
    },
    [bundlesByProfile],
  );

  const deleteMilanHistoryEntry = useCallback(async (id: string) => {
    await milanRepo.deleteComparisonById(id);
    setMilanHistory(prev => prev.filter(e => e.id !== id));
    if (activeComparisonId === id) {
      setActiveComparisonId(null);
      setActiveComparisonProfileUpdated(false);
    }
  }, [activeComparisonId]);

  const selectMilanHistoryEntry = useCallback(
    async (
      entry: PersistedMilanComparison,
    ): Promise<MilanComparisonResult | null> => {
      const startedMs = Date.now();
      setIsComparingMilan(true);
      try {
        const compCalc: CalculationSettings = {
          ayanamsa: entry.ayanamsa,
          nodeMode: entry.nodeMode,
          houseSystem: entry.houseSystem,
        };
        const compSettings: MilanMatchSettings = {
          symmetricMode: entry.symmetricMode,
          vashyaVariant: entry.vashyaVariant,
          bhakootStrictD9: entry.bhakootStrictD9,
          nadiLenientPada: entry.nadiLenientPada,
          includeHouse2InKuja: entry.includeHouse2InKuja,
        };
        const [part1, part2] = entry.partners;
        const p1 = partnerRowToTempProfile(part1, compCalc);
        const p2 = partnerRowToTempProfile(part2, compCalc);

        const { result, d1Cache, d2Cache } =
          await computeMilanFromTwoProfiles(
            p1,
            p2,
            part1.role,
            part2.role,
            compSettings,
            compCalc,
          );

        setMilanPerson1(comparisonToMilanPersonInput(part1));
        setMilanPerson2(comparisonToMilanPersonInput(part2));
        setMilanResult(result);
        setActiveComparisonId(entry.id);
        setActiveComparisonProfileUpdated(Boolean(entry.profileUpdated));
        setLastMilanPerf({
          totalMs: Date.now() - startedMs,
          mode: d1Cache && d2Cache ? 'saved-bundles' : 'uncached-manual',
        });
        return result;
      } finally {
        setIsComparingMilan(false);
      }
    },
    [computeMilanFromTwoProfiles],
  );

  const selectMilanSavedProfile = useCallback(
    (num: 1 | 2, p: KundliProfile) => {
      const currentRole =
        num === 1
          ? milanPerson1.role ?? 'groom'
          : milanPerson2.role ?? 'bride';
      const next: MilanPersonInput = {
        mode: 'saved',
        savedProfileId: p.id,
        name: p.name,
        dateOfBirth: p.dateOfBirth,
        timeOfBirth: p.timeOfBirth,
        birthplace: p.birthplace,
        region: p.region,
        countryCode: p.countryCode,
        coords: p.coords,
        latitude: p.latitude,
        longitude: p.longitude,
        timezone: p.timezone,
        birthTimeConfidence: p.birthTimeConfidence,
        manualUtcOffsetMinutes: p.manualUtcOffsetMinutes ?? null,
        dstFold: p.dstFold ?? 0,
        role: currentRole,
      };
      if (num === 1) setMilanPerson1(next);
      else setMilanPerson2(next);
    },
    [milanPerson1.role, milanPerson2.role],
  );

  const compareMilan = useCallback(async (): Promise<MilanComparisonResult> => {
    const startedMs = Date.now();
    setIsComparingMilan(true);
    try {
      const resolvePersonInput = (
        input: MilanPersonInput,
        fallbackId: string,
      ): { profile: KundliProfile; linkedProfileId: string | null } => {
        if (input.mode === 'saved' && input.savedProfileId) {
          const saved = profiles.find(p => p.id === input.savedProfileId);
          if (saved) {
            return {
              profile: { ...saved, settings: calcSettings },
              linkedProfileId: saved.id,
            };
          }
        }
        const dateRes = parseStrictBirthDate(input.dateOfBirth);
        if (!dateRes.ok) {
          throw new Error(`${input.name || fallbackId}: ${dateRes.error}`);
        }
        const timeRes = parseStrictBirthTime(input.timeOfBirth);
        if (!timeRes.ok) {
          throw new Error(`${input.name || fallbackId}: ${timeRes.error}`);
        }
        const coordsRes = parseStrictCoords(
          input.coords,
          input.latitude,
          input.longitude,
        );
        if (!coordsRes.ok) {
          throw new Error(`${input.name || fallbackId}: ${coordsRes.error}`);
        }
        if (!input.birthplace.trim()) {
          throw new Error(
            `${input.name || fallbackId}: Birthplace is required.`,
          );
        }
        const tempProfile: KundliProfile = {
          id: fallbackId,
          initials: computeInitials(input.name || 'Partner'),
          name: input.name.trim() || 'Partner',
          dateOfBirth: input.dateOfBirth.trim(),
          timeOfBirth: input.timeOfBirth.trim(),
          birthplace: input.birthplace.trim(),
          region: input.region.trim(),
          countryCode: input.countryCode ?? '',
          coords: input.coords,
          latitude: coordsRes.value.latitude,
          longitude: coordsRes.value.longitude,
          timezone: input.timezone || 'UTC',
          birthTimeConfidence: input.birthTimeConfidence ?? 'exact',
          birthTimeUncertaintyMinutes: resolveUncertaintyMinutes(
            input.birthTimeConfidence,
          ),
          manualUtcOffsetMinutes: input.manualUtcOffsetMinutes ?? null,
          dstFold: input.dstFold ?? 0,
          settings: calcSettings,
          moonSignIndex: 0,
          moonSign: '',
          lagnaSign: '',
          lagnaDegree: '',
          lagnaNakshatra: '',
          moonNakshatra: '',
          sunSign: '',
          sunNakshatra: '',
          dashaSummary: '',
        };
        return { profile: tempProfile, linkedProfileId: null };
      };

      const meta = getEngineRuntimeMeta();
      const tzVer = meta.tzdataVersion || '2026f';
      const p1Resolved = resolvePersonInput(milanPerson1, 'milan_tmp_1');
      const p2Resolved = resolvePersonInput(milanPerson2, 'milan_tmp_2');
      const role1 = milanPerson1.role ?? 'groom';
      const role2 =
        milanPerson2.role ?? (role1 === 'groom' ? 'bride' : 'groom');

      const h1 = buildProfileInputHash(
        p1Resolved.profile,
        ENGINE_VERSION,
        tzVer,
      );
      const h2 = buildProfileInputHash(
        p2Resolved.profile,
        ENGINE_VERSION,
        tzVer,
      );
      const pairCacheKey = [
        'v2',
        calcSettings.ayanamsa,
        calcSettings.nodeMode,
        calcSettings.houseSystem,
        `${role1}:${h1}`,
        `${role2}:${h2}`,
        milanSettings.symmetricMode ? '1' : '0',
        milanSettings.vashyaVariant,
        milanSettings.bhakootStrictD9 ? '1' : '0',
        milanSettings.nadiLenientPada ? '1' : '0',
        milanSettings.includeHouse2InKuja ? '1' : '0',
        ENGINE_VERSION,
        tzVer,
      ].join('|');

      const { result, d1Cache, d2Cache } = await computeMilanFromTwoProfiles(
        p1Resolved.profile,
        p2Resolved.profile,
        role1,
        role2,
        milanSettings,
        calcSettings,
      );

      const savedComp = await milanRepo.upsertComparison({
        cacheKey: pairCacheKey,
        ayanamsa: calcSettings.ayanamsa,
        nodeMode: calcSettings.nodeMode,
        houseSystem: calcSettings.houseSystem,
        symmetricMode: milanSettings.symmetricMode,
        vashyaVariant: milanSettings.vashyaVariant,
        bhakootStrictD9: milanSettings.bhakootStrictD9,
        nadiLenientPada: milanSettings.nadiLenientPada,
        includeHouse2InKuja: milanSettings.includeHouse2InKuja,
        rawTotalScore: result.rawTotalScore,
        adjustedTotalScore: result.adjustedTotalScore,
        verdictLabel: result.verdictLabel,
        verdictTone: result.verdictTone,
        partners: [
          {
            slot: 1,
            role: role1,
            profileId: p1Resolved.linkedProfileId,
            name: p1Resolved.profile.name,
            dateOfBirth: p1Resolved.profile.dateOfBirth,
            timeOfBirth: p1Resolved.profile.timeOfBirth,
            birthplaceName: p1Resolved.profile.birthplace,
            region: p1Resolved.profile.region,
            countryCode: p1Resolved.profile.countryCode ?? null,
            latitude: p1Resolved.profile.latitude,
            longitude: p1Resolved.profile.longitude,
            timezoneIana: p1Resolved.profile.timezone,
            birthTimeConfidence: p1Resolved.profile.birthTimeConfidence,
            birthTimeUncertaintyMin:
              p1Resolved.profile.birthTimeUncertaintyMinutes,
            manualUtcOffsetMin: p1Resolved.profile.manualUtcOffsetMinutes ?? null,
            dstFold: p1Resolved.profile.dstFold ?? 0,
          },
          {
            slot: 2,
            role: role2,
            profileId: p2Resolved.linkedProfileId,
            name: p2Resolved.profile.name,
            dateOfBirth: p2Resolved.profile.dateOfBirth,
            timeOfBirth: p2Resolved.profile.timeOfBirth,
            birthplaceName: p2Resolved.profile.birthplace,
            region: p2Resolved.profile.region,
            countryCode: p2Resolved.profile.countryCode ?? null,
            latitude: p2Resolved.profile.latitude,
            longitude: p2Resolved.profile.longitude,
            timezoneIana: p2Resolved.profile.timezone,
            birthTimeConfidence: p2Resolved.profile.birthTimeConfidence,
            birthTimeUncertaintyMin:
              p2Resolved.profile.birthTimeUncertaintyMinutes,
            manualUtcOffsetMin: p2Resolved.profile.manualUtcOffsetMinutes ?? null,
            dstFold: p2Resolved.profile.dstFold ?? 0,
          },
        ],
      });

      const updatedList = await milanRepo.listRecentComparisons(50);
      setMilanHistory(updatedList);
      setMilanResult(result);
      setActiveComparisonId(savedComp.id);
      setActiveComparisonProfileUpdated(Boolean(savedComp.profileUpdated));

      setLastMilanPerf({
        totalMs: Date.now() - startedMs,
        mode: d1Cache && d2Cache ? 'saved-bundles' : 'uncached-manual',
      });
      return result;
    } finally {
      setIsComparingMilan(false);
    }
  }, [
    milanPerson1,
    milanPerson2,
    milanSettings,
    profiles,
    calcSettings,
    computeMilanFromTwoProfiles,
  ]);

  const recalculateActiveMilanWithUpdatedProfiles = useCallback(async () => {
    if (!activeComparisonId) return null;
    const entry = await milanRepo.getComparisonById(activeComparisonId);
    if (!entry) return null;

    setIsComparingMilan(true);
    try {
      const resolveLiveOrSnapshot = (part: PersistedMilanPartner): KundliProfile => {
        if (part.profileId) {
          const live = profiles.find(p => p.id === part.profileId);
          if (live) return { ...live, settings: calcSettings };
        }
        return partnerRowToTempProfile(part, calcSettings);
      };

      const p1 = resolveLiveOrSnapshot(entry.partners[0]);
      const p2 = resolveLiveOrSnapshot(entry.partners[1]);
      const role1 = entry.partners[0].role;
      const role2 = entry.partners[1].role;
      const settingsUsed: MilanMatchSettings = {
        symmetricMode: entry.symmetricMode,
        vashyaVariant: entry.vashyaVariant,
        bhakootStrictD9: entry.bhakootStrictD9,
        nadiLenientPada: entry.nadiLenientPada,
        includeHouse2InKuja: entry.includeHouse2InKuja,
      };

      const { result } = await computeMilanFromTwoProfiles(
        p1,
        p2,
        role1,
        role2,
        settingsUsed,
        calcSettings,
      );

      const tzVer = getEngineRuntimeMeta().tzdataVersion || '2026f';
      const h1 = buildProfileInputHash(p1, ENGINE_VERSION, tzVer);
      const h2 = buildProfileInputHash(p2, ENGINE_VERSION, tzVer);
      const newKey = [
        'v2',
        calcSettings.ayanamsa,
        calcSettings.nodeMode,
        calcSettings.houseSystem,
        `${role1}:${h1}`,
        `${role2}:${h2}`,
        settingsUsed.symmetricMode ? '1' : '0',
        settingsUsed.vashyaVariant,
        settingsUsed.bhakootStrictD9 ? '1' : '0',
        settingsUsed.nadiLenientPada ? '1' : '0',
        settingsUsed.includeHouse2InKuja ? '1' : '0',
        ENGINE_VERSION,
        tzVer,
      ].join('|');

      await milanRepo.recalculateAndUpdateComparison(activeComparisonId, {
        cacheKey: newKey,
        ayanamsa: calcSettings.ayanamsa,
        nodeMode: calcSettings.nodeMode,
        houseSystem: calcSettings.houseSystem,
        symmetricMode: settingsUsed.symmetricMode,
        vashyaVariant: settingsUsed.vashyaVariant,
        bhakootStrictD9: settingsUsed.bhakootStrictD9,
        nadiLenientPada: settingsUsed.nadiLenientPada,
        includeHouse2InKuja: settingsUsed.includeHouse2InKuja,
        rawTotalScore: result.rawTotalScore,
        adjustedTotalScore: result.adjustedTotalScore,
        verdictLabel: result.verdictLabel,
        verdictTone: result.verdictTone,
        partners: [
          {
            slot: 1,
            role: role1,
            profileId: entry.partners[0].profileId,
            name: p1.name,
            dateOfBirth: p1.dateOfBirth,
            timeOfBirth: p1.timeOfBirth,
            birthplaceName: p1.birthplace,
            region: p1.region,
            countryCode: p1.countryCode ?? null,
            latitude: p1.latitude,
            longitude: p1.longitude,
            timezoneIana: p1.timezone,
            birthTimeConfidence: p1.birthTimeConfidence,
            birthTimeUncertaintyMin: p1.birthTimeUncertaintyMinutes,
            manualUtcOffsetMin: p1.manualUtcOffsetMinutes ?? null,
            dstFold: p1.dstFold ?? 0,
          },
          {
            slot: 2,
            role: role2,
            profileId: entry.partners[1].profileId,
            name: p2.name,
            dateOfBirth: p2.dateOfBirth,
            timeOfBirth: p2.timeOfBirth,
            birthplaceName: p2.birthplace,
            region: p2.region,
            countryCode: p2.countryCode ?? null,
            latitude: p2.latitude,
            longitude: p2.longitude,
            timezoneIana: p2.timezone,
            birthTimeConfidence: p2.birthTimeConfidence,
            birthTimeUncertaintyMin: p2.birthTimeUncertaintyMinutes,
            manualUtcOffsetMin: p2.manualUtcOffsetMinutes ?? null,
            dstFold: p2.dstFold ?? 0,
          },
        ],
      });

      const freshList = await milanRepo.listRecentComparisons(50);
      setMilanHistory(freshList);
      setMilanResult(result);
      setActiveComparisonProfileUpdated(false);
      return result;
    } finally {
      setIsComparingMilan(false);
    }
  }, [activeComparisonId, profiles, calcSettings, computeMilanFromTwoProfiles]);

  const toggleNotificationSetting = useCallback(
    (key: Exclude<keyof NotificationSettings, 'quietHours'>) => {
      const nextVal = !appSettings[key];
      const patch: Partial<Omit<AppSettings, 'updatedAt'>> = {
        [key]: nextVal,
      };
      void patchSettings(patch).then(async () => {
        if (!nextVal) {
          const typeMap: Record<
            Exclude<keyof NotificationSettings, 'quietHours'>,
            'daily_horoscope' | 'dasha_transition' | 'planetary_transit' | 'significant_period' | 'other_chart_event'
          > = {
            dailyHoroscope: 'daily_horoscope',
            dashaTransitions: 'dasha_transition',
            planetaryTransits: 'planetary_transit',
            significantPeriods: 'significant_period',
            otherChartEvents: 'other_chart_event',
          };
          await notificationRepo.cancelPendingByType(typeMap[key]);
          await refreshNotificationsFeed();
        }
      });
    },
    [appSettings, patchSettings, refreshNotificationsFeed],
  );

  const updateQuietHours = useCallback(
    (startMin: number, endMin: number) => {
      void patchSettings({
        quietHoursStartMin: startMin,
        quietHoursEndMin: endMin,
      }).catch(() => {});
    },
    [patchSettings],
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      await notificationRepo.markRead(id);
      await refreshNotificationsFeed();
    },
    [refreshNotificationsFeed],
  );

  const markAllNotificationsRead = useCallback(async () => {
    await notificationRepo.markAllRead();
    await refreshNotificationsFeed();
  }, [refreshNotificationsFeed]);

  const deleteNotificationItem = useCallback(
    async (id: string) => {
      await notificationRepo.deleteNotification(id);
      await refreshNotificationsFeed();
    },
    [refreshNotificationsFeed],
  );

  const clearReadNotifications = useCallback(async () => {
    await notificationRepo.clearRead();
    await refreshNotificationsFeed();
  }, [refreshNotificationsFeed]);

  const updateHoroscopePrefs = useCallback(
    (patch: Partial<HoroscopePreferences>) => {
      setHoroscopeReports({});
      const dbPatch: Partial<Omit<AppSettings, 'updatedAt'>> = {};
      if (patch.weekMode !== undefined) dbPatch.weekMode = patch.weekMode;
      if (patch.sunriseFlags !== undefined) {
        dbPatch.useAstronomicalSunrise = patch.sunriseFlags === 768;
      }
      if (patch.minPanchangaOverlapMinutes !== undefined) {
        dbPatch.minPanchangaOverlapMin = patch.minPanchangaOverlapMinutes;
      }
      void patchSettings(dbPatch).catch(() => {});
    },
    [patchSettings],
  );

  // Horoscope observer is strictly the active Kundli profile's birthplace [D6]
  const refreshHoroscope = useCallback(
    async (
      horizonOverride?: HoroscopeHorizon,
      _bypassCache = false,
    ): Promise<HoroscopeOverviewReport | null> => {
      if (!engineReady || !activeProfile || !activeBundle) return null;
      const h = horizonOverride ?? horoscopeHorizon;
      const observer: ObserverLocation = {
        label: activeProfile.birthplace,
        latitude: activeProfile.latitude,
        longitude: activeProfile.longitude,
        timezone: activeProfile.timezone,
        isBirthplaceDefault: true,
      };
      const mergedProfile: KundliProfile = {
        ...activeProfile,
        settings: calcSettings,
      };
      const refDate = new Date();
      setIsComputingHoroscope(true);
      setHoroscopeError(null);
      try {
        const report = await computeHoroscopeForHorizon({
          profile: mergedProfile,
          bundle: activeBundle,
          horizon: h,
          refDate,
          observer,
          weekMode: horoscopePrefs.weekMode,
          sunriseFlags: horoscopePrefs.sunriseFlags,
          minPanchangaOverlapMinutes: horoscopePrefs.minPanchangaOverlapMinutes,
        });
        setHoroscopeReports(prev => ({ ...prev, [h]: report }));
        return report;
      } catch (err) {
        setHoroscopeError(
          err instanceof Error ? err.message : 'Horoscope computation failed',
        );
        return null;
      } finally {
        setIsComputingHoroscope(false);
      }
    },
    [
      engineReady,
      activeProfile,
      activeBundle,
      horoscopeHorizon,
      horoscopePrefs,
      calcSettings,
    ],
  );

  useEffect(() => {
    if (!engineReady || !activeProfile || !activeBundle) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        void refreshHoroscope(horoscopeHorizon, false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    engineReady,
    activeProfile,
    activeBundle,
    horoscopeHorizon,
    horoscopePrefs,
    calcSettings,
    refreshHoroscope,
  ]);

  const activeHoroscopeReport = useMemo(
    () => horoscopeReports[horoscopeHorizon] ?? null,
    [horoscopeReports, horoscopeHorizon],
  );

  const exportUserData = useCallback(() => exportAllUserDataJson(), []);

  /**
   * Hydrates all 8 prediction sections (including Varshaphal & target-date Gochara/Transits)
   * purely in memory so new or switched profiles get complete AI evaluations without visiting Analysis tabs first.
   */
  const hydrateAllEightPredictionSections = useCallback(
    async (
      profile: KundliProfile,
      baseBundle: ComputedKundliBundle,
      targetDate: Date,
      includeTransitEvents: boolean,
      includeGochara = true,
    ): Promise<{
      hydratedBundle: ComputedKundliBundle;
      gochara: GocharaReport | null;
      ingresses: SignIngressEvent[] | null;
      stations: StationEvent[] | null;
    }> => {
      const birth = parseBirthDateString(profile.dateOfBirth);
      const targetYear = targetDate.getUTCFullYear();
      const varshaYear =
        targetYear >= birth.year ? targetYear : undefined;

      const hydratedBundle = ensureFullPredictionBundle(baseBundle, profile, {
        vargaScope: 'd1_to_d16_plus_classical',
        varshaphalYear: varshaYear,
      });

      const moonPlanet = hydratedBundle.planets[1];
      const moonNakIdx = Math.floor((moonPlanet.lon % 360) / (360 / 27)) % 27;
      const sameDayAsNow =
        Math.abs(targetDate.getTime() - Date.now()) < 18 * 3600 * 1000 &&
        Boolean(activeGochara);

      const resolvedGochara = !includeGochara
        ? null
        : sameDayAsNow && activeGochara
        ? activeGochara
        : await computeGocharaReport({
              natalMoonSignIdx: moonPlanet.signIndex,
              natalMoonNakIdx: moonNakIdx,
              natalLagnaSignIdx: hydratedBundle.lagnaSignIndex,
              ayanamsa: calcSettings.ayanamsa,
              nodeMode: calcSettings.nodeMode,
              latitude: profile.latitude,
              longitude: profile.longitude,
              offsetMin: hydratedBundle.timeMeta.tzOffsetMin,
              ianaTimezone: profile.timezone,
              ashtakavarga: hydratedBundle.ashtakavarga,
              refDate: targetDate,
              includeSlowIngresses: false,
            });

      let ingresses: SignIngressEvent[] | null = null;
      let stations: StationEvent[] | null = null;
      if (includeTransitEvents) {
        const periodTag = targetDate.toISOString().slice(0, 10);
        const scanKey = `${calcSettings.ayanamsa}|${calcSettings.nodeMode}|${periodTag}`;
        const cacheMap = transitEventsCacheRef.current;
        const cachedScan = cacheMap.get(scanKey);
        if (cachedScan) {
          cacheMap.delete(scanKey);
          cacheMap.set(scanKey, cachedScan);
          ingresses = cachedScan.ingresses;
          stations = cachedScan.stations;
        } else {
          const startJd = dateToJd(targetDate);
          const endJd = startJd + 450;
          const [ingRes, stRes] = await Promise.all([
            findSignIngressesInWindow({
              startJd,
              endJd,
              planets: ['Jupiter', 'Saturn', 'Rahu', 'Ketu'],
              ayanamsa: calcSettings.ayanamsa,
              nodeMode: calcSettings.nodeMode,
              latitude: profile.latitude,
              longitude: profile.longitude,
              ianaTimezone: profile.timezone,
            }),
            findStationsInWindow({
              startJd,
              endJd,
              planets: ['Jupiter', 'Saturn'],
              ayanamsa: calcSettings.ayanamsa,
              nodeMode: calcSettings.nodeMode,
              latitude: profile.latitude,
              longitude: profile.longitude,
              ianaTimezone: profile.timezone,
            }),
          ]);
          ingresses = ingRes.ingresses;
          stations = stRes.stations;
          if (cacheMap.size >= MAX_TRANSIT_CACHE_ENTRIES) {
            const oldestKey = cacheMap.keys().next().value;
            if (oldestKey !== undefined) {
              cacheMap.delete(oldestKey);
            }
          }
          cacheMap.set(scanKey, { ingresses, stations });
        }
      }

      return { hydratedBundle, gochara: resolvedGochara, ingresses, stations };
    },
    [activeGochara, calcSettings.ayanamsa, calcSettings.nodeMode],
  );

  // Hydrate relational chat conversations & messages whenever active Jatak changes
  const activeConvIdMapRef = useRef(activeConversationIdByJatak);
  activeConvIdMapRef.current = activeConversationIdByJatak;

  useEffect(() => {
    const prof = activeProfileObjRef.current;
    if (
      !engineReady ||
      dbBootstrap?.status === 'recovery_required' ||
      !prof ||
      !activeProfileKey
    ) {
      return;
    }
    const jatakId = prof.id;
    activeJatakIdRef.current = jatakId;
    let cancelled = false;
    (async () => {
      try {
        const convs = await chatRepo.listConversationsForProfile(jatakId);
        if (cancelled) return;
        setConversationsByJatak(prev => ({
          ...prev,
          [jatakId]: convs.map(c => ({
            id: c.id,
            jatakId: c.profileId,
            title: c.title,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
            messageCount: c.messageCount,
          })),
        }));
        const currentSelected = activeConvIdMapRef.current[jatakId] ?? null;
        const selectedConvId =
          currentSelected && convs.some(c => c.id === currentSelected)
            ? currentSelected
            : convs[0]?.id ?? null;
        if (selectedConvId !== currentSelected) {
          setActiveConversationIdByJatak(prev => ({
            ...prev,
            [jatakId]: selectedConvId,
          }));
        }
        if (selectedConvId) {
          const convMeta = convs.find(c => c.id === selectedConvId);
          if (convMeta) {
            setLastCategoriesByConvId(prev => ({
              ...prev,
              [selectedConvId]: convMeta.lastCategories,
            }));
          }
          const loaded = await chatRepo.listMessages(selectedConvId, jatakId);
          if (!cancelled) {
            setMessagesByConvId(prev => ({
              ...prev,
              [selectedConvId]: mapRepoMessagesWithUiMeta(loaded.messages),
            }));
          }
        }
      } catch {
        // Ignore if DB unavailable during recovery
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engineReady, dbBootstrap?.status, activeProfileKey]);

  const activeConversationId = useMemo(() => {
    if (!activeProfile) return null;
    const cid = activeConversationIdByJatak[activeProfile.id] ?? null;
    activeConversationIdRef.current = cid;
    return cid;
  }, [activeProfile, activeConversationIdByJatak]);

  // Dynamically re-hydrate historical assistant PredictionCards in memory without persisted blobs
  useEffect(() => {
    if (!engineReady || !activeProfile || !activeBundle || !activeConversationId) {
      return;
    }
    const msgs = messagesByConvId[activeConversationId] ?? [];
    const needsHydration = msgs.filter(
      m =>
        m.role === 'assistant' &&
        m.messageType === 'prediction_report' &&
        !m.report &&
        !m.evidenceMeta?.hideDrawer &&
        m.queryCategories &&
        m.queryCategories.length > 0,
    );
    if (needsHydration.length === 0) return;

    let cancelled = false;
    (async () => {
      const targetProfile: KundliProfile = {
        ...activeProfile,
        settings: calcSettings,
      };
      const hydratedReports: Record<string, StructuredPredictionReport> = {};
      for (const msg of needsHydration) {
        const cats = msg.queryCategories!;
        const targetDate = msg.targetDateIso
          ? new Date(`${msg.targetDateIso}T12:00:00Z`)
          : new Date(msg.createdAt);
        const includeTransits =
          msg.evidenceMeta?.packsUsed?.includes('transit_pack') ??
          cats.includes('upcoming_periods');
        try {
          const { hydratedBundle, gochara, ingresses, stations } =
            await hydrateAllEightPredictionSections(
              targetProfile,
              activeBundle,
              targetDate,
              includeTransits,
            );
          if (cancelled) return;
          const payload = buildPredictionInputPayload({
            profile: targetProfile,
            bundle: hydratedBundle,
            gochara,
            transitIngresses: ingresses,
            transitStations: stations,
            todayPanchanga,
            targetDate,
          });
          hydratedReports[msg.id] = evaluatePredictionReport({
            payload,
            jatakId: targetProfile.id,
            categories: cats,
          });
        } catch {
          // Leave text fallback if dynamic evaluation fails
        }
      }
      if (cancelled || Object.keys(hydratedReports).length === 0) return;
      setMessagesByConvId(prev => ({
        ...prev,
        [activeConversationId]: (prev[activeConversationId] ?? []).map(m =>
          hydratedReports[m.id] ? { ...m, report: hydratedReports[m.id] } : m,
        ),
      }));
    })();
    return () => {
      cancelled = true;
    };
  }, [
    engineReady,
    activeProfile,
    activeBundle,
    activeConversationId,
    messagesByConvId,
    calcSettings,
    todayPanchanga,
    hydrateAllEightPredictionSections,
  ]);

  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    return messagesByConvId[activeConversationId] ?? [];
  }, [activeConversationId, messagesByConvId]);

  const startNewConversation = useCallback(
    async (title = 'New Consultation'): Promise<ConversationRecord | null> => {
      if (!engineReady || !activeProfile) return null;
      const jatakId = activeProfile.id;
      const created = await chatRepo.createConversation(jatakId, title);
      const mapped: ConversationRecord = {
        id: created.id,
        jatakId: created.profileId,
        title: created.title,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        messageCount: created.messageCount,
      };
      setConversationsByJatak(prev => ({
        ...prev,
        [jatakId]: [mapped, ...(prev[jatakId] ?? [])],
      }));
      setActiveConversationIdByJatak(prev => ({
        ...prev,
        [jatakId]: mapped.id,
      }));
      setMessagesByConvId(prev => ({ ...prev, [mapped.id]: [] }));
      return mapped;
    },
    [engineReady, activeProfile],
  );

  const switchConversation = useCallback(
    (conversationId: string) => {
      if (!activeProfile) return;
      stopActiveAiGeneration();
      setRevealMessageId(null);
      const jatakId = activeProfile.id;
      activeConversationIdRef.current = conversationId;
      setActiveConversationIdByJatak(prev => ({
        ...prev,
        [jatakId]: conversationId,
      }));
      void chatRepo
        .listMessages(conversationId, jatakId)
        .then(loaded => {
          setMessagesByConvId(prev => ({
            ...prev,
            [conversationId]: mapRepoMessagesWithUiMeta(loaded.messages),
          }));
        })
        .catch(() => {});
    },
    [activeProfile, stopActiveAiGeneration],
  );

  const clearActiveConversation = useCallback(async () => {
    if (!activeProfile || !activeConversationId) return;
    stopActiveAiGeneration();
    setRevealMessageId(null);
    const jatakId = activeProfile.id;
    await chatRepo.clearConversationMessages(activeConversationId, jatakId);
    setMessagesByConvId(prev => ({ ...prev, [activeConversationId]: [] }));
    setLastCategoriesByConvId(prev => ({
      ...prev,
      [activeConversationId]: [],
    }));
    setConversationsByJatak(prev => ({
      ...prev,
      [jatakId]: (prev[jatakId] ?? []).map(c =>
        c.id === activeConversationId
          ? { ...c, messageCount: 0, updatedAt: Date.now() }
          : c,
      ),
    }));
  }, [activeProfile, activeConversationId, stopActiveAiGeneration]);

  const deleteActiveConversation = useCallback(
    async (targetId?: string) => {
      if (!activeProfile) return;
      stopActiveAiGeneration();
      setRevealMessageId(null);
      const jatakId = activeProfile.id;
      const convId = targetId ?? activeConversationId;
      if (!convId) return;
      await chatRepo.deleteConversation(convId, jatakId);
      const remaining = (conversationsByJatak[jatakId] ?? []).filter(
        c => c.id !== convId,
      );
      setConversationsByJatak(prev => ({ ...prev, [jatakId]: remaining }));
      setMessagesByConvId(prev => {
        const next = { ...prev };
        delete next[convId];
        return next;
      });
      if (activeConversationIdByJatak[jatakId] === convId) {
        const nextId = remaining[0]?.id ?? null;
        activeConversationIdRef.current = nextId;
        setActiveConversationIdByJatak(prev => ({
          ...prev,
          [jatakId]: nextId,
        }));
        if (nextId) {
          const loaded = await chatRepo.listMessages(nextId, jatakId);
          setMessagesByConvId(prev => ({
            ...prev,
            [nextId]: mapRepoMessagesWithUiMeta(loaded.messages),
          }));
        }
      }
    },
    [
      activeProfile,
      activeConversationId,
      conversationsByJatak,
      activeConversationIdByJatak,
      stopActiveAiGeneration,
    ],
  );

  const buildActivePredictionDebugBundle = useCallback(async () => {
    if (!activeProfile || !activeBundle) return null;
    const targetDate = new Date();
    const targetProfile: KundliProfile = {
      ...activeProfile,
      settings: calcSettings,
    };
    const { hydratedBundle, gochara, ingresses, stations } =
      await hydrateAllEightPredictionSections(
        targetProfile,
        activeBundle,
        targetDate,
        true,
      );
    setBundlesByProfile(prev => ({
      ...prev,
      [hydratedBundle.profileId]: { ...hydratedBundle },
    }));
    const payload = buildPredictionInputPayload({
      profile: targetProfile,
      bundle: hydratedBundle,
      gochara,
      transitIngresses: ingresses,
      transitStations: stations,
      todayPanchanga,
      targetDate,
    });
    const report = evaluatePredictionReport({
      payload,
      jatakId: activeProfile.id,
    });
    return { payload, report };
  }, [
    activeProfile,
    activeBundle,
    calcSettings,
    todayPanchanga,
    hydrateAllEightPredictionSections,
  ]);

  const sendAiQuestion = useCallback(
    async (
      rawText: string,
      opts?: { targetDate?: Date; categories?: PredictionCategoryId[] },
    ): Promise<PersistedChatMessage | null> => {
      const text = rawText.trim();
      if (!text || !engineReady || !activeProfile || !activeBundle) return null;

      stopActiveAiGeneration();
      const requestSeq = ++activeRequestSeqRef.current;
      const abortSignal = { aborted: false };
      activeAbortFlagRef.current = abortSignal;
      const targetJatakId = activeProfile.id;
      activeJatakIdRef.current = targetJatakId;
      const targetProfile: KundliProfile = {
        ...activeProfile,
        settings: calcSettings,
      };
      const targetBundle = activeBundle;

      setIsSendingChat(true);
      setPendingUserQuestion(text);
      setChatStatusStage('Thinking through your chart...');
      setRevealMessageId(null);
      try {
        let convId = activeConversationIdByJatak[targetJatakId] ?? null;
        if (!convId) {
          const autoTitle =
            text.length > 38 ? `${text.slice(0, 35).trim()}...` : text;
          const created = await chatRepo.createConversation(
            targetJatakId,
            autoTitle,
          );
          convId = created.id;
          activeConversationIdRef.current = convId;
          const mapped: ConversationRecord = {
            id: created.id,
            jatakId: created.profileId,
            title: created.title,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
            messageCount: created.messageCount,
          };
          setConversationsByJatak(prev => ({
            ...prev,
            [targetJatakId]: [mapped, ...(prev[targetJatakId] ?? [])],
          }));
          setActiveConversationIdByJatak(prev => ({
            ...prev,
            [targetJatakId]: convId,
          }));
        } else {
          activeConversationIdRef.current = convId;
        }

        const existingMsgs =
          messagesByConvId[convId] ??
          mapRepoMessagesWithUiMeta(
            (await chatRepo.listMessages(convId, targetJatakId)).messages,
          );
        if (existingMsgs.length === 0) {
          const autoTitle =
            text.length > 38 ? `${text.slice(0, 35).trim()}...` : text;
          await chatRepo.renameConversation(convId, targetJatakId, autoTitle);
          setConversationsByJatak(prev => ({
            ...prev,
            [targetJatakId]: (prev[targetJatakId] ?? []).map(c =>
              c.id === convId ? { ...c, title: autoTitle } : c,
            ),
          }));
        }

        let priorTurn: RoutedTurnHistoryEntry | null =
          lastTurnByConvRef.current[convId] ?? null;
        if (!priorTurn && existingMsgs.length > 0) {
          const lastUserMsg = [...existingMsgs]
            .reverse()
            .find(m => m.role === 'user');
          const lastAssistantMsg = [...existingMsgs]
            .reverse()
            .find(m => m.role === 'assistant');
          if (lastAssistantMsg && isSafetyAssistantContent(lastAssistantMsg.content)) {
            priorTurn = {
              userText: lastUserMsg?.content,
              questionType: 'SAFETY',
              resolvedType: 'SAFETY',
              subTopic: 'safety_distress',
              categories: [],
              safetySubMode: 'distress',
            };
          } else if (lastUserMsg) {
            const replayed = routeChatIntent(lastUserMsg.content, {
              lastCategories: lastCategoriesByConvId[convId],
              now: new Date(),
            });
            priorTurn = {
              userText: lastUserMsg.content,
              questionType: replayed.questionType,
              resolvedType: replayed.resolvedType,
              subTopic: replayed.subTopic,
              categories: replayed.categories,
              safetySubMode: replayed.safetySubMode,
              isComparison: replayed.isComparison,
            };
          }
        }

        const recentUserTexts = existingMsgs
          .filter(m => m.role === 'user')
          .slice(-2)
          .map(m => m.content);

        const intent = routeChatIntent(text, {
          lastCategories: lastCategoriesByConvId[convId],
          lastTurn: priorTurn,
          recentUserTexts,
          now: new Date(),
        });
        lastTurnByConvRef.current[convId] = {
          userText: text,
          questionType: intent.questionType,
          resolvedType: intent.resolvedType,
          subTopic: intent.subTopic,
          categories: intent.categories,
          safetySubMode: intent.safetySubMode,
          isComparison: intent.isComparison,
        };

        // Highest-precedence deterministic SAFETY & wellbeing branch (0 LLM, 0 astrology, no drawer)
        if (intent.questionType === 'SAFETY') {
          const safetyReply = buildSafetyReply({
            subMode: intent.safetySubMode ?? 'distress',
            profile: targetProfile,
          });
          recordAiPipelineDebugTrace({
            turnId: `turn_${Date.now()}`,
            timestampIso: new Date().toISOString(),
            questionPreview: text.slice(0, 80),
            questionType: 'SAFETY',
            resolvedType: 'SAFETY',
            subTopic: intent.subTopic,
            routerConfidence: intent.confidence,
            routerRuleMatched: intent.routerRuleMatched,
            packsUsed: [],
            packsDropped: [...intent.packsDropped],
            systemTokensApprox: 0,
            briefTokensApprox: 0,
            candidatesAttempted: 0,
            source: 'deterministic',
            usedJsonGrammar: false,
            validationFailures: [],
            similarityScoreVsRecent: 0,
            generationMs: 0,
            retryMs: 0,
            totalTurnMs: 0,
          });

          const { userMessage, assistantMessage } = await chatRepo.appendTurn({
            conversationId: convId,
            profileId: targetJatakId,
            userText: text,
            assistantText: safetyReply,
            messageType: 'text',
            targetDateIso: null,
            categories: [],
          });
          const uiUserMsg: PersistedChatMessage = {
            id: userMessage.id,
            conversationId: userMessage.conversationId,
            jatakId: userMessage.profileId,
            role: 'user',
            content: userMessage.content,
            messageType: 'text',
            targetDateIso: null,
            queryCategories: [],
            report: null,
            seq: userMessage.seq,
            createdAt: userMessage.createdAt,
          };
          const uiAssistantMsg: PersistedChatMessage = {
            id: assistantMessage.id,
            conversationId: assistantMessage.conversationId,
            jatakId: assistantMessage.profileId,
            role: 'assistant',
            content: assistantMessage.content,
            messageType: 'text',
            targetDateIso: null,
            queryCategories: [],
            report: null,
            seq: assistantMessage.seq,
            createdAt: assistantMessage.createdAt,
            evidenceMeta: {
              resolvedType: 'SAFETY',
              hideDrawer: true,
              showBirthDetailsCaption: false,
              isSafetyTurn: true,
            },
          };

          if (
            abortSignal.aborted ||
            activeRequestSeqRef.current !== requestSeq ||
            activeJatakIdRef.current !== targetJatakId ||
            activeConversationIdRef.current !== convId
          ) {
            return null;
          }
          setMessagesByConvId(prev => ({
            ...prev,
            [convId!]: [
              ...(prev[convId!] ?? existingMsgs),
              uiUserMsg,
              uiAssistantMsg,
            ],
          }));
          setConversationsByJatak(prev => ({
            ...prev,
            [targetJatakId]: (prev[targetJatakId] ?? []).map(c =>
              c.id === convId
                ? {
                    ...c,
                    updatedAt: assistantMessage.createdAt,
                    messageCount: assistantMessage.seq,
                  }
                : c,
            ),
          }));
          return uiAssistantMsg;
        }

        const targetDate = opts?.targetDate ?? intent.targetDate;
        const targetDateIso = targetDate.toISOString().slice(0, 10);
        const queryCategories =
          opts?.categories && opts.categories.length > 0
            ? opts.categories
            : intent.categories;
        setLastCategoriesByConvId(prev => ({
          ...prev,
          [convId!]: queryCategories,
        }));

        const includeTransitEvents =
          intent.packsRequired.includes('transit_pack') ||
          intent.packsRequired.includes('timing_windows_pack');
        const includeGochara =
          intent.packsRequired.includes('transit_pack') ||
          intent.packsRequired.includes('daily_phase_pack');
        const { hydratedBundle, gochara, ingresses, stations } =
          await hydrateAllEightPredictionSections(
            targetProfile,
            targetBundle,
            targetDate,
            includeTransitEvents,
            includeGochara,
          );

        if (
          abortSignal.aborted ||
          activeRequestSeqRef.current !== requestSeq ||
          activeJatakIdRef.current !== targetJatakId ||
          activeConversationIdRef.current !== convId
        ) {
          return null;
        }

        setBundlesByProfile(prev => ({
          ...prev,
          [hydratedBundle.profileId]: { ...hydratedBundle },
        }));

        const payload = buildPredictionInputPayload({
          profile: targetProfile,
          bundle: hydratedBundle,
          gochara,
          transitIngresses: ingresses,
          transitStations: stations,
          todayPanchanga,
          targetDate,
        });

        const report = evaluatePredictionReport({
          payload,
          jatakId: targetJatakId,
          categories: queryCategories,
        });

        if (
          abortSignal.aborted ||
          activeRequestSeqRef.current !== requestSeq ||
          activeJatakIdRef.current !== targetJatakId ||
          activeConversationIdRef.current !== convId
        ) {
          return null;
        }

        setLastPredictionPayload(payload);
        setLastPredictionReport(report);

        const pipelineRes = await runChatGenerationPipeline({
          question: text,
          payload,
          report,
          categories: queryCategories,
          previousMessages: existingMsgs,
          lastStyleVariantIndex: lastStyleVariantByConvRef.current[convId],
          abortSignal,
          routedIntent: intent,
          profile: targetProfile,
          onEnsureTimingHydration: async hydrationOpts => {
            const hRes = await hydrateAllEightPredictionSections(
              targetProfile,
              hydratedBundle,
              hydrationOpts.targetDate,
              hydrationOpts.includeTransitEvents,
              hydrationOpts.includeGochara,
            );
            const nextPayload = buildPredictionInputPayload({
              profile: targetProfile,
              bundle: hRes.hydratedBundle,
              gochara: hRes.gochara,
              transitIngresses: hRes.ingresses,
              transitStations: hRes.stations,
              todayPanchanga,
              targetDate: hydrationOpts.targetDate,
            });
            setLastPredictionPayload(nextPayload);
            return nextPayload;
          },
          onStageChange: stage => {
            if (
              !abortSignal.aborted &&
              activeRequestSeqRef.current === requestSeq
            ) {
              setChatStatusStage(stage);
            }
          },
        });
        setModelState(pipelineRes.modelState);

        if (
          pipelineRes.aborted ||
          abortSignal.aborted ||
          activeRequestSeqRef.current !== requestSeq ||
          activeJatakIdRef.current !== targetJatakId ||
          activeConversationIdRef.current !== convId
        ) {
          return null;
        }

        lastStyleVariantByConvRef.current[convId] = pipelineRes.styleVariantIndex;

        const hideReportCard =
          Boolean(pipelineRes.uiEvidenceScope?.isSafetyTurn) ||
          Boolean(pipelineRes.uiEvidenceScope?.hideDrawer) ||
          Boolean(pipelineRes.suggestedReplies && pipelineRes.suggestedReplies.length > 0);
        const { userMessage, assistantMessage } = await chatRepo.appendTurn({
          conversationId: convId,
          profileId: targetJatakId,
          userText: text,
          assistantText: pipelineRes.finalText,
          messageType: hideReportCard ? 'text' : 'prediction_report',
          targetDateIso,
          categories: queryCategories,
        });

        const uiUserMsg: PersistedChatMessage = {
          id: userMessage.id,
          conversationId: userMessage.conversationId,
          jatakId: userMessage.profileId,
          role: 'user',
          content: userMessage.content,
          messageType: 'text',
          targetDateIso: null,
          queryCategories: [],
          report: null,
          seq: userMessage.seq,
          createdAt: userMessage.createdAt,
        };
        const uiAssistantMsg: PersistedChatMessage = {
          id: assistantMessage.id,
          conversationId: assistantMessage.conversationId,
          jatakId: assistantMessage.profileId,
          role: 'assistant',
          content: assistantMessage.content,
          messageType: hideReportCard ? 'text' : 'prediction_report',
          targetDateIso,
          queryCategories,
          report: hideReportCard ? null : report,
          seq: assistantMessage.seq,
          createdAt: assistantMessage.createdAt,
          evidenceMeta: pipelineRes.uiEvidenceScope,
          ...(pipelineRes.suggestedReplies && pipelineRes.suggestedReplies.length >= 2
            ? { suggestedReplies: pipelineRes.suggestedReplies }
            : {}),
          ...(typeof __DEV__ !== 'undefined' && __DEV__ && pipelineRes.debugTrace
            ? { debugTrace: pipelineRes.debugTrace }
            : {}),
        };

        if (
          abortSignal.aborted ||
          activeRequestSeqRef.current !== requestSeq ||
          activeJatakIdRef.current !== targetJatakId ||
          activeConversationIdRef.current !== convId
        ) {
          return null;
        }

        setRevealMessageId(assistantMessage.id);
        setMessagesByConvId(prev => ({
          ...prev,
          [convId!]: [
            ...(prev[convId!] ?? existingMsgs),
            uiUserMsg,
            uiAssistantMsg,
          ],
        }));
        setConversationsByJatak(prev => ({
          ...prev,
          [targetJatakId]: (prev[targetJatakId] ?? []).map(c =>
            c.id === convId
              ? {
                  ...c,
                  updatedAt: assistantMessage.createdAt,
                  messageCount: assistantMessage.seq,
                }
              : c,
          ),
        }));
        return uiAssistantMsg;
      } catch (err) {
        if (
          abortSignal.aborted ||
          activeRequestSeqRef.current !== requestSeq ||
          activeJatakIdRef.current !== targetJatakId
        ) {
          return null;
        }
        const msgText =
          err instanceof Error
            ? err.message
            : 'Unable to compute chart prediction right now.';
        showToast(msgText);
        return null;
      } finally {
        if (activeRequestSeqRef.current === requestSeq) {
          setIsSendingChat(false);
          setChatStatusStage(null);
          setPendingUserQuestion(null);
        }
      }
    },
    [
      engineReady,
      activeProfile,
      activeBundle,
      calcSettings,
      activeConversationIdByJatak,
      messagesByConvId,
      lastCategoriesByConvId,
      todayPanchanga,
      hydrateAllEightPredictionSections,
      stopActiveAiGeneration,
      showToast,
    ],
  );

  const deleteAllUserData = useCallback(async () => {
    stopActiveAiGeneration();
    activeJatakIdRef.current = null;
    activeConversationIdRef.current = null;
    lastStyleVariantByConvRef.current = {};
    lastTurnByConvRef.current = {};
    transitEventsCacheRef.current.clear();
    await releaseLlmRuntime().catch(() => {});
    setAiRuntimeState('idle');
    setAiRuntimeError(null);
    await purgeAllUserData();
    void refreshModelState().catch(() => {});
    lastSavedThemeRef.current = settingsRepo.DEFAULT_APP_SETTINGS.themePreference;
    setPreference(settingsRepo.DEFAULT_APP_SETTINGS.themePreference);
    setAppSettings(settingsRepo.DEFAULT_APP_SETTINGS);
    setProfiles([]);
    setActiveProfileIdState(null);
    setBundlesByProfile({});
    setTodayPanchanga(null);
    setActiveGochara(null);
    setHoroscopeReports({});
    setMilanResult(null);
    setActiveComparisonId(null);
    setActiveComparisonProfileUpdated(false);
    setMilanHistory([]);
    setLastMilanPerf(null);
    setMilanPerson1(EMPTY_MILAN_PERSON('groom'));
    setMilanPerson2(EMPTY_MILAN_PERSON('bride'));
    setNotificationsFeed([]);
    setUnreadNotificationCount(0);
    setConversationsByJatak({});
    setActiveConversationIdByJatak({});
    setMessagesByConvId({});
    setLastCategoriesByConvId({});
    setLastPredictionPayload(null);
    setLastPredictionReport(null);
    setIsSendingChat(false);
    showToast('All saved profiles, charts, and chat logs purged');
  }, [setPreference, showToast, stopActiveAiGeneration, refreshModelState]);

  const resetDatabaseFromRecovery = useCallback(async () => {
    await deleteAllUserData();
    const freshBootstrap = await ensureDatabaseReady();
    setDbBootstrap(freshBootstrap);
    setKundliError(null);
    showToast('Local database reset cleanly.');
  }, [deleteAllUserData, showToast]);

  const value: AppStateContextValue = {
    engineReady,
    engineMeta,
    dbBootstrap,
    profiles,
    activeProfileId,
    activeProfile,
    setActiveProfileId,
    activeBundle,
    isComputingKundli,
    kundliError,
    refreshActiveKundli,
    ensureAnalysisTab,
    getVargaChart,
    refreshVarshaphalYear,
    activeGochara,
    todayPanchanga,
    createProfile,
    updateProfile,
    deleteProfile,
    checkProfileLinkedToMilan,
    appSettings,
    calcSettings,
    updateCalcSettings,
    selectedPlace,
    locationTarget,
    setSelectedLocationTarget,
    applyLocationSelection,
    clearSelectedPlace,
    milanPerson1,
    milanPerson2,
    milanSettings,
    updateMilanSettings,
    updateMilanPerson,
    selectMilanSavedProfile,
    swapMilanRoles,
    milanResult,
    activeComparisonId,
    activeComparisonProfileUpdated,
    milanHistory,
    deleteMilanHistoryEntry,
    selectMilanHistoryEntry,
    recalculateActiveMilanWithUpdatedProfiles,
    lastMilanPerf,
    isComparingMilan,
    compareMilan,
    notificationSettings,
    toggleNotificationSetting,
    updateQuietHours,
    notificationsFeed,
    unreadNotificationCount,
    refreshNotificationsFeed,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotificationItem,
    clearReadNotifications,
    horoscopeHorizon,
    setHoroscopeHorizon,
    horoscopePrefs,
    updateHoroscopePrefs,
    horoscopeReports,
    activeHoroscopeReport,
    isComputingHoroscope,
    horoscopeError,
    refreshHoroscope,
    exportUserData,
    deleteAllUserData,
    resetDatabaseFromRecovery,
    conversationsByJatak,
    activeConversationId,
    activeMessages,
    isSendingChat,
    chatStatusStage,
    pendingUserQuestion,
    revealMessageId,
    clearRevealMessage,
    stopActiveAiGeneration,
    modelState,
    aiRuntimeState,
    aiRuntimeError,
    retryAiSetup,
    refreshModelState,
    lastPredictionPayload,
    lastPredictionReport,
    startNewConversation,
    switchConversation,
    clearActiveConversation,
    deleteActiveConversation,
    sendAiQuestion,
    buildActivePredictionDebugBundle,
    toastMessage,
    showToast,
  };

  return (
    <AppStateContext.Provider value={value}>
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
