import { PlanetPosition } from '../src/types/astro';
import { computeKundliMilan, enumerateMoonStates } from '../src/engine/milan';
import {
  GANA_DIRECTIONAL_MATRIX,
  GRAHA_MAITRI_MATRIX,
  NAKSHATRA_MILAN_META,
  SWORN_YONI_ENEMIES,
  VEDHA_MUTUAL_PAIRS,
  VEDHA_SHIRA_TRIAD,
  YONI_MATRIX,
  getVashyaCategory,
  isVedhaObstructed,
} from '../src/engine/milanTables';

function makePlanet(
  name: string,
  lon: number,
  speedLon = 0,
): PlanetPosition {
  const normLon = ((lon % 360) + 360) % 360;
  const signIndex = Math.floor(normLon / 30) % 12;
  const nakIndex = Math.floor((normLon * 3) / 40) % 27;
  const pada = Math.floor(((normLon - nakIndex * (40 / 3)) / (10 / 3))) + 1;
  return {
    id: name.toLowerCase(),
    name,
    abbr: name.slice(0, 2),
    lon: normLon,
    lat: 0,
    distAu: 1,
    speedLon,
    signIndex,
    sign: '',
    degree: Math.floor(normLon % 30),
    minute: 0,
    second: 0,
    dms: '',
    nakshatra: '',
    nakshatraLord: '',
    pada,
    house: 1,
    status: '',
    isRetrograde: false,
    isCombust: false,
    dignity: 'Neutral',
    functionalNature: 'Neutral',
    lordOfHouses: [],
  };
}

function makeSimpleChart(opts: {
  moonLon: number;
  moonSpeed?: number;
  marsLon?: number;
  venusLon?: number;
  jupiterLon?: number;
  lagnaSign?: number;
}): { lagnaSign: number; planets: PlanetPosition[] } {
  const planets: PlanetPosition[] = [
    makePlanet('Sun', 10),
    makePlanet('Moon', opts.moonLon, opts.moonSpeed ?? 13.2),
    makePlanet('Mars', opts.marsLon ?? 100), // Cancer default (0 in cancer sign)
    makePlanet('Mercury', 20),
    makePlanet('Jupiter', opts.jupiterLon ?? 10), // Aries
    makePlanet('Venus', opts.venusLon ?? 40), // Taurus
    makePlanet('Saturn', 280),
    makePlanet('Rahu', 300),
    makePlanet('Ketu', 120),
  ];
  return { lagnaSign: opts.lagnaSign ?? 0, planets };
}

