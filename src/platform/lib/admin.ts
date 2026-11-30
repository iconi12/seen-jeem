/**
 * Admin data access. Every call goes through a SECURITY DEFINER RPC that
 * re-checks `is_admin()` server-side, so hiding the page in the UI is a
 * convenience, not the security boundary.
 */

import { getSupabase } from './supabase';
import { removeQuestionMedia } from './questionMedia';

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
  /** Optional picture shown on the picker card and the board's header. */
  image_url: string | null;
  is_active: boolean;
  total: number;
  level_1: number;
  level_2: number;
  level_3: number;
  /** Complete games this category can serve before questions repeat. */
  games: number;
  /**
   * Questions carrying a picture on the QUESTION side. An answer picture
   * alone is a finished question, not half a job, so it is not counted here.
   */
  pictured: number;
}

export interface AdminSection {
  id: string;
  title_ar: string;
  is_published: boolean;
  sort_order: number;
  categories: AdminCategory[];
}

export interface AdminContent {
  sections: AdminSection[];
  /** Categories created with «بدون قسم». Players see them under «أخرى». */
  loose: AdminCategory[];
}

export async function listContent(): Promise<AdminContent> {
  // The categories with no section come back as one extra entry whose
  // id is null, after the real sections.
  const all = (await rpc<(Omit<AdminSection, 'id'> & { id: string | null })[] | null>(
    'admin_list_content',
  )) ?? [];
  return {
    sections: all.filter((s): s is AdminSection => s.id !== null),
    loose: all.filter((s) => s.id === null).flatMap((s) => s.categories),
  };
}

/** Move a category into a section, or out of every section with null. */
export function moveCategory(categoryId: string, sectionId: string | null): Promise<void> {
  return rpc<void>('admin_set_category_section', {
    p_category_id: categoryId,
    p_section_id: sectionId,
  });
}

export function createSection(title: string, published: boolean) {
  return rpc<{ id: string; title_ar: string; is_published: boolean }>(
    'admin_create_section',
    { p_title: title, p_published: published },
  );
}

/**
 * The longest category name the upload panels accept. It was 30, which cut
 * «ألعاب الطاولة والبطاقات والشطرنج» (32) mid-word without saying so.
 */
export const CATEGORY_NAME_MAX = 45;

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
async function updateSection(id: string, values: Record<string, unknown>): Promise<void> {
  const client = getSupabase() as unknown as {
    from: (table: string) => {
      update: (values: Record<string, unknown>) => {
        eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>;
      };
    };
  };
  const { error } = await client.from('category_sections').update(values).eq('id', id);
  if (error) throw new Error(error.message);
}

export function setSectionPublished(id: string, published: boolean): Promise<void> {
  return updateSection(id, { is_published: published });
}

/**
 * A new name for a section. Only the label changes: categories point at the
 * section's id, which stays as it is, so nothing moves and nothing is lost.
 */
export function renameSection(id: string, title: string): Promise<void> {
  const tidy = title.replace(/\s+/g, ' ').trim();
  if (!tidy) return Promise.reject(new Error('اكتب اسم القسم.'));
  return updateSection(id, { title_ar: tidy });
}

/* ── Deleting ────────────────────────────────────────────────
   The rows go in one database call; the uploaded files behind them
   are removed afterwards through Storage, because SQL cannot reach
   them. That second step is best-effort: a file left behind costs a
   few kilobytes, while failing the delete over it would leave the
   admin unsure whether the category is gone (it is). */

export interface DeleteResult {
  name_ar: string;
  categories: number;
  questions: number;
}

interface DeleteResponse extends DeleteResult {
  /** Media URLs that only the deleted questions used. */
  media: string[] | null;
}

export async function deleteCategory(id: string): Promise<DeleteResult> {
  const r = await rpc<DeleteResponse>('admin_delete_category', { p_category_id: id });
  await removeQuestionMedia(r.media ?? []);
  return { name_ar: r.name_ar, categories: r.categories, questions: r.questions };
}

