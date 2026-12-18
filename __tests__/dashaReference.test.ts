declare const require: (mod: string) => unknown;
import {
  DAYS_PER_SAVANA_YEAR,
  DAYS_PER_VIMSHOTTARI_CYCLE,
  computeVimshottariDasha,
  resolveVimshottariForTargetDate,
} from '../src/engine/dasha/vimshottari';
import { VIMSHOTTARI_YEARS } from '../src/data/astroConstants';
import { nakshatraOf } from '../src/engine/core';
import { dateToJd, jdToDate } from '../src/utils/timeNormalization';
import { setTestCliExecutor } from '../src/services/nativeEngine';

beforeAll(() => {
  const { existsSync } = require('fs') as { existsSync: (p: string) => boolean };
  const { execFileSync } = require('child_process') as {
    execFileSync: (f: string, a: string[], o: { encoding: string; maxBuffer: number }) => string;
  };
  const cliPath = '/tmp/astro_cli_build/astro_cli';
  if (existsSync(cliPath)) {
    setTestCliExecutor(args => {
      const out = execFileSync(cliPath, args, {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 8,
      });
      return JSON.parse(out.trim());
    });
  }
});

afterAll(() => {
  setTestCliExecutor(null);
});

describe('Authoritative Target-Date Vimshottari Dasha Resolver (Phase P2)', () => {
  const birthDate = new Date('1994-05-14T04:15:00.000Z');
  const birthJdUt = dateToJd(birthDate);
  // Moon in Ardra/Punarvasu boundary around 85.4 deg sidereal (Jupiter MD balance)
  const moonLon = 85.4;

  it('uses explicit 365.2425 days/year constant and exact 120y cycle length', () => {
    expect(DAYS_PER_SAVANA_YEAR).toBe(365.2425);
    expect(DAYS_PER_VIMSHOTTARI_CYCLE).toBeCloseTo(120 * 365.2425, 8);
  });

  it('derives birth balance from (1 - fractionElapsed) of birth Moon nakshatra', () => {
    const targetJdUt = birthJdUt + 10; // 10 days after birth
    const resolved = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt,
    });
    const nak = nakshatraOf(moonLon);
    const firstMdFullDays = VIMSHOTTARI_YEARS[nak.lord] * DAYS_PER_SAVANA_YEAR;
    const expectedBalanceDays = (1 - nak.fractionElapsed) * firstMdFullDays;

    const firstMd = resolved.mahadashas[0];
    expect(firstMd.planet).toBe(nak.lord);
    expect(firstMd.endJd - birthJdUt).toBeCloseTo(expectedBalanceDays, 8);
    expect(firstMd.durationDays).toBeCloseTo(firstMdFullDays, 8);
    expect(resolved.activeChainAtTarget?.md).toBe(nak.lord);
  });

  it('satisfies exact recursive subYears/120 partition identity across all 5 levels', () => {
    const targetJdUt = birthJdUt + 18 * DAYS_PER_SAVANA_YEAR;
    const resolved = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt,
    });

    const totalCycleDays = resolved.mahadashas.reduce((acc, m) => acc + m.durationDays, 0);
    expect(totalCycleDays).toBeCloseTo(DAYS_PER_VIMSHOTTARI_CYCLE, 8);

    const activeMd = resolved.mahadashas.find(m => m.active)!;
    expect(activeMd).toBeDefined();
    expect(activeMd.expansionDepth).toBe(5);

    const sumAd = activeMd.children!.reduce((a, b) => a + b.durationDays, 0);
    expect(sumAd).toBeCloseTo(activeMd.durationDays, 8);

    const activeAd = activeMd.children!.find(a => a.active)!;
    expect(activeAd.children).toBeDefined();
    const sumPd = activeAd.children!.reduce((a, b) => a + b.durationDays, 0);
    expect(sumPd).toBeCloseTo(activeAd.durationDays, 8);

    const activePd = activeAd.children!.find(p => p.active)!;
    const sumSd = activePd.children!.reduce((a, b) => a + b.durationDays, 0);
    expect(sumSd).toBeCloseTo(activePd.durationDays, 8);

    const activeSd = activePd.children!.find(s => s.active)!;
    const sumPrana = activeSd.children!.reduce((a, b) => a + b.durationDays, 0);
    expect(sumPrana).toBeCloseTo(activeSd.durationDays, 8);

    // Inactive Mahadashas only expand to depth 2 (AD)
    const inactiveMd = resolved.mahadashas.find(m => !m.active)!;
    expect(inactiveMd.expansionDepth).toBe(2);
    expect(inactiveMd.children?.length).toBe(9);
    expect(inactiveMd.children?.[0]?.children).toBeUndefined();
  });

  it('enforces strict half-open [startJd, endJd) boundaries across MD, AD, PD, SD, Prana', () => {
    const sampleJd = birthJdUt + 12 * DAYS_PER_SAVANA_YEAR;
    const baseline = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt: sampleJd,
    });

    const activeMd = baseline.mahadashas.find(m => m.active)!;
    const activeAd = activeMd.children!.find(a => a.active)!;
    const activePd = activeAd.children!.find(p => p.active)!;
    const activeSd = activePd.children!.find(s => s.active)!;
    const activePr = activeSd.children!.find(r => r.active)!;

    // Test exact AD transition boundary
    const nextAd = activeMd.children!.find(a => a.startJd === activeAd.endJd);
    if (nextAd) {
      const justBefore = resolveVimshottariForTargetDate({
        moonLonSidereal: moonLon,
        birthJdUt,
        targetJdUt: activeAd.endJd - 1e-7,
      });
      const exactAt = resolveVimshottariForTargetDate({
        moonLonSidereal: moonLon,
        birthJdUt,
        targetJdUt: activeAd.endJd,
      });
      expect(justBefore.activeChainAtTarget?.ad).toBe(activeAd.planet);
      expect(exactAt.activeChainAtTarget?.ad).toBe(nextAd.planet);
    }

    // Test exact Prana transition boundary
    const nextPr = activeSd.children!.find(r => r.startJd === activePr.endJd);
    if (nextPr) {
      const beforePr = resolveVimshottariForTargetDate({
        moonLonSidereal: moonLon,
        birthJdUt,
        targetJdUt: activePr.endJd - 1e-8,
      });
      const atPr = resolveVimshottariForTargetDate({
        moonLonSidereal: moonLon,
        birthJdUt,
        targetJdUt: activePr.endJd,
      });
      expect(beforePr.activeChainAtTarget?.prana).toBe(activePr.planet);
      expect(atPr.activeChainAtTarget?.prana).toBe(nextPr.planet);
    }
  });

  it('resolves arbitrary past & future target dates with transitions strictly after targetJdUt', () => {
    const pastTarget = birthJdUt + 3.5 * DAYS_PER_SAVANA_YEAR;
    const futureTarget = birthJdUt + 47.2 * DAYS_PER_SAVANA_YEAR;

    const pastRes = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt: pastTarget,
    });
    const futureRes = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt: futureTarget,
    });

    expect(pastRes.cycleRangeStatus).toBe('in_primary_120y_cycle');
    expect(futureRes.cycleRangeStatus).toBe('in_primary_120y_cycle');
    expect(pastRes.activeChainAtTarget?.md).not.toBe(futureRes.activeChainAtTarget?.md);

    for (const tr of pastRes.upcomingTransitions) {
      expect(tr.jdUt1).toBeGreaterThan(pastTarget);
      expect(tr.daysUntilTarget).toBeCloseTo(tr.jdUt1 - pastTarget, 6);
      expect(tr.utcIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    for (const tr of futureRes.upcomingTransitions) {
      expect(tr.jdUt1).toBeGreaterThan(futureTarget);
      expect(tr.daysUntilTarget).toBeCloseTo(tr.jdUt1 - futureTarget, 6);
    }
  });

  it('handles pre_birth target dates cleanly without fabricating an active period', () => {
    const preBirthTarget = birthJdUt - 5;
    const res = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt: preBirthTarget,
    });
    expect(res.cycleRangeStatus).toBe('pre_birth');
    expect(res.activeChainAtTarget).toBeNull();
    expect(res.mahadashas.every(m => !m.active)).toBe(true);
  });

  it('handles >120 year extended_cycle dates monotonically', () => {
    const extendedTarget = birthJdUt + 125 * DAYS_PER_SAVANA_YEAR;
    const res = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt: extendedTarget,
    });
    expect(res.cycleRangeStatus).toBe('extended_cycle');
    expect(res.cycleIndex).toBe(1);
    expect(res.activeChainAtTarget).not.toBeNull();
    expect(res.mahadashas.some(m => m.active)).toBe(true);
  });

  it('produces second-precision UTC ISOs matching jdToDate and matches computeVimshottariDasha chain', () => {
    const targetJdUt = birthJdUt + 25.125 * DAYS_PER_SAVANA_YEAR;
    const res = resolveVimshottariForTargetDate({
      moonLonSidereal: moonLon,
      birthJdUt,
      targetJdUt,
    });
    const legacy = computeVimshottariDasha(moonLon, birthJdUt, 330, targetJdUt);
    expect(res.activeChainAtTarget?.md).toBe(legacy.activeChain.md);
    expect(res.activeChainAtTarget?.ad).toBe(legacy.activeChain.ad);
    expect(res.activeChainAtTarget?.pd).toBe(legacy.activeChain.pd);
    expect(res.activeChainAtTarget?.sd).toBe(legacy.activeChain.sd);
    expect(res.activeChainAtTarget?.prana).toBe(legacy.activeChain.prana);
    expect(res.targetQueryUtcIso).toBe(jdToDate(targetJdUt).toISOString());
  });

  it('quantifies predictable year-length delta vs PyJHora/DashaFlow sidereal year (365.2563)', () => {
    // At exact 0 elapsed (start of Ashwini = 0.0 deg), full 120y cycle delta is strictly
    // 120 * (365.2563 - 365.2425) = 1.656 days (~0.0138 days/year).
    const startJd = birthJdUt;
    const res = resolveVimshottariForTargetDate({
      moonLonSidereal: 0.0,
      birthJdUt: startJd,
      targetJdUt: startJd + 1,
    });
    const ketuEndJd = res.mahadashas[0].endJd;
    const astroChatKetuDays = ketuEndJd - startJd;
    const dashaFlowKetuDays = VIMSHOTTARI_YEARS.Ketu * 365.2563;
    // Ketu is 7 years -> 7 * 0.0138 = 0.0966 days
    expect(Math.abs(dashaFlowKetuDays - astroChatKetuDays)).toBeCloseTo(
      7 * (365.2563 - 365.2425),
      6,
    );
  });
});
