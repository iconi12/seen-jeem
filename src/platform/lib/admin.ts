/**
 * Admin data access. Every call goes through a SECURITY DEFINER RPC that
 * re-checks `is_admin()` server-side, so hiding the page in the UI is a
 * convenience, not the security boundary.
 */

import { getSupabase } from './supabase';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params?: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export interface AdminCategory {
  id: string;
  slug: string;
  name_ar: string;
  letter_ar: string;
  is_active: boolean;
  total: number;
  level_1: number;
  level_2: number;
  level_3: number;
  /** Complete games this category can serve before questions repeat. */
  games: number;
}

export interface AdminSection {
  id: string;
  title_ar: string;
  is_published: boolean;
  sort_order: number;
  categories: AdminCategory[];
}

export function listContent(): Promise<AdminSection[]> {
  return rpc<AdminSection[] | null>('admin_list_content').then((r) => r ?? []);
}

export function createSection(title: string, published: boolean) {
  return rpc<{ id: string; title_ar: string; is_published: boolean }>(
    'admin_create_section',
    { p_title: title, p_published: published },
  );
}

export function createCategory(name: string, sectionId: string | null, letter?: string) {
  return rpc<{ id: string; slug: string; name_ar: string; letter_ar: string }>(
    'admin_create_category',
    {
      p_name: name,
      p_section_id: sectionId,
      p_letter: letter && letter.trim() ? letter.trim() : null,
      p_active: true,
    },
  );
}

/**
 * category_sections is not in the generated Database type (players never
 * write to it), so this goes through the same narrow cast the RPC helper
 * uses. RLS still gates it: only an admin passes sections_admin_write.
 */
export async function setSectionPublished(id: string, published: boolean): Promise<void> {
  const client = getSupabase() as unknown as {
    from: (table: string) => {
      update: (values: Record<string, unknown>) => {
        eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>;
      };
    };
  };
  const { error } = await client
    .from('category_sections')
    .update({ is_published: published })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export interface ImportOutcome {
  row_index: number;
  category_slug: string | null;
  outcome: 'inserted' | 'updated' | 'unchanged' | 'error';
  detail: string | null;
}

export interface ImportSummary {
  inserted: number;
  updated: number;
  unchanged: number;
  errors: ImportOutcome[];
}

const BATCH = 200;

/**
 * Sends the parsed rows straight into the database. Batched so a large
 * spreadsheet does not become one oversized request.
 */
export async function importQuestions(
  categoryId: string,
  rows: ReadonlyArray<{ text_ar: string; answer_ar: string; points: number }>,
): Promise<ImportSummary> {
  const summary: ImportSummary = { inserted: 0, updated: 0, unchanged: 0, errors: [] };

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map((r) => ({ ...r, category_id: categoryId }));
    const result = await rpc<ImportOutcome[]>('admin_import_questions', { p_rows: batch });

    for (const row of result) {
      if (row.outcome === 'inserted') summary.inserted++;
      else if (row.outcome === 'updated') summary.updated++;
      else if (row.outcome === 'unchanged') summary.unchanged++;
      else summary.errors.push({ ...row, row_index: i + row.row_index });
    }
  }

  return summary;
}

/* ── حروف ────────────────────────────────────────────────
   A separate importer because a حروف row has no category and
   no level: two columns go in, and the hexagon is the
   database's own reading of the answer.                     */

export interface HuroofImportOutcome {
  row_index: number;
  letter: string | null;
  outcome: 'inserted' | 'updated' | 'unchanged' | 'error';
  detail: string | null;
}

export interface HuroofImportSummary {
  inserted: number;
  updated: number;
  unchanged: number;
  errors: HuroofImportOutcome[];
}

export async function importHuroofQuestions(
  rows: ReadonlyArray<{ text_ar: string; answer_ar: string }>,
): Promise<HuroofImportSummary> {
  const summary: HuroofImportSummary = {
    inserted: 0,
    updated: 0,
    unchanged: 0,
    errors: [],
  };

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map((r) => ({
      text_ar: r.text_ar,
      answer_ar: r.answer_ar,
    }));
    const result = await rpc<HuroofImportOutcome[]>('admin_import_huroof', {
      p_rows: batch,
    });

    for (const row of result) {
      if (row.outcome === 'inserted') summary.inserted++;
      else if (row.outcome === 'updated') summary.updated++;
      else if (row.outcome === 'unchanged') summary.unchanged++;
      // Row numbers are reported against the whole file, not the batch —
      // "row 7 failed" is useless when there were four batches of 200.
      else summary.errors.push({ ...row, row_index: i + row.row_index });
    }
  }

  return summary;
}

export interface HuroofLetterRow {
  letter: string;
  total: number;
  active: number;
  in_games: number;
}

export function huroofOverview(): Promise<HuroofLetterRow[]> {
  return rpc<HuroofLetterRow[] | null>('admin_huroof_overview').then((r) => r ?? []);
}
