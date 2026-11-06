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
  answer: ['answer', 'الإجابة', 'الاجابة', 'إجابة', 'الجواب', 'جواب', 'answer_ar'],
  points: ['points', 'النقاط', 'نقاط', 'point', 'score'],
  // Optional. A file without these columns imports exactly as before.
  image: ['image', 'image_url', 'question_image', 'صورة', 'صورة_السؤال', 'صورة السؤال', 'رابط الصورة'],
  answerImage: ['answer_image', 'answer_image_url', 'صورة_الإجابة', 'صورة الإجابة', 'صورة الجواب'],
  // سين جيم only — حروف has no video. Either a full https URL, or the bare
  // filename of a clip sitting in the same folder as this spreadsheet.
  video: ['video', 'video_url', 'question_video', 'مقطع', 'فيديو', 'مقطع_السؤال', 'مقطع السؤال', 'فيديو السؤال'],
  answerVideo: [
    'answer_video',
    'answer_video_url',
    'مقطع_الإجابة',
    'مقطع الإجابة',
    'مقطع الجواب',
    'فيديو الإجابة',
  ],
  // Optional. A working sheet carries every row's review state; only the
  // approved ones are questions yet.
  status: ['status', 'الحالة'],
  // Optional. How far off a number answer may be («± 2»). Empty = exact.
  margin: ['margin', 'answer_margin', 'الهامش', 'هامش'],
  // Optional. Which category the sheet is for, when the file says so.
  section: ['section', 'category', 'الفئة', 'فئة'],
} as const;

/** The only status that means "ready for players". */
const APPROVED = 'approved';

/** https only: the app is served over https, so an http image is blocked
 *  as mixed content and shows nothing at all. Same rule the CHECK uses. */
const IMAGE_URL = /^https:\/\/\S+$/;

/**
 * A bare filename, the way it sits next to the spreadsheet: `q-101.mp4`.
 *
 * No slashes — a path would mean the author is describing THEIR folder
 * layout, which says nothing about what the browser can actually read from
 * a folder picker, and would be a confusing thing to half-support.
 */
const VIDEO_FILE = /^[^/\\]+\.(mp4|webm|mov|m4v)$/i;

export interface ParsedQuestion {
  text_ar: string;
  answer_ar: string;
  points: PointValue;
  /** Omitted rather than null when the file has no picture for the row. */
  image_url?: string;
  answer_image_url?: string;
  /** Set when the sheet gave a full URL. */
  video_url?: string;
  answer_video_url?: string;
  /**
   * Never written by the parser — there is no poster column in the sheet.
   * The upload step fills these in from an image found beside the clip,
   * and they ride the same row to the server.
   */
  video_poster_url?: string;
  answer_video_poster_url?: string;
  /**
   * Set when the sheet gave a FILENAME instead. The admin panel resolves
   * these against the folder it was handed, uploads them, and replaces them
   * with the resulting URLs before any of this reaches the server — so the
   * author never types a URL and never has to upload in a separate step.
   */
  video_file?: string;
  answer_video_file?: string;
  /** How far off a number answer may be and still count. Omitted = exact. */
  answer_margin?: number;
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
  /**
   * Every clip filename the sheet refers to, deduplicated. The panel needs
   * this BEFORE anything is uploaded, to tell the author which files it
   * could not find while the upload can still be fixed.
   */
  mediaFiles: string[];
  /**
   * Rows left out because the sheet has a status column and the row is not
   * approved yet. Not issues: they are unfinished, not wrong.
   */
  notApproved?: number;
  /** The category the sheet names in its section column, if it has one. */
  sectionName?: string;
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
    return { rows, issues, counts, games: 0, mediaFiles: [] };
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
    return { rows, issues, counts, games: 0, mediaFiles: [] };
  }

  const seen = new Map<string, number>();
  const hasStatus = headerFound(headers, COLUMN_ALIASES.status);
  let notApproved = 0;
  const sectionNames = new Map<string, number>();

  records.forEach((record, i) => {
    const line = i + 2; // +1 header, +1 for 1-based lines
    const question = normalise(pick(record, COLUMN_ALIASES.question));
    const answer = normalise(pick(record, COLUMN_ALIASES.answer));
    const rawPoints = pick(record, COLUMN_ALIASES.points);
    const image = pick(record, COLUMN_ALIASES.image);
    const answerImage = pick(record, COLUMN_ALIASES.answerImage);
    const video = pick(record, COLUMN_ALIASES.video);
    const answerVideo = pick(record, COLUMN_ALIASES.answerVideo);

    if (!question && !answer && !rawPoints && !image && !answerImage && !video && !answerVideo) {
      return; // blank row
    }

    if (hasStatus && pick(record, COLUMN_ALIASES.status).toLowerCase() !== APPROVED) {
      notApproved++;
      return;
    }

    const sectionName = normalise(pick(record, COLUMN_ALIASES.section));
    if (sectionName) sectionNames.set(sectionName, (sectionNames.get(sectionName) ?? 0) + 1);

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
        message: `النقاط يجب أن تكون 100 أو 300 أو 500 (وردت "${rawPoints}")`,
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

    // A clip is either a URL already on a host, or a file the author has
    // beside the spreadsheet. Anything that is neither is a typo worth
    // naming: silently dropping it would import a video question with no
    // video and look like the feature failing.
    const clips: { url?: string; file?: string } = {};
    const answerClips: { url?: string; file?: string } = {};
    let clipProblem = false;

    for (const [value, label, into] of [
      [video, 'مقطع السؤال', clips],
      [answerVideo, 'مقطع الإجابة', answerClips],
    ] as const) {
      if (!value) continue;
      if (/^https?:\/\//i.test(value)) {
        if (!IMAGE_URL.test(value)) {
          issues.push({
            line,
            message: `${label}: الرابط يجب أن يبدأ بـ https:// وبدون مسافات`,
          });
          clipProblem = true;
          break;
        }
        into.url = value;
      } else if (VIDEO_FILE.test(value)) {
        into.file = value;
      } else {
        issues.push({
          line,
          message: `${label}: لازم يكون رابط https أو اسم ملف مثل q-101.mp4 (ورد «${value}»)`,
        });
        clipProblem = true;
        break;
      }
    }
    if (clipProblem) return;

    // «2», «٢», «± 2», «0.05», «1,000» — a positive number, in the answer's unit.
    const rawMargin = pick(record, COLUMN_ALIASES.margin);
    let margin: number | undefined;
    if (rawMargin) {
      margin = Number(toLatinDigits(rawMargin).replace(/[±+\s,،٬]/g, '').replace('٫', '.'));
      if (!Number.isFinite(margin) || margin <= 0) {
        issues.push({
          line,
          message: `الهامش لازم يكون رقم أكبر من صفر مثل 2 أو 0.05 (ورد «${rawMargin}»)`,
        });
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
      ...(clips.url ? { video_url: clips.url } : {}),
      ...(clips.file ? { video_file: clips.file } : {}),
      ...(answerClips.url ? { answer_video_url: answerClips.url } : {}),
      ...(answerClips.file ? { answer_video_file: answerClips.file } : {}),
      ...(margin !== undefined ? { answer_margin: margin } : {}),
    });
  });

  // The name most rows give, in case a stray row says something else.
  const sectionName = [...sectionNames].sort((a, b) => b[1] - a[1])[0]?.[0];

  return {
    ...summarise(rows),
    issues,
    ...(hasStatus ? { notApproved } : {}),
    ...(sectionName ? { sectionName } : {}),
  };
}

