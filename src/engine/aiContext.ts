import {
  AiKundliContext,
  ComputedKundliBundle,
  GocharaReport,
  KundliProfile,
} from '../types/astro';
import { signName } from './core';
import { computeVargaLongitude } from './vargas';
import { evaluateYogasAndDoshas } from './yogas';
import { computeShadbalaAndBhavaBala } from './shadbala';

export const AI_NON_ADVISORY_DISCLAIMER =
  'Astrological insights are reflective interpretations from classical Vedic texts and are never medical, legal, mental-health, or financial advice.';

// Strict PII stripper: produces anonymous astrological telemetry without name, exact DOB string, or birthplace city
export function buildPiiStrippedAiContext(params: {
  profile: KundliProfile;
  bundle: ComputedKundliBundle;
  gochara?: GocharaReport | null;
}): AiKundliContext {
  const { profile, bundle, gochara } = params;
  const sun = bundle.planets.find(p => p.name === 'Sun');
  const moon = bundle.planets.find(p => p.name === 'Moon');
  const d9Asc = computeVargaLongitude(bundle.lagnaLon, 9, 'classical');
  const d10Asc = computeVargaLongitude(bundle.lagnaLon, 10, 'classical');

  const vargottamaPlanets = bundle.planets
    .filter(p => computeVargaLongitude(p.lon, 9, 'classical').signIndex === p.signIndex)
    .map(p => p.name);

  const yogas =
    bundle.yogasAndDoshas ?? evaluateYogasAndDoshas(bundle.planets, bundle.lagnaSignIndex);
  const shadbalaRes =
    bundle.shadbala ??
    computeShadbalaAndBhavaBala({
      planets: bundle.planets,
      lagnaLon: bundle.lagnaLon,
      bhavaCusps: bundle.bhavaCusps,
      jdUt1: bundle.timeMeta.jdUt1,
      sunriseJd: bundle.birthPanchanga.sunriseJd ?? Number.NaN,
      sunsetJd: bundle.birthPanchanga.sunsetJd ?? Number.NaN,
      ayanamsaDeg: bundle.timeMeta.ayanamsaDeg,
      offsetMin: bundle.timeMeta.tzOffsetMin,
    }).shadbala;

  const sortedShad = [...shadbalaRes].sort(
    (a, b) => b.percentOfRequired - a.percentOfRequired,
  );
  const strongest = sortedShad[0];
  const weakest = sortedShad[sortedShad.length - 1];

  const margins = bundle.timeMeta.marginsMinutes;
  let sensitivityWarning: string | null = null;
  if (
    profile.birthTimeConfidence === 'unknown' ||
    profile.birthTimeUncertaintyMinutes > margins.d1Lagna
  ) {
    sensitivityWarning = `Caution: Birth time uncertainty (±${profile.birthTimeUncertaintyMinutes}m) exceeds the D9 (${margins.d9Lagna.toFixed(1)}m) or D1 (${margins.d1Lagna.toFixed(1)}m) boundary margin. Treat house cusps and D9/D10/D60 divisions carefully.`;
  } else if (profile.birthTimeUncertaintyMinutes > margins.d10Lagna) {
    sensitivityWarning = `Notice: Birth time uncertainty (±${profile.birthTimeUncertaintyMinutes}m) can shift D10 (${margins.d10Lagna.toFixed(1)}m) or D60 (${margins.d60Lagna.toFixed(1)}m) Lagna.`;
  }

  return {
    ayanamsaSystem: profile.settings?.ayanamsa ?? 'lahiri',
    lagnaSign: bundle.lagnaSign,
    lagnaDms: bundle.lagnaDms,
    moonSign: moon?.sign ?? 'Pending',
    moonNakshatra: `${moon?.nakshatra ?? 'Pending'} (Pada ${moon?.pada ?? 1})`,
    sunSign: sun?.sign ?? 'Pending',
    currentDashaChain: `${bundle.activeMahadashaPlanet} MD / ${bundle.activeAntardashaPlanet} AD / ${bundle.activePratyantarPlanet} PD`,
    planetsSummary: bundle.planets.map(p => ({
      abbr: p.abbr,
      sign: p.sign,
      house: p.house,
      dms: p.dms,
      nakshatra: `${p.nakshatra} P${p.pada}`,
      dignity: p.dignity,
      retrograde: p.isRetrograde,
      combust: p.isCombust,
    })),
    vargaHighlights: {
      d9LagnaSign: signName(
        bundle.divisionalCharts.D9?.ascSignIndex ?? d9Asc.signIndex,
      ),
      d10LagnaSign: signName(
        bundle.divisionalCharts.D10?.ascSignIndex ?? d10Asc.signIndex,
      ),
      vargottamaPlanets,
    },
    activeYogas: yogas
      .filter(y => y.present && y.category !== 'Dosha' && y.category !== 'Challenging')
      .map(y => y.name),
    activeDoshas: yogas
      .filter(y => y.present && (y.category === 'Dosha' || y.category === 'Challenging'))
      .map(y => y.name),
    shadbalaStrongWeak: strongest && weakest
      ? `Strongest: ${strongest.planet} (${strongest.percentOfRequired}% req); Lightest: ${weakest.planet} (${weakest.percentOfRequired}% req)`
      : 'Computed',
    currentGocharaSummary: gochara
      ? `Tarabala ${gochara.tarabala.taraName}; Chandrabala H${gochara.chandrabala.houseFromNatalMoon}`
      : 'Calculated on demand',
    sadeSatiStatus: gochara?.sadeSati.summary ?? 'Inactive',
    birthTimeConfidence: profile.birthTimeConfidence,
    uncertaintyMarginsMinutes: margins,
    sensitivityWarning,
  };
}
