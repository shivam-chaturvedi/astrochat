import {
  NAKSHATRAS,
  NITYA_YOGA_NAMES,
  TITHI_NAMES,
  VARA_LORDS,
  VARA_NAMES,
} from '../data/astroConstants';
import { ComputedPanchanga } from '../types/astro';
import { formatJdInOffset } from '../utils/timeNormalization';
import { nakshatraOf, norm360 } from './core';

const MOVABLE_KARANAS = [
  'Bava',
  'Balava',
  'Kaulava',
  'Taitila',
  'Gara',
  'Vanija',
  'Vishti (Bhadra)',
];

function karanaNameFromIndex(karanaIdx: number): string {
  // karanaIdx in 0..59
  if (karanaIdx === 0) return 'Kimstughna';
  if (karanaIdx >= 57) {
    if (karanaIdx === 57) return 'Shakuni';
    if (karanaIdx === 58) return 'Chatushpada';
    return 'Nagava';
  }
  return MOVABLE_KARANAS[(karanaIdx - 1) % 7];
}

function segmentRangeLabel(startJd: number, endJd: number, offsetMin: number): string {
  return `${formatJdInOffset(startJd, offsetMin, 'time')} to ${formatJdInOffset(endJd, offsetMin, 'time')}`;
}

export function buildComputedPanchanga(params: {
  jdUt1: number;
  offsetMin: number;
  locationLabel: string;
  sunLonSidereal: number;
  moonLonSidereal: number;
  prevSunriseJd: number;
  sunriseJd: number;
  sunsetJd: number;
  nextSunriseJd: number;
  moonriseJd: number;
  moonsetJd: number;
  crossingJds: number[]; // [tithiEnd, nakEnd, yogaEnd, karanaEnd]
  polarMode?: 'legacy' | 'explicit';
  polarConditionHint?: 'polar_midnight_sun' | 'polar_night';
}): ComputedPanchanga {
  const {
    jdUt1,
    offsetMin,
    locationLabel,
    sunLonSidereal,
    moonLonSidereal,
    prevSunriseJd,
    sunriseJd,
    sunsetJd,
    nextSunriseJd,
    moonriseJd,
    moonsetJd,
    crossingJds,
    polarMode = 'legacy',
    polarConditionHint = 'polar_night',
  } = params;

  const hasAstronomicalSun =
    Number.isFinite(sunriseJd) &&
    Number.isFinite(sunsetJd) &&
    sunsetJd > sunriseJd;
  const solarDayStatus: ComputedPanchanga['solarDayStatus'] = hasAstronomicalSun
    ? 'astronomical'
    : polarConditionHint;

  // Determine Vara anchored on Vedic Sunrise day (if current JD < today's sunrise, use previous sunrise day)
  const effectiveSunrise = Number.isFinite(sunriseJd)
    ? jdUt1 < sunriseJd && Number.isFinite(prevSunriseJd)
      ? prevSunriseJd
      : sunriseJd
    : jdUt1;

  // Local weekday of sunrise (JD 0 = Monday Jan 1, 4713 BC; JD + 1.5 + offset days % 7 -> 0=Sun..6=Sat)
  const localDay = Math.floor(effectiveSunrise + 0.5 + offsetMin / 1440);
  const weekdayIdx = ((localDay + 1) % 7 + 7) % 7;

  const moonSunDiff = norm360(moonLonSidereal - sunLonSidereal);
  const tithiIdx = Math.floor(moonSunDiff / 12) % 30;
  const paksha: 'Shukla' | 'Krishna' = tithiIdx < 15 ? 'Shukla' : 'Krishna';

  const nak = nakshatraOf(moonLonSidereal);
  const yogaSum = norm360(sunLonSidereal + moonLonSidereal);
  const yogaIdx = Math.floor(yogaSum / (360 / 27)) % 27;
  const karanaIdx = Math.floor(moonSunDiff / 6) % 60;

  const [tithiEndJd, nakEndJd, yogaEndJd, karanaEndJd] = crossingJds;

  // Daytime 8-fold Muhurtas (Rahu Kaal / Yamaganda / Gulika) strictly between sunrise and sunset
  const dayLen = hasAstronomicalSun ? sunsetJd - sunriseJd : 0.5;
  const refRise = Number.isFinite(sunriseJd) ? sunriseJd : Math.floor(jdUt1) + 0.25;
  const eighth = dayLen / 8;

  // Weekday (0=Sun..6=Sat) 1-based slot indices for Rahu, Yamaganda, Gulika:
  const rahuSlot = [8, 2, 7, 5, 6, 4, 3][weekdayIdx] - 1;
  const yamaSlot = [5, 4, 3, 2, 1, 7, 6][weekdayIdx] - 1;
  const gulikaSlot = [7, 6, 5, 4, 3, 2, 1][weekdayIdx] - 1;

  const abhijitStart = refRise + dayLen * (7 / 15);
  const abhijitEnd = refRise + dayLen * (8 / 15);

  const isExplicitPolar = polarMode === 'explicit' && !hasAstronomicalSun;
  const polarLabel = 'N/A (Polar Day/Night)';

  // Illumination % from Moon-Sun elongation: (1 - cos(theta)) / 2
  const lunarPhasePct = Math.round(
    ((1 - Math.cos((moonSunDiff * Math.PI) / 180)) / 2) * 100,
  );

  return {
    dateLabel: formatJdInOffset(jdUt1, offsetMin, 'date'),
    locationLabel,
    vara: VARA_NAMES[weekdayIdx],
    varaLord: VARA_LORDS[weekdayIdx],
    tithi: {
      name: TITHI_NAMES[tithiIdx],
      index: tithiIdx + 1,
      paksha,
      endTimeLabel: formatJdInOffset(tithiEndJd, offsetMin, 'time'),
      endJd: tithiEndJd,
    },
    nakshatra: {
      name: NAKSHATRAS[nak.index],
      index: nak.index + 1,
      pada: nak.pada,
      endTimeLabel: formatJdInOffset(nakEndJd, offsetMin, 'time'),
      endJd: nakEndJd,
      meta: `Lord: ${nak.lord}`,
    },
    yoga: {
      name: NITYA_YOGA_NAMES[yogaIdx],
      index: yogaIdx + 1,
      endTimeLabel: formatJdInOffset(yogaEndJd, offsetMin, 'time'),
      endJd: yogaEndJd,
    },
    karana: {
      name: karanaNameFromIndex(karanaIdx),
      index: karanaIdx + 1,
      endTimeLabel: formatJdInOffset(karanaEndJd, offsetMin, 'time'),
      endJd: karanaEndJd,
    },
    sunrise: isExplicitPolar
      ? polarLabel
      : formatJdInOffset(sunriseJd, offsetMin, 'time'),
    sunset: isExplicitPolar
      ? polarLabel
      : formatJdInOffset(sunsetJd, offsetMin, 'time'),
    moonrise: formatJdInOffset(moonriseJd, offsetMin, 'time'),
    moonset: formatJdInOffset(moonsetJd, offsetMin, 'time'),
    rahuKaal: isExplicitPolar
      ? 'N/A'
      : segmentRangeLabel(
          refRise + rahuSlot * eighth,
          refRise + (rahuSlot + 1) * eighth,
          offsetMin,
        ),
    yamaganda: isExplicitPolar
      ? 'N/A'
      : segmentRangeLabel(
          refRise + yamaSlot * eighth,
          refRise + (yamaSlot + 1) * eighth,
          offsetMin,
        ),
    gulika: isExplicitPolar
      ? 'N/A'
      : segmentRangeLabel(
          refRise + gulikaSlot * eighth,
          refRise + (gulikaSlot + 1) * eighth,
          offsetMin,
        ),
    abhijitMuhurta: isExplicitPolar
      ? 'N/A'
      : weekdayIdx === 3
        ? 'Avoided (Wednesday)'
        : segmentRangeLabel(abhijitStart, abhijitEnd, offsetMin),
    lunarPhasePct,
    sunriseJd: Number.isFinite(sunriseJd) ? sunriseJd : undefined,
    sunsetJd: Number.isFinite(sunsetJd) ? sunsetJd : undefined,
    nextSunriseJd: Number.isFinite(nextSunriseJd) ? nextSunriseJd : undefined,
    solarDayStatus,
  };
}
