/**
 * The board's letters, and how an answer is filed under one.
 *
 * Two numbers, and they are not the same number:
 *
 *   • PLAYABLE_LETTERS is the whole alphabet — 28. Every one of them can
 *     hold questions, so ثعلب and ذهب and ظبي are all storable answers.
 *   • HEX_COUNT is 25, because the board is 5×5. A game deals 25 of the 28
 *     and which 25 changes from match to match.
 *
 * An earlier version conflated the two and shipped a 25-letter alphabet,
 * which silently made any answer beginning with ث ذ ظ impossible to save.
 *
 * أ إ آ ء are not separate letters — they are ا. Nor is any other written
 * form: ة is ه, ى and ئ are ي, ؤ is و. A hexagon never shows a hamza.
 *
 * Getting this wrong is silent: a mis-derived question sits in the bank
 * looking healthy and never appears on a board. Hence the tests.
 */

/** The Arabic alphabet, in order. All 28 can hold questions. */
export const PLAYABLE_LETTERS: readonly string[] = [
  'ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص',
  'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
];

/** Hexagons on the board. Mirrors public.huroof_hex_count(). */
export const HEX_COUNT = 25;

const ON_BOARD = new Set(PLAYABLE_LETTERS);

/** Harakat, dagger alif and tatweel — decoration, never part of the letter. */
const DIACRITICS = /[ً-ْٰـ]/g;

const LEAD_JUNK = /^[\s"'«»(){}[\]،.\-–—]+/;

/** Written forms that are not separate letters. */
const FOLD: Record<string, string> = {
  'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ء': 'ا',
  'ى': 'ي', 'ئ': 'ي',
  'ؤ': 'و',
  'ة': 'ه',
};

/**
 * Words opening with ال where those two characters are part of the word
 * rather than the definite article. Without this, الله files under ل.
 */
const NOT_ARTICLE = new Set([
  'الله', 'اللهم', 'التي', 'الذي', 'الذين', 'اللاتي', 'اللائي', 'الآن',
]);

// 'dropped' is gone: no letter of the alphabet is off-limits any more, so
// the only ways an answer can fail are being blank or not starting with an
// Arabic letter at all.
export type LetterError = 'empty' | 'not-arabic';

export type LetterResult =
  | { ok: true; letter: string }
  | { ok: false; error: LetterError; char?: string };

/** Human-readable, Arabic, for the import preview. */
export function describeLetterError(r: Extract<LetterResult, { ok: false }>): string {
  switch (r.error) {
    case 'empty':
      return 'الإجابة فارغة';
    case 'not-arabic':
      return 'الإجابة لا تبدأ بحرف عربي';
  }
}

/**
 * Files an answer under one of the 28 letters.
 *
 * The article rule uses a length test rather than a dictionary: ال plus at
 * least two more characters is an article, so الفلك → ف, while الف is left
 * alone because it is ألف, "a thousand".
 */
export function answerLetter(raw: string | null | undefined): LetterResult {
  let s = String(raw ?? '')
    .replace(DIACRITICS, '')
    .replace(LEAD_JUNK, '')
    .trim();

  if (!s) return { ok: false, error: 'empty' };

  const firstWord = s.split(/\s+/)[0] ?? '';
  if (s.startsWith('ال') && !NOT_ARTICLE.has(firstWord) && firstWord.length > 3) {
    s = s.slice(2);
  }

  const ch = s[0] ?? '';
  const folded = FOLD[ch] ?? ch;

  if (ON_BOARD.has(folded)) return { ok: true, letter: folded };
  return { ok: false, error: 'not-arabic', char: ch };
}
