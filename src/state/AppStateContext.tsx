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
  ComputedDivisionalChart,
  ComputedKundliBundle,
  ComputedPanchanga,
  GocharaReport,
  KundliProfile,
  MilanComparisonResult,
  MilanHistoryEntry,
  MilanMatchSettings,
  MilanPersonInput,
  NotificationSettings,
  VargaMethod,
} from '../types/astro';
import { CONFIDENCE_TO_MINUTES } from '../data/astroConstants';
import {
  ENGINE_VERSION,
  EngineRuntimeInfo,
  ensureNativeEngineInitialized,
  getEngineRuntimeMeta,
} from '../services/nativeEngine';
import {
  deleteMilanHistoryItem,
  ensureCleanStorageInit,
  exportAllUserDataJson,
  loadActiveProfileId,
  loadCalcSettings,
  loadMilanHistory,
  loadNotificationSettings,
  loadPersistedProfiles,
  purgeAllUserData,
  saveActiveProfileId,
  saveCalcSettings,
  saveMilanComparison,
  saveNotificationSettings,
  savePersistedProfiles,
} from '../services/profileStorage';
import {
  computeBundleVarshaphal,
  computeCoreKundli,
  computeMinimalMilanChartData,
  computeTodayPanchanga,
  ensureAnalysisSubTabComputed,
  getOrComputeVarga,
} from '../engine/kundliEngine';
import { computeGocharaReport } from '../engine/gochara';
import { computeKundliMilan, DEFAULT_MILAN_SETTINGS } from '../engine/milan';
import {
  buildProfileInputHash,
  computeInitials,
  parseCoordsString,
  parseStrictBirthDate,
  parseStrictBirthTime,
  parseStrictCoords,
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

const EMPTY_MILAN_PERSON = (role: 'groom' | 'bride' = 'groom'): MilanPersonInput => ({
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
  milanPerson1: MilanPersonInput;
  milanPerson2: MilanPersonInput;
  milanSettings: MilanMatchSettings;
  updateMilanSettings: (patch: Partial<MilanMatchSettings>) => void;
  updateMilanPerson: (num: 1 | 2, patch: Partial<MilanPersonInput>) => void;
  selectMilanSavedProfile: (num: 1 | 2, p: KundliProfile) => void;
  swapMilanRoles: () => void;
  milanResult: MilanComparisonResult | null;
  milanHistory: MilanHistoryEntry[];
  deleteMilanHistoryEntry: (idOrKey: string) => void;
  selectMilanHistoryEntry: (entry: MilanHistoryEntry) => void;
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
  const [milanHistory, setMilanHistory] = useState<MilanHistoryEntry[]>([]);
  const [lastMilanPerf, setLastMilanPerf] = useState<{
    totalMs: number;
    mode: 'cached-pair' | 'saved-bundles' | 'uncached-manual';
  } | null>(null);
  const [isComparingMilan, setIsComparingMilan] = useState(false);

  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>(DEFAULT_NOTIFICATIONS);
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
        const storedMilanHistory = loadMilanHistory();

        if (cancelled) return;
        setEngineMeta(info);
        setEngineReady(true);
        setProfiles(storedProfiles);
        setCalcSettings(storedSettings);
        setNotificationSettings(storedNotifs);
        setMilanHistory(storedMilanHistory);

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

  const deleteMilanHistoryEntry = useCallback((idOrKey: string) => {
    const next = deleteMilanHistoryItem(idOrKey);
    setMilanHistory(next);
  }, []);

  const selectMilanHistoryEntry = useCallback((entry: MilanHistoryEntry) => {
    setMilanResult(entry.result);
  }, []);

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
      ): { profile: KundliProfile; cachedBundle: ComputedKundliBundle | null } => {
        if (input.mode === 'saved' && input.savedProfileId) {
          const saved = profiles.find(p => p.id === input.savedProfileId);
          if (saved) {
            return {
              profile: { ...saved, settings: calcSettings },
              cachedBundle: bundlesByProfile[saved.id] ?? null,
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
          throw new Error(`${input.name || fallbackId}: Birthplace is required.`);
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
        return { profile: tempProfile, cachedBundle: null };
      };

      const meta = getEngineRuntimeMeta();
      const tzVer = meta.tzdataVersion || '2026f';
      const p1Resolved = resolvePersonInput(milanPerson1, 'milan_tmp_1');
      const p2Resolved = resolvePersonInput(milanPerson2, 'milan_tmp_2');
      const role1 = milanPerson1.role ?? 'groom';
      const role2 =
        milanPerson2.role ?? (role1 === 'groom' ? 'bride' : 'groom');

      const h1 = buildProfileInputHash(p1Resolved.profile, ENGINE_VERSION, tzVer);
      const h2 = buildProfileInputHash(p2Resolved.profile, ENGINE_VERSION, tzVer);
      const pairCacheKey = [
        'v1',
        calcSettings.ayanamsa,
        calcSettings.nodeMode,
        `${role1}:${h1}`,
        `${role2}:${h2}`,
        JSON.stringify(milanSettings),
        ENGINE_VERSION,
        tzVer,
      ].join('|');

      const cachedPair = milanHistory.find(e => e.cacheKey === pairCacheKey);
      if (cachedPair) {
        const elapsed = Date.now() - startedMs;
        setLastMilanPerf({ totalMs: elapsed, mode: 'cached-pair' });
        console.log(
          `[MilanPerf] mode=cached-pair total_ms=${elapsed} key=${pairCacheKey.slice(0, 32)}`,
        );
        setMilanResult(cachedPair.result);
        return cachedPair.result;
      }

      // Note: Native engine serializes via g_engine_mutex so calls run sequentially
      const d1 = await computeMinimalMilanChartData(p1Resolved.profile, {
        cachedBundle: p1Resolved.cachedBundle,
      });
      const d2 = await computeMinimalMilanChartData(p2Resolved.profile, {
        cachedBundle: p2Resolved.cachedBundle,
      });

      const res = computeKundliMilan({
        person1Name: p1Resolved.profile.name,
        person1Planets: d1.planets,
        person1LagnaSignIdx: d1.lagnaSignIndex,
        person1Role: role1,
        person1Confidence: p1Resolved.profile.birthTimeConfidence,
        person1UncertaintyMinutes: p1Resolved.profile.birthTimeUncertaintyMinutes,
        person1D1LagnaMargin: d1.d1LagnaMargin,
        person1ActiveMdEndJd: d1.activeMdEndJd,
        person2Name: p2Resolved.profile.name,
        person2Planets: d2.planets,
        person2LagnaSignIdx: d2.lagnaSignIndex,
        person2Role: role2,
        person2Confidence: p2Resolved.profile.birthTimeConfidence,
        person2UncertaintyMinutes: p2Resolved.profile.birthTimeUncertaintyMinutes,
        person2D1LagnaMargin: d2.d1LagnaMargin,
        person2ActiveMdEndJd: d2.activeMdEndJd,
        ayanamsa: d1.ayanamsa,
        nodeMode: d1.nodeMode,
        engineVersion: d1.engineVersion,
        tzdataVersion: d1.tzdataVersion,
        ephemModeUsed: d1.ephemModeUsed,
        settings: milanSettings,
      });

      const updatedHistory = saveMilanComparison(pairCacheKey, res);
      setMilanHistory(updatedHistory);
      setMilanResult(res);

      const elapsed = Date.now() - startedMs;
      const mode =
        d1.fromBundleCache && d2.fromBundleCache
          ? 'saved-bundles'
          : 'uncached-manual';
      setLastMilanPerf({ totalMs: elapsed, mode });
      console.log(
        `[MilanPerf] mode=${mode} total_ms=${elapsed} cached1=${d1.fromBundleCache} cached2=${d2.fromBundleCache}`,
      );
      return res;
    } finally {
      setIsComparingMilan(false);
    }
  }, [milanPerson1, milanPerson2, milanSettings, milanHistory, profiles, bundlesByProfile, calcSettings]);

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
    setTodayPanchanga(null);
    setMilanResult(null);
    setMilanHistory([]);
    setLastMilanPerf(null);
    setMilanPerson1(EMPTY_MILAN_PERSON('groom'));
    setMilanPerson2(EMPTY_MILAN_PERSON('bride'));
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
    milanPerson1,
    milanPerson2,
    milanSettings,
    updateMilanSettings,
    updateMilanPerson,
    selectMilanSavedProfile,
    swapMilanRoles,
    milanResult,
    milanHistory,
    deleteMilanHistoryEntry,
    selectMilanHistoryEntry,
    lastMilanPerf,
    isComparingMilan,
    compareMilan,
    notificationSettings,
    toggleNotificationSetting,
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
