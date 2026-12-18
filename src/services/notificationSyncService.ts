import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import {
  cancelPendingByType,
  cancelPendingForCalcChange,
  cancelPendingForProfile,
  capDeliveredForProfile,
  expirePreviousDailyNotifications,
  pruneDeliveredOlderThan,
  upsertNotificationByDedupeKey,
} from '../db/repositories/notificationRepository';
import { AppSettings } from '../types/persistence';
import { ComputedKundliBundle, GocharaReport, KundliProfile } from '../types/astro';
import { HoroscopeOverviewReport } from '../types/horoscope';
import { normalizeDisplayText } from '../utils/textNormalizer';

let permissionPromptedThisSession = false;

interface AstroLocalNotificationsNative {
  canPostNotifications?: () => Promise<boolean>;
  postNotification?: (title: string, body: string, tag: string) => Promise<boolean>;
}

function getLocalNotifModule(): AstroLocalNotificationsNative | null {
  return (
    (NativeModules?.AstroLocalNotifications as AstroLocalNotificationsNative | undefined) ??
    null
  );
}

function isWithinQuietHours(startMin: number, endMin: number, nowDate = new Date()): boolean {
  const curMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Spans midnight (e.g. 22:00 to 07:00)
  return curMin >= startMin || curMin < endMin;
}

