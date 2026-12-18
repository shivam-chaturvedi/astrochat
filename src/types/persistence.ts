import {
  AyanamsaSystem,
  BirthTimeConfidence,
  HouseSystem,
  NodeMode,
  TagTone,
} from './astro';
import { PredictionCategoryId } from './prediction';
import { ThemePreference } from '../theme/tokens';
import { HoroscopeWeekMode } from './horoscope';
import { RootTabParamList } from './navigation';

export interface PersistedKundliSource {
  id: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD canonical OR display parsed to YYYY-MM-DD on write
  timeOfBirth: string; // HH:MM:SS
  birthplaceName: string;
  region: string;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  timezoneIana: string;
  birthTimeConfidence: BirthTimeConfidence;
  birthTimeUncertaintyMin: number;
  manualUtcOffsetMin: number | null;
  dstFold: 0 | 1;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  weekMode: HoroscopeWeekMode;
  useAstronomicalSunrise: boolean;
  minPanchangaOverlapMin: 0 | 60;
  themePreference: ThemePreference;
  dailyHoroscope: boolean;
  dashaTransitions: boolean;
  planetaryTransits: boolean;
  significantPeriods: boolean;
  otherChartEvents: boolean;
  quietHoursStartMin: number;
  quietHoursEndMin: number;
  updatedAt: number;
}

export interface PersistedMilanPartner {
  comparisonId: string;
  slot: 1 | 2;
  role: 'groom' | 'bride';
  profileId: string | null;
  name: string;
  dateOfBirth: string;
  timeOfBirth: string;
  birthplaceName: string;
  region: string;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  timezoneIana: string;
  birthTimeConfidence: BirthTimeConfidence;
  birthTimeUncertaintyMin: number;
  manualUtcOffsetMin: number | null;
  dstFold: 0 | 1;
}

export interface PersistedMilanComparison {
  id: string;
  cacheKey: string;
  ayanamsa: AyanamsaSystem;
  nodeMode: NodeMode;
  houseSystem: HouseSystem;
  symmetricMode: boolean;
  vashyaVariant: 'astroyogi' | 'saravali';
  bhakootStrictD9: boolean;
  nadiLenientPada: boolean;
  includeHouse2InKuja: boolean;
  rawTotalScore: number;
  adjustedTotalScore: number;
  maxScore: number;
  verdictLabel: string;
  verdictTone: TagTone;
  createdAt: number;
  updatedAt: number;
  partners: [PersistedMilanPartner, PersistedMilanPartner];
  profileUpdated?: boolean;
}

export interface PersistedConversationRecord {
  id: string;
  profileId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  lastCategories: PredictionCategoryId[];
}

export interface PersistedMessageRecord {
  id: string;
  conversationId: string;
  profileId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  messageType: 'text' | 'prediction_report' | 'insufficient_data' | 'error';
  targetDateIso: string | null;
  seq: number;
  createdAt: number;
  queryCategories: PredictionCategoryId[];
}

export type NotificationType =
  | 'daily_horoscope'
  | 'dasha_transition'
  | 'planetary_transit'
  | 'significant_period'
  | 'other_chart_event'
  | 'system';

export type NotificationDeliveryStatus =
  | 'pending'
  | 'scheduled'
  | 'delivered'
  | 'cancelled'
  | 'failed';

export interface NotificationRecord {
  id: string;
  profileId: string | null;
  notificationType: NotificationType;
  title: string;
  body: string;
  targetTab: keyof RootTabParamList | null;
  targetProfileId: string | null;
  targetDateIso: string | null;
  targetEventJd: number | null;
  dedupeKey: string;
  scheduledAt: number | null;
  deliveredAt: number | null;
  deliveryStatus: NotificationDeliveryStatus;
  isRead: boolean;
  readAt: number | null;
  createdAt: number;
}

export type DatabaseRecoveryReason =
  | 'DB_VERSION_NEWER_THAN_APP'
  | 'MIGRATION_CHECKSUM_MISMATCH'
  | 'SCHEMA_BASELINE_MISMATCH'
  | 'MIGRATION_FAILED'
  | 'DB_INIT_FAILED';

export interface DatabaseBootstrapResult {
  status: 'ready' | 'recovered_corrupt' | 'dev_reset' | 'recovery_required';
  schemaVersion: number;
  recoveryReason?: DatabaseRecoveryReason;
  recoveryDetail?: string;
}
