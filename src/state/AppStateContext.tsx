import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AnalysisSubTab,
  BirthPlace,
  BirthTimeConfidence,
  CalculationSettings,
  ChatMessage,
  ComputedDivisionalChart,
  ComputedKundliBundle,
  ComputedPanchanga,
  GocharaReport,
  HoroscopeBundle,
  HoroscopePeriod,
  KundliProfile,
  MilanComparisonResult,
  MilanPersonInput,
  NotificationSettings,
  VargaMethod,
} from '../types/astro';
import { CONFIDENCE_TO_MINUTES } from '../data/astroConstants';
import {
  EngineRuntimeInfo,
  ensureNativeEngineInitialized,
  getEngineRuntimeMeta,
} from '../services/nativeEngine';
import {
  ensureCleanStorageInit,
  exportAllUserDataJson,
  loadActiveProfileId,
  loadCalcSettings,
  loadChatHistory,
  loadNotificationSettings,
  loadPersistedProfiles,
  purgeAllUserData,
  saveActiveProfileId,
  saveCalcSettings,
  saveChatHistory,
  saveNotificationSettings,
  savePersistedProfiles,
} from '../services/profileStorage';
import {
  computeBundleVarshaphal,
  computeCoreKundli,
  computeTodayPanchanga,
  ensureAnalysisSubTabComputed,
  getOrComputeVarga,
} from '../engine/kundliEngine';
import { computeGocharaReport } from '../engine/gochara';
import { computeKundliMilan } from '../engine/milan';
import { generateLiveHoroscopeBundle } from '../engine/horoscopeComposer';
import {
  buildPiiStrippedAiContext,
  generateChartGroundedReply,
} from '../engine/aiContext';
import {
  computeInitials,
  parseCoordsString,
  resolveUncertaintyMinutes,
} from '../utils/timeNormalization';

export type LocationTarget = 'profileForm' | 'milan1' | 'milan2';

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

const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  dailyHoroscope: true,
  dashaTransitions: true,
  planetaryTransits: false,
  significantPeriods: true,
  otherChartEvents: false,
  quietHours: '22:00 – 07:00',
};

const EMPTY_MILAN_PERSON = (): MilanPersonInput => ({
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
});

interface AppStateContextValue {
  engineReady: boolean;
  engineMeta: EngineRuntimeInfo;
  profiles: KundliProfile[];
  activeProfileId: string | null;
  activeProfile: KundliProfile | null;
  setActiveProfileId: (id: string | null) => void;
  activeBundle: ComputedKundliBundle | null;
  isComputingKundli: boolean;
  kundliError: string | null;
  refreshActiveKundli: (bypassCache?: boolean) => Promise<void>;
  ensureAnalysisTab: (subTab: AnalysisSubTab) => ComputedKundliBundle | null;
  getVargaChart: (vargaNum: number, method?: VargaMethod) => ComputedDivisionalChart | null;
  refreshVarshaphalYear: (targetYear: number) => void;
  activeGochara: GocharaReport | null;
  todayPanchanga: ComputedPanchanga | null;
  createProfile: (input: ProfileDraftInput) => Promise<KundliProfile>;
  updateProfile: (id: string, input: ProfileDraftInput) => Promise<KundliProfile | null>;
  deleteProfile: (id: string) => void;
  calcSettings: CalculationSettings;
  updateCalcSettings: (next: Partial<CalculationSettings>) => void;
  selectedPlace: BirthPlace | null;
  locationTarget: LocationTarget;
  setSelectedLocationTarget: (t: LocationTarget) => void;
  applyLocationSelection: (place: BirthPlace, target?: LocationTarget) => void;
  clearSelectedPlace: () => void;
  horoscopePeriod: HoroscopePeriod;
  setHoroscopePeriod: (p: HoroscopePeriod) => void;
  horoscopeBundle: HoroscopeBundle | null;
  isLoadingHoroscope: boolean;
  refreshHoroscope: (bypassCache?: boolean) => Promise<void>;
  milanPerson1: MilanPersonInput;
  milanPerson2: MilanPersonInput;
  updateMilanPerson: (num: 1 | 2, patch: Partial<MilanPersonInput>) => void;
  selectMilanSavedProfile: (num: 1 | 2, p: KundliProfile) => void;
  milanResult: MilanComparisonResult | null;
  isComparingMilan: boolean;
  compareMilan: () => Promise<MilanComparisonResult>;
  chatMessages: ChatMessage[];
  isAiResponding: boolean;
  sendChatMessage: (text: string) => Promise<void>;
  clearChatHistory: () => void;
  notificationSettings: NotificationSettings;
  toggleNotificationSetting: (
    key: Exclude<keyof NotificationSettings, 'quietHours'>,
  ) => void;
  isOffline: boolean;
  setIsOffline: (v: boolean) => void;
  exportUserData: () => string;
  deleteAllUserData: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [engineReady, setEngineReady] = useState(false);
  const [engineMeta, setEngineMeta] = useState<EngineRuntimeInfo>(() =>
    getEngineRuntimeMeta(),
  );
  const [profiles, setProfiles] = useState<KundliProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(null);
  const [bundlesByProfile, setBundlesByProfile] = useState<
    Record<string, ComputedKundliBundle>
  >({});
  const [isComputingKundli, setIsComputingKundli] = useState(false);
  const [kundliError, setKundliError] = useState<string | null>(null);
  const [activeGochara, setActiveGochara] = useState<GocharaReport | null>(null);
  const [todayPanchanga, setTodayPanchanga] = useState<ComputedPanchanga | null>(null);

