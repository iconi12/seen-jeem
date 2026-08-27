import { ar } from '@platform/lib/arabic';
import { parseCsvRecords } from '@platform/lib/csv';

/**
 * Turns an uploaded CSV into rows the admin_import_questions RPC accepts.
 *
 * Authors write POINTS (100 / 300 / 500) because that is what appears on
 * the board; the database stores a level and derives points back from it.
 */

export const POINT_VALUES = [100, 300, 500] as const;
export type PointValue = (typeof POINT_VALUES)[number];

/** Accepted spellings for each column, so a sheet needn't match exactly. */
const COLUMN_ALIASES = {
  question: ['question', 'السؤال', 'سؤال', 'text', 'text_ar'],
  answer: ['answer', 'الإجابة', 'الاجابة', 'إجابة', 'answer_ar'],
  points: ['points', 'النقاط', 'نقاط', 'point', 'score'],
  // Optional. A file without these columns imports exactly as before.
  image: ['image', 'image_url', 'صورة', 'صورة_السؤال', 'رابط الصورة'],
  answerImage: ['answer_image', 'answer_image_url', 'صورة_الإجابة', 'صورة الإجابة'],
} as const;

/** https only: the app is served over https, so an http image is blocked
 *  as mixed content and shows nothing at all. Same rule the CHECK uses. */
const IMAGE_URL = /^https:\/\/\S+$/;

export interface ParsedQuestion {
  text_ar: string;
  answer_ar: string;
  points: PointValue;
  /** Omitted rather than null when the file has no picture for the row. */
  image_url?: string;
  answer_image_url?: string;
}

export interface CsvIssue {
  line: number;
  message: string;
}

export interface ParseResult {
  rows: ParsedQuestion[];
  issues: CsvIssue[];
  /** Per point value, how many rows were found. */
  counts: Record<PointValue, number>;
  /** Complete games this file can serve: a game needs 2 questions per value. */
  games: number;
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

/** Collapses whitespace so near-identical questions collide. */
function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Converts Arabic-Indic digits so ٣٠٠ parses as 300. */
function toLatinDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function parseQuestionCsv(input: string): ParseResult {
  const { headers, records } = parseCsvRecords(input);

  const counts: Record<PointValue, number> = { 100: 0, 300: 0, 500: 0 };
  const issues: CsvIssue[] = [];
  const rows: ParsedQuestion[] = [];

  if (records.length === 0) {
    issues.push({ line: 0, message: 'الملف فارغ أو لا يحتوي على صفوف بعد العناوين.' });
    return { rows, issues, counts, games: 0 };
  }

  const missing: string[] = [];
  if (!headerFound(headers, COLUMN_ALIASES.question)) missing.push('question');
  if (!headerFound(headers, COLUMN_ALIASES.answer)) missing.push('answer');
  if (!headerFound(headers, COLUMN_ALIASES.points)) missing.push('points');
  if (missing.length) {
    issues.push({
      line: 1,
      message: `أعمدة ناقصة: ${missing.join('، ')}. العناوين المطلوبة: question, answer, points`,
    });
    return { rows, issues, counts, games: 0 };
  }

  const seen = new Map<string, number>();

  records.forEach((record, i) => {
    const line = i + 2; // +1 header, +1 for 1-based lines
    const question = normalise(pick(record, COLUMN_ALIASES.question));
    const answer = normalise(pick(record, COLUMN_ALIASES.answer));
    const rawPoints = pick(record, COLUMN_ALIASES.points);
    const image = pick(record, COLUMN_ALIASES.image);
    const answerImage = pick(record, COLUMN_ALIASES.answerImage);

    if (!question && !answer && !rawPoints && !image && !answerImage) return; // blank row

    if (!question) {
      issues.push({ line, message: 'السؤال فارغ' });
      return;
    }
    if (!answer) {
      issues.push({ line, message: 'الإجابة فارغة' });
      return;
    }

    const points = Number(toLatinDigits(rawPoints));
    if (!POINT_VALUES.includes(points as PointValue)) {
      issues.push({
        line,
        message: `النقاط يجب أن تكون ١٠٠ أو ٣٠٠ أو ٥٠٠ (وردت "${rawPoints}")`,
      });
      return;
    }

    // The question AND its answer, matching the database's key. A picture
    // category asks one prompt over and over — «ما هو اسم هذي الشخصية؟» —
    // and keying on the prompt alone rejected every row after the first as
    // a duplicate of it, before the file ever reached the server.
    // NUL as the joiner: a plain space would let ("a b", "c") collide
    // with ("a", "b c") and report a duplicate that is not one.
    const key = `${question}\u0000${answer}`;
    const earlier = seen.get(key);
    if (earlier !== undefined) {
      issues.push({ line, message: `مكرّر للسطر ${ar(earlier)}` });
      return;
    }
    seen.set(key, line);

    // Checked here as well as in the database so a bad URL is reported
    // against its own line number, which the constraint cannot do.
    for (const [value, label] of [
      [image, 'صورة السؤال'],
      [answerImage, 'صورة الإجابة'],
    ] as const) {
      if (value && !IMAGE_URL.test(value)) {
        issues.push({ line, message: `${label}: الرابط يجب أن يبدأ بـ https:// وبدون مسافات` });
        return;
      }
    }

    counts[points as PointValue]++;
    rows.push({
      text_ar: question,
      answer_ar: answer,
      points: points as PointValue,
      ...(image ? { image_url: image } : {}),
      ...(answerImage ? { answer_image_url: answerImage } : {}),
    });
  });

  // A game takes 2 questions at each value, so the weakest value binds.
  const games = Math.floor(Math.min(counts[100], counts[300], counts[500]) / 2);

  return { rows, issues, counts, games };
}