/** The section and every category in it, with all their questions. */
export async function deleteSection(id: string): Promise<DeleteResult> {
  const r = await rpc<DeleteResponse>('admin_delete_section', { p_section_id: id });
  await removeQuestionMedia(r.media ?? []);
  return { name_ar: r.name_ar, categories: r.categories, questions: r.questions };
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
  /**
   * How many questions were marked as this category's free sample. Zero
   * means the category could not spare them — it needs four active
   * questions at every level — and it will not appear in the free tier.
   */
  sampled?: number;
}

const BATCH = 200;

/**
 * Sends the parsed rows straight into the database. Batched so a large
 * spreadsheet does not become one oversized request.
 */
export async function importQuestions(
  categoryId: string,
  rows: ReadonlyArray<{
    text_ar: string;
    answer_ar: string;
    points: number;
    image_url?: string;
    answer_image_url?: string;
    // سين جيم video questions. Already resolved to URLs by the upload step
    // — a filename never reaches here, because the server has no column for
    // one and no way to find the file.
    video_url?: string;
    video_poster_url?: string;
    answer_video_url?: string;
    answer_video_poster_url?: string;
    /** «± N» on a number answer. Omitted = exact. */
    answer_margin?: number;
  }>,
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

  // AFTER the last batch, never inside the importer. A file of 250 questions
  // arrives as two calls, and a seal that ran per batch would draw the demo
  // from the first two hundred and then find its own guard satisfied for
  // every batch after it.
  //
  // Sealing is a no-op on a category that already has a sample, so a
  // re-upload to fix a typo cannot hand players a different demo — which
  // means a failure here is not worth losing the import over.
  try {
    summary.sampled = await rpc<number>('admin_seal_samples', {
      p_category_id: categoryId,
    });
  } catch (err: unknown) {
    console.warn('admin_seal_samples failed', err);
  }

  // «تجربة الفئة»: chosen on upload, from the level with the most
  // questions. Keeps the one already chosen if it is still there.
  try {
    await pickCategoryPreview(categoryId);
  } catch (err: unknown) {
    console.warn('admin_pick_preview failed', err);
  }

  return summary;
}

/* ── A category's brief and its sample question ─────────── */

export interface CategoryInfo {
  description_ar: string | null;
  preview: { id: string; text_ar: string; answer_ar: string; points: number } | null;
}

export function getCategoryInfo(categoryId: string): Promise<CategoryInfo> {
  return rpc<CategoryInfo | null>('admin_category_info', { p_category_id: categoryId }).then(
    (r) => r ?? { description_ar: null, preview: null },
  );
}

/** Blank clears it. */
export function setCategoryBrief(categoryId: string, brief: string): Promise<unknown> {
  return rpc('admin_set_category_brief', { p_category_id: categoryId, p_brief: brief });
}

/** `force` picks a different question than the current sample. */
export function pickCategoryPreview(categoryId: string, force = false): Promise<string | null> {
  return rpc<string | null>('admin_pick_preview', { p_category_id: categoryId, p_force: force });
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
  /** Sample questions added across every letter this upload touched. */
  sampled?: number;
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

  // Per letter, and a top-up rather than a seal: حروف rows accumulate over
  // months, so a letter that could not afford a sample last time may be able
  // to now. Never re-rolls what is already marked.
  try {
    summary.sampled = await rpc<number>('admin_seal_huroof_samples', {});
  } catch (err: unknown) {
    console.warn('admin_seal_huroof_samples failed', err);
  }

  return summary;
}

/* ── Is the free tier actually playable? ─────────────────
   Without this the demo is a black box: it is thin, and there is no
   way to tell whether that is five categories short or one letter. */

export interface SampleReadiness {
  sjReady: number;
  sjNeeded: number;
  sjShort: number;
  hfLetters: number;
  hfNeeded: number;
  hfQuestions: number;
}