  const [calcSettings, setCalcSettings] = useState<CalculationSettings>({
    ayanamsa: 'lahiri',
    nodeMode: 'mean',
    houseSystem: 'whole_sign',
  });

  const [selectedPlace, setSelectedPlace] = useState<BirthPlace | null>(null);
  const [locationTarget, setSelectedLocationTarget] =
    useState<LocationTarget>('profileForm');

  const [horoscopePeriod, setHoroscopePeriod] =
    useState<HoroscopePeriod>('Daily');
  const [horoscopeBundle, setHoroscopeBundle] =
    useState<HoroscopeBundle | null>(null);
  const [isLoadingHoroscope, setIsLoadingHoroscope] = useState(false);

  const [milanPerson1, setMilanPerson1] = useState<MilanPersonInput>(EMPTY_MILAN_PERSON);
  const [milanPerson2, setMilanPerson2] = useState<MilanPersonInput>(EMPTY_MILAN_PERSON);
  const [milanResult, setMilanResult] =
    useState<MilanComparisonResult | null>(null);
  const [isComparingMilan, setIsComparingMilan] = useState(false);

  const [chatByProfile, setChatByProfile] = useState<
    Record<string, ChatMessage[]>
  >({});
  const [isAiResponding, setIsAiResponding] = useState(false);

  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>(DEFAULT_NOTIFICATIONS);
  const [isOffline, setIsOffline] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(null), 2600);
  }, []);

  // Initialize C++ native engine & SQLite persisted store
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const info = await ensureNativeEngineInitialized();
        ensureCleanStorageInit();
        const storedProfiles = loadPersistedProfiles();
        const storedActiveId = loadActiveProfileId();
        const storedSettings = loadCalcSettings();
        const storedNotifs = loadNotificationSettings(DEFAULT_NOTIFICATIONS);

        if (cancelled) return;
        setEngineMeta(info);
        setEngineReady(true);
        setProfiles(storedProfiles);
        setCalcSettings(storedSettings);
        setNotificationSettings(storedNotifs);

        const validActive =
          storedActiveId && storedProfiles.some(p => p.id === storedActiveId)
            ? storedActiveId
            : storedProfiles[0]?.id ?? null;
        setActiveProfileIdState(validActive);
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
  }, []);

  const setActiveProfileId = useCallback((id: string | null) => {
    setActiveProfileIdState(id);
    saveActiveProfileId(id);
  }, []);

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

  // Compute active profile's Kundli bundle & Gochara when activeProfile changes
  const activeProfileKey = activeProfile?.id ?? null;
  const activeProfileObjRef = useRef<KundliProfile | null>(null);
  activeProfileObjRef.current = activeProfile;

  useEffect(() => {
    const prof = activeProfileObjRef.current;
    if (!engineReady || !prof || !activeProfileKey) return;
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
        const moonPlanet = bundle.planets[1];
        const moonNakIdx = Math.floor((moonPlanet.lon % 360) / (360 / 27)) % 27;
        const [gochara, livePanchanga] = await Promise.all([
          computeGocharaReport({
            natalMoonSignIdx: moonPlanet.signIndex,
            natalMoonNakIdx: moonNakIdx,
            natalLagnaSignIdx: bundle.lagnaSignIndex,
            ayanamsa: calcSettings.ayanamsa,
            nodeMode: calcSettings.nodeMode,
            latitude: updatedProfile.latitude,
            longitude: updatedProfile.longitude,
            offsetMin: bundle.timeMeta.tzOffsetMin,
            includeSlowIngresses: true,
          }),
          computeTodayPanchanga({
            latitude: updatedProfile.latitude,
            longitude: updatedProfile.longitude,
            timezone: updatedProfile.timezone,
            locationLabel: updatedProfile.birthplace,
            ayanamsa: calcSettings.ayanamsa,
            nodeMode: calcSettings.nodeMode,
          }),
        ]);
        if (!cancelled) {
          setActiveGochara(gochara);
          setTodayPanchanga(livePanchanga);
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
  }, [engineReady, activeProfileKey, calcSettings, computeAndAttachProfileBundle]);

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
        setProfiles(prev => {
          const next = prev.map(p =>
            p.id === updatedProfile.id ? updatedProfile : p,
          );
          savePersistedProfiles(next);
          return next;
        });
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
    (vargaNum: number, method: VargaMethod = 'classical'): ComputedDivisionalChart | null => {
      if (!activeBundle) return null;
      return getOrComputeVarga(activeBundle, vargaNum, method);
    },
    [activeBundle],
  );

  const refreshVarshaphalYear = useCallback(
    (targetYear: number) => {
      if (!activeBundle || !activeProfile) return;
      const updated = computeBundleVarshaphal(activeBundle, activeProfile, targetYear);
      setBundlesByProfile(prev => ({ ...prev, [updated.profileId]: { ...updated } }));
    },
    [activeBundle, activeProfile],
  );

  const createProfile = useCallback(
    async (input: ProfileDraftInput): Promise<KundliProfile> => {
      const parsedCoords = parseCoordsString(input.coords);
      const latitude = input.latitude ?? parsedCoords.latitude;
      const longitude = input.longitude ?? parsedCoords.longitude;
      const confidence = input.birthTimeConfidence ?? 'exact';
      const draft: KundliProfile = {
        id: `p_${Date.now()}`,
        initials: computeInitials(input.name),
        name: input.name.trim(),
        dateOfBirth: input.dateOfBirth.trim(),
        timeOfBirth: input.timeOfBirth.trim(),
        birthplace: input.birthplace.trim(),
        region: input.region.trim(),
        countryCode: input.countryCode,
        coords: input.coords,
        latitude,
        longitude,
        timezone: input.timezone || 'Asia/Kolkata',
        birthTimeConfidence: confidence,
        birthTimeUncertaintyMinutes: resolveUncertaintyMinutes(confidence),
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
      const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
        draft,
        true,
      );
      setProfiles(prev => {
        const next = [updatedProfile, ...prev];
        savePersistedProfiles(next);
        return next;
      });
      setBundlesByProfile(prev => ({
        ...prev,
        [updatedProfile.id]: bundle,
      }));
      setActiveProfileId(updatedProfile.id);
      return updatedProfile;
    },
    [calcSettings, computeAndAttachProfileBundle, setActiveProfileId],
  );

  const updateProfile = useCallback(
    async (id: string, input: ProfileDraftInput): Promise<KundliProfile | null> => {
      const existing = profiles.find(p => p.id === id);
      if (!existing) return null;
      const parsedCoords = parseCoordsString(input.coords);
      const latitude = input.latitude ?? parsedCoords.latitude;
      const longitude = input.longitude ?? parsedCoords.longitude;
      const confidence = input.birthTimeConfidence ?? existing.birthTimeConfidence;
      const draft: KundliProfile = {
        ...existing,
        initials: computeInitials(input.name),
        name: input.name.trim(),
        dateOfBirth: input.dateOfBirth.trim(),
        timeOfBirth: input.timeOfBirth.trim(),
        birthplace: input.birthplace.trim(),
        region: input.region.trim(),
        countryCode: input.countryCode ?? existing.countryCode,
        coords: input.coords,
        latitude,
        longitude,
        timezone: input.timezone || existing.timezone,
        birthTimeConfidence: confidence,
        birthTimeUncertaintyMinutes: CONFIDENCE_TO_MINUTES[confidence],
        manualUtcOffsetMinutes: input.manualUtcOffsetMinutes ?? null,
        dstFold: input.dstFold ?? 0,
      };
      const { updatedProfile, bundle } = await computeAndAttachProfileBundle(
        draft,
        true,
      );
      setProfiles(prev => {
        const next = prev.map(p => (p.id === id ? updatedProfile : p));
        savePersistedProfiles(next);
        return next;
      });
      setBundlesByProfile(prev => ({
        ...prev,
        [id]: bundle,
      }));
      return updatedProfile;
    },
    [profiles, computeAndAttachProfileBundle],
  );

  const deleteProfile = useCallback(
    (id: string) => {
      setProfiles(prev => {
        const next = prev.filter(p => p.id !== id);
        savePersistedProfiles(next);
        if (activeProfileId === id) {
          const fallback = next[0]?.id ?? null;
          setActiveProfileId(fallback);
        }
        return next;
      });
    },
    [activeProfileId, setActiveProfileId],
  );

  const updateCalcSettings = useCallback((patch: Partial<CalculationSettings>) => {
    setCalcSettings(prev => {
      const next = { ...prev, ...patch };
      saveCalcSettings(next);
      return next;
    });
  }, []);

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

  // Generate & cache live deterministic Horoscope when bundle inputHash / period updates
  const activeBundleRef = useRef<ComputedKundliBundle | null>(null);
  activeBundleRef.current = activeBundle;
  const activeBundleHash = activeBundle?.inputHash ?? null;

  const refreshHoroscope = useCallback(
    async (bypassCache = false) => {
      const prof = activeProfileObjRef.current;
      const bundle = activeBundleRef.current;
      if (!engineReady || !prof || !bundle) {
        setHoroscopeBundle(null);
    setTodayPanchanga(null);
        return;
      }
      setIsLoadingHoroscope(true);
      try {
        const hb = await generateLiveHoroscopeBundle({
          bundle,
          period: horoscopePeriod,
          latitude: prof.latitude,
          longitude: prof.longitude,
          timezone: prof.timezone,
          locationLabel: prof.birthplace,
          bypassCache,
        });
        setHoroscopeBundle(hb);
      } catch {
        setHoroscopeBundle(null);
    setTodayPanchanga(null);
      } finally {
        setIsLoadingHoroscope(false);
      }
    },
    [engineReady, horoscopePeriod],
  );

  useEffect(() => {
    refreshHoroscope(false);
  }, [refreshHoroscope, activeProfileKey, activeBundleHash]);

  const updateMilanPerson = useCallback(
    (num: 1 | 2, patch: Partial<MilanPersonInput>) => {
      if (num === 1) {
        setMilanPerson1(prev => ({ ...prev, ...patch }));
      } else {
        setMilanPerson2(prev => ({ ...prev, ...patch }));
      }
    },
    [],
  );

  const selectMilanSavedProfile = useCallback(
    (num: 1 | 2, p: KundliProfile) => {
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
      };
      if (num === 1) setMilanPerson1(next);
      else setMilanPerson2(next);
    },
    [],
  );

  const compareMilan = useCallback(async (): Promise<MilanComparisonResult> => {
    setIsComparingMilan(true);
    try {
      const resolvePersonBundle = async (
        input: MilanPersonInput,
        fallbackId: string,
      ) => {
        if (input.mode === 'saved' && input.savedProfileId) {
          const saved = profiles.find(p => p.id === input.savedProfileId);
          if (saved) {
            const b =
              bundlesByProfile[saved.id] ??
              (await computeCoreKundli({ ...saved, settings: calcSettings }));
            return { name: saved.name, conf: saved.birthTimeConfidence, bundle: b };
          }
        }
        const coords = parseCoordsString(input.coords);
        const tempProfile: KundliProfile = {
          id: fallbackId,
          initials: computeInitials(input.name || 'Person'),
          name: input.name || 'Person',
          dateOfBirth: input.dateOfBirth,
          timeOfBirth: input.timeOfBirth,
          birthplace: input.birthplace || 'New Delhi',
          region: input.region || 'India',
          countryCode: input.countryCode ?? 'IN',
          coords: input.coords,
          latitude: input.latitude ?? coords.latitude,
          longitude: input.longitude ?? coords.longitude,
          timezone: input.timezone || 'Asia/Kolkata',
          birthTimeConfidence: input.birthTimeConfidence ?? 'exact',
          birthTimeUncertaintyMinutes: resolveUncertaintyMinutes(
            input.birthTimeConfidence,
          ),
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
        const bundle = await computeCoreKundli(tempProfile, { bypassCache: true });
        return {
          name: tempProfile.name,
          conf: tempProfile.birthTimeConfidence,
          bundle,
        };
      };

      const p1 = await resolvePersonBundle(milanPerson1, 'milan_tmp_1');
      const p2 = await resolvePersonBundle(milanPerson2, 'milan_tmp_2');
      const activeMd1 = p1.bundle.vimshottariTree.find(n => n.active);
      const activeMd2 = p2.bundle.vimshottariTree.find(n => n.active);

      const res = computeKundliMilan({
        person1Name: p1.name,
        person1Planets: p1.bundle.planets,
        person1LagnaSignIdx: p1.bundle.lagnaSignIndex,
        person1Confidence: p1.conf,
        person1ActiveMdEndJd: activeMd1?.endJd ?? 0,
        person2Name: p2.name,
        person2Planets: p2.bundle.planets,
        person2LagnaSignIdx: p2.bundle.lagnaSignIndex,
        person2Confidence: p2.conf,
        person2ActiveMdEndJd: activeMd2?.endJd ?? 0,
      });
      setMilanResult(res);
      return res;
    } finally {
      setIsComparingMilan(false);
    }
  }, [milanPerson1, milanPerson2, profiles, bundlesByProfile, calcSettings]);

  const chatMessages = useMemo(() => {
    if (!activeProfile) return [];
    const mem = chatByProfile[activeProfile.id];
    if (mem) return mem;
    return loadChatHistory(activeProfile.id);
  }, [activeProfile, chatByProfile]);

  const sendChatMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || !activeProfile || !activeBundle) return;

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toISOString(),
      };
      const currentHistory = chatByProfile[activeProfile.id] ?? loadChatHistory(activeProfile.id);
      const updatedWithUser = [...currentHistory, userMsg];
      setChatByProfile(prev => ({ ...prev, [activeProfile.id]: updatedWithUser }));
      saveChatHistory(activeProfile.id, updatedWithUser);

      setIsAiResponding(true);
      try {
        const ctx = buildPiiStrippedAiContext({
          profile: activeProfile,
          bundle: activeBundle,
          gochara: activeGochara,
        });
        const { text } = await generateChartGroundedReply({
          question: trimmed,
          context: ctx,
        });
        const aiMsg: ChatMessage = {
          id: `a_${Date.now() + 1}`,
          role: 'assistant',
          text,
          timestamp: new Date().toISOString(),
        };
        const withAi = [...updatedWithUser, aiMsg];
        setChatByProfile(prev => ({ ...prev, [activeProfile.id]: withAi }));
        saveChatHistory(activeProfile.id, withAi);
      } finally {
        setIsAiResponding(false);
      }
    },
    [activeProfile, activeBundle, activeGochara, chatByProfile],
  );

  const clearChatHistory = useCallback(() => {
    if (!activeProfile) return;
    setChatByProfile(prev => ({ ...prev, [activeProfile.id]: [] }));
    saveChatHistory(activeProfile.id, []);
    showToast('Conversation cleared');
  }, [activeProfile, showToast]);

  const toggleNotificationSetting = useCallback(
    (key: Exclude<keyof NotificationSettings, 'quietHours'>) => {
      setNotificationSettings(prev => {
        const next = { ...prev, [key]: !prev[key] };
        saveNotificationSettings(next);
        return next;
      });
    },
    [],
  );

  const exportUserData = useCallback(() => {
    return exportAllUserDataJson();
  }, []);

  const deleteAllUserData = useCallback(() => {
    purgeAllUserData();
    setProfiles([]);
    setActiveProfileIdState(null);
    setBundlesByProfile({});
    setChatByProfile({});
    setHoroscopeBundle(null);
    setTodayPanchanga(null);
    setMilanResult(null);
    setMilanPerson1(EMPTY_MILAN_PERSON());
    setMilanPerson2(EMPTY_MILAN_PERSON());
    showToast('All saved profiles, charts, and chat logs purged');
  }, [showToast]);

  const value: AppStateContextValue = {
    engineReady,
    engineMeta,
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
    calcSettings,
    updateCalcSettings,
    selectedPlace,
    locationTarget,
    setSelectedLocationTarget,
    applyLocationSelection,
    clearSelectedPlace,
    horoscopePeriod,
    setHoroscopePeriod,
    horoscopeBundle,
    isLoadingHoroscope,
    refreshHoroscope,
    milanPerson1,
    milanPerson2,
    updateMilanPerson,
    selectMilanSavedProfile,
    milanResult,
    isComparingMilan,
    compareMilan,
    chatMessages,
    isAiResponding,
    sendChatMessage,
    clearChatHistory,
    notificationSettings,
    toggleNotificationSetting,
    isOffline,
    setIsOffline,
    exportUserData,
    deleteAllUserData,
    toastMessage,
    showToast,
  };

  return (
    <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
