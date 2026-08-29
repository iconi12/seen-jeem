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
  rows: ReadonlyArray<{
    text_ar: string;
    answer_ar: string;
    points: number;
    image_url?: string;
    answer_image_url?: string;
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
  is_active: boolean;
}

export function listQuestions(categoryId: string): Promise<AdminQuestion[]> {
  return rpc<AdminQuestion[] | null>('admin_list_questions', {
    p_category_id: categoryId,
  }).then((r) => r ?? []);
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
  price: number;
  currency: string;
  perks: string[];
  badge: string | null;
  sort_order: number;
  is_published: boolean;
  /** False once the package has been live; hide it instead. */
  can_delete: boolean;
}

interface RawPackage extends Omit<AdminPackage, 'price' | 'perks'> {
  price: string | number;
  perks: string[] | null;
}

function toPackage(r: RawPackage): AdminPackage {
  return { ...r, price: Number(r.price), perks: r.perks ?? [] };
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

export interface Dashboard {
  matches: DashboardCounts & { active: number };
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
  players: { total: number; played: number; played_30: number };
  categories: DashboardCategory[];
}

export function dashboard(): Promise<Dashboard> {
  return rpc<Dashboard>('admin_dashboard');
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
}): Promise<{ id: string }> {
  return rpc('admin_save_game', {
    p_id: input.id,
    p_name: input.name,
    p_description: input.description,
    p_facts: input.facts,
    p_order: input.sortOrder,
    p_published: input.isPublished,
    p_coming_soon: input.comingSoon,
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
}

interface RawCoupon extends Omit<AdminCoupon, 'value' | 'min_total' | 'orders_paid'> {
  value: string | number;
  min_total: string | number;
  orders_paid: string | number;
}

export function listCoupons(): Promise<AdminCoupon[]> {
  return rpc<RawCoupon[] | null>('admin_list_coupons').then((r) =>
    (r ?? []).map((c) => ({
      ...c,
      value: Number(c.value),
      min_total: Number(c.min_total),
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