export async function sampleReadiness(): Promise<SampleReadiness | null> {
  const rows = await rpc<
    | {
        sj_ready: number;
        sj_needed: number;
        sj_short: number;
        hf_letters: number;
        hf_needed: number;
        hf_questions: number;
      }[]
    | null
  >('admin_sample_readiness', {});
  const r = Array.isArray(rows) ? rows[0] : rows;
  if (!r) return null;
  return {
    sjReady: r.sj_ready,
    sjNeeded: r.sj_needed,
    sjShort: r.sj_short,
    hfLetters: r.hf_letters,
    hfNeeded: r.hf_needed,
    hfQuestions: r.hf_questions,
  };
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

export interface HuroofQuestion {
  id: string;
  text_ar: string;
  answer_ar: string;
  is_active: boolean;
  is_sample: boolean;
}

/** Every حروف question filed under one letter. */
export function listHuroofQuestions(letter: string): Promise<HuroofQuestion[]> {
  return rpc<HuroofQuestion[] | null>('admin_huroof_questions', { p_letter: letter }).then(
    (r) => r ?? [],
  );
}

/** Returns how many were deleted. Only حروف rows are ever touched. */
export function deleteHuroofQuestions(ids: string[]): Promise<number> {
  return rpc<number>('admin_delete_huroof', { p_ids: ids });
}

export function deleteHuroofLetter(letter: string): Promise<number> {
  return rpc<number>('admin_delete_huroof_letter', { p_letter: letter });
}

export function deleteAllHuroof(): Promise<number> {
  return rpc<number>('admin_delete_huroof_all');
}

/* ── One question at a time ──────────────────────────────
   The first read/write pair here that reaches an individual
   question rather than a whole CSV.                        */

export interface AdminQuestion {
  id: string;
  level: 1 | 2 | 3;
  points: number;
  text_ar: string;
  answer_ar: string;
  image_url: string | null;
  answer_image_url: string | null;
  /** Null = the exact answer is required. Absent before the margin update. */
  answer_margin?: number | null;
  is_active: boolean;
}

export function listQuestions(categoryId: string): Promise<AdminQuestion[]> {
  return rpc<AdminQuestion[] | null>('admin_list_questions', {
    p_category_id: categoryId,
  }).then((r) =>
    (r ?? []).map((q) => {
      // numeric may arrive as a string; keep the type honest.
      const m = q.answer_margin == null ? null : Number(q.answer_margin);
      return { ...q, answer_margin: m !== null && Number.isFinite(m) && m > 0 ? m : null };
    }),
  );
}

/** Null clears it: the exact answer is required again. */
export function setQuestionMargin(questionId: string, margin: number | null): Promise<unknown> {
  return rpc('admin_set_question_margin', {
    p_question_id: questionId,
    p_margin: margin,
  });
}

/** Blank clears the picture. The RPC stores null, never an empty string. */
export function setQuestionImages(
  questionId: string,
  imageUrl: string,
  answerImageUrl: string,
): Promise<unknown> {
  return rpc('admin_set_question_images', {
    p_question_id: questionId,
    p_image_url: imageUrl,
    p_answer_image_url: answerImageUrl,
  });
}

export interface PictureUpdateResult {
  done: number;
  failed: { text_ar: string; message: string }[];
}

/**
 * New pictures for questions already on the site, a few at a time. Only the
 * two picture links change: clips, level and play history stay as they are.
 * One failure does not stop the rest; each is reported by its question.
 */
export function updateQuestionPictures(
  updates: ReadonlyArray<{
    id: string;
    text_ar: string;
    image_url: string | null;
    answer_image_url: string | null;
  }>,
  onProgress?: (done: number, total: number) => void,
): Promise<PictureUpdateResult> {
  return eachQuestion(
    updates,
    (u) => setQuestionImages(u.id, u.image_url ?? '', u.answer_image_url ?? ''),
    'تعذّر حفظ الصورة',
    onProgress,
  );
}

/** New margins for questions already on the site — the margin only. */
export function updateQuestionMargins(
  updates: ReadonlyArray<{ id: string; text_ar: string; answer_margin: number }>,
  onProgress?: (done: number, total: number) => void,
): Promise<PictureUpdateResult> {
  return eachQuestion(
    updates,
    (u) => setQuestionMargin(u.id, u.answer_margin),
    'تعذّر حفظ الهامش',
    onProgress,
  );
}

/** One call per question, six at a time; a failure is reported, not fatal. */
async function eachQuestion<T extends { text_ar: string }>(
  updates: ReadonlyArray<T>,
  save: (u: T) => Promise<unknown>,
  fallback: string,
  onProgress?: (done: number, total: number) => void,
): Promise<PictureUpdateResult> {
  const result: PictureUpdateResult = { done: 0, failed: [] };
  let next = 0;
  let finished = 0;

  async function worker() {
    while (next < updates.length) {
      const u = updates[next++]!;
      try {
        await save(u);
        result.done++;
      } catch (e) {
        result.failed.push({ text_ar: u.text_ar, message: e instanceof Error ? e.message : fallback });
      }
      finished++;
      onProgress?.(finished, updates.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(6, updates.length) }, worker));
  return result;
}

/** Blank clears it. The RPC stores null, never an empty string. */
export function setCategoryImage(categoryId: string, imageUrl: string): Promise<unknown> {
  return rpc('admin_set_category_image', {
    p_category_id: categoryId,
    p_image_url: imageUrl,
  });
}

/* ── Packages ────────────────────────────────────────────────
   The pricing cards. `price` arrives as a string from Postgres:
   numeric(8,2) is sent over the wire as text so a value like 12.50
   cannot lose its cents to a float. It is parsed at the edge, here,
   rather than left for each caller to remember. */

export interface AdminPackage {
  id: string;
  games: number;
  /** The base price, which is what this screen edits. */
  price: number;
  /** What a customer actually pays once the site-wide sale is applied. */
  sale_price: number;
  currency: string;
  perks: string[];
  badge: string | null;
  sort_order: number;
  is_published: boolean;
  /** False once the package has been live; hide it instead. */
  can_delete: boolean;
}

interface RawPackage extends Omit<AdminPackage, 'price' | 'sale_price' | 'perks'> {
  price: string | number;
  sale_price?: string | number | null;
  perks: string[] | null;
}

function toPackage(r: RawPackage): AdminPackage {
  const price = Number(r.price);
  return {
    ...r,
    price,
    sale_price: r.sale_price == null ? price : Number(r.sale_price),
    perks: r.perks ?? [],
  };
}

/* ── The site-wide sale ──────────────────────────────────
   One percentage over every package. The DISCOUNT rounds up to the
   whole riyal — ٣٤ at ٢٠٪ is ٦٫٨ off, charged as ٧ — so the number
   on the card stays whole and the rounding always favours the
   customer. Applied server-side in price_basket, so the quote and
   the charge cannot disagree. */

export function salePercent(): Promise<number> {
  return rpc<number | null>('sale_percent', {}).then((n) => Number(n ?? 0) || 0);
}

export function setSalePercent(percent: number): Promise<number> {
  return rpc<number | null>('admin_set_sale_percent', { p_percent: percent }).then(
    (n) => Number(n ?? 0) || 0,
  );
}

export function listPackages(): Promise<AdminPackage[]> {
  return rpc<RawPackage[] | null>('admin_list_packages').then((r) =>
    (r ?? []).map(toPackage),
  );
}

/** `id: null` creates. Everything else is a full replace of the row. */
export function savePackage(input: {
  id: string | null;
  games: number;
  price: number;
  perks: string[];
  badge: string | null;
  sortOrder: number;
  isPublished: boolean;
  currency: string;
}): Promise<{ id: string }> {
  return rpc('admin_save_package', {
    p_id: input.id,
    p_games: input.games,
    p_price: input.price,
    p_perks: input.perks,
    p_badge: input.badge,
    p_order: input.sortOrder,
    p_published: input.isPublished,
    p_currency: input.currency,
  });
}

export function deletePackage(id: string): Promise<unknown> {
  return rpc('admin_delete_package', { p_id: id });
}

/* ── Dashboard ───────────────────────────────────────────────
   One RPC, one document. The shape mirrors admin_dashboard() in
   supabase/migrations/*_dashboard.sql. */

export interface DashboardCounts {
  started: number;
  finished: number;
  started_7: number;
  started_30: number;
}

export interface DashboardCategory {
  id: string;
  name_ar: string;
  section_title: string | null;
  is_active: boolean;
  /** Boards this category appeared on — not questions answered from it. */
  games: number;
  questions: number;
}

/** The free first games (games.is_free) — left out of the paid numbers. */
export interface DashboardFree {
  started: number;
  started_7: number;
  started_30: number;
  /** Accounts that played one. */
  players: number;
  by_game: Record<string, number>;
}

export interface Dashboard {
  /** `free` is missing on a database without active-users-apply.sql. */
  matches: DashboardCounts & { active: number; free?: DashboardFree };
  /** Keyed by game id; a game nobody has played yet is simply absent. */
  games: Record<string, DashboardCounts>;
  content: {
    sections: number;
    categories: number;
    categories_active: number;
    questions: number;
    questions_huroof: number;
    questions_pictured: number;
  };
  /**
   * `paying`: accounts with a paid order (not admins, not free players).
   * Missing on a database without dashboard-paid-apply.sql.
   * `played` / `played_30`: paying accounts that started a game.
   */
  players: { total: number; paying?: number; played: number; played_30: number };
  categories: DashboardCategory[];
}

export function dashboard(): Promise<Dashboard> {
  return rpc<Dashboard>('admin_dashboard');
}

/* ── Active users ────────────────────────────────────────────
   Mirrors admin_active_users() in *_active_users.sql. Signed-in accounts
   only, admins left out; counting starts the day that file was applied. */

export interface ActiveUsers {
  /** Seen in the last five minutes. */
  now: number;
  today: number;
  /** Different accounts so far this calendar month. */
  month: number;
  /** Per whole day, over the last 30 (fewer while the count is young). */
  avg_day: number | null;
  days_counted: number;
  /** Per whole month, over the last 12; null until one whole month exists. */
  avg_month: number | null;
  months_counted: number;
  /** The first day anything was counted, or null if nothing has been. */
  since: string | null;
  today_date: string;
  /** The last fourteen days, today last. */
  daily: { day: string; users: number }[];
}

export function activeUsers(): Promise<ActiveUsers> {
  return rpc<ActiveUsers>('admin_active_users');
}

/* ── Baskets ─────────────────────────────────────────────────
   Mirrors admin_baskets() in *_baskets.sql. A basket is only known to the
   site once «ادفع» is pressed, so these are baskets that reached payment. */

export interface OpenBasket {
  id: string;
  at: string;
  email: string | null;
  phone: string | null;
  games: number;
  total: number;
  coupon: string | null;
}

/** A basket with something in it right now (signed-in accounts). */
export interface LiveBasket {
  id: string;
  started: string;
  updated: string;
  email: string | null;
  phone: string | null;
  items: number;
  games: number;
  value: number | null;
}

export interface Baskets {
  currency: string;
  /* ── From the first add. Missing on a database with the older
     baskets function only; `since` is null until a basket is kept. ── */
  since?: string | null;
  /** Open and touched in the last 7 days. */
  in_basket?: number;
  in_basket_value?: number;
  in_basket_hour?: number;
  /** Of those, untouched for more than 24 hours. */
  in_basket_idle?: number;
  started_today?: number;
  started_30?: number;
  /** Of the baskets started in 30 days: reached the payment page / paid / emptied / still open. */
  ordered_30?: number;
  bpaid_30?: number;
  emptied_30?: number;
  still_open_30?: number;
  timed_full?: number;
  avg_full_secs?: number | null;
  median_full_secs?: number | null;
  basket_list?: LiveBasket[];
  /* ── From the payment page (orders). ── */
  /** Waiting for payment, opened in the last 24 hours. */
  open: number;
  open_value: number;
  open_hour: number;
  /** Waiting for more than 24 hours, opened in the last 30 days. */
  abandoned: number;
  abandoned_value: number;
  opened_today: number;
  paid_today: number;
  opened_30: number;
  paid_30: number;
  cancelled_30: number;
  /** Paid orders the times below are worked out from (last 30 days). */
  timed: number;
  avg_secs: number | null;
  median_secs: number | null;
  within_5m: number;
  over_1h: number;
  average_value: number | null;
  open_list: OpenBasket[];
}

export async function baskets(): Promise<Baskets> {
  const r = await rpc<Baskets>('admin_baskets');
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    ...r,
    open_value: Number(r.open_value),
    abandoned_value: Number(r.abandoned_value),
    avg_secs: n(r.avg_secs),
    median_secs: n(r.median_secs),
    average_value: n(r.average_value),
    in_basket_value: r.in_basket_value === undefined ? undefined : Number(r.in_basket_value),
    avg_full_secs: n(r.avg_full_secs),
    median_full_secs: n(r.median_full_secs),
    basket_list: r.basket_list?.map((x) => ({ ...x, value: n(x.value) })),
    open_list: (r.open_list ?? []).map((o) => ({ ...o, total: Number(o.total) })),
  };
}

