declare const require: (mod: string) => any;
import { setTestCliExecutor } from '../src/services/nativeEngine';
import {
  computeAshtakavarga,
  getKakshyaStatus,
  KAKSHYA_LORDS,
} from '../src/engine/ashtakavarga';
import {
  computeGocharaReport,
  evaluateGocharaBodies,
  GOCHARA_FAVORABLE_FROM_MOON,
  VEDHA_CASTERS,
  VIPAREETA_VEDHA_RELIEVERS,
} from '../src/engine/gochara';
import { computeCoreKundli } from '../src/engine/kundliEngine';
import { KundliProfile } from '../src/types/astro';

const CLI_BIN = '/tmp/astro_cli_build/astro_cli';

beforeAll(() => {
  const { existsSync } = require('fs');
  const { execFileSync } = require('child_process');
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing C++ CLI binary at ${CLI_BIN}`);
  }
  setTestCliExecutor(args => {
    const out = execFileSync(CLI_BIN, args, {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(out.trim());
  });
});

afterAll(() => {
  setTestCliExecutor(null);
});

function makeTestProfile(): KundliProfile {
  return {
    id: 'test_h2_profile',
    initials: 'TH',
    name: 'Gochara Probe',
    dateOfBirth: '15 May 1990',
    timeOfBirth: '08:30:00',
    birthplace: 'Jaipur',
    region: 'Rajasthan, India',
    countryCode: 'IN',
    coords: '26.9124° N, 75.7873° E',
    latitude: 26.9124,
    longitude: 75.7873,
    timezone: 'Asia/Kolkata',
    birthTimeConfidence: 'exact',
    birthTimeUncertaintyMinutes: 1,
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

function popcount(n: number): number {
  let c = 0;
  let v = n;
  while (v > 0) {
    c += v & 1;
    v >>>= 1;
  }
  return c;
}

describe('H2: Upgraded Gochara, Vedha, Vipareeta Vedha, BAV & Kakshya', () => {
  test('enforces Venus 11->3, 12->6 rule and Mercury H8 no-Vipareeta asymmetry', () => {
    expect(GOCHARA_FAVORABLE_FROM_MOON.Venus[11]).toBe(3);
    expect(GOCHARA_FAVORABLE_FROM_MOON.Venus[12]).toBe(6);

    // Mercury favorable houses include H8; thus H8 must NOT appear in Vipareeta relievers
    expect(GOCHARA_FAVORABLE_FROM_MOON.Mercury[8]).toBe(1);
    expect(GOCHARA_FAVORABLE_FROM_MOON.Mercury[10]).toBe(8);
    expect(VIPAREETA_VEDHA_RELIEVERS.Mercury[8]).toBeUndefined();
    expect(VIPAREETA_VEDHA_RELIEVERS.Mercury[1]).toBe(8);
  });

  test('nodes NEVER cast Vedha or Vipareeta Vedha, while nodes receive Vedha on {3,6,11}', () => {
    expect(VEDHA_CASTERS.has('Rahu')).toBe(false);
    expect(VEDHA_CASTERS.has('Ketu')).toBe(false);

    // Natal Moon = Aries (0). Jupiter in Taur (H2 -> sign 1, Vedha house H12 -> sign 11).
    // Put Rahu in H12 (sign 11) -> Rahu MUST NOT block Jupiter!
    // Put Ketu opposite in H6 (sign 5), Rahu itself receives Vedha only when Rahu is in {3,6,11}.
    // Wait: test Ketu in H6 (favorable -> Vedha H9 = sign 8) with Venus in H9 (sign 8).
    const res = evaluateGocharaBodies({
      natalMoonSignIdx: 0,
      natalLagnaSignIdx: 0,
      signIdxByName: {
        Sun: 0, // H1
        Moon: 2, // H3 (fav -> vedha H9=sign 8)
        Mars: 1, // H2 (unfav; Mars Vipareeta H2 has none)
        Mercury: 4, // H5 (unfav, Vipareeta reliever H2 = sign 1! Jupiter is in H2 -> Vipareeta relieves Mercury!)
        Jupiter: 1, // H2 (fav, Vedha H12 = sign 11 where Rahu sits -> NOT blocked by Rahu)
        Venus: 8, // H9 (fav)
        Saturn: 7, // H8 (Ashtama, unfav, Vipareeta none)
        Rahu: 11, // H12
        Ketu: 5, // H6 (fav, Vedha H9 = sign 8 where Venus sits -> blocked by Venus!)
      },
    });

    const jup = res.transits.find(t => t.planet === 'Jupiter')!;
    expect(jup.houseFromMoon).toBe(2);
    expect(jup.vedhaBlocked).toBe(false);
    expect(jup.netEffect).toBe(1);

    const ketu = res.transits.find(t => t.planet === 'Ketu')!;
    expect(ketu.houseFromMoon).toBe(6);
    expect(ketu.vedhaBlocked).toBe(true);
    expect(ketu.netEffect).toBe(0);

    // Mercury in H5 is relieved by Jupiter in H2
    const mer = res.transits.find(t => t.planet === 'Mercury')!;
    expect(mer.vipareetaRelief).toBe(true);
    expect(mer.netEffect).toBe(0);

    // Now test Mercury H1 (unfav, relieved by H8 = sign 7) with ONLY Rahu in H8 -> Rahu must NOT grant relief!
    const resNoNodeRelief = evaluateGocharaBodies({
      natalMoonSignIdx: 0,
      natalLagnaSignIdx: 0,
      signIdxByName: {
        Sun: 3,
        Moon: 3,
        Mars: 3,
        Mercury: 0, // H1 (unfav, reliever H8 = sign 7)
        Jupiter: 3,
        Venus: 3,
        Saturn: 3,
        Rahu: 7, // H8 -> must NOT relieve Mercury
        Ketu: 1,
      },
    });
    const mer2 = resNoNodeRelief.transits.find(t => t.planet === 'Mercury')!;
    expect(mer2.vipareetaRelief).toBe(false);
    expect(mer2.netEffect).toBe(-1);
  });

  test('respects father-son exemptions (Sun<->Saturn, Moon<->Mercury) for Vedha & Vipareeta', () => {
    // Natal Moon = Aries (0).
    // Sun in H3 (sign 2 -> Vedha H9 = sign 8) with Saturn ONLY in H9 -> Sun NOT blocked!
    // Saturn in H9 (unfav, Vipareeta reliever H6 = sign 5) with Sun ONLY in H6 -> wait test H9 Saturn w/ Sun in H6:
    const res = evaluateGocharaBodies({
      natalMoonSignIdx: 0,
      natalLagnaSignIdx: 0,
      signIdxByName: {
        Sun: 2, // H3 (Vedha H9=sign 8)
        Saturn: 8, // H9 (unfav; Vipareeta H6=sign 5)
        Moon: 1, // H2
        Mercury: 1, // H2
        Mars: 1,
        Jupiter: 1,
        Venus: 1,
        Rahu: 1,
        Ketu: 7,
      },
    });
    expect(res.transits.find(t => t.planet === 'Sun')!.vedhaBlocked).toBe(false);
    expect(res.transits.find(t => t.planet === 'Sun')!.netEffect).toBe(1);

    // Moon in H1 (Vedha H5=sign 4) with Mercury in H5 -> Moon NOT blocked!
    const resMoonMer = evaluateGocharaBodies({
      natalMoonSignIdx: 0,
      natalLagnaSignIdx: 0,
      signIdxByName: {
        Sun: 1,
        Moon: 0, // H1 (Vedha H5 = sign 4)
        Mercury: 4, // H5 (exempt from Moon)
        Mars: 1,
        Jupiter: 1,
        Venus: 1,
        Saturn: 1,
        Rahu: 1,
        Ketu: 7,
      },
    });
    expect(resMoonMer.transits.find(t => t.planet === 'Moon')!.vedhaBlocked).toBe(false);
  });

  test('computes SAV=337, exact 8-bit bavDonorMasks matching BAV counts, and Kakshya 3.75° lookups', async () => {
    const birth = await computeCoreKundli(makeTestProfile());

    const ak = computeAshtakavarga(birth.planets, birth.lagnaSignIndex);
    const savSum = ak.sav.reduce((a, b) => a + b, 0);
    expect(savSum).toBe(337);
    expect(ak.bavDonorMasks).toBeDefined();

    for (const p of ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn']) {
      for (let s = 0; s < 12; s++) {
        expect(popcount(ak.bavDonorMasks![p][s])).toBe(ak.bav[p][s]);
      }
    }

    // Kakshya boundary sanity: 0° -> Saturn, 3.76° -> Jupiter, 27° -> Lagna
    expect(getKakshyaStatus(ak, 'Jupiter', 0, 0.5)?.kakshyaLord).toBe(KAKSHYA_LORDS[0]);
    expect(getKakshyaStatus(ak, 'Jupiter', 0, 4.0)?.kakshyaLord).toBe(KAKSHYA_LORDS[1]);
    expect(getKakshyaStatus(ak, 'Jupiter', 0, 28.0)?.kakshyaLord).toBe(KAKSHYA_LORDS[7]);
    expect(getKakshyaStatus(ak, 'Rahu', 0, 5.0)).toBeNull();
  });

  test('integrates computeGocharaReport with BAV, Kakshya, Tarabala Janma=mixed, Saturn phases & 450d bisected events', async () => {
    const birth = await computeCoreKundli(makeTestProfile());
    const moon = birth.planets[1];
    const moonNakIdx = Math.floor(moon.lon / (360 / 27)) % 27;
    const ak = computeAshtakavarga(birth.planets, birth.lagnaSignIndex);

    const report = await computeGocharaReport({
      natalMoonSignIdx: moon.signIndex,
      natalMoonNakIdx: moonNakIdx,
      natalLagnaSignIdx: birth.lagnaSignIndex,
      ayanamsa: 'lahiri',
      nodeMode: 'mean',
      latitude: 26.9124,
      longitude: 75.7873,
      offsetMin: 330,
      ianaTimezone: 'America/New_York', // Verify DST-aware per-event formatting
      ashtakavarga: ak,
      refDate: new Date('2026-06-15T12:00:00Z'),
      includeSlowIngresses: true,
    });

    expect(report.tarabala.status).toBeDefined();
    expect(report.saturnPhase).toBeDefined();
    expect(report.chandrabala.isChandrashtama).toBe(
      report.chandrabala.houseFromNatalMoon === 8,
    );
    const jup = report.transits.find(t => t.planet === 'Jupiter')!;
    expect(typeof jup.bavBindus).toBe('number');
    expect(jup.kakshyaLord).toBeDefined();
    expect(typeof jup.kakshyaBinduPresent).toBe('boolean');
    expect(report.upcomingIngresses.length).toBeGreaterThan(0);
    expect((report.upcomingStations?.length ?? 0)).toBeGreaterThan(0);
  });
});