/** Counts, games and clip list for a set of rows. */
function summarise(rows: ParsedQuestion[]): Omit<ParseResult, 'issues'> {
  const counts: Record<PointValue, number> = { 100: 0, 300: 0, 500: 0 };
  for (const r of rows) counts[r.points]++;

  // A game takes 2 questions at each value, so the weakest value binds.
  const games = Math.floor(Math.min(counts[100], counts[300], counts[500]) / 2);

  // Deduplicated: the same clip can legitimately answer two questions, and
  // uploading it twice would cost twice the storage for one file.
  const mediaFiles = [
    ...new Set(
      rows.flatMap((r) => [r.video_file, r.answer_video_file].filter(Boolean) as string[]),
    ),
  ];

  return { rows, counts, games, mediaFiles };
}

/** A question is its text AND its answer — the same key the database uses. */
function questionKey(text: string, answer: string): string {
  return `${normalise(text)}\u0000${normalise(answer)}`;
}

export interface NewQuestions {
  /** The file cut down to the rows the category does not have yet. */
  parsed: ParseResult;
  /** Rows skipped because the category already has that question. */
  existing: number;
  /**
   * Questions already on the site whose pictures the file changes. Only
   * filled when `have` carries ids and picture links.
   */
  pictures: PictureUpdate[];
  /** Questions already on the site whose margin the file sets or changes. */
  margins: MarginUpdate[];
}

/** A new margin for a question that is already on the site. */
export interface MarginUpdate {
  id: string;
  text_ar: string;
  answer_margin: number;
}

/** New picture links for a question that is already on the site. */
export interface PictureUpdate {
  id: string;
  text_ar: string;
  image_url: string | null;
  answer_image_url: string | null;
}

/** A question as the site holds it — the fields the comparison needs. */
export interface ExistingQuestion {
  text_ar: string;
  answer_ar: string;
  id?: string;
  image_url?: string | null;
  answer_image_url?: string | null;
  answer_margin?: number | null;
}

/**
 * Re-uploading a category's file: keeps only the rows the category does
 * not already hold, and, for the ones it does, lists those whose pictures
 * or margin the file changes.
 *
 * An update only ever adds or replaces: an empty cell in the file keeps
 * what the site has, so an older copy of the sheet can never wipe a
 * picture or a margin. Nothing else about an existing question is touched
 * — not its level, its clips, or its play history.
 */
export function onlyNewQuestions(
  parsed: ParseResult,
  have: ReadonlyArray<ExistingQuestion>,
): NewQuestions {
  // Rows repeated within the file never get here: the parser already
  // reports them as issues and keeps the first.
  const known = new Map<string, ExistingQuestion>();
  for (const q of have) {
    const k = questionKey(q.text_ar, q.answer_ar);
    if (!known.has(k)) known.set(k, q);
  }

  const fresh: ParsedQuestion[] = [];
  const pictures: PictureUpdate[] = [];
  const margins: MarginUpdate[] = [];
  for (const r of parsed.rows) {
    const q = known.get(questionKey(r.text_ar, r.answer_ar));
    if (!q) {
      fresh.push(r);
      continue;
    }
    if (!q.id) continue;
    const oldImage = q.image_url ?? null;
    const oldAnswer = q.answer_image_url ?? null;
    const image = r.image_url ?? oldImage;
    const answer = r.answer_image_url ?? oldAnswer;
    if (image !== oldImage || answer !== oldAnswer) {
      pictures.push({ id: q.id, text_ar: q.text_ar, image_url: image, answer_image_url: answer });
    }
    if (r.answer_margin !== undefined && r.answer_margin !== (q.answer_margin ?? null)) {
      margins.push({ id: q.id, text_ar: q.text_ar, answer_margin: r.answer_margin });
    }
  }

  return {
    parsed: { ...parsed, ...summarise(fresh) },
    existing: parsed.rows.length - fresh.length,
    pictures,
    margins,
  };
}