export async function requestNotificationPermissionIfNeeded(
  settings: AppSettings,
): Promise<boolean> {
  const anyEnabled =
    settings.dailyHoroscope ||
    settings.dashaTransitions ||
    settings.planetaryTransits ||
    settings.significantPeriods;
  if (!anyEnabled) return false;
  if (Platform.OS !== 'android') return false;

  const nativeMod = getLocalNotifModule();
  if (nativeMod?.canPostNotifications) {
    try {
      const alreadyGranted = await nativeMod.canPostNotifications();
      if (alreadyGranted) return true;
    } catch {
      // Fall through to permission request
    }
  }

  const androidVersion = typeof Platform.Version === 'number'
    ? Platform.Version
    : parseInt(String(Platform.Version ?? '0'), 10);
  if (androidVersion < 33 || permissionPromptedThisSession) {
    return false;
  }
  permissionPromptedThisSession = true;

  try {
    const postPerm =
      (PermissionsAndroid.PERMISSIONS as Record<string, string>).POST_NOTIFICATIONS ??
      'android.permission.POST_NOTIFICATIONS';
    const res = await PermissionsAndroid.request(postPerm as never);
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

async function dispatchSystemNotificationIfAllowed(
  title: string,
  body: string,
  tag: string,
  settings: AppSettings,
): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (isWithinQuietHours(settings.quietHoursStartMin, settings.quietHoursEndMin)) {
    return;
  }
  const nativeMod = getLocalNotifModule();
  if (!nativeMod?.postNotification) return;
  try {
    await nativeMod.postNotification(title, body, tag);
  } catch {
    // Ignore OS dispatch failure gracefully; in-app inbox still records item
  }
}

/**
 * Generates concise, strictly period- and transit-driven alerts (never static
 * boilerplate and never 8-10 stale items) capped cleanly to at most 3 per profile
 * and 6 overall, dispatching high-signal updates to Android Notifications when granted.
 */
export async function syncNotificationsForActiveProfile(params: {
  profile: KundliProfile | null;
  bundle: ComputedKundliBundle | null;
  gochara: GocharaReport | null;
  dailyReport?: HoroscopeOverviewReport | null;
  settings: AppSettings;
}): Promise<void> {
  const { profile, bundle, gochara, dailyReport, settings } = params;
  if (!profile || !bundle) return;

  const now = Date.now();
  const todayIso = new Date(now).toISOString().slice(0, 10);

  await expirePreviousDailyNotifications(profile.id, todayIso);

  let grantedForOsPush = false;
  if (Platform.OS === 'android') {
    grantedForOsPush = await requestNotificationPermissionIfNeeded(settings);
  }

  let postedThisSync = false;

  // Priority 1: Active Dasha shift within <= 30 days
  if (settings.dashaTransitions && bundle.upcomingDashaTransitions.length > 0) {
    const nextTransition = bundle.upcomingDashaTransitions[0];
    if (nextTransition.daysUntil <= 30) {
      const title = normalizeDisplayText(
        `${nextTransition.title} (${profile.name})`,
      );
      const body = normalizeDisplayText(
        `Starts ${nextTransition.dateLabel} (in ${nextTransition.daysUntil} days). Tap to review Dasha periods.`,
      );
      const res = await upsertNotificationByDedupeKey({
        profileId: profile.id,
        notificationType: 'dasha_transition',
        title,
        body,
        targetTab: 'KundliTab',
        targetProfileId: profile.id,
        targetDateIso: todayIso,
        targetEventJd: nextTransition.jd,
        dedupeKey: `dasha_transition:${profile.id}:${nextTransition.id}:${Math.round(nextTransition.jd)}`,
        scheduledAt: now,
        deliveredAt: now,
        deliveryStatus: 'delivered',
      });
      if (res.inserted && grantedForOsPush && !postedThisSync) {
        await dispatchSystemNotificationIfAllowed(
          title,
          body,
          res.record.dedupeKey,
          settings,
        );
        postedThisSync = true;
      }
    }
  } else if (!settings.dashaTransitions) {
    await cancelPendingByType('dasha_transition');
  }

  // Priority 2: Slow planet ingress within <= 21 days or active Sade Sati / Ashtama phase
  if (
    settings.planetaryTransits &&
    gochara &&
    gochara.upcomingIngresses &&
    gochara.upcomingIngresses.length > 0
  ) {
    const nextIngress = gochara.upcomingIngresses[0];
    if (nextIngress.daysUntil <= 21) {
      const title = normalizeDisplayText(
        `${nextIngress.title} (${profile.name})`,
      );
      const body = normalizeDisplayText(
        `${nextIngress.dateLabel} (${nextIngress.daysUntil}d): ${nextIngress.subtitle || `Gochara from ${profile.moonSign || 'natal Moon'}.`}`,
      );
      const res = await upsertNotificationByDedupeKey({
        profileId: profile.id,
        notificationType: 'planetary_transit',
        title,
        body,
        targetTab: 'HoroscopeTab',
        targetProfileId: profile.id,
        targetDateIso: todayIso,
        targetEventJd: nextIngress.jd,
        dedupeKey: `planetary_transit:${profile.id}:${nextIngress.id}:${Math.round(nextIngress.jd)}`,
        scheduledAt: now,
        deliveredAt: now,
        deliveryStatus: 'delivered',
      });
      if (res.inserted && grantedForOsPush && !postedThisSync) {
        await dispatchSystemNotificationIfAllowed(
          title,
          body,
          res.record.dedupeKey,
          settings,
        );
        postedThisSync = true;
      }
    }
  } else if (!settings.planetaryTransits) {
    await cancelPendingByType('planetary_transit');
  }

  if (settings.significantPeriods && gochara?.sadeSati.active) {
    const satPhase = gochara.sadeSati.phase;
    const title = normalizeDisplayText(
      `Saturn ${satPhase} phase (${profile.moonSign || 'Moon'})`,
    );
    const body = normalizeDisplayText(gochara.sadeSati.summary);
    const res = await upsertNotificationByDedupeKey({
      profileId: profile.id,
      notificationType: 'significant_period',
      title,
      body,
      targetTab: 'HoroscopeTab',
      targetProfileId: profile.id,
      targetDateIso: todayIso,
      targetEventJd: null,
      dedupeKey: `significant_period:${profile.id}:${satPhase}:${gochara.sadeSati.saturnSign}:${todayIso.slice(0, 7)}`,
      scheduledAt: now,
      deliveredAt: now,
      deliveryStatus: 'delivered',
    });
    if (res.inserted && grantedForOsPush && !postedThisSync) {
      await dispatchSystemNotificationIfAllowed(
        title,
        body,
        res.record.dedupeKey,
        settings,
      );
      postedThisSync = true;
    }
  } else if (!settings.significantPeriods) {
    await cancelPendingByType('significant_period');
  }

  // Priority 3: Dynamic period + Moon + Chandrabala daily summary (only once live periods/gochara exist)
  if (settings.dailyHoroscope && (dailyReport || gochara)) {
    const periodTag = `${bundle.activeMahadashaPlanet}-${bundle.activeAntardashaPlanet} Dasha`;
    const moonInfo = gochara?.chandrabala
      ? `Moon H${gochara.chandrabala.houseFromNatalMoon} (${gochara.chandrabala.transitMoonSign})`
      : `${profile.moonSign || 'Birth chart'} Lagna ${bundle.lagnaSign}`;
    const body = normalizeDisplayText(
      dailyReport
        ? `${dailyReport.overallStatus} (${periodTag}, ${moonInfo}): ${dailyReport.overallSummary}`
        : `${periodTag} · ${moonInfo}. ${gochara?.tarabala?.taraName ?? 'Tarabala'} day pacing for ${profile.name}.`,
    );
    const title = normalizeDisplayText(`${profile.name}: ${periodTag}`);
    const res = await upsertNotificationByDedupeKey({
      profileId: profile.id,
      notificationType: 'daily_horoscope',
      title,
      body,
      targetTab: 'HoroscopeTab',
      targetProfileId: profile.id,
      targetDateIso: todayIso,
      targetEventJd: null,
      dedupeKey: `daily_horoscope:${profile.id}:${todayIso}:${periodTag}:${gochara?.chandrabala?.transitMoonSign ?? ''}:${bundle.inputHash}`,
      scheduledAt: now,
      deliveredAt: now,
      deliveryStatus: 'delivered',
    });
    if (res.inserted && grantedForOsPush && !postedThisSync) {
      await dispatchSystemNotificationIfAllowed(
        title,
        body,
        res.record.dedupeKey,
        settings,
      );
    }
  } else if (!settings.dailyHoroscope) {
    await cancelPendingByType('daily_horoscope');
  }

  // Keep notification list crisp and bounded: max 3 per profile, max 6 total
  await capDeliveredForProfile(profile.id, 3);
  await pruneDeliveredOlderThan(30, 6);
}

export async function invalidatePendingNotificationsForProfile(
  profileId: string,
): Promise<void> {
  await cancelPendingForProfile(profileId);
}

export async function invalidatePendingNotificationsForCalculationChange(): Promise<void> {
  await cancelPendingForCalcChange();
}
