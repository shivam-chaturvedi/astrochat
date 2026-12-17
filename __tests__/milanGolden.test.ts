declare const require: (mod: string) => unknown;
import { computeMinimalMilanChartData } from '../src/engine/kundliEngine';
import { computeKundliMilan } from '../src/engine/milan';
import {
  setTestCliExecutor,
} from '../src/services/nativeEngine';
import {
  KundliProfile,
  MilanMatchSettings,
  MilanPartnerRole,
  PlanetPosition,
} from '../src/types/astro';
import { resolveUncertaintyMinutes } from '../src/utils/timeNormalization';

const GOLDEN = require('./fixtures/milan_golden_50.json') as {
  realBirthPairs: Array<{
    id: string;
    person1Role: MilanPartnerRole;
    person1: {
      name: string;
      dateOfBirth: string;
      timeOfBirth: string;
      latitude: number;
      longitude: number;
      timezone: string;
      manualUtcOffsetMinutes?: number;
      dstFold?: 0 | 1;
    };
    person2: {
      name: string;
      dateOfBirth: string;
      timeOfBirth: string;
      latitude: number;
      longitude: number;
      timezone: string;
      manualUtcOffsetMinutes?: number;
      dstFold?: 0 | 1;
    };
    expectedRaw: number;
    expectedAdjusted: number;
    expectedKootas?: Record<string, number>;
    expectedManglikActive?: boolean;
    expectedManglikCancelled?: boolean;
  }>;
  syntheticPairs: Array<{
    id: string;
    person1Role?: MilanPartnerRole;
    settings?: Partial<MilanMatchSettings>;
    p1: {
      moonLon: number;
      moonSpeed?: number;
      marsLon?: number;
      venusLon?: number;
      jupiterLon?: number;
      lagnaSign?: number;
      confidence?: 'exact' | '5m' | '15m' | 'unknown';
      uncMin?: number;
      d1Margin?: number;
    };
    p2: {
      moonLon: number;
      moonSpeed?: number;
      marsLon?: number;
      venusLon?: number;
      jupiterLon?: number;
      lagnaSign?: number;
      confidence?: 'exact' | '5m' | '15m' | 'unknown';
      uncMin?: number;
      d1Margin?: number;
    };
    expectedRaw?: number;
    expectedAdjusted?: number;
    expectedBhakootRaw?: number;
    expectedNadiRaw?: number;
    expectedKootas?: Record<string, number>;
    expectedKoota?: Record<string, number>;
    expectedRawTotalLessThanAdjusted?: boolean;
    expectNadiContestedNote?: boolean;
    expectedManglikActive?: boolean;
    expectedManglikCancelled?: boolean;
    expectLagnaUnreliable?: boolean;
    expectSensitiveKoota?: string;
  }>;
};