/* ── The games page ──────────────────────────────────────────
   Editable copy for the games that exist in code. There is no create
   and no delete: a row with no game behind it would be a card that
   opens nothing. */

export interface AdminGame {
  id: string;
  name_ar: string;
  description_ar: string;
  facts_ar: string[];
  sort_order: number;
  is_published: boolean;
  /** Announced but not open. The database refuses entry, not the button. */
  coming_soon: boolean;
  /** Free for everyone signed in. Missing before free-games-apply.sql. */
  is_free?: boolean;
}

interface RawGame extends Omit<AdminGame, 'facts_ar'> {
  facts_ar: string[] | null;
}

export function listGamesConfig(): Promise<AdminGame[]> {
  return rpc<RawGame[] | null>('admin_list_games').then((r) =>
    (r ?? []).map((g) => ({ ...g, facts_ar: g.facts_ar ?? [] })),
  );
}

export function saveGameConfig(input: {
  id: string;
  name: string;
  description: string;
  facts: string[];
  sortOrder: number;
  isPublished: boolean;
  comingSoon: boolean;
  isFree: boolean;
}): Promise<{ id: string }> {
  return rpc('admin_save_game', {
    p_id: input.id,
    p_name: input.name,
    p_description: input.description,
    p_facts: input.facts,
    p_order: input.sortOrder,
    p_published: input.isPublished,
    p_coming_soon: input.comingSoon,
    p_is_free: input.isFree,
  });
}

