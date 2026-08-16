/**
 * The board's letters, and how an answer is filed under one.
 *
 * Two rules drive everything here:
 *
 *   1. The board carries exactly 25 letters. أ إ آ ء are not among them —
 *      they are ا. So are every other written form: ة is ه, ى and ئ are ي,
 *      ؤ is و. A hexagon never shows a hamza.
 *   2. ث ذ ظ are real letters but are not on the board, so an answer that
 *      begins with one is unusable content and is rejected loudly rather
 *      than filed somewhere convenient.
 *
 * Getting this wrong is silent: a mis-derived question sits in the bank
 * looking healthy and never appears on a board. Hence the tests.
 */

/** The 25 letters on the board, in alphabet order. */
export const BOARD_LETTERS: readonly string[] = [
  'ا', 'ب', 'ت', 'ج', 'ح', 'خ', 'د', 'ر', 'ز', 'س', 'ش', 'ص', 'ض',
  'ط', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
];

const ON_BOARD = new Set(BOARD_LETTERS);

/** Letters of the alphabet deliberately left off the board. */
export const DROPPED_LETTERS: readonly string[] = ['ث', 'ذ', 'ظ'];

const DROPPED = new Set(DROPPED_LETTERS);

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

export type LetterError = 'empty' | 'not-arabic' | 'dropped';

export type LetterResult =
  | { ok: true; letter: string }
  | { ok: false; error: LetterError; char?: string };

/** Human-readable, Arabic, for the import preview. */
export function describeLetterError(r: Extract<LetterResult, { ok: false }>): string {
  switch (r.error) {
    case 'empty':
      return 'الإجابة فارغة';
    case 'dropped':
      return `الإجابة تبدأ بحرف ${r.char} وهو ليس من حروف اللوحة`;
    case 'not-arabic':
      return 'الإجابة لا تبدأ بحرف عربي';
  }
}

/**
 * Files an answer under one of the 25 board letters.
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
  if (DROPPED.has(folded)) return { ok: false, error: 'dropped', char: folded };
  return { ok: false, error: 'not-arabic', char: ch };
}
