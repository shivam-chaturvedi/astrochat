declare const require: (mod: string) => any;
declare const __dirname: string;

import {
  FORBIDDEN_DISPLAY_CHARS_RE,
  normalizeDisplayText,
} from '../src/utils/textNormalizer';

describe('10-Step Display Text Normalizer', () => {
  test('applies all 10 normalization rules cleanly and idempotently', () => {
    const raw =
      '\uFEFF### Heading\n' +
      '> **Bold** quote \u201Csteady\u201D & \u2018calm\u2019\u2026\u00A0\n' +
      'Jan\u2013Feb \u2014 score \u22123   \r\n\r\n\r\n' +
      'S\u0430turn in \uFF21\uFF52\uFF49\uFF45\uFF53 (\uD835\uDC07\uD835\uDC28\uD835\uDC2E\uD835\uDC2C\uD835\uDC1E 7) \uFB01nance\t ';
    const out = normalizeDisplayText(raw);
    expect(out).not.toContain('*');
    expect(out).not.toContain('#');
    expect(out).not.toContain('>');
    expect(FORBIDDEN_DISPLAY_CHARS_RE.test(out)).toBe(false);
    expect(out).toContain('Heading');
    expect(out).toContain('"steady" & \'calm\'...');
    expect(out).toContain('Jan to Feb, score -3');
    expect(out).toContain('Saturn in Aries (House 7) finance');
    expect(normalizeDisplayText(out)).toBe(out);
  });

  test('preserves negative coordinates, UTC offsets, arithmetic hyphens, >=, and ±', () => {
    const samples = [
      'Sydney (-33.8688, 151.2093)',
      'UTC -05:30',
      'UTC +05:30',
      'Birth time uncertainty ± 15 min',
      '>= 60 min (Default)',
      '5 - 3 = 2',
    ];
    for (const sample of samples) {
      expect(normalizeDisplayText(sample)).toBe(sample);
    }
  });

  test('preserves Devanagari Virama+ZWJ/ZWNJ conjuncts while stripping stray ZWJ/ZWNJ in Latin text', () => {
    const devanagari =
      'आपकी\u200B कुंडली \u094D\u200D और \u094D\u200C स्थिर है।';
    const out = normalizeDisplayText(devanagari);
    expect(out).toContain('\u094D\u200D');
    expect(out).toContain('\u094D\u200C');
    expect(out).not.toContain('\u200B');

    const latinStray = 'Sat\u200Curn\u200D period';
    expect(normalizeDisplayText(latinStray)).toBe('Saturn period');
  });

  test('src/screens and src/components contain zero un-normalized Unicode characters in code lines', () => {
    const fs = require('fs');
    const path = require('path');
    const violations: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const lines = fs.readFileSync(full, 'utf8').split('\n');
          lines.forEach((line: string, idx: number) => {
            const trimmed = line.trim();
            if (
              trimmed.startsWith('//') ||
              trimmed.startsWith('/*') ||
              trimmed.startsWith('*')
            ) {
              return;
            }
            if (FORBIDDEN_DISPLAY_CHARS_RE.test(line)) {
              violations.push(`${full}:${idx + 1}: ${trimmed}`);
            }
          });
        }
      }
    }

    const root = path.resolve(__dirname, '..');
    walk(path.join(root, 'src', 'screens'));
    walk(path.join(root, 'src', 'components'));
    expect(violations).toEqual([]);
  });
});