describe('Milan Tables Mathematical Invariants', () => {
  it('covers all 27 Nakshatras with balanced Gana (9/9/9), Nadi (9/9/9), Rajju (6/6/6/6/3), and Yoni (0..13)', () => {
    expect(NAKSHATRA_MILAN_META).toHaveLength(27);

    const ganaCounts = [0, 0, 0];
    const nadiCounts = [0, 0, 0];
    const rajjuCounts: Record<string, number> = {};
    const genders = new Set<string>();

    NAKSHATRA_MILAN_META.forEach((m, idx) => {
      expect(m.index).toBe(idx);
      expect(m.yoniIndex).toBeGreaterThanOrEqual(0);
      expect(m.yoniIndex).toBeLessThanOrEqual(13);
      expect(['M', 'F']).toContain(m.yoniGender);
      genders.add(m.yoniGender);
      ganaCounts[m.gana] += 1;
      nadiCounts[m.nadi] += 1;
      rajjuCounts[m.rajju] = (rajjuCounts[m.rajju] ?? 0) + 1;
    });

    expect(ganaCounts).toEqual([9, 9, 9]);
    expect(nadiCounts).toEqual([9, 9, 9]);
    expect(rajjuCounts).toEqual({
      Pada: 6,
      Kati: 6,
      Nabhi: 6,
      Kanta: 6,
      Shira: 3,
    });
    expect(genders.size).toBe(2);
  });

  it('enforces 14x14 Yoni matrix symmetry, diagonal = 4, and 7 sworn enemies = 0', () => {
    expect(YONI_MATRIX).toHaveLength(14);
    for (let i = 0; i < 14; i += 1) {
      expect(YONI_MATRIX[i]).toHaveLength(14);
      expect(YONI_MATRIX[i][i]).toBe(4);
      for (let j = 0; j < 14; j += 1) {
        expect(YONI_MATRIX[i][j]).toBe(YONI_MATRIX[j][i]);
        expect(YONI_MATRIX[i][j]).toBeGreaterThanOrEqual(0);
        expect(YONI_MATRIX[i][j]).toBeLessThanOrEqual(4);
      }
    }
    for (const [a, b] of SWORN_YONI_ENEMIES) {
      expect(YONI_MATRIX[a][b]).toBe(0);
      expect(YONI_MATRIX[b][a]).toBe(0);
    }
  });

  it('generates programmatic 7x7 Graha Maitri table matching published classical values', () => {
    expect(GRAHA_MAITRI_MATRIX).toEqual([
      [5, 5, 5, 4, 5, 0, 0], // Sun
      [5, 5, 4, 1, 4, 0.5, 0.5], // Moon
      [5, 4, 5, 0.5, 5, 3, 0.5], // Mars
      [4, 1, 0.5, 5, 0.5, 5, 4], // Mercury
      [5, 4, 5, 0.5, 5, 0.5, 3], // Jupiter
      [0, 0.5, 3, 5, 0.5, 5, 5], // Venus
      [0, 0.5, 0.5, 4, 3, 5, 5], // Saturn
    ]);
  });

  it('covers all 12 signs in Vashya and handles float 15.0° Sagittarius/Capricorn split', () => {
    for (let s = 0; s < 12; s += 1) {
      expect(getVashyaCategory(s, 5)).toBeGreaterThanOrEqual(0);
      expect(getVashyaCategory(s, 5)).toBeLessThanOrEqual(4);
    }
    // Sagittarius (8): <15 Manava (1), >=15 Chatushpada (0)
    expect(getVashyaCategory(8, 14.99)).toBe(1);
    expect(getVashyaCategory(8, 15.0)).toBe(0);
    // Capricorn (9): <15 Chatushpada (0), >=15 Jalachara (2)
    expect(getVashyaCategory(9, 14.99)).toBe(0);
    expect(getVashyaCategory(9, 15.0)).toBe(2);
  });

  it('verifies classical Vedha 1..27 completeness, symmetry, and 19/28/37 sum rule', () => {
    const seen = new Set<number>();
    for (const [a, b] of VEDHA_MUTUAL_PAIRS) {
      seen.add(a);
      seen.add(b);
      const sumOneBased = (a + 1) + (b + 1);
      expect([19, 28, 37]).toContain(sumOneBased);
      expect(isVedhaObstructed(a, b)).toBe(true);
      expect(isVedhaObstructed(b, a)).toBe(true);
    }
    for (const x of VEDHA_SHIRA_TRIAD) {
      seen.add(x);
    }
    expect(seen.size).toBe(27);
    expect(isVedhaObstructed(4, 13)).toBe(true);
    expect(isVedhaObstructed(13, 22)).toBe(true);
    expect(isVedhaObstructed(4, 4)).toBe(false);
    expect(GANA_DIRECTIONAL_MATRIX).toEqual([
      [6, 6, 0],
      [5, 6, 0],
      [1, 0, 6],
    ]);
  });
});