beforeAll(() => {
  const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
  const { execFileSync } = require('child_process') as {
    execFileSync: (f: string, a: string[], o: { encoding: string; maxBuffer: number }) => string;
  };
  const cliPath = '/tmp/astro_cli_build/astro_cli';
  if (!existsSync(cliPath)) {
    throw new Error(`Missing C++ CLI binary at ${cliPath}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(cliPath, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 8,
    });
    return JSON.parse(out.trim());
  });
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeTestProfile(
  id: string,
  raw: GOLDEN_PERSON_TYPE,
): KundliProfile {
  return {
    id,
    initials: 'TP',
    name: raw.name,
    dateOfBirth: raw.dateOfBirth,
    timeOfBirth: raw.timeOfBirth,
    birthplace: raw.name,
    region: '',
    coords: `${raw.latitude}, ${raw.longitude}`,
    latitude: raw.latitude,
    longitude: raw.longitude,
    timezone: raw.timezone,
    manualUtcOffsetMinutes: raw.manualUtcOffsetMinutes ?? null,
    dstFold: raw.dstFold ?? 0,
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: resolveUncertaintyMinutes('exact'),
    settings: { ayanamsa: 'lahiri', nodeMode: 'mean', houseSystem: 'whole_sign' },
    moonSignIndex: 0,
    moonSign: '',
    lagnaSign: '',
    lagnaDegree: '',
    lagnaNakshatra: '',
    moonNakshatra: '',
    sunSign: '',
    sunNakshatra: '',
    dashaSummary: '',
  };
}

type GOLDEN_PERSON_TYPE = typeof GOLDEN.realBirthPairs[number]['person1'];

function makeSynPlanet(name: string, lon: number, speedLon = 0): PlanetPosition {
  const norm = ((lon % 360) + 360) % 360;
  const signIndex = Math.floor(norm / 30) % 12;
  const nakIndex = Math.floor((norm * 3) / 40) % 27;
  const pada = Math.floor((norm - nakIndex * (40 / 3)) / (10 / 3)) + 1;
  return {
    id: name.toLowerCase(),
    name,
    abbr: name.slice(0, 2),
    lon: norm,
    lat: 0,
    distAu: 1,
    speedLon,
    signIndex,
    sign: '',
    degree: Math.floor(norm % 30),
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

function makeSynChart(spec: typeof GOLDEN.syntheticPairs[number]['p1']) {
  return {
    lagnaSign: spec.lagnaSign ?? 0,
    planets: [
      makeSynPlanet('Sun', 10),
      makeSynPlanet('Moon', spec.moonLon, spec.moonSpeed ?? 13.2),
      makeSynPlanet('Mars', spec.marsLon ?? 100),
      makeSynPlanet('Mercury', 20),
      makeSynPlanet('Jupiter', spec.jupiterLon ?? 10),
      makeSynPlanet('Venus', spec.venusLon ?? 40),
      makeSynPlanet('Saturn', 280),
      makeSynPlanet('Rahu', 300),
      makeSynPlanet('Ketu', 120),
    ],
  };
}

describe('Milan 50-Pair Golden Suite (Real C++ Births + Synthetic Coverage)', () => {
  it('loads exactly 50 golden pairs across real + synthetic sets', () => {
    expect(GOLDEN.realBirthPairs.length + GOLDEN.syntheticPairs.length).toBe(50);
  });

  it.each(GOLDEN.realBirthPairs.map(p => [p.id, p] as const))(
    'real SwissEph C++ pair: %s',
    async (_, pair) => {
      const p1 = makeTestProfile(`${pair.id}_1`, pair.person1);
      const p2 = makeTestProfile(`${pair.id}_2`, pair.person2);
      const d1 = await computeMinimalMilanChartData(p1);
      const d2 = await computeMinimalMilanChartData(p2);

      const res = computeKundliMilan({
        person1Name: p1.name,
        person1Planets: d1.planets,
        person1LagnaSignIdx: d1.lagnaSignIndex,
        person1Role: pair.person1Role,
        person1D1LagnaMargin: d1.d1LagnaMargin,
        person1ActiveMdEndJd: d1.activeMdEndJd,
        person2Name: p2.name,
        person2Planets: d2.planets,
        person2LagnaSignIdx: d2.lagnaSignIndex,
        person2Role: pair.person1Role === 'groom' ? 'bride' : 'groom',
        person2D1LagnaMargin: d2.d1LagnaMargin,
        person2ActiveMdEndJd: d2.activeMdEndJd,
      });

      expect(res.rawTotalScore).toBe(pair.expectedRaw);
      expect(res.adjustedTotalScore).toBe(pair.expectedAdjusted);
      if (pair.expectedKootas) {
        for (const [kId, score] of Object.entries(pair.expectedKootas)) {
          const item = res.ashtakoota.find(k => k.id === kId);
          expect(item?.adjustedScore).toBe(score);
        }
      }
      if (pair.expectedManglikActive !== undefined) {
        const anyActive =
          (res.manglikDetail.person1EffectiveActive ||
            res.manglikDetail.person2EffectiveActive) &&
          !res.manglikDetail.mutuallyCancelled;
        expect(anyActive).toBe(pair.expectedManglikActive);
      }
    },
  );

  it.each(GOLDEN.syntheticPairs.map(p => [p.id, p] as const))(
    'synthetic rule/boundary pair: %s',
    (_, pair) => {
      const c1 = makeSynChart(pair.p1);
      const c2 = makeSynChart(pair.p2);
      const role1: MilanPartnerRole = pair.person1Role ?? 'groom';
      const res = computeKundliMilan({
        person1Name: 'P1',
        person1Planets: c1.planets,
        person1LagnaSignIdx: c1.lagnaSign,
        person1Role: role1,
        person1Confidence: pair.p1.confidence ?? 'exact',
        person1UncertaintyMinutes: pair.p1.uncMin ?? 0,
        person1D1LagnaMargin: pair.p1.d1Margin,
        person2Name: 'P2',
        person2Planets: c2.planets,
        person2LagnaSignIdx: c2.lagnaSign,
        person2Role: role1 === 'groom' ? 'bride' : 'groom',
        person2Confidence: pair.p2.confidence ?? 'exact',
        person2UncertaintyMinutes: pair.p2.uncMin ?? 0,
        person2D1LagnaMargin: pair.p2.d1Margin,
        settings: pair.settings,
      });

      if (pair.expectedRaw !== undefined) {
        expect(res.rawTotalScore).toBe(pair.expectedRaw);
      }
      if (pair.expectedAdjusted !== undefined) {
        expect(res.adjustedTotalScore).toBe(pair.expectedAdjusted);
      }
      if (pair.expectedBhakootRaw !== undefined) {
        expect(res.ashtakoota.find(k => k.id === 'bhakoot')?.rawScore).toBe(
          pair.expectedBhakootRaw,
        );
      }
      if (pair.expectedNadiRaw !== undefined) {
        expect(res.ashtakoota.find(k => k.id === 'nadi')?.rawScore).toBe(
          pair.expectedNadiRaw,
        );
      }
      if (pair.expectedKootas) {
        for (const [kId, val] of Object.entries(pair.expectedKootas)) {
          expect(res.ashtakoota.find(k => k.id === kId)?.adjustedScore).toBe(val);
        }
      }
      if (pair.expectedKoota) {
        for (const [kId, val] of Object.entries(pair.expectedKoota)) {
          expect(res.ashtakoota.find(k => k.id === kId)?.adjustedScore).toBe(val);
        }
      }
      if (pair.expectedRawTotalLessThanAdjusted) {
        expect(res.rawTotalScore).toBeLessThan(res.adjustedTotalScore);
      }
      if (pair.expectNadiContestedNote) {
        expect(
          res.ashtakoota.find(k => k.id === 'nadi')?.contestedNote,
        ).toBeTruthy();
      }
      if (pair.expectedManglikActive !== undefined) {
        const oneSidedOrAny =
          (res.manglikDetail.person1EffectiveActive ||
            res.manglikDetail.person2EffectiveActive) &&
          !res.manglikDetail.mutuallyCancelled;
        expect(oneSidedOrAny).toBe(pair.expectedManglikActive);
      }
      if (pair.expectedManglikCancelled !== undefined) {
        expect(res.manglikDetail.mutuallyCancelled).toBe(
          pair.expectedManglikCancelled,
        );
      }
      if (pair.expectLagnaUnreliable) {
        const r = res.manglikDetail.person1Refs.find(x => x.reference === 'Lagna');
        expect(r?.unreliableDueToUncertainty).toBe(true);
      }
      if (pair.expectSensitiveKoota) {
        expect(res.scoreRange?.sensitiveKootas).toContain(
          pair.expectSensitiveKoota,
        );
      }
    },
  );
});
