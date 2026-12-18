import { computeGocharaReport } from '../../src/engine/gochara';
import { computeCoreKundli } from '../../src/engine/kundliEngine';
import { AnswerBrief, buildAnswerBrief } from '../../src/engine/llm/answerBriefBuilder';
import { evaluatePredictionReport } from '../../src/engine/predictionEngine';
import { buildPredictionInputPayload } from '../../src/engine/predictionInput';
import { routeChatIntent } from '../../src/engine/predictionIntentRouter';
import {
  findSignIngressesInWindow,
  findStationsInWindow,
} from '../../src/engine/transitEvents';
import { KundliProfile } from '../../src/types/astro';
import {
  PredictionCategoryId,
  PredictionInputPayload,
  StructuredPredictionReport,
} from '../../src/types/prediction';
import { dateToJd } from '../../src/utils/timeNormalization';

export interface GoldenPromptSpec {
  id: string;
  chartKey: 'jaipur_exact' | 'jaipur_uncertain_15m' | 'sade_sati_pisces' | 'pre1950_calcutta';
  category: PredictionCategoryId;
  question: string;
}

export interface GeneratedGoldenFixture {
  spec: GoldenPromptSpec;
  profile: KundliProfile;
  payload: PredictionInputPayload;
  report: StructuredPredictionReport;
  brief: AnswerBrief;
}

export const GOLDEN_PROFILES: Record<GoldenPromptSpec['chartKey'], KundliProfile> = {
  jaipur_exact: {
    id: 'golden-jaipur-exact',
    initials: 'VS',
    name: 'Vikram Singh',
    dateOfBirth: '14 May 1994',
    timeOfBirth: '09:45 AM',
    birthplace: 'Jaipur',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 2,
    moonSign: 'Gemini',
    lagnaSign: 'Gemini',
    lagnaDegree: "12°00'",
    lagnaNakshatra: 'Ardra',
    moonNakshatra: 'Punarvasu',
    sunSign: 'Taurus',
    sunNakshatra: 'Krittika',
    dashaSummary: '',
  },
  jaipur_uncertain_15m: {
    id: 'golden-jaipur-15m',
    initials: 'MK',
    name: 'Meera Kulkarni',
    dateOfBirth: '22 Aug 1991',
    timeOfBirth: '06:15 AM',
    birthplace: 'Jaipur',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: '15m',
    birthTimeUncertaintyMinutes: 15,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 9,
    moonSign: 'Capricorn',
    lagnaSign: 'Leo',
    lagnaDegree: "01°00'",
    lagnaNakshatra: 'Magha',
    moonNakshatra: 'Shravana',
    sunSign: 'Leo',
    sunNakshatra: 'Magha',
    dashaSummary: '',
  },
  sade_sati_pisces: {
    id: 'golden-sade-sati',
    initials: 'AR',
    name: 'Ananya Rao',
    dateOfBirth: '18 Dec 1995',
    timeOfBirth: '02:06 PM',
    birthplace: 'Jaipur',
    region: 'Rajasthan, IN',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 11,
    moonSign: 'Pisces',
    lagnaSign: 'Aries',
    lagnaDegree: "10°00'",
    lagnaNakshatra: 'Ashwini',
    moonNakshatra: 'Revati',
    sunSign: 'Sagittarius',
    sunNakshatra: 'Mula',
    dashaSummary: '',
  },
  pre1950_calcutta: {
    id: 'golden-pre1950',
    initials: 'SB',
    name: 'Subhash Bose Ref',
    dateOfBirth: '15 Aug 1947',
    timeOfBirth: '07:30 AM',
    birthplace: 'Kolkata',
    region: 'West Bengal, IN',
    countryCode: 'IN',
    coords: '22.5726° N, 88.3639° E',
    latitude: 22.5726,
    longitude: 88.3639,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 0,
    manualUtcOffsetMinutes: 353, // Pre-1950 Calcutta local civil offset
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 2,
    moonSign: 'Gemini',
    lagnaSign: 'Leo',
    lagnaDegree: "10°00'",
    lagnaNakshatra: 'Magha',
    moonNakshatra: 'Punarvasu',
    sunSign: 'Cancer',
    sunNakshatra: 'Ashlesha',
    dashaSummary: '',
  },
};

