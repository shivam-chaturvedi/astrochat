const DEVANAGARI_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0900, 0x097f],
  [0xa8e0, 0xa8ff],
  [0x1cd0, 0x1cff],
];

function isDevanagariCodePoint(cp: number): boolean {
  for (const [lo, hi] of DEVANAGARI_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

function isDevanagariAdjacent(chars: string[], index: number): boolean {
  const prev = index > 0 ? chars[index - 1].codePointAt(0) ?? -1 : -1;
  const next =
    index + 1 < chars.length ? chars[index + 1].codePointAt(0) ?? -1 : -1;
  return isDevanagariCodePoint(prev) || isDevanagariCodePoint(next);
}

const HOMOGLYPH_MAP: Readonly<Record<string, string>> = {
  // Cyrillic -> Latin
  '\u0430': 'a',
  '\u0435': 'e',
  '\u043E': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0445': 'x',
  '\u0443': 'y',
  '\u0456': 'i',
  '\u0410': 'A',
  '\u0412': 'B',
  '\u0415': 'E',
  '\u041A': 'K',
  '\u041C': 'M',
  '\u041D': 'H',
  '\u041E': 'O',
  '\u0420': 'P',
  '\u0421': 'C',
  '\u0422': 'T',
  '\u0425': 'X',
  // Greek -> Latin
  '\u0391': 'A',
  '\u0392': 'B',
  '\u0395': 'E',
  '\u0396': 'Z',
  '\u0397': 'H',
  '\u0399': 'I',
  '\u039A': 'K',
  '\u039C': 'M',
  '\u039D': 'N',
  '\u039F': 'O',
  '\u03A1': 'P',
  '\u03A4': 'T',
  '\u03A7': 'X',
  '\u03BF': 'o',
};

function mapMathAlphanumericCodePoint(cp: number): string | null {
  const ranges: ReadonlyArray<readonly [number, number, number]> = [
    // Uppercase A-Z blocks in Mathematical Alphanumeric Symbols
    [0x1d400, 0x1d419, 65],
    [0x1d434, 0x1d44d, 65],
    [0x1d468, 0x1d481, 65],
    [0x1d49c, 0x1d4b5, 65],
    [0x1d4d0, 0x1d4e9, 65],
    [0x1d504, 0x1d51d, 65],
    [0x1d538, 0x1d551, 65],
    [0x1d56c, 0x1d585, 65],
    [0x1d5a0, 0x1d5b9, 65],
    [0x1d5d4, 0x1d5ed, 65],
    [0x1d608, 0x1d621, 65],
    [0x1d63c, 0x1d655, 65],
    [0x1d670, 0x1d689, 65],
    // Lowercase a-z blocks
    [0x1d41a, 0x1d433, 97],
    [0x1d44e, 0x1d467, 97],
    [0x1d482, 0x1d49b, 97],
    [0x1d4b6, 0x1d4cf, 97],
    [0x1d4ea, 0x1d503, 97],
    [0x1d51e, 0x1d537, 97],
    [0x1d552, 0x1d56b, 97],
    [0x1d586, 0x1d59f, 97],
    [0x1d5ba, 0x1d5d3, 97],
    [0x1d5ee, 0x1d607, 97],
    [0x1d622, 0x1d63b, 97],
    [0x1d656, 0x1d66f, 97],
    [0x1d68a, 0x1d6a3, 97],
    // Digits 0-9 blocks
    [0x1d7ce, 0x1d7d7, 48],
    [0x1d7d8, 0x1d7e1, 48],
    [0x1d7e2, 0x1d7eb, 48],
    [0x1d7ec, 0x1d7f5, 48],
    [0x1d7f6, 0x1d7ff, 48],
  ];
  for (const [lo, hi, asciiBase] of ranges) {
    if (cp >= lo && cp <= hi) {
      return String.fromCharCode(asciiBase + (cp - lo));
    }
  }
  return null;
}

export function step1RemoveHiddenCharacters(input: string): string {
  let out = input.replace(
    // eslint-disable-next-line no-control-regex
    /[\uFEFF\u00AD\u200B\u2060\u180E\u202A-\u202E\u2066-\u2069\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g,
    '',
  );

  // Preserve U+200C (ZWNJ) and U+200D (ZWJ) only when adjacent to Devanagari characters.
  if (out.includes('\u200C') || out.includes('\u200D')) {
    const chars = Array.from(out);
    const kept: string[] = [];
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if ((ch === '\u200C' || ch === '\u200D') && !isDevanagariAdjacent(chars, i)) {
        continue;
      }
      kept.push(ch);
    }
    out = kept.join('');
  }
  return out;
}

export function step2NormalizeSpaces(input: string): string {
  return input.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
}

export function step3NormalizeDashes(input: string): string {
  let out = input;

  // Em dashes (U+2014), horizontal bar (U+2015), prose double-hyphens
  out = out.replace(/\s*[\u2014\u2015]+\s*/g, ', ');
  out = out.replace(/\s+--\s+/g, ', ');

  // Month-to-month date ranges with en/figure dash (e.g., Jan–Feb, Dec – Feb)
  out = out.replace(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*[\u2012\u2013]\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)([a-z]*)\b/gi,
    '$1 to $2$3',
  );

  // Date/numeric ranges with en/figure dash (e.g., 2026–2027, 18 Dec–25 Feb, 18–25)
  out = out.replace(/([0-9A-Za-z])\s*[\u2012\u2013]\s*([0-9])/g, '$1 to $2');
  out = out.replace(/([0-9])\s*[\u2012\u2013]\s*([0-9A-Za-z])/g, '$1 to $2');

  // En/figure dash between prose letters (e.g., Saturn–Jupiter -> Saturn-Jupiter)
  out = out.replace(/(\p{L})\s*[\u2012\u2013]\s*(\p{L})/gu, '$1-$2');

  // Any leftover en/figure dashes
  out = out.replace(/\s*[\u2012\u2013]+\s*/g, ', ');

  // Unicode minus (U+2212) -> ASCII hyphen (preserves ASCII '-' in arithmetic/negatives/offsets)
  out = out.replace(/\u2212(?=\d)/g, '-');
  out = out.replace(/\u2212/g, '-');

  // Punctuation cleanup left by em-dash replacements
  out = out.replace(/\s*,\s*([.!?])/g, '$1');
  out = out.replace(/^[,\s]+/, '');
  return out;
}

export function step4NormalizeQuotes(input: string): string {
  return input
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2039\u203A]/g, "'");
}

