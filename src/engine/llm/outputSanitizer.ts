import { normalizeDisplayText } from '../../utils/textNormalizer';

export { normalizeDisplayText };

function stripModelControlTokens(input: string): string {
  return input
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<think>[\s\S]*$/gi, ' ')
    .replace(/<\/think>/gi, ' ')
    .replace(/<\|im_start\|>(?:assistant|system|user)[ \t]*\r?\n?/gi, '')
    .replace(/<\|[^|]*\|>/g, '');
}

const LEADING_FILLER_PATTERNS: ReadonlyArray<RegExp> = [
  /^(?:great question|good question|that's a great question)[!.,:\s-]*/i,
  /^(?:certainly|sure|of course|absolutely|happy to help|i'd be happy to help)[!.,:\s-]*/i,
  /^(?:based on (?:the )?(?:provided |your )?(?:chart )?brief|according to (?:the )?(?:provided )?(?:chart )?brief|from (?:the )?(?:provided )?(?:chart )?brief)[,:\s-]*/i,
  /^(?:here is your reading|here's your reading)[:,\s-]*/i,
];

function step11RemoveAiPhrasesAndCleanup(input: string): string {
  let out = input
    .replace(
      /\b(?:as an ai(?: language model)?|i am (?:an ai|a language model|an assistant)|as a language model|as an astrology assistant)\b[^.!?\n]*[.!?]?/gi,
      ' ',
    )
    .trimStart();

  let strippedOpener = false;
  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of LEADING_FILLER_PATTERNS) {
      const next = out.replace(pattern, '').trimStart();
      if (next !== out) {
        out = next;
        changed = true;
        strippedOpener = true;
      }
    }
  }

  out = out
    .replace(/^[ \t]+/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s*,\s*([.!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (strippedOpener && /^[a-z]/.test(out)) {
    out = out[0].toUpperCase() + out.slice(1);
  }

  return out;
}

function runSanitizerPass(rawText: string): string {
  if (!rawText) return '';
  const withoutTokens = stripModelControlTokens(rawText);
  const normalized = normalizeDisplayText(withoutTokens);
  return step11RemoveAiPhrasesAndCleanup(normalized);
}

/**
 * Deterministic 10-step sanitizer + Step 11 AI-phrase post-filter from Section 5.2.
 * Guarantees zero U+2012..U+2015 / U+2212, zero markdown/hidden chars, Devanagari preservation,
 * and strict idempotency.
 */
export function sanitizeLlmOutput(rawText: string): string {
  const first = runSanitizerPass(rawText);
  // Second verification pass ensures strict idempotency across edge interactions (e.g. stripped opener exposing dash)
  const second = runSanitizerPass(first);
  return second;
}

const ABBREVIATIONS = new Set([
  'dr',
  'mr',
  'mrs',
  'ms',
  'prof',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'approx',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'ch',
  'no',
]);

/**
 * Splits sanitized prose into sentences while keeping decimals (e.g. 5.5 months, 15.2 deg)
 * and common abbreviations intact.
 */
export function splitSentencesSafe(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '\u0964') {
      continue;
    }

    const prev = i > 0 ? cleaned[i - 1] : '';
    const next = i + 1 < cleaned.length ? cleaned[i + 1] : '';

    // Do not split decimal numbers (e.g., 5.5 or 24.0) or ellipses ('...')
    if (ch === '.') {
      if (/\d/.test(prev) && /\d/.test(next)) continue;
      if (prev === '.' || next === '.') continue;

      const precedingWordMatch = cleaned.slice(start, i).match(/([A-Za-z.]+)$/);
      if (precedingWordMatch) {
        const wordLower = precedingWordMatch[1].toLowerCase();
        if (ABBREVIATIONS.has(wordLower)) continue;
      }
    }

    // Require whitespace or end-of-string after sentence terminator (or closing quote)
    if (
      i + 1 < cleaned.length &&
      !/[\s"'\])]/.test(next)
    ) {
      continue;
    }

    let end = i + 1;
    while (end < cleaned.length && /["'\])]/.test(cleaned[end])) {
      end++;
    }
    const piece = cleaned.slice(start, end).trim();
    if (piece.length > 0) {
      sentences.push(piece);
    }
    start = end;
    while (start < cleaned.length && /\s/.test(cleaned[start])) {
      start++;
    }
    i = start - 1;
  }

  if (start < cleaned.length) {
    const tail = cleaned.slice(start).trim();
    if (tail.length > 0) {
      sentences.push(tail);
    }
  }

  return sentences;
}