/* ── Coupons ─────────────────────────────────────────────────
   The coupons table has row security on and NO policy, so nothing
   here reads it directly — every call goes through an RPC that
   checks is_admin() first. */

export interface AdminCoupon {
  id: string;
  code: string;
  kind: 'percent' | 'fixed';
  value: number;
  min_total: number;
  max_redemptions: number | null;
  redeemed_count: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  /** Paid orders that actually used it — the audit behind the counter. */
  orders_paid: number;
  /**
   * Packages this code may discount. EMPTY means every package — which is
   * what every coupon written before this existed looks like, and what an
   * unrestricted one looks like now.
   */
  package_ids: string[];
}

interface RawCoupon
  extends Omit<AdminCoupon, 'value' | 'min_total' | 'orders_paid' | 'package_ids'> {
  value: string | number;
  min_total: string | number;
  orders_paid: string | number;
  // Absent on a server that has not been migrated yet — which reads as
  // "every package", the correct answer for a coupon with no restriction.
  package_ids?: string[] | null;
}

export function listCoupons(): Promise<AdminCoupon[]> {
  return rpc<RawCoupon[] | null>('admin_list_coupons').then((r) =>
    (r ?? []).map((c) => ({
      ...c,
      value: Number(c.value),
      min_total: Number(c.min_total),
      package_ids: c.package_ids ?? [],
      orders_paid: Number(c.orders_paid),
    })),
  );
}

