import {
  sanitizeLlmOutput,
  splitSentencesSafe,
} from '../src/engine/llm/outputSanitizer';

const BANNED_DASH_RE = /[\u2012\u2013\u2014\u2015\u2212]/;

describe('Phase L2: Output Sanitizer & Sentence Splitter', () => {
  test('Rule 1: strips hidden chars, bidi controls, ChatML tokens, and closed/unclosed think blocks', () => {
    const input =
      '\uFEFF<|im_start|>assistant\n<think>internal reasoning about Saturn</think>' +
      'Your\u200B Saturn\u00AD phase\u2060 is active.\u202A' +
      '<think>truncated thought never closed';
    const out = sanitizeLlmOutput(input);
    expect(out).toBe('Your Saturn phase is active.');
    expect(out).not.toContain('think');
    expect(out).not.toContain('<|');
    expect(/[\uFEFF\u00AD\u200B\u2060\u202A]/.test(out)).toBe(false);
  });

  test('Rule 1 & 9: preserves Devanagari text and Indic Virama+ZWJ/ZWNJ conjuncts cleanly', () => {
    const hindi = 'आपका शनि दशा काल चल रहा है\u094D\u200D और कार्य क्षेत्र\u094D\u200C स्थिर है।';
    const mixed = `Today's reading: ${hindi}`;
    const out = sanitizeLlmOutput(mixed);
    expect(out).toContain('आपका शनि दशा काल चल रहा है');
    expect(out).toContain('\u094D\u200D');
    expect(out).toContain('\u094D\u200C');
  });

  test('Rule 2 & 3: normalizes NBSP/NNBSP and eliminates every dash in U+2012..U+2015 and U+2212', () => {
    const input =
      'From 18\u00A0Dec\u201325\u202FFeb and Jan\u2013Feb (or 2026\u20122027) \u2014 Saturn\u2013Jupiter looks steady -- score shift \u22122.';
    const out = sanitizeLlmOutput(input);
    expect(out).toBe(
      'From 18 Dec to 25 Feb and Jan to Feb (or 2026 to 2027), Saturn-Jupiter looks steady, score shift -2.',
    );
    expect(BANNED_DASH_RE.test(out)).toBe(false);
  });

  test('Rules 4, 5, 6: converts curly quotes, ellipsis, trailing spaces, and excessive blank lines', () => {
    const input =
      '\u201CYour career\u201D looks \u2018steady\u2019\u2026   \r\n\r\n\r\nWatch 25 Feb\u22EF\t ';
    const out = sanitizeLlmOutput(input);
    expect(out).toBe('"Your career" looks \'steady\'...\n\nWatch 25 Feb...');
  });

  test('Rules 7 & 8: strips asterisks, markdown headings, blockquotes, links, backticks, and underscores', () => {
    const input = [
      '### Career Outlook',
      '> **Saturn** rules your `10th house` with ~~old~~ _steady_ discipline.',
      '---',
      '- Focus on [steady work](https://example.com) until Feb 2027.',
    ].join('\n');
    const out = sanitizeLlmOutput(input);
    expect(out).not.toContain('*');
    expect(out).not.toContain('#');
    expect(out).not.toContain('`');
    expect(out).not.toContain('~~');
    expect(out).not.toContain('https://example.com');
    expect(out).toContain('Career Outlook');
    expect(out).toContain('Saturn rules your 10th house with old steady discipline.');
    expect(out).toContain('Focus on steady work until Feb 2027.');
  });

  test('Rules 9 & 10: converts fullwidth, mathematical symbols, Cyrillic homoglyphs inside Latin words, and applies NFKC', () => {
    const cyrillicMixed = 'S\u0430turn \u0430nd M\u043E\u043En in \uFF21\uFF52\uFF49\uFF45\uFF53 (\uD835\uDC07\uD835\uDC28\uD835\uDC2E\uD835\uDC2C\uD835\uDC1E 7) \u2014 \uFB01nance.';
    const out = sanitizeLlmOutput(cyrillicMixed);
    expect(out).toBe('Saturn and Moon in Aries (House 7), finance.');
    expect(BANNED_DASH_RE.test(out)).toBe(false);
  });

  test('Rule 11: removes leading AI-filler openers and self-referential disclaimers cleanly', () => {
    const input =
      'Great question! Based on the provided brief, your Saturn chapter supports steady saving. As an AI language model, I cannot guarantee outcomes.';
    const out = sanitizeLlmOutput(input);
    expect(out).toBe('Your Saturn chapter supports steady saving.');
  });

  test('Strict idempotency across tricky combined samples', () => {
    const samples = [
      'Great question! **Mars** — active in _House 5_ from 2026–2027…',
      '<think>draft</think>   Certainly! According to the brief, Venus–Jupiter helps.',
      'आपकी कुंडली में शनि १२वें भाव में है\u094D\u200D और कार्य स्थिर है।',
      '18 Dec\u201325 Feb — steady pacing.',
    ];
    for (const s of samples) {
      const once = sanitizeLlmOutput(s);
      const twice = sanitizeLlmOutput(once);
      expect(twice).toBe(once);
      expect(BANNED_DASH_RE.test(once)).toBe(false);
    }
  });

  test('splitSentencesSafe preserves decimals (5.5 months, 15.2 deg) and abbreviations', () => {
    const text =
      'Expect a shift in about 5.5 months on 03 Jun 2027. Your Moon is at 15.2 deg in Pisces. E.g. keep expenses tracked! What happens next?';
    const parts = splitSentencesSafe(text);
    expect(parts).toEqual([
      'Expect a shift in about 5.5 months on 03 Jun 2027.',
      'Your Moon is at 15.2 deg in Pisces.',
      'E.g. keep expenses tracked!',
      'What happens next?',
    ]);
  });
});
