import {
  SLOT_WEIGHTS,
  computeBavTransitEffect,
  scoreHoroscopeCategory,
} from '../src/engine/horoscopeCategories';
import { HoroscopeFactor } from '../src/types/horoscope';

describe('H6: Two-Level Slot-Normalized Scoring & Guardrails', () => {
  test('matches exact Section 11 worked numerical example (Monthly Career w/ uncertain birth time)', () => {
    const factors: HoroscopeFactor[] = [
      // Slot A: 2 available Karakas (sum wt = 2.0) + 3 unavailable Lagna factors (sum wt = 3.0 -> total 5.0 -> 2/5 = 0.40)
      {
        id: 'a-sun',
        slot: 'A',
        category: 'career',
        label: 'Sun Karaka',
        sourceRule: 'BPHS',
        weight: 1.0,
        tau: 1,
        effect: 0.5,
        available: true,
        detail: 'Strong Sun',
      },
      {
        id: 'a-sat',
        slot: 'A',
        category: 'career',
        label: 'Saturn Karaka',
        sourceRule: 'BPHS',
        weight: 1.0,
        tau: 1,
        effect: -0.4,
        available: true,
        detail: 'Challenging Saturn',
      },
      {
        id: 'a-lagna-omitted',
        slot: 'A',
        category: 'career',
        label: 'H10 Lord + SAV + D10',
        sourceRule: 'BPHS',
        weight: 3.0,
        tau: 1,
        effect: 0,
        available: false,
        detail: 'Omitted',
      },
      // Slot B: full 1.0 availability, +0.80
      {
        id: 'b-md-ad',
        slot: 'B',
        category: 'career',
        label: 'Supportive Dasha',
        sourceRule: 'BPHS',
        weight: 1.0,
        tau: 1,
        effect: 0.8,
        available: true,
        detail: 'Supportive Dasha',
      },
      // Slot C: Saturn (-0.80, w=1.5) + Jupiter (+0.40, w=0.5) => sHat = -0.50, m+ = 0.10, m- = 0.60
      {
        id: 'c-sat',
        slot: 'C',
        category: 'career',
        label: 'Saturn Gochara',
        sourceRule: 'Phaladeepika',
        weight: 1.5,
        tau: 1,
        effect: -0.8,
        available: true,
        detail: 'Saturn adverse',
      },
      {
        id: 'c-jup',
        slot: 'C',
        category: 'career',
        label: 'Jupiter Gochara',
        sourceRule: 'Phaladeepika',
        weight: 0.5,
        tau: 1,
        effect: 0.4,
        available: true,
        detail: 'Jupiter supportive',
      },
    ];

    const res = scoreHoroscopeCategory({
      category: 'career',
      horizon: 'month',
      factors,
      birthTimeConfidence: 'unknown',
      d1LagnaReliable: false,
      vargaReliable: false,
    });

    expect(res.coverageRatio).toBeCloseTo(0.82, 4);
    expect(res.netScore).toBeCloseTo(-0.01, 4);
    expect(res.positiveMass).toBeCloseTo(0.32, 4);
    expect(res.negativeMass).toBeCloseTo(0.33, 4);
    expect(res.positiveMass + res.negativeMass).toBeLessThanOrEqual(1.0);
    expect(res.positiveMass - res.negativeMass).toBeCloseTo(res.netScore!, 4);
    expect(res.statusLabel).toBe('Mixed');
    expect(res.confidenceTier).toBe('low');
  });

  test('returns Insufficient Data (netScore === null) when coverageRatio < 0.25 or W_avail === 0', () => {
    const emptyRes = scoreHoroscopeCategory({
      category: 'finance',
      horizon: 'day',
      factors: [],
      birthTimeConfidence: 'unknown',
      d1LagnaReliable: false,
    });
    expect(emptyRes.netScore).toBeNull();
    expect(emptyRes.statusLabel).toBe('Insufficient Data');
    expect(emptyRes.confidenceTier).toBe('low');

    // Only Slot D available in Day (w_D = 0.15 < 0.25 threshold)
    const lowCov = scoreHoroscopeCategory({
      category: 'finance',
      horizon: 'day',
      factors: [
        {
          id: 'a-unavail',
          slot: 'A',
          category: 'finance',
          label: 'Unavailable',
          sourceRule: 'BPHS',
          weight: 1,
          tau: 1,
          effect: 0,
          available: false,
          detail: 'Missing',
        },
        {
          id: 'd-moon',
          slot: 'D',
          category: 'finance',
          label: 'Moon',
          sourceRule: 'Phaladeepika',
          weight: 1,
          tau: 1,
          effect: 0.7,
          available: true,
          detail: 'Good Moon',
        },
      ],
      birthTimeConfidence: 'unknown',
      d1LagnaReliable: false,
    });
    expect(lowCov.coverageRatio).toBeCloseTo(0.15, 4);
    expect(lowCov.netScore).toBeNull();
    expect(lowCov.statusLabel).toBe('Insufficient Data');
  });

  test('keeps SLOT_WEIGHTS normalized to 1.00, BAV effect bounded <= 0.934, and tau subdivision invariant', () => {
    for (const h of ['day', 'week', 'month', 'year'] as const) {
      const sum = Object.values(SLOT_WEIGHTS[h]).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1.0, 6);
    }

    const maxPos = computeBavTransitEffect(1, 6, 'Yogakaraka');
    expect(maxPos).toBeLessThanOrEqual(0.94);
    expect(maxPos).toBeGreaterThan(0.9);

    // Splitting one 1.0 planet interval into 0.4 + 0.6 tau pieces must yield IDENTICAL netScore & masses
    const single = scoreHoroscopeCategory({
      category: 'health',
      horizon: 'month',
      factors: [
        { id: 'c1', slot: 'C', category: 'health', label: 'Jup', sourceRule: 'Ph', weight: 1, tau: 1, effect: 0.6, available: true, detail: 'ok' },
      ],
      birthTimeConfidence: 'exact',
      d1LagnaReliable: true,
    });
    const split = scoreHoroscopeCategory({
      category: 'health',
      horizon: 'month',
      factors: [
        { id: 'c1a', slot: 'C', category: 'health', label: 'Jup', sourceRule: 'Ph', weight: 1, tau: 0.4, effect: 0.6, available: true, detail: 'ok' },
        { id: 'c1b', slot: 'C', category: 'health', label: 'Jup', sourceRule: 'Ph', weight: 1, tau: 0.6, effect: 0.6, available: true, detail: 'ok' },
      ],
      birthTimeConfidence: 'exact',
      d1LagnaReliable: true,
    });
    expect(split.netScore).toBeCloseTo(single.netScore!, 6);
    expect(split.positiveMass).toBeCloseTo(single.positiveMass, 6);
    expect(split.summaryText.toLowerCase()).not.toMatch(/cancer|tumor|diabetes|disease|diagnos/);
  });
});