export function saveCoupon(input: {
  id: string | null;
  code: string;
  kind: 'percent' | 'fixed';
  value: number;
  minTotal: number;
  maxRedemptions: number | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  /** Empty for every package. Sent whole — the server replaces, not merges. */
  packageIds?: string[];
}): Promise<{ id: string; code: string }> {
  return rpc('admin_save_coupon', {
    p_id: input.id,
    p_code: input.code,
    p_kind: input.kind,
    p_value: input.value,
    p_min_total: input.minTotal,
    p_max: input.maxRedemptions,
    p_starts: input.startsAt,
    p_ends: input.endsAt,
    p_active: input.isActive,
    p_packages: input.packageIds ?? [],
  });
}

export function deleteCoupon(id: string): Promise<unknown> {
  return rpc('admin_delete_coupon', { p_id: id });
}

export interface AdminOrder {
  id: string;
  status: string;
  total: number;
  currency: string;
  games_total: number;
  coupon_code: string | null;
  email: string;
  created_at: string;
}

export function listOrders(): Promise<AdminOrder[]> {
  return rpc<(Omit<AdminOrder, 'total'> & { total: string | number })[] | null>(
    'admin_list_orders',
    { p_limit: 50 },
  ).then((r) => (r ?? []).map((o) => ({ ...o, total: Number(o.total) })));
}