describe('Milan Ashtakoota Rules, Exceptions, Manglik & Uncertainty Range', () => {
  it('matches hand-worked Sagittarius 14.9° Bride vs Capricorn 15.0° Groom boundary case (23.0 / 36)', () => {
    const c1 = makeSimpleChart({ moonLon: 254.9 }); // Sag 14.9 (PAsh 1)
    const c2 = makeSimpleChart({ moonLon: 285.0 }); // Cap 15.0 (Shravana 2)
    const res = computeKundliMilan({
      person1Name: 'Bride',
      person1Planets: c1.planets,
      person1LagnaSignIdx: c1.lagnaSign,
      person1Role: 'bride',
      person2Name: 'Groom',
      person2Planets: c2.planets,
      person2LagnaSignIdx: c2.lagnaSign,
      person2Role: 'groom',
    });

    expect(res.rawTotalScore).toBe(23.0);
    expect(res.adjustedTotalScore).toBe(23.0);
    expect(res.ashtakoota.find(k => k.id === 'vashya')?.rawScore).toBe(1.5);
    expect(res.ashtakoota.find(k => k.id === 'gana')?.rawScore).toBe(5);
  });

  it('keeps rawScore = 0 while firing N1 dual-sign Nadi & Bhakoot friendly-lord exemptions transparently', () => {
    // N1: Both Krittika (26.67..40.0), one in Aries (27°), one in Taurus (31°)
    const cAriesKrittika = makeSimpleChart({ moonLon: 27.5 });
    const cTaurusKrittika = makeSimpleChart({ moonLon: 31.5 });
    const n1Res = computeKundliMilan({
      person1Name: 'Bride',
      person1Planets: cAriesKrittika.planets,
      person1LagnaSignIdx: 0,
      person1Role: 'bride',
      person2Name: 'Groom',
      person2Planets: cTaurusKrittika.planets,
      person2LagnaSignIdx: 1,
      person2Role: 'groom',
    });
    const nadiN1 = n1Res.ashtakoota.find(k => k.id === 'nadi')!;
    expect(nadiN1.rawScore).toBe(0);
    expect(nadiN1.adjustedScore).toBe(8);
    expect(nadiN1.exceptionApplied).toContain('N1 Exemption');

    // Contested N3: Both Rohini in Taurus (42° Pada 1 vs 48° Pada 3) -> NOT exempt by default
    const cRohP1 = makeSimpleChart({ moonLon: 42.0 });
    const cRohP3 = makeSimpleChart({ moonLon: 48.0 });
    const n3Res = computeKundliMilan({
      person1Name: 'Bride',
      person1Planets: cRohP1.planets,
      person1LagnaSignIdx: 0,
      person1Role: 'bride',
      person2Name: 'Groom',
      person2Planets: cRohP3.planets,
      person2LagnaSignIdx: 1,
      person2Role: 'groom',
    });
    const nadiN3 = n3Res.ashtakoota.find(k => k.id === 'nadi')!;
    expect(nadiN3.rawScore).toBe(0);
    expect(nadiN3.adjustedScore).toBe(0);
    expect(nadiN3.contestedNote).toContain('Contested N3');

    // Bhakoot 6-8 with friendly lords (Cancer Moon vs Leo Moon: Mo & Su Maitri=5)
    const cCancer = makeSimpleChart({ moonLon: 100 }); // Cancer (lord Moon)
    const cSag = makeSimpleChart({ moonLon: 250 }); // Sagittarius (lord Jupiter, 6-8 from Cancer)
    const bhRes = computeKundliMilan({
      person1Name: 'Bride',
      person1Planets: cCancer.planets,
      person1LagnaSignIdx: 0,
      person1Role: 'bride',
      person2Name: 'Groom',
      person2Planets: cSag.planets,
      person2LagnaSignIdx: 1,
      person2Role: 'groom',
    });
    const bh = bhRes.ashtakoota.find(k => k.id === 'bhakoot')!;
    expect(bh.rawScore).toBe(0);
    expect(bh.adjustedScore).toBe(7);
  });

  it('enumerates Moon birth-time uncertainty scoreRange cleanly across Nakshatra/Pada boundaries', () => {
    // Moon near 13.3° (Aries 13°18' -> within 0.03° of Bharani at 13.333°)
    // ±60 min at 13.2 deg/day = ±0.55 deg -> spans Ashwini (0) and Bharani (1)!
    const states = enumerateMoonStates(13.3, 13.2, 60);
    expect(states.length).toBe(2);
    expect(states.map(s => s.nakIndex).sort()).toEqual([0, 1]);

    const c1 = makeSimpleChart({ moonLon: 13.3, moonSpeed: 13.2 });
    const c2 = makeSimpleChart({ moonLon: 100.0, moonSpeed: 13.2 });
    const res = computeKundliMilan({
      person1Name: 'A',
      person1Planets: c1.planets,
      person1LagnaSignIdx: 0,
      person1Role: 'groom',
      person1UncertaintyMinutes: 60,
      person2Name: 'B',
      person2Planets: c2.planets,
      person2LagnaSignIdx: 0,
      person2Role: 'bride',
    });
    expect(res.scoreRange).toBeDefined();
    expect(res.scoreRange!.maxAdjusted).toBeGreaterThanOrEqual(
      res.scoreRange!.minAdjusted,
    );
    expect(res.scoreRange!.sensitiveKootas.length).toBeGreaterThan(0);
  });

  it('evaluates Manglik 3-reference exemptions & marks Lagna unreliable when birth time uncertain', () => {
    // Mars in H7 Aquarius from Leo Lagna: H7 is dosha house, Aquarius is NOT exempted -> Active
    // Wait: Leo Lagna makes Mars Yogakaraka (Cancer/Leo Lagna)! Let's test Virgo Lagna (H7 Pisces -> exempt by H8 only? Wait Mars H7 Pisces from Virgo Lagna -> active; Moon/Venus clear)
    const cUnknown = makeSimpleChart({
      moonLon: 40, // Taurus Moon -> Mars in H11 Pisces (not Kuja)
      venusLon: 40, // Taurus Venus -> Mars in H11 Pisces (not Kuja)
      marsLon: 340, // Pisces (11) -> H7 from Virgo Lagna (5)
      jupiterLon: 10, // Aries Jupiter -> not aspecting Pisces
      lagnaSign: 5, // Virgo
    });
    const cClear = makeSimpleChart({
      moonLon: 70,
      marsLon: 200,
      venusLon: 140,
      jupiterLon: 10,
      lagnaSign: 2,
    });
    const uncertainRes = computeKundliMilan({
      person1Name: 'Uncertain',
      person1Planets: cUnknown.planets,
      person1LagnaSignIdx: cUnknown.lagnaSign,
      person1Confidence: 'unknown',
      person1UncertaintyMinutes: 720,
      person1D1LagnaMargin: 45,
      person2Name: 'Clear',
      person2Planets: cClear.planets,
      person2LagnaSignIdx: cClear.lagnaSign,
    });
    const lagnaRef = uncertainRes.manglikDetail.person1Refs.find(
      r => r.reference === 'Lagna',
    )!;
    expect(lagnaRef.unreliableDueToUncertainty).toBe(true);
    expect(lagnaRef.active).toBe(false);
    expect(uncertainRes.manglikDetail.person1EffectiveActive).toBe(false);
  });
});