export function step5ConvertEllipsis(input: string): string {
  return input.replace(/[\u2026\u22EF]/g, '...');
}

export function step6NormalizeLineWhitespace(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
}

export function step7RemoveAsterisks(input: string): string {
  return input.replace(/\*/g, '').replace(/[ \t]{2,}/g, ' ');
}

export function step8StripMarkdownMarkers(input: string): string {
  return input
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, '')
    .replace(/^[ \t]*>[ \t]+/gm, '')
    .replace(/```[^\n]*/g, '')
    .replace(/`/g, '')
    .replace(/~~/g, '')
    .replace(/(^|[^\w])_+([^_\n]+)_+(?=[^\w]|$)/g, '$1$2')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^[ \t]*[-•][ \t]+/gm, '');
}

export function step9ConvertLookalikes(input: string): string {
  let pass1 = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (isDevanagariCodePoint(cp)) {
      pass1 += ch;
      continue;
    }
    if (cp >= 0xff01 && cp <= 0xff5e) {
      pass1 += String.fromCharCode(cp - 0xfee0);
      continue;
    }
    const mathMapped = mapMathAlphanumericCodePoint(cp);
    if (mathMapped !== null) {
      pass1 += mathMapped;
      continue;
    }
    pass1 += ch;
  }

  const hasLatinAnywhere = /[A-Za-z]/.test(pass1);
  return pass1.replace(/\S+/g, token => {
    const hasLatin = /[A-Za-z0-9]/.test(token);
    const nonPunct = token.replace(/[^A-Za-z0-9\u0370-\u03FF\u0400-\u04FF]/g, '');
    const isSingleLookalikeInEnglish =
      hasLatinAnywhere &&
      nonPunct.length === 1 &&
      HOMOGLYPH_MAP[nonPunct] !== undefined;

    if (!hasLatin && !isSingleLookalikeInEnglish) {
      return token;
    }

    let fixed = '';
    for (const ch of token) {
      const cp = ch.codePointAt(0) ?? -1;
      if (isDevanagariCodePoint(cp)) {
        fixed += ch;
      } else {
        fixed += HOMOGLYPH_MAP[ch] ?? ch;
      }
    }
    return fixed;
  });
}

export function step10NormalizeNfkcAndVerify(input: string): string {
  const nfkc = input.normalize('NFKC');
  return step6NormalizeLineWhitespace(
    step4NormalizeQuotes(step3NormalizeDashes(step2NormalizeSpaces(nfkc))),
  );
}

function runNormalizationPass(rawText: string): string {
  if (!rawText) return '';
  let text = step1RemoveHiddenCharacters(rawText);
  text = step2NormalizeSpaces(text);
  text = step3NormalizeDashes(text);
  text = step4NormalizeQuotes(text);
  text = step5ConvertEllipsis(text);
  text = step6NormalizeLineWhitespace(text);
  text = step7RemoveAsterisks(text);
  text = step8StripMarkdownMarkers(text);
  text = step9ConvertLookalikes(text);
  text = step10NormalizeNfkcAndVerify(text);
  return text;
}

/**
 * Shared 10-step plain-text normalization pipeline for all visible UI, engine,
 * and AI prose. Preserves ASCII '-', '±', negative offsets/coordinates, and Devanagari.
 */
export function normalizeDisplayText(rawText: string): string {
  const first = runNormalizationPass(rawText);
  return runNormalizationPass(first);
}

export const FORBIDDEN_DISPLAY_CHARS_RE =
  /[\u2012-\u2015\u2212\u2018\u2019\u201C\u201D\u2026\u22EF\u00A0\u200B\u2060\u180E\uFEFF\u202A-\u202E\u2066-\u2069]/;
