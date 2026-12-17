import {
  AiKundliContext,
  ComputedKundliBundle,
  GocharaReport,
  KundliProfile,
} from '../types/astro';
import { computeVargaLongitude } from './vargas';
import { evaluateYogasAndDoshas } from './yogas';
import { computeShadbalaAndBhavaBala } from './shadbala';

export const AI_NON_ADVISORY_DISCLAIMER =
  'Astrological insights are reflective interpretations from classical Vedic texts — never medical, legal, mental-health, or financial advice.';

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
      sunriseJd: 0,
      sunsetJd: 0,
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
    moonSign: moon?.sign ?? '—',
    moonNakshatra: `${moon?.nakshatra ?? '—'} (Pada ${moon?.pada ?? 1})`,
    sunSign: sun?.sign ?? '—',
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
      d9LagnaSign: bundle.divisionalCharts.D9
        ? bundle.divisionalCharts.D9.title
        : `Sign #${d9Asc.signIndex + 1}`,
      d10LagnaSign: `Sign #${d10Asc.signIndex + 1}`,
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

// Isolated optional remote LLM backend proxy hook — NEVER embeds API keys in client app
export const AI_PROXY_ENDPOINT = '';

export async function generateChartGroundedReply(params: {
  question: string;
  context: AiKundliContext;
}): Promise<{ text: string; source: 'proxy' | 'local-engine' }> {
  const { question, context } = params;
  const q = question.toLowerCase();

  // If user configures a rate-limited backend proxy later, send ONLY PII-stripped AiKundliContext
  if (AI_PROXY_ENDPOINT) {
    try {
      const resp = await fetch(AI_PROXY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, context }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { reply?: string };
        if (data.reply) return { text: data.reply, source: 'proxy' };
      }
    } catch {
      // Fallback transparently to deterministic on-device chart interpreter
    }
  }

  const lines: string[] = [];
  if (context.sensitivityWarning) {
    lines.push(context.sensitivityWarning);
  }

  const findHousePlanets = (hList: number[]) =>
    context.planetsSummary
      .filter(p => hList.includes(p.house))
      .map(p => `${p.abbr} (${p.sign}, ${p.dignity}${p.retrograde ? ', R' : ''})`);

  if (q.includes('career') || q.includes('job') || q.includes('work') || q.includes('business')) {
    const h10 = findHousePlanets([10, 6, 11]);
    lines.push(
      `For career with ${context.lagnaSign} Lagna (${context.lagnaDms}), House 10 & service/gain axes highlight: ${h10.join('; ') || 'lord-driven expression'}.`,
    );
    lines.push(
      `Your active ${context.currentDashaChain} period emphasizes ${context.shadbalaStrongWeak}.`,
    );
  } else if (
    q.includes('marriage') ||
    q.includes('relationship') ||
    q.includes('partner') ||
    q.includes('love')
  ) {
    const h7 = findHousePlanets([7, 5, 11]);
    lines.push(
      `For partnerships from ${context.lagnaSign} Lagna and ${context.moonSign} Moon, houses 5/7/11 hold: ${h7.join('; ') || 'unoccupied angular houses governed by their lords'}.`,
    );
    lines.push(
      `Classical Dosha scan: ${context.activeDoshas.join(', ') || 'No active Doshas flagged'}.`,
    );
  } else if (
    q.includes('money') ||
    q.includes('wealth') ||
    q.includes('finance') ||
    q.includes('income')
  ) {
    const wealth = findHousePlanets([2, 11, 5, 9]);
    lines.push(
      `Finances weave Houses 2, 5, 9, and 11 (${wealth.join('; ') || 'governed cleanly by house lords'}).`,
    );
    if (context.activeYogas.length > 0) {
      lines.push(`Supporting Yogas present: ${context.activeYogas.join(', ')}.`);
    }
  } else if (q.includes('dasha') || q.includes('period') || q.includes('year') || q.includes('time')) {
    lines.push(
      `Active Vimshottari chain: ${context.currentDashaChain}. Birth Nakshatra is ${context.moonNakshatra}.`,
    );
    lines.push(`Current transit context: ${context.sadeSatiStatus}`);
  } else {
    lines.push(
      `Synthesizing your ${context.lagnaSign} Lagna chart (${context.lagnaDms}) with Moon in ${context.moonSign} (${context.moonNakshatra}):`,
    );
    lines.push(
      `• Active Dasha: ${context.currentDashaChain}\n• Strength: ${context.shadbalaStrongWeak}\n• Yogas: ${context.activeYogas.join(', ') || 'Steady baseline placements'}\n• Vargottama planets: ${context.vargaHighlights.vargottamaPlanets.join(', ') || 'None'}`,
    );
  }

  lines.push(`\n${AI_NON_ADVISORY_DISCLAIMER}`);
  return { text: lines.join('\n\n'), source: 'local-engine' };
}
