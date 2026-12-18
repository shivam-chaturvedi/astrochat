import {
  BirthTimeConfidence,
  ComputedPanchanga,
  DashaTransitionItem,
  GocharaReport,
  TagTone,
} from './astro';
import { ChandrashtamaWindow, MoonBoundaryEvent } from '../engine/transitEvents';

export type HoroscopeCategoryId = 'career' | 'finance' | 'relationships' | 'health';
export type HoroscopeHorizon = 'day' | 'week' | 'month' | 'year';
export type HoroscopeWeekMode = 'iso_mon' | 'rolling_7d';
export type HoroscopeSlotId = 'A' | 'B' | 'C' | 'D';
export type HoroscopeStatusLabel =
  | 'Supportive'
  | 'Mixed'
  | 'Mindful'
  | 'Insufficient Data';
export type ConfidenceTier = 'high' | 'moderate' | 'low';

export interface ObserverLocation {
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
  isBirthplaceDefault: boolean;
}

export interface HoroscopeFactor {
  id: string;
  slot: HoroscopeSlotId;
  category: HoroscopeCategoryId;
  label: string;
  sourceRule: string;
  weight: number;
  tau: number;
  effect: number;
  available: boolean;
  subGroup?: 'fast' | 'slow';
  detail: string;
  periodSpanLabel?: string;
}

export interface HoroscopeCategoryReport {
  id: HoroscopeCategoryId;
  title: string;
  netScore: number | null;
  positiveMass: number;
  negativeMass: number;
  coverageRatio: number;
  statusLabel: HoroscopeStatusLabel;
  statusTone: TagTone;
  confidenceTier: ConfidenceTier;
  summaryText: string;
  factors: HoroscopeFactor[];
  highlights: string[];
  cautions: string[];
}

export interface PanchangaCautionSpan {
  kind: 'rikta' | 'amavasya' | 'vishti';
  label: string;
  startJd: number;
  endJd: number;
  startLocal: string;
  endLocal: string;
  crossesMidnight: boolean;
  daytimeOverlapMinutes: number;
  isHeadlineCaution: boolean;
}

export interface HoroscopeDailyPanchangaBlock {
  panchanga: ComputedPanchanga;
  solarDayStatus: 'astronomical' | 'polar_midnight_sun' | 'polar_night';
  sunriseFlags: 0 | 768;
  vedicDayStartJd: number;
  vedicDayEndJd: number;
  daytimeMidpointJd: number;
  moonShifts: MoonBoundaryEvent[];
  cautionSpans: PanchangaCautionSpan[];
  headlineCautions: PanchangaCautionSpan[];
  minOverlapMinutesApplied: number;
}

export interface HoroscopeSolarReturnCard {
  solarReturnYear: number;
  startLocal: string;
  endLocal: string;
  varshaLagnaSign: string;
  munthaSign: string;
  munthaHouse: number;
  lagnaReliable: boolean;
  warning?: string;
}

export interface HoroscopeOverviewReport {
  schemaVersion: number;
  cacheKey: string;
  profileId: string;
  horizon: HoroscopeHorizon;
  weekMode: HoroscopeWeekMode;
  periodKey: string;
  periodLabel: string;
  periodStartJd: number;
  periodEndJd: number;
  computedAtIso: string;
  observer: ObserverLocation;
  sunriseFlags: 0 | 768;
  minPanchangaOverlapMinutes: number;
  engineVersion: string;
  tzdataVersion: string;
  ephemModeUsed: string;
  birthTimeConfidence: BirthTimeConfidence;
  birthTimeUncertaintyMinutes: number;
  uncertaintyWarnings: string[];
  activeDashaLabel: string;
  overallScore: number | null;
  overallStatus: HoroscopeStatusLabel;
  overallTone: TagTone;
  overallConfidence: ConfidenceTier;
  overallSummary: string;
  categories: Record<HoroscopeCategoryId, HoroscopeCategoryReport>;
  dailyPanchanga?: HoroscopeDailyPanchangaBlock;
  tarabala?: GocharaReport['tarabala'];
  chandrabala?: GocharaReport['chandrabala'];
  saturnPhase?: GocharaReport['saturnPhase'];
  dayHighlights?: {
    bestDays: Array<{ dateStr: string; label: string; score: number }>;
    carefulDays: Array<{ dateStr: string; label: string; note: string }>;
    chandrashtamaWindows: ChandrashtamaWindow[];
  };
  monthBreakdown?: Array<{
    monthIndex: number;
    label: string;
    score: number | null;
    status: HoroscopeStatusLabel;
  }>;
  retrogradeSpells?: Array<{
    planet: string;
    startLocal: string;
    endLocal: string;
  }>;
  upcomingIngresses: DashaTransitionItem[];
  upcomingStations: DashaTransitionItem[];
  doubleTransitHighlights?: string[];
  solarReturnCards?: HoroscopeSolarReturnCard[];
  disclaimer: string;
}

export interface HoroscopeCacheEntry {
  schemaVersion: number;
  cacheKey: string;
  report: HoroscopeOverviewReport;
  savedAtIso: string;
  lastAccessedAtMs: number;
}