export const GOLDEN_PROMPT_SPECS: readonly GoldenPromptSpec[] = [
  // career (4)
  { id: 'c1', chartKey: 'sade_sati_pisces', category: 'career', question: 'When will I get a job?' },
  { id: 'c2', chartKey: 'jaipur_exact', category: 'career', question: 'Is promotion pressure looking favorable this season?' },
  { id: 'c3', chartKey: 'jaipur_uncertain_15m', category: 'career', question: 'Should I switch roles in my career soon?' },
  { id: 'c4', chartKey: 'pre1950_calcutta', category: 'career', question: 'Does my chart favor steady business or structured service work?' },
  // finance (4)
  { id: 'f1', chartKey: 'sade_sati_pisces', category: 'finance', question: 'How are my finances and savings discipline looking?' },
  { id: 'f2', chartKey: 'jaipur_exact', category: 'finance', question: 'How steady does my regular income look right now?' },
  { id: 'f3', chartKey: 'jaipur_uncertain_15m', category: 'finance', question: 'Are there expense or cash-flow pressures I should watch?' },
  { id: 'f4', chartKey: 'pre1950_calcutta', category: 'finance', question: 'What does next year suggest for my financial savings?' },
  // relationships (3)
  { id: 'r1', chartKey: 'jaipur_exact', category: 'relationships', question: 'What does my chart indicate for marriage timing?' },
  { id: 'r2', chartKey: 'sade_sati_pisces', category: 'relationships', question: 'How is partnership harmony shaping up right now?' },
  { id: 'r3', chartKey: 'jaipur_uncertain_15m', category: 'relationships', question: 'Why do relationship priorities feel slower right now?' },
  // current_period (3)
  { id: 'cp1', chartKey: 'jaipur_exact', category: 'current_period', question: 'How is right now looking overall?' },
  { id: 'cp2', chartKey: 'sade_sati_pisces', category: 'current_period', question: 'How is Sade Sati affecting my current chapter?' },
  { id: 'cp3', chartKey: 'pre1950_calcutta', category: 'current_period', question: 'Explain my daily transit and Dasha energy today.' },
  // upcoming_periods (3)
  { id: 'up1', chartKey: 'sade_sati_pisces', category: 'upcoming_periods', question: 'What changes over the next year in my chart?' },
  { id: 'up2', chartKey: 'jaipur_exact', category: 'upcoming_periods', question: 'When does my next Antardasha or major shift arrive?' },
  { id: 'up3', chartKey: 'jaipur_uncertain_15m', category: 'upcoming_periods', question: 'Which slow planet transits matter next?' },
  // health (3)
  { id: 'h1', chartKey: 'jaipur_exact', category: 'health', question: 'How is my energy pacing for busy workweeks?' },
  { id: 'h2', chartKey: 'sade_sati_pisces', category: 'health', question: 'How should I guard against burnout and fatigue?' },
  { id: 'h3', chartKey: 'pre1950_calcutta', category: 'health', question: 'What daily rest balance does my chart advise?' },
  // education (3)
  { id: 'e1', chartKey: 'jaipur_exact', category: 'education', question: 'How is my study focus looking this term?' },
  { id: 'e2', chartKey: 'jaipur_uncertain_15m', category: 'education', question: 'Do transits favor competitive exams in coming months?' },
  { id: 'e3', chartKey: 'sade_sati_pisces', category: 'education', question: 'What does D24 show for technical skill growth?' },
  // family_property (3)
  { id: 'fp1', chartKey: 'jaipur_exact', category: 'family_property', question: 'How is home stability looking for my family?' },
  { id: 'fp2', chartKey: 'sade_sati_pisces', category: 'family_property', question: 'Is property planning favorable in upcoming windows?' },
  { id: 'fp3', chartKey: 'pre1950_calcutta', category: 'family_property', question: 'How do planets support family harmony right now?' },
  // personality (2)
  { id: 'p1', chartKey: 'jaipur_exact', category: 'personality', question: 'What are my core chart strengths and temperament?' },
  { id: 'p2', chartKey: 'sade_sati_pisces', category: 'personality', question: 'Give me an overview of my natural strengths.' },
];

export async function generateAllGoldenFixtures(
  refDate: Date = new Date('2026-12-18T14:06:00.000Z'),
): Promise<GeneratedGoldenFixture[]> {
  const bundleCache = new Map<
    GoldenPromptSpec['chartKey'],
    {
      profile: KundliProfile;
      payload: PredictionInputPayload;
      report: StructuredPredictionReport;
    }
  >();

  const startJd = dateToJd(refDate);
  const endJd = startJd + 450;
  const [ingRes, stRes] = await Promise.all([
    findSignIngressesInWindow({
      startJd,
      endJd,
      planets: ['Jupiter', 'Saturn', 'Rahu', 'Ketu'],
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      ianaTimezone: 'Asia/Kolkata',
    }),
    findStationsInWindow({
      startJd,
      endJd,
      planets: ['Jupiter', 'Saturn'],
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      ianaTimezone: 'Asia/Kolkata',
    }),
  ]);

  for (const key of Object.keys(GOLDEN_PROFILES) as Array<GoldenPromptSpec['chartKey']>) {
    const profile = GOLDEN_PROFILES[key];
    const bundle = await computeCoreKundli(profile, {
      bypassCache: true,
      refNowDate: refDate,
    });
    const moon = bundle.planets.find(p => p.name === 'Moon')!;
    const gochara = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: Math.floor(moon.lon / (360 / 27)),
      natalLagnaSignIdx: bundle.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: profile.latitude,
      longitude: profile.longitude,
      offsetMin: bundle.timeMeta.tzOffsetMin,
      ianaTimezone: profile.timezone,
      ashtakavarga: bundle.ashtakavarga,
      refDate,
    });
    const payload = buildPredictionInputPayload({
      profile,
      bundle,
      gochara,
      transitIngresses: ingRes.ingresses,
      transitStations: stRes.stations,
      targetDate: refDate,
    });
    const report = evaluatePredictionReport({
      payload,
      jatakId: profile.id,
    });
    bundleCache.set(key, { profile, payload, report });
  }

  const out: GeneratedGoldenFixture[] = [];
  for (const spec of GOLDEN_PROMPT_SPECS) {
    const base = bundleCache.get(spec.chartKey)!;
    const routed = routeChatIntent(spec.question, { now: refDate });
    const cats = routed.categories.includes(spec.category)
      ? routed.categories
      : [spec.category, ...routed.categories];
    const scopedReport = evaluatePredictionReport({
      payload: base.payload,
      jatakId: base.profile.id,
      categories: cats,
    });
    const brief = buildAnswerBrief({
      question: spec.question,
      payload: base.payload,
      report: scopedReport,
      categories: cats,
      todayDate: refDate,
    });
    out.push({
      spec,
      profile: base.profile,
      payload: base.payload,
      report: scopedReport,
      brief,
    });
  }

  return out;
}
