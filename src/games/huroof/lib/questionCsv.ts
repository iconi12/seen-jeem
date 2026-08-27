import { ar } from '@platform/lib/arabic';
import { parseCsvRecords } from '@platform/lib/csv';
import { HEX_COUNT, PLAYABLE_LETTERS, answerLetter, describeLetterError } from './letters';

/**
 * Turns an uploaded CSV into rows `admin_import_huroof` accepts.
 *
 * Two columns, and no letter column: the hexagon is derived from the answer
 * by the database. This parser derives it too — not to send it, but to tell
 * the author *before* they upload which rows have no home and how close the
 * file gets to a playable board.
 *
 * The alphabet is 28 and the board is 25, so a file covering 26 letters is
 * fine and one covering 24 builds nothing at all — which is why `covered`
 * is reported as a number against HEX_COUNT rather than as a percentage.
 */

const COLUMN_ALIASES = {
  question: ['question', 'السؤال', 'سؤال', 'text', 'text_ar'],
  answer: ['answer', 'الإجابة', 'الاجابة', 'إجابة', 'answer_ar'],
} as const;

export interface ParsedHuroofQuestion {
  text_ar: string;
  answer_ar: string;
  /** Derived here only for the preview; the database decides for real. */
  letter: string;
}

export interface CsvIssue {
  line: number;
  message: string;
}

export interface HuroofParseResult {
  rows: ParsedHuroofQuestion[];
  issues: CsvIssue[];
  /** Rows per letter, in alphabet order. */
  counts: Record<string, number>;
  /** Letters this file leaves with nothing. Up to three is survivable. */
  missing: string[];
  /** How many letters the file covers. A board needs HEX_COUNT of them. */
  covered: number;
  /** True when this file alone could build a board. */
  enough: boolean;
}

function pick(record: Record<string, string>, aliases: readonly string[]): string {
  for (const key of aliases) {
    const v = record[key];
    if (v !== undefined && v.trim() !== '') return v.trim();
  }
  return '';
}

function headerFound(headers: string[], aliases: readonly string[]): boolean {
  return aliases.some((a) => headers.includes(a));
}

function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function parseHuroofCsv(input: string): HuroofParseResult {
  const { headers, records } = parseCsvRecords(input);

  const counts: Record<string, number> = Object.fromEntries(
    PLAYABLE_LETTERS.map((l) => [l, 0]),
  );
  const issues: CsvIssue[] = [];
  const rows: ParsedHuroofQuestion[] = [];

  const empty = (): HuroofParseResult => ({
    rows,
    issues,
    counts,
    missing: [...PLAYABLE_LETTERS],
    covered: 0,
    enough: false,
  });

  if (records.length === 0) {
    issues.push({ line: 0, message: 'الملف فارغ أو لا يحتوي على صفوف بعد العناوين.' });
    return empty();
  }

  const missingColumns: string[] = [];
  if (!headerFound(headers, COLUMN_ALIASES.question)) missingColumns.push('question');
  if (!headerFound(headers, COLUMN_ALIASES.answer)) missingColumns.push('answer');
  if (missingColumns.length) {
    issues.push({
      line: 1,
      message: `أعمدة ناقصة: ${missingColumns.join('، ')}. العناوين المطلوبة: question, answer`,
    });
    return empty();
  }

  const seen = new Map<string, number>();

  records.forEach((record, i) => {
    const line = i + 2; // +1 header, +1 for 1-based lines
    const question = normalise(pick(record, COLUMN_ALIASES.question));
    const answer = normalise(pick(record, COLUMN_ALIASES.answer));

    if (!question && !answer) return; // blank row

    if (!question) {
      issues.push({ line, message: 'السؤال فارغ' });
      return;
    }
    if (!answer) {
      issues.push({ line, message: 'الإجابة فارغة' });
      return;
    }

    const derived = answerLetter(answer);
    if (!derived.ok) {
      issues.push({ line, message: `«${answer}»: ${describeLetterError(derived)}` });
      return;
    }

    // The database keys حروف questions on their text alone, so a repeat in
    // the file would silently overwrite its twin rather than add anything.
    const earlier = seen.get(question);
    if (earlier !== undefined) {
      issues.push({ line, message: `مكرّر للسطر ${ar(earlier)}` });
      return;
    }
    seen.set(question, line);

    counts[derived.letter] = (counts[derived.letter] ?? 0) + 1;
    rows.push({ text_ar: question, answer_ar: answer, letter: derived.letter });
  });

  const covered = PLAYABLE_LETTERS.filter((l) => (counts[l] ?? 0) > 0);

  return {
    rows,
    issues,
    counts,
    missing: PLAYABLE_LETTERS.filter((l) => counts[l] === 0),
    covered: covered.length,
    enough: covered.length >= HEX_COUNT,
  };
}