/**
 * Free play — whether an account on the free plan may start a game
 * without paying.
 *
 * This is a switch rather than a code change on purpose. It was a line of
 * SQL with a comment saying "delete at launch", which meant the decision
 * could only be reversed by another deploy. Launching, and un-launching
 * for a weekend, are both business calls.
 */
export function getFreePlay(): Promise<boolean> {
  return rpc<boolean>('free_play_enabled');
}

export function setFreePlay(on: boolean): Promise<boolean> {
  return rpc<boolean>('admin_set_free_play', { p_on: on });
}

/* ── Sales report ────────────────────────────────────────────
   One calendar month, day 1 to day 1 in Riyadh time. The shape mirrors
   admin_sales_report() in supabase/migrations/*_sales_report.sql. Money is
   what was actually paid: pending baskets are reported beside it, never
   inside it. */

export interface SalesSummary {
  revenue: number;
  /** What the payment company kept, VAT included — the fees that are known.
   *  Absent until payment-fees-apply.sql has been run. */
  fees?: number;
  /** `revenue` minus `fees`. */
  net?: number;
  /** Paid orders whose fee is not on record yet. */
  fee_missing?: number;
  orders: number;
  /** Packages sold — a basket of three of one package is three. */
  units: number;
  games: number;
  /** Before any discount: what the same baskets cost at list price. */
  gross: number;
  sale_discount: number;
  coupon_discount: number;
  avg_order: number;
  buyers: number;
  new_buyers: number;
  free_orders: number;
  coupon_orders: number;
  /** Baskets that reached the payment page this month, whatever became of them. */
  opened: number;
  opened_paid: number;
  pending: number;
  pending_value: number;
  failed: number;
}

export interface SalesPackage {
  package_id: string | null;
  games: number;
  badge: string | null;
  price_now: number | null;
  published: boolean | null;
  units: number;
  orders: number;
  games_sold: number;
  /** Before the coupon. */
  gross: number;
  /** After the coupon, spread across the order's lines by their share. */
  revenue: number;
}

export interface SalesDay {
  day: string;
  revenue: number;
  orders: number;
  games: number;
}

export interface SalesCoupon {
  code: string;
  uses: number;
  discount: number;
  revenue: number;
}

export interface SalesProvider {
  provider: string;
  orders: number;
  revenue: number;
}

/** How it was paid — mada, visa, master… — and what each cost. */
export interface SalesScheme {
  scheme: string;
  orders: number;
  revenue: number;
  fees: number;
}

