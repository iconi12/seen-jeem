import { parseCsvRecords } from './csv';
import { normaliseName, type CategoryRef } from './categoryImagesCsv';

/**
 * info.csv — category name, brief — matched to the categories that exist,
 * so every category's «i» text can be set at once. Names match the same
 * loose way the picture sheet does.
 */

const COLUMNS = {
  name: ['section', 'category', 'name', 'القسم', 'قسم', 'الفئة', 'فئة', 'الاسم', 'اسم الفئة'],
  brief: ['brief', 'info', 'description', 'about', 'النبذة', 'نبذة', 'الوصف', 'وصف'],
} as const;

/** The database refuses anything longer. */
export const MAX_BRIEF = 300;

export interface BriefRef extends CategoryRef {
  description_ar?: string | null;
}

export interface CategoryBriefMatch {
  line: number;
  name: string;
  brief: string;
  categories: BriefRef[];
  /** Every matched category already has exactly this brief. */
  unchanged: boolean;
}

export interface CategoryBriefProblem {
  line: number;
  name: string;
  message: string;
}

export interface CategoryBriefsResult {
  matches: CategoryBriefMatch[];
  unmatched: CategoryBriefProblem[];
  problems: CategoryBriefProblem[];
}

function pick(record: Record<string, string>, aliases: readonly string[]): string | undefined {
  for (const key of aliases) if (key in record) return (record[key] ?? '').trim();
  return undefined;
}

/** Spacing tidied the same way the database stores it. */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function matchCategoryBriefs(input: string, categories: BriefRef[]): CategoryBriefsResult {
  const result: CategoryBriefsResult = { matches: [], unmatched: [], problems: [] };
  const { headers, records } = parseCsvRecords(input);

  if (!COLUMNS.name.some((a) => headers.includes(a)) || !COLUMNS.brief.some((a) => headers.includes(a))) {
    result.problems.push({ line: 1, name: '', message: 'الملف لازم يكون فيه عمودين: section و brief.' });
    return result;
  }
  if (records.length === 0) {
    result.problems.push({ line: 0, name: '', message: 'الملف فارغ.' });
    return result;
  }

  const byName = new Map<string, BriefRef[]>();
  for (const c of categories) {
    const key = normaliseName(c.name_ar);
    byName.set(key, [...(byName.get(key) ?? []), c]);
  }
  const taken = new Map<string, number>();

  records.forEach((record, i) => {
    const line = i + 2;
    const name = tidy(pick(record, COLUMNS.name) ?? '');
    const brief = tidy(pick(record, COLUMNS.brief) ?? '');
    if (!name && !brief) return;

    if (!name) {
      result.problems.push({ line, name, message: 'اسم الفئة فارغ' });
      return;
    }
    if (!brief) {
      result.problems.push({ line, name, message: 'النبذة فارغة' });
      return;
    }
    if (brief.length > MAX_BRIEF) {
      result.problems.push({
        line,
        name,
        message: `النبذة أطول من ${MAX_BRIEF} حرف (${brief.length})`,
      });
      return;
    }

    const key = normaliseName(name);
    const found = byName.get(key);
    if (!found) {
      result.unmatched.push({ line, name, message: 'ما فيه فئة بهذا الاسم' });
      return;
    }

    // A category named twice: the later row wins.
    const earlier = taken.get(key);
    if (earlier !== undefined) {
      const prev = result.matches[earlier]!;
      result.problems.push({
        line: prev.line,
        name: prev.name,
        message: `مكرّرة — أخذنا النبذة اللي في سطر ${line}`,
      });
      result.matches.splice(earlier, 1);
      for (const [k, idx] of taken) if (idx > earlier) taken.set(k, idx - 1);
    }

    taken.set(key, result.matches.length);
    result.matches.push({
      line,
      name,
      brief,
      categories: found,
      unchanged: found.every((c) => (c.description_ar ?? null) === brief),
    });
  });

  return result;
}
