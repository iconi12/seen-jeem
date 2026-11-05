import { parseCsvRecords } from './csv';

/**
 * A two-column sheet — category name, picture link — matched against the
 * categories that exist, so many category pictures can be set at once.
 *
 * Names are matched loosely: spacing, letter case, tatweel, harakat and the
 * usual spelling variants (أ/إ/آ/ا, ة/ه, ى/ي) do not stop a match, because
 * the sheet is typed by hand and the panel's names were too.
 */

const COLUMNS = {
  name: ['section', 'category', 'name', 'القسم', 'قسم', 'الفئة', 'فئة', 'الاسم', 'اسم الفئة'],
  url: ['url', 'image', 'image_url', 'picture', 'الرابط', 'رابط', 'رابط الصورة', 'الصورة', 'صورة'],
} as const;

/** Same rule the database uses: https, no spaces. */
const IMAGE_URL = /^https:\/\/\S+$/;

export interface CategoryRef {
  id: string;
  name_ar: string;
  image_url: string | null;
}

export interface CategoryImageMatch {
  line: number;
  /** The name as written in the sheet. */
  name: string;
  url: string;
  /** Every category with this name — usually one. */
  categories: CategoryRef[];
  /** True when every matched category already has exactly this picture. */
  unchanged: boolean;
}

export interface CategoryImageProblem {
  line: number;
  name: string;
  message: string;
}

export interface CategoryImagesResult {
  matches: CategoryImageMatch[];
  /** Names with no category of that name. */
  unmatched: CategoryImageProblem[];
  /** Rows that cannot be used: empty or bad link, missing columns, repeats. */
  problems: CategoryImageProblem[];
}

export function normaliseName(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ً-ٰٟـ]/g, '') // harakat, dagger alif, tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function pick(record: Record<string, string>, aliases: readonly string[]): string | undefined {
  for (const key of aliases) if (key in record) return (record[key] ?? '').trim();
  return undefined;
}

export function matchCategoryImages(
  input: string,
  categories: CategoryRef[],
): CategoryImagesResult {
  const result: CategoryImagesResult = { matches: [], unmatched: [], problems: [] };
  const { headers, records } = parseCsvRecords(input);

  const hasName = COLUMNS.name.some((a) => headers.includes(a));
  const hasUrl = COLUMNS.url.some((a) => headers.includes(a));
  if (!hasName || !hasUrl) {
    result.problems.push({
      line: 1,
      name: '',
      message: 'الملف لازم يكون فيه عمودين: section و url.',
    });
    return result;
  }
  if (records.length === 0) {
    result.problems.push({ line: 0, name: '', message: 'الملف فارغ.' });
    return result;
  }

  const byName = new Map<string, CategoryRef[]>();
  for (const c of categories) {
    const key = normaliseName(c.name_ar);
    byName.set(key, [...(byName.get(key) ?? []), c]);
  }

  // A category named twice: the later row wins, and the earlier one is
  // reported so the sheet can be cleaned up.
  const taken = new Map<string, number>();

  records.forEach((record, i) => {
    const line = i + 2;
    const name = (pick(record, COLUMNS.name) ?? '').replace(/\s+/g, ' ');
    const url = pick(record, COLUMNS.url) ?? '';
    if (!name && !url) return;

    if (!name) {
      result.problems.push({ line, name, message: 'اسم الفئة فارغ' });
      return;
    }
    if (!url) {
      result.problems.push({ line, name, message: 'الرابط فارغ' });
      return;
    }
    if (!IMAGE_URL.test(url)) {
      result.problems.push({
        line,
        name,
        message: url.startsWith('http://')
          ? 'الرابط لازم يبدأ بـ https وليس http'
          : 'الرابط غير صالح — لازم يبدأ بـ https://',
      });
      return;
    }

    const key = normaliseName(name);
    const found = byName.get(key);
    if (!found) {
      result.unmatched.push({ line, name, message: 'ما فيه فئة بهذا الاسم' });
      return;
    }

    const earlier = taken.get(key);
    if (earlier !== undefined) {
      const prev = result.matches[earlier]!;
      result.problems.push({
        line: prev.line,
        name: prev.name,
        message: `مكرّرة — أخذنا الرابط اللي في سطر ${line}`,
      });
      result.matches.splice(earlier, 1);
      for (const [k, idx] of taken) if (idx > earlier) taken.set(k, idx - 1);
    }

    taken.set(key, result.matches.length);
    result.matches.push({
      line,
      name,
      url,
      categories: found,
      unchanged: found.every((c) => c.image_url === url),
    });
  });

  return result;
}