export interface SalesOrder {
  id: string;
  at: string;
  email: string | null;
  /** «5 ألعاب × 2 + 1 لعبة» — each package, and how many of it. */
  items: string | null;
  games: number;
  subtotal: number;
  sale: number;
  discount: number;
  total: number;
  coupon: string | null;
  provider: string | null;
  payment_ref: string | null;
  /** What the payment company kept from this order; null = not known yet. */
  fee?: number | null;
  method?: string | null;
  scheme?: string | null;
}

export interface SalesReport {
  /** YYYY-MM-01 */
  month: string;
  from: string;
  to: string;
  timezone: string;
  currency: string;
  /** The month of the first order ever — how far back the picker goes. */
  first_month: string | null;
  summary: SalesSummary;
  previous: {
    month: string;
    revenue: number;
    net?: number;
    orders: number;
    units: number;
    games: number;
    buyers: number;
  };
  packages: SalesPackage[];
  daily: SalesDay[];
  coupons: SalesCoupon[];
  schemes?: SalesScheme[];
  providers: SalesProvider[];
  orders: SalesOrder[];
}

/** `month` is any date in the month, as YYYY-MM-DD. */
export function salesReport(month: string): Promise<SalesReport> {
  return rpc<SalesReport>('admin_sales_report', { p_month: month });
}

/* ── البلاغات: problems players flag on a question ───────────── */

export type ReportStatus = 'open' | 'fixed' | 'dismissed';
export type ReportKind = 'wrong' | 'category' | 'media' | 'other';

export interface QuestionReport {
  question_id: string;
  game: string;
  section_title: string | null;
  category_id: string | null;
  category_name: string | null;
  level: number;
  text_ar: string;
  answer_ar: string;
  image_url: string | null;
  answer_image_url: string | null;
  video_url: string | null;
  answer_video_url: string | null;
  is_active: boolean;
  n_wrong: number;
  n_category: number;
  n_media: number;
  n_other: number;
  notes: { kind: ReportKind; note: string; at: string }[];
  first_at: string;
  last_at: string;
}

/** One row per reported question, the most reported first. */
export async function listQuestionReports(status: ReportStatus): Promise<QuestionReport[]> {
  return (await rpc<QuestionReport[] | null>('admin_question_reports', { p_status: status })) ?? [];
}

/** Questions with open reports. Best effort: a database without the update reads 0. */
export async function openReportCount(): Promise<number> {
  try {
    return (await rpc<number | null>('admin_open_report_count')) ?? 0;
  } catch {
    return 0;
  }
}

/** Closes every open report on a question. */
export function closeQuestionReports(
  questionId: string,
  status: Exclude<ReportStatus, 'open'>,
): Promise<number> {
  return rpc<number>('admin_close_reports', { p_question_id: questionId, p_status: status });
}

/** Takes a question out of play, or puts it back. */
export function setQuestionActive(questionId: string, active: boolean): Promise<void> {
  return rpc<void>('admin_set_question_active', {
    p_question_id: questionId,
    p_active: active,
  });
}

/* ── الرسائل: messages from the contact page ─────────────────── */

export type ContactStatus = 'new' | 'done';

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  topic: 'game' | 'payment' | 'account' | 'suggestion' | 'other';
  message: string;
  status: ContactStatus;
  created_at: string;
}

export async function listContactMessages(status: ContactStatus): Promise<ContactMessage[]> {
  return (await rpc<ContactMessage[] | null>('admin_contact_messages', { p_status: status })) ?? [];
}

/** New messages, for the tab's badge. Best effort: 0 before contact-apply.sql. */
export async function newContactCount(): Promise<number> {
  try {
    return (await rpc<number | null>('admin_new_contact_count')) ?? 0;
  } catch {
    return 0;
  }
}

export function setContactStatus(id: string, status: ContactStatus): Promise<void> {
  return rpc<void>('admin_set_contact_status', { p_id: id, p_status: status });
}
