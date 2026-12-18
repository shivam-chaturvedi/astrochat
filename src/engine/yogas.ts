import { SIGN_LORDS } from '../data/astroConstants';
import { ComputedYogaItem, PlanetPosition } from '../types/astro';
import { isKendra, norm360, shortestArc } from './core';
import { checkGrahaConjunctionOrAspect, countKaalSarpArc } from './yogaHelpers';

function sameSignOrAspect(a: PlanetPosition, b: PlanetPosition): boolean {
  if (a.signIndex === b.signIndex) return true;
  return checkGrahaConjunctionOrAspect(a, b);
}

export function evaluateYogasAndDoshas(
  planets: PlanetPosition[],
  lagnaSignIdx: number,
): ComputedYogaItem[] {
  const byName = new Map<string, PlanetPosition>();
  for (const p of planets) byName.set(p.name, p);

  const sun = byName.get('Sun');
  const moon = byName.get('Moon');
  const mars = byName.get('Mars');
  const mercury = byName.get('Mercury');
  const jupiter = byName.get('Jupiter');
  const venus = byName.get('Venus');
  const saturn = byName.get('Saturn');
  const rahu = byName.get('Rahu');
  const ketu = byName.get('Ketu');

  const results: ComputedYogaItem[] = [];

  // 1. Gajakesari Yoga (Jupiter in Kendra 1/4/7/10 from Moon, and not debilitated/combust)
  if (moon && jupiter) {
    const diffFromMoon = ((jupiter.signIndex - moon.signIndex + 12) % 12) + 1;
    const inKendra = isKendra(diffFromMoon);
    const active = inKendra && jupiter.dignity !== 'Debilitated' && !jupiter.isCombust;
    results.push({
      id: 'gajakesari',
      name: 'Gajakesari Yoga',
      category: 'Benefic Yoga',
      present: active,
      statusLabel: active ? 'Active' : inKendra ? 'Weakened' : 'Absent',
      statusTone: active ? 'good' : inKendra ? 'warn' : 'default',
      involvedPlanets: ['Jupiter', 'Moon'],
      summary: active
        ? `Jupiter sits in the ${diffFromMoon}th sign from Moon without combustion or debility, supporting wisdom, goodwill, and lasting respect.`
        : `Jupiter is ${diffFromMoon} signs from Moon${inKendra ? ' (compromised by debility or combustion)' : ' (requires 1/4/7/10 angular separation)'}.`,
      conditionsChecked: [
        `Jupiter-Moon house distance: ${diffFromMoon}`,
        `Jupiter combust: ${jupiter.isCombust ? 'Yes' : 'No'} · Dignity: ${jupiter.dignity}`,
      ],
    });
  }

  // 2. Budhaditya Yoga (Sun + Mercury in same sign, Mercury NOT deeply combust within 4°)
  if (sun && mercury) {
    const sameSign = sun.signIndex === mercury.signIndex;
    const arc = shortestArc(sun.lon, mercury.lon);
    const active = sameSign && arc >= 4;
    results.push({
      id: 'budhaditya',
      name: 'Budhaditya Yoga',
      category: 'Benefic Yoga',
      present: active,
      statusLabel: active ? 'Active' : sameSign ? 'Tightly Combust' : 'Absent',
      statusTone: active ? 'good' : sameSign ? 'warn' : 'default',
      involvedPlanets: ['Sun', 'Mercury'],
      summary: active
        ? `Sun and Mercury share ${sun.sign} (${arc.toFixed(1)}° apart), sharpening analytical intellect and communication.`
        : sameSign
          ? `Sun and Mercury share ${sun.sign}, but ${arc.toFixed(1)}° proximity subjects Mercury to tight combustion (<4°).`
          : `Sun (${sun.sign}) and Mercury (${mercury.sign}) occupy different signs.`,
      conditionsChecked: [
        `Sun in ${sun.sign}, Mercury in ${mercury.sign}`,
        `Angular separation: ${arc.toFixed(2)}°`,
      ],
    });
  }

  // 3. Pancha Mahapurusha Yogas (Mars, Mercury, Jupiter, Venus, Saturn in Own/Exaltation & Kendra from Lagna)
  const mahaConfigs: Array<{ p?: PlanetPosition; name: string; focus: string }> = [
    { p: mars, name: 'Ruchaka Mahapurusha Yoga', focus: 'courage, leadership & vitality' },
    { p: mercury, name: 'Bhadra Mahapurusha Yoga', focus: 'eloquence, commerce & intellect' },
    { p: jupiter, name: 'Hamsa Mahapurusha Yoga', focus: 'ethics, scholarship & grace' },
    { p: venus, name: 'Malavya Mahapurusha Yoga', focus: 'refinement, art & domestic harmony' },
    { p: saturn, name: 'Shasha Mahapurusha Yoga', focus: 'authority, endurance & organization' },
  ];
  for (const cfg of mahaConfigs) {
    if (!cfg.p) continue;
    const p = cfg.p;
    const inKendraLagna = isKendra(p.house);
    const strongDignity =
      p.dignity === 'Exalted' ||
      p.dignity === 'Own Sign' ||
      p.dignity === 'Moolatrikona';
    const active = inKendraLagna && strongDignity;
    if (active) {
      results.push({
        id: `maha-${p.abbr}`,
        name: cfg.name,
        category: 'Mahapurusha',
        present: true,
        statusLabel: 'Active',
        statusTone: 'good',
        involvedPlanets: [p.name],
        summary: `${p.name} occupies Kendra House ${p.house} in ${p.dignity} (${p.sign}), bestowing strong ${cfg.focus}.`,
        conditionsChecked: [
          `${p.name} in House ${p.house} (Kendra)`,
          `Dignity: ${p.dignity}`,
        ],
      });
    }
  }

  // 4. Kendra-Trikona Raj Yoga
  const kendraLords = Array.from(
    new Set([1, 4, 7, 10].map(h => SIGN_LORDS[(lagnaSignIdx + h - 1) % 12])),
  );
  const trikonaLords = Array.from(
    new Set([1, 5, 9].map(h => SIGN_LORDS[(lagnaSignIdx + h - 1) % 12])),
  );
  const rajPairs: string[] = [];
  for (const kl of kendraLords) {
    for (const tl of trikonaLords) {
      if (kl === tl) continue;
      const pk = byName.get(kl);
      const pt = byName.get(tl);
      if (pk && pt && sameSignOrAspect(pk, pt)) {
        rajPairs.push(`${kl}-${tl}`);
      }
    }
  }
  results.push({
    id: 'rajyoga',
    name: 'Kendra-Trikona Raj Yoga',
    category: 'Wealth & Status',
    present: rajPairs.length > 0,
    statusLabel: rajPairs.length > 0 ? `${rajPairs.length} Link(s)` : 'Absent',
    statusTone: rajPairs.length > 0 ? 'good' : 'default',
    involvedPlanets: Array.from(new Set(rajPairs.flatMap(x => x.split('-')))),
    summary:
      rajPairs.length > 0
        ? `Formed by angular and trinal lord connection: ${rajPairs.slice(0, 3).join(', ')}. Elevates career trajectory during linked Dashas.`
        : 'No direct conjunction or mutual aspect links distinct Kendra and Trikona lords in D1.',
    conditionsChecked: [`Matched lordship pairs: ${rajPairs.join(', ') || 'None'}`],
  });

  // 5. Dhana Yoga (2nd or 11th lord linked with 5th, 9th, or 1st lord)
  const wealthLords = [2, 11].map(h => SIGN_LORDS[(lagnaSignIdx + h - 1) % 12]);
  const dhanaPartners: string[] = [];
  for (const wl of wealthLords) {
    for (const tl of trikonaLords) {
      if (wl === tl) continue;
      const pw = byName.get(wl);
      const pt = byName.get(tl);
      if (pw && pt && sameSignOrAspect(pw, pt)) {
        dhanaPartners.push(`${wl}-${tl}`);
      }
    }
  }
  results.push({
    id: 'dhana',
    name: 'Dhana Yoga',
    category: 'Wealth & Status',
    present: dhanaPartners.length > 0,
    statusLabel: dhanaPartners.length > 0 ? 'Active' : 'Absent',
    statusTone: dhanaPartners.length > 0 ? 'good' : 'default',
    involvedPlanets: Array.from(new Set(dhanaPartners.flatMap(x => x.split('-')))),
    summary:
      dhanaPartners.length > 0
        ? `Wealth-house lords connect with trinal fortune lords (${dhanaPartners.slice(0, 2).join(', ')}).`
        : '2nd/11th lords do not form a classical trinal wealth combination by sign or aspect.',
    conditionsChecked: [`Linked wealth pairs: ${dhanaPartners.join(', ') || 'None'}`],
  });

  // 6. Neech Bhanga Raj Yoga (Debilitated planet with classical cancellation)
  const debilitatedPlanets = planets.filter(p => p.dignity === 'Debilitated');
  for (const dp of debilitatedPlanets) {
    const signLordName = SIGN_LORDS[dp.signIndex];
    const signLord = byName.get(signLordName);
    const debKendraLagna = signLord ? isKendra(signLord.house) : false;
    const debKendraMoon =
      signLord && moon
        ? isKendra(((signLord.signIndex - moon.signIndex + 12) % 12) + 1)
        : false;
    const sameSignBeneficOrExalt = planets.some(
      o => o.name !== dp.name && o.signIndex === dp.signIndex && o.dignity === 'Exalted',
    );
    const cancelled = debKendraLagna || debKendraMoon || sameSignBeneficOrExalt;
    results.push({
      id: `neech-bhanga-${dp.abbr}`,
      name: `Neech Bhanga (${dp.name})`,
      category: 'Wealth & Status',
      present: true,
      cancelled,
      statusLabel: cancelled ? 'Cancelled -> Raj Yoga' : 'Uncancelled Debility',
      statusTone: cancelled ? 'good' : 'warn',
      involvedPlanets: [dp.name, signLordName],
      summary: cancelled
        ? `${dp.name} is debilitated in ${dp.sign}, but cancellation via dispositor ${signLordName} converts initial struggle into resilience.`
        : `${dp.name} is debilitated in ${dp.sign} without a classic Kendra cancellation from Lagna/Moon.`,
      conditionsChecked: [
        `Dispositor ${signLordName} in Kendra from Lagna: ${debKendraLagna}`,
        `Dispositor ${signLordName} in Kendra from Moon: ${debKendraMoon}`,
      ],
    });
  }

  // 7. Vipreet Raj Yoga (6th/8th/12th lord placed in another 6th/8th/12th house)
  const dusthanaHouses = [6, 8, 12];
  const vipreetHits: string[] = [];
  for (const h of dusthanaHouses) {
    const lordName = SIGN_LORDS[(lagnaSignIdx + h - 1) % 12];
    const lp = byName.get(lordName);
    if (lp && dusthanaHouses.includes(lp.house)) {
      vipreetHits.push(`${h}th lord ${lordName} in H${lp.house}`);
    }
  }
  if (vipreetHits.length > 0) {
    results.push({
      id: 'vipreet',
      name: 'Vipreet Raj Yoga',
      category: 'Wealth & Status',
      present: true,
      statusLabel: 'Active',
      statusTone: 'good',
      involvedPlanets: vipreetHits.map(v => v.split(' ')[2]),
      summary: `Dusthana placement (${vipreetHits.join('; ')}) confers success emerging out of adversity or restructuring.`,
      conditionsChecked: vipreetHits,
    });
  }

  // 8. Chandra-Mangal Yoga (Moon + Mars conjunction or mutual aspect)
  if (moon && mars) {
    const linked = sameSignOrAspect(moon, mars);
    results.push({
      id: 'chandra-mangal',
      name: 'Chandra-Mangal Yoga',
      category: 'Wealth & Status',
      present: linked,
      statusLabel: linked ? 'Active' : 'Absent',
      statusTone: linked ? 'good' : 'default',
      involvedPlanets: ['Moon', 'Mars'],
      summary: linked
        ? `Moon and Mars connect directly, fueling enterprising drive and financial initiative.`
        : 'Moon and Mars neither share a sign nor aspect one another directly.',
      conditionsChecked: [`Moon in H${moon.house}, Mars in H${mars.house}`],
    });
  }

  // 9. Kemadruma Yoga (No Sun-excluded planet in H2/H12 from Moon) + Kendra cancellation
  if (moon) {
    const prevSign = (moon.signIndex + 11) % 12;
    const nextSign = (moon.signIndex + 1) % 12;
    const realPlanets = ['Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
    const flanking = realPlanets.filter(name => {
      const pl = byName.get(name);
      return pl && (pl.signIndex === prevSign || pl.signIndex === nextSign);
    });
    const inKendraMoon = realPlanets.some(name => {
      const pl = byName.get(name);
      if (!pl) return false;
      const diff = ((pl.signIndex - moon.signIndex + 12) % 12) + 1;
      return isKendra(diff) || isKendra(pl.house);
    });
    const conjunctMoon = realPlanets.some(name => byName.get(name)?.signIndex === moon.signIndex);
    const baseTrigger = flanking.length === 0 && !conjunctMoon;
    const activeKemadruma = baseTrigger && !inKendraMoon;
    results.push({
      id: 'kemadruma',
      name: 'Kemadruma Yoga',
      category: 'Challenging',
      present: activeKemadruma,
      cancelled: baseTrigger && inKendraMoon,
      statusLabel: activeKemadruma
        ? 'Active'
        : baseTrigger
          ? 'Cancelled (Kendra)'
          : 'Absent',
      statusTone: activeKemadruma ? 'bad' : 'default',
      involvedPlanets: ['Moon'],
      summary: activeKemadruma
        ? 'Moon has no non-solar planets flanking 2nd/12th signs or in Kendras; cultivate steady community support.'
        : baseTrigger
          ? 'Base flanking condition is cancelled by strong Kendra planets from Lagna/Moon.'
          : `Moon is supported cleanly (adjacent/conjunct: ${flanking.join(', ') || 'conjunct planet'}).`,
      conditionsChecked: [
        `Flanking H2/H12 planets from Moon: ${flanking.length}`,
        `Kendra cancellation: ${inKendraMoon ? 'Yes' : 'No'}`,
      ],
    });
  }

  // 10. Mangal / Kuja Dosha with classical B.V. Raman & directional exceptions
  if (mars && moon && venus) {
    const kujaHouses = new Set([1, 2, 4, 7, 8, 12]);
    const hLagna = mars.house;
    const hMoon = ((mars.signIndex - moon.signIndex + 12) % 12) + 1;
    const hVenus = ((mars.signIndex - venus.signIndex + 12) % 12) + 1;
    const inLagna = kujaHouses.has(hLagna);
    const inMoon = kujaHouses.has(hMoon);
    const inVenus = kujaHouses.has(hVenus);

    const exemptions: string[] = [];
    if (mars.signIndex === 0 || mars.signIndex === 7) exemptions.push('Mars in Own Sign (Aries/Scorpio)');
    if (mars.signIndex === 9) exemptions.push('Mars Exalted in Capricorn');
    if (hLagna === 2 && (mars.signIndex === 2 || mars.signIndex === 5)) {
      exemptions.push('2nd house Mars in Gemini/Virgo');
    }
    if (hLagna === 12 && (mars.signIndex === 1 || mars.signIndex === 6)) {
      exemptions.push('12th house Mars in Taurus/Libra');
    }
    if (hLagna === 8 && (mars.signIndex === 8 || mars.signIndex === 11)) {
      exemptions.push('8th house Mars in Sagittarius/Pisces');
    }
    if (jupiter && sameSignOrAspect(mars, jupiter)) {
      exemptions.push('Benefic Jupiter aspect/conjunction on Mars');
    }

    const basePresent = inLagna;
    const isCancelled = basePresent && exemptions.length > 0;
    const effective = basePresent && !isCancelled;

    results.push({
      id: 'mangal-dosha',
      name: 'Mangal (Kuja) Dosha',
      category: 'Dosha',
      present: effective,
      cancelled: isCancelled,
      statusLabel: effective
        ? 'Present (Check Match)'
        : isCancelled
          ? 'Cancelled'
          : inMoon || inVenus
            ? 'Mild (Moon/Venus)'
            : 'Absent',
      statusTone: effective ? 'warn' : 'good',
      involvedPlanets: ['Mars'],
      summary: effective
        ? `Mars is placed in House ${hLagna} from Lagna${inMoon ? ` (and House ${hMoon} from Moon)` : ''} without classical exemption.`
        : isCancelled
          ? `Mars occupies House ${hLagna}, cancelled by ${exemptions[0]}.`
          : `Mars occupies House ${hLagna} from Lagna, no classical Kuja Dosha from Lagna.`,
      conditionsChecked: [
        `House from Lagna: H${hLagna} · Moon: H${hMoon} · Venus: H${hVenus}`,
        `Exemptions: ${exemptions.join('; ') || 'None'}`,
      ],
    });
  }

  // 11. Kaal Sarp Dosha (True continuous zodiacal degree arc test on 7 planets vs Rahu-Ketu axis)
  if (rahu && ketu) {
    const seven = planets.filter(p => p.name !== 'Rahu' && p.name !== 'Ketu');
    const arcRes = countKaalSarpArc(rahu.lon, ketu.lon, seven.map(p => norm360(p.lon)));
    results.push({
      id: 'kaal-sarp',
      name: 'Kaal Sarp Dosha',
      category: 'Dosha',
      present: arcRes.isFull,
      statusLabel: arcRes.isFull ? 'Full' : 'Absent',
      statusTone: arcRes.isFull ? 'warn' : 'good',
      involvedPlanets: ['Rahu', 'Ketu'],
      summary: arcRes.isFull
        ? `All 7 classical planets fall on one continuous directional arc (${arcRes.direction}) between Rahu and Ketu.`
        : `Planets fall on both sides of the Rahu-Ketu axis (${arcRes.sideACount} on Rahu->Ketu, ${arcRes.sideBCount} on Ketu->Rahu).`,
      conditionsChecked: [
        `Rahu->Ketu side: ${arcRes.sideACount}/7 planets`,
        `Ketu->Rahu side: ${arcRes.sideBCount}/7 planets`,
      ],
    });
  }

  return results;
}
