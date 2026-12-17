import {
  CalculationSettings,
  ChatMessage,
  ComputedKundliBundle,
  HoroscopeBundle,
  KundliProfile,
  NotificationSettings,
} from '../types/astro';
import { execUserStorageOp } from './nativeEngine';

const NS_META = 'meta';
const NS_CACHE = 'kundli_cache';
const NS_CHAT = 'chat';
const NS_HOROSCOPE = 'horoscope';

const KEY_PROFILES = 'profiles_list';
const KEY_ACTIVE_PROFILE = 'active_profile_id';
const KEY_NOTIF = 'notification_settings';
const KEY_SETTINGS = 'calc_settings';
const KEY_MIGRATION = 'v2_clean_slate';

function safeParse<T>(raw: string, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as T | null | undefined;
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

export function loadPersistedProfiles(): KundliProfile[] {
  const raw = execUserStorageOp('get', NS_META, KEY_PROFILES);
  const parsed = safeParse<KundliProfile[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function savePersistedProfiles(profiles: KundliProfile[]): void {
  execUserStorageOp('set', NS_META, KEY_PROFILES, JSON.stringify(profiles));
}

export function loadActiveProfileId(): string | null {
  const raw = execUserStorageOp('get', NS_META, KEY_ACTIVE_PROFILE);
  return raw || null;
}

export function saveActiveProfileId(profileId: string | null): void {
  if (!profileId) {
    execUserStorageOp('del', NS_META, KEY_ACTIVE_PROFILE);
    return;
  }
  execUserStorageOp('set', NS_META, KEY_ACTIVE_PROFILE, profileId);
}

export function loadCalcSettings(): CalculationSettings {
  const raw = execUserStorageOp('get', NS_META, KEY_SETTINGS);
  return safeParse<CalculationSettings>(raw, {
    ayanamsa: 'lahiri',
    nodeMode: 'mean',
    houseSystem: 'whole_sign',
  });
}

export function saveCalcSettings(settings: CalculationSettings): void {
  execUserStorageOp('set', NS_META, KEY_SETTINGS, JSON.stringify(settings));
}

export function loadNotificationSettings(
  fallback: NotificationSettings,
): NotificationSettings {
  const raw = execUserStorageOp('get', NS_META, KEY_NOTIF);
  return safeParse<NotificationSettings>(raw, fallback);
}

export function saveNotificationSettings(settings: NotificationSettings): void {
  execUserStorageOp('set', NS_META, KEY_NOTIF, JSON.stringify(settings));
}

export function loadCachedKundliBundle(
  profileId: string,
  expectedInputHash: string,
): ComputedKundliBundle | null {
  const raw = execUserStorageOp('get', NS_CACHE, profileId);
  const parsed = safeParse<ComputedKundliBundle | null>(raw, null);
  if (!parsed) return null;
  if (parsed.inputHash !== expectedInputHash) return null;
  return parsed;
}

export function saveCachedKundliBundle(bundle: ComputedKundliBundle): void {
  execUserStorageOp('set', NS_CACHE, bundle.profileId, JSON.stringify(bundle));
}

export function invalidateCachedKundliBundle(profileId: string): void {
  execUserStorageOp('del', NS_CACHE, profileId);
}

export function loadChatHistory(profileId: string): ChatMessage[] {
  const raw = execUserStorageOp('get', NS_CHAT, profileId);
  return safeParse<ChatMessage[]>(raw, []);
}

export function saveChatHistory(profileId: string, messages: ChatMessage[]): void {
  execUserStorageOp('set', NS_CHAT, profileId, JSON.stringify(messages));
}

export function loadCachedHoroscope(cacheKey: string): HoroscopeBundle | null {
  const raw = execUserStorageOp('get', NS_HOROSCOPE, cacheKey);
  return safeParse<HoroscopeBundle | null>(raw, null);
}

export function saveCachedHoroscope(
  cacheKey: string,
  bundle: HoroscopeBundle,
): void {
  execUserStorageOp('set', NS_HOROSCOPE, cacheKey, JSON.stringify(bundle));
}

export function ensureCleanStorageInit(): void {
  const flag = execUserStorageOp('get', NS_META, KEY_MIGRATION);
  if (!flag) {
    execUserStorageOp('set', NS_META, KEY_MIGRATION, '1');
  }
}

export function exportAllUserDataJson(): string {
  const profiles = loadPersistedProfiles();
  const activeProfileId = loadActiveProfileId();
  const settings = loadCalcSettings();
  const chats: Record<string, ChatMessage[]> = {};
  for (const p of profiles) {
    chats[p.id] = loadChatHistory(p.id);
  }
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      profiles,
      activeProfileId,
      settings,
      chats,
    },
    null,
    2,
  );
}

export function purgeAllUserData(): void {
  execUserStorageOp('purge_all', NS_META, 'all');
}
