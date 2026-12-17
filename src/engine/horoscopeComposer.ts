import {
  ComputedKundliBundle,
  ComputedPanchanga,
  HoroscopeBundle,
  HoroscopeCategoryItem,
  HoroscopePeriod,
  TagTone,
} from '../types/astro';
import { computeGocharaReport } from './gochara';
import { buildComputedPanchanga } from './panchanga';
import {
  computeBirthBatch,
  findPanchangaCrossings,
} from '../services/nativeEngine';
import {
  loadCachedHoroscope,
  saveCachedHoroscope,
} from '../services/profileStorage';
import { signName } from './core';

const LUCKY_COLORS_BY_SIGN = [
  'Crimson & Coral',
  'Warm Ivory',
  'Emerald Green',
  'Pearl White',
  'Saffron Gold',
  'Sage & Mint',
  'Pastel Blue',
  'Deep Maroon',
  'Ochre Yellow',
  'Slate & Navy',
  'Teal Indigo',
  'Turmeric Yellow',
];

function toneFromBool(good: boolean): { label: string; tone: TagTone } {
  return good
    ? { label: 'Favorable', tone: 'good' }
    : { label: 'Measured', tone: 'warn' };
}

export async function generateLiveHoroscopeBundle(params: {
  bundle: ComputedKundliBundle;
  period: HoroscopePeriod;
  latitude: number;
  longitude: number;
  timezone: string;
  locationLabel: string;
  bypassCache?: boolean;
}): Promise<HoroscopeBundle> {
  const { bundle, period, latitude, longitude, timezone, locationLabel } = params;
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const dateKey = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const moonPlanet = bundle.planets.find(p => p.name === 'Moon');
  const moonSignIdx = moonPlanet?.signIndex ?? 0;
  const moonSign = signName(moonSignIdx);
  const moonNakIdx = Math.floor(((moonPlanet?.lon ?? 0) % 360) / (360 / 27)) % 27;

  const cacheKey = `${dateKey}|${period}|${moonSign}|${bundle.inputHash}`;
  if (!params.bypassCache) {
    const cached = loadCachedHoroscope(cacheKey);
    if (cached) return cached;
  }

  // 1. Live Panchanga for today at user's location
  const todayRaw = await computeBirthBatch({
    year: y,
    month: m,
    day: d,
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: 0,
    ianaTimezone: timezone,
    hasManualOffset: false,
    manualOffsetMinutes: 0,
    dstFold: 0,
    latitude,
    longitude,
    altitudeMeters: 0,
    ayanamsa: 'lahiri',
    nodeMode: 'mean',
    houseSystem: 80,
    sunriseFlags: 768,
    ephemModeReq: 1,
    includeSensitivityScan: false,
  });
  const jdToday = todayRaw[0];
  const offsetMin = Math.round(todayRaw[4]);
  const crossings = await findPanchangaCrossings(jdToday, 'lahiri');
  const sunLonToday = todayRaw[14];
  const moonLonToday = todayRaw[14 + 4];
  const panchangaToday: ComputedPanchanga = buildComputedPanchanga({
    jdUt1: jdToday,
    offsetMin,
    locationLabel,
    sunLonSidereal: sunLonToday,
    moonLonSidereal: moonLonToday,
    prevSunriseJd: todayRaw[76],
    sunriseJd: todayRaw[77],
    sunsetJd: todayRaw[78],
    nextSunriseJd: todayRaw[79],
    moonriseJd: todayRaw[80],
    moonsetJd: todayRaw[81],
    crossingJds: crossings,
  });

  // 2. Live Gochara transits vs natal chart
  const gochara = await computeGocharaReport({
    natalMoonSignIdx: moonSignIdx,
    natalMoonNakIdx: moonNakIdx,
    natalLagnaSignIdx: bundle.lagnaSignIndex,
    ayanamsa: 'lahiri',
    nodeMode: 'mean',
    latitude,
    longitude,
    offsetMin,
    refDate: now,
    includeSlowIngresses: true,
  });

  const byPlanet = new Map(gochara.transits.map(t => [t.planet, t]));
  const trSun = byPlanet.get('Sun');
  const trMars = byPlanet.get('Mars');
  const trMerc = byPlanet.get('Mercury');
  const trJup = byPlanet.get('Jupiter');
  const trVen = byPlanet.get('Venus');
  const trSat = byPlanet.get('Saturn');

  const mdLord = bundle.activeMahadashaPlanet;
  const adLord = bundle.activeAntardashaPlanet;

  // Score balance across 4 pillars
  const goodCount = gochara.transits.filter(t => t.effectTone === 'good').length;
  const overallGood =
    goodCount >= 3 || (gochara.tarabala.favorable && gochara.chandrabala.favorable);
  const overallTagLabel = overallGood ? 'Constructive' : 'Mindful';
  const overallTagTone: TagTone = overallGood ? 'good' : 'warn';

  const periodFrame =
    period === 'Daily'
      ? `Today carries ${panchangaToday.tithi.name} (${panchangaToday.vara}) with ${gochara.tarabala.taraName} Tarabala.`
      : period === 'Weekly'
        ? `This week balances ${trMars?.currentSign ?? 'Mars'} initiative with Moon transiting ${gochara.chandrabala.transitMoonSign}.`
        : period === 'Monthly'
          ? `This month Sun travels House ${trSun?.houseFromMoon ?? 1} and Venus highlights House ${trVen?.houseFromMoon ?? 1} from ${moonSign} Moon.`
          : `This year is anchored by Jupiter in House ${trJup?.houseFromMoon ?? 1} and Saturn in House ${trSat?.houseFromMoon ?? 1} from ${moonSign} Moon.`;

  const overviewHeadline = `${moonSign} Moon · ${mdLord}–${adLord} Dasha`;
  const overviewSummary = `${periodFrame} Your active ${mdLord} Mahadasha and ${adLord} Antardasha frame decisions around steady follow-through. ${gochara.sadeSati.summary}`;

  const careerTone = toneFromBool(
    (trJup?.effectTone === 'good' || trSun?.effectTone === 'good') &&
      trSat?.houseFromMoon !== 8,
  );
  const financeTone = toneFromBool(
    trJup?.houseFromMoon === 2 ||
      trJup?.houseFromMoon === 11 ||
      trVen?.effectTone === 'good',
  );
  const healthTone = toneFromBool(gochara.tarabala.favorable && trMars?.houseFromMoon !== 8);
  const loveTone = toneFromBool(trVen?.effectTone === 'good' || gochara.chandrabala.favorable);

  const categories: HoroscopeCategoryItem[] = [
    {
      id: 'career',
      icon: 'briefcase',
      title: 'Career & Work',
      tagLabel: careerTone.label,
      tagTone: careerTone.tone,
      headline: `Jupiter in H${trJup?.houseFromMoon ?? 1} & Sun in H${trSun?.houseFromMoon ?? 1} from Moon`,
      summary: `${mdLord} Mahadasha governs core focus while Sun transits ${trSun?.currentSign ?? '—'} (House ${trSun?.houseFromLagna ?? 1} from Lagna). Prioritize structured milestones and clear communication.`,
      factors: [
        { icon: 'briefcase', label: 'Jupiter Transit', value: `${trJup?.currentSign ?? '—'} (H${trJup?.houseFromMoon ?? 1})` },
        { icon: 'clock', label: 'Active Dasha', value: `${mdLord} – ${adLord}` },
        { icon: 'orbit', label: 'Tarabala', value: `${gochara.tarabala.taraName} (${gochara.tarabala.dayNakshatra})` },
      ],
    },
    {
      id: 'finance',
      icon: 'wallet',
      title: 'Finances & Resources',
      tagLabel: financeTone.label,
      tagTone: financeTone.tone,
      headline: `Mercury in H${trMerc?.houseFromMoon ?? 1} & Saturn in ${trSat?.currentSign ?? '—'}`,
      summary: `${trSat?.summary ?? ''} Review budgets during Rahu Kaal (${panchangaToday.rahuKaal}) before signing new commitments.`,
      factors: [
        { icon: 'wallet', label: 'Mercury Transit', value: `${trMerc?.currentSign ?? '—'} (${trMerc?.isRetrograde ? 'Retrograde' : 'Direct'})` },
        { icon: 'shield-check', label: 'Saturn Position', value: `H${trSat?.houseFromMoon ?? 1} from Moon` },
        { icon: 'calendar', label: 'Abhijit Muhurta', value: panchangaToday.abhijitMuhurta },
      ],
    },
    {
      id: 'relationships',
      icon: 'heart',
      title: 'Love & Family',
      tagLabel: loveTone.label,
      tagTone: loveTone.tone,
      headline: `Venus in ${trVen?.currentSign ?? '—'} · Chandrabala H${gochara.chandrabala.houseFromNatalMoon}`,
      summary: `${trVen?.summary ?? ''} Shared warmth deepens when conversations happen cleanly without rushing expectations.`,
      factors: [
        { icon: 'heart', label: 'Venus Transit', value: `${trVen?.currentSign ?? '—'} (H${trVen?.houseFromMoon ?? 1})` },
        { icon: 'moon', label: 'Chandrabala', value: `${gochara.chandrabala.favorable ? 'Supported' : 'Neutral'} (H${gochara.chandrabala.houseFromNatalMoon})` },
      ],
    },
    {
      id: 'health',
      icon: 'sprout',
      title: 'Health & Energy',
      tagLabel: healthTone.label,
      tagTone: healthTone.tone,
      headline: `Mars in H${trMars?.houseFromMoon ?? 1} · ${panchangaToday.nakshatra.name} Nakshatra`,
      summary: `Lunar phase is at ${panchangaToday.lunarPhasePct}% illumination under ${panchangaToday.tithi.name}. Pace physical exertion cleanly and keep hydration steady.`,
      factors: [
        { icon: 'orbit', label: 'Mars Transit', value: `${trMars?.currentSign ?? '—'} (H${trMars?.houseFromMoon ?? 1})` },
        { icon: 'sun', label: 'Sunrise / Sunset', value: `${panchangaToday.sunrise} / ${panchangaToday.sunset}` },
      ],
    },
  ];

  // Deterministic lucky numbers from natal Moon sign index + Vara + Tithi
  const n1 = ((moonSignIdx + panchangaToday.tithi.index) % 9) + 1;
  const n2 = ((n1 + 4) % 9) + 1;
  const result: HoroscopeBundle = {
    dateKey,
    period,
    moonSign,
    moonSignIndex: moonSignIdx,
    overallTagLabel,
    overallTagTone,
    overviewHeadline,
    overviewSummary,
    luckyNumbers: `${n1}, ${n2}`,
    luckyColor: LUCKY_COLORS_BY_SIGN[moonSignIdx % 12],
    categories,
    panchangaToday,
    gochara,
  };

  saveCachedHoroscope(cacheKey, result);
  return result;
}
