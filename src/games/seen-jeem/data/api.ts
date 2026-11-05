import { getSupabase } from '@platform/lib/supabase';
import { ar } from '@platform/lib/arabic';
import type { BuildBoardRow, ListCategoriesRow } from '@platform/types/database';
import type { Cell, Level, PointValue, Settings } from '../types';

/**
 * supabase-js infers RPC argument types from generated types whose exact
 * shape drifts between releases. Rather than couple this module to that
 * shape, the call is funnelled through one narrow helper: arguments and
 * return values are typed here, against the signatures in
 * supabase/migrations/*_functions.sql.
 */
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params?: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc(fn, args);
  if (error) throw toApiError(error);
  return data as T;
}

/**
 * Every RPC error from Postgres arrives as a message string. These are the
 * ones the UI needs to distinguish; anything else is an unexpected failure.
 */
export type ApiErrorCode =
  | 'not_authenticated'
  | 'entitlement_required'
  | 'six_categories_required'
  | 'duplicate_categories'
  | 'category_needs_two_questions_per_level'
  | 'unknown_or_inactive_category'
  | 'unknown';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const KNOWN: ApiErrorCode[] = [
  'not_authenticated',
  'entitlement_required',
  'six_categories_required',
  'duplicate_categories',
  'category_needs_two_questions_per_level',
  'unknown_or_inactive_category',
];

function toApiError(error: { message?: string } | null): ApiError {
  const message = error?.message ?? 'Unknown error';
  const code = KNOWN.find((c) => message.includes(c)) ?? 'unknown';
  return new ApiError(code, message);
}

/** Arabic copy for the errors a player can actually trigger. */
export const ERROR_MESSAGES_AR: Record<ApiErrorCode, string> = {
  not_authenticated: 'يجب تسجيل الدخول أولاً.',
  // Not "subscription" — there isn't one. Games are bought a few at a
  // time, so the thing to do about this is buy a package.
  entitlement_required: 'ما عندك ألعاب متبقية — اشتر باقة وترجع تلعب على طول.',
  six_categories_required: 'اختر 6 فئات بالضبط.',
  duplicate_categories: 'لا يمكن اختيار الفئة نفسها مرتين.',
  category_needs_two_questions_per_level:
    'إحدى الفئات لا تحتوي على أسئلة كافية. اختر فئة أخرى.',
  unknown_or_inactive_category: 'إحدى الفئات لم تعد متاحة. حدّث الصفحة وحاول مجدداً.',
  unknown: 'حدث خطأ غير متوقّع. حاول مرة أخرى.',
};

export interface CategoryOption {
  id: string;
  slug: string;
  name: string;
  letter: string;
  sectionId: string | null;
  sectionTitle: string | null;
  totalCount: number;
  unseenCount: number;
  isPlayable: boolean;
  /** True once a game would start recycling questions in this category. */
  isRunningLow: boolean;
  /** Optional picture shown on the picker card instead of the letter tile. */
  imageUrl?: string | null;
}

/**
 * `free` switches the whole picker over to the samples: playability is
 * measured against them, and a category with no sample is simply not
 * offered. Asking the paid question here and dealing the free board later
 * would offer a category the board cannot build.
 */
export async function listCategories(free = false): Promise<CategoryOption[]> {
  const data = await rpc<ListCategoriesRow[]>('list_categories', { p_free: free });
  return data.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: ar(r.name_ar),
    letter: r.letter_ar,
    imageUrl: r.image_url,
    sectionId: r.section_id,
    sectionTitle: r.section_title,
    totalCount: r.total_count,
    unseenCount: r.unseen_count,
    isPlayable: r.is_playable,
    // One game consumes 6 questions from a category.
    isRunningLow: r.unseen_count < 6,
  }));
}

/**
 * Asks Postgres for the 36 cells. Selection (least-recently-seen ordering,
 * recycling, entitlement) all happens server-side; this only reshapes the
 * rows into the Cell type the reducer already understands.
 */
function toCells(rows: BuildBoardRow[]): Cell[] {
  if (rows.length !== 36) {
    throw new ApiError('unknown', `Expected 36 cells, received ${rows.length}`);
  }

  // Sort row-major so the CSS grid lays the board out directly.
  return [...rows]
    .sort((a, b) =>
      a.row_index === b.row_index
        ? a.column_index - b.column_index
        : a.row_index - b.row_index,
    )
    .map((r) => ({
      key: r.question_id,
      categoryId: r.category_id,
      categoryName: ar(r.category_name_ar),
      categoryImageUrl: r.category_image_url,
      questionId: r.question_id,
      level: r.level as Level,
      value: r.points as PointValue,
      text: ar(r.text_ar),
      answer: ar(r.answer_ar),
      imageUrl: r.image_url,
      answerImageUrl: r.answer_image_url,
      videoUrl: r.video_url,
      videoPosterUrl: r.video_poster_url,
      answerVideoUrl: r.answer_video_url,
      answerVideoPosterUrl: r.answer_video_poster_url,
      used: false,
      awardedTo: null,
      isRepeat: r.is_repeat,
    }));
}

export interface NewGame {
  gameId: string;
  cells: Cell[];
  /** Dealt from the samples. The board shows a «نسخة تجريبية» ribbon. */
  isFree?: boolean;
}

interface GameEnvelope {
  game_id: string;
  cells: BuildBoardRow[];
}

/**
 * Builds the board and creates the game row in one call. Doing both
 * server-side means the stored board can never drift from the board the
 * players are actually dealt.
 */
export async function createGame(
  categoryIds: string[],
  teamA: string,
  teamB: string,
  settings: Settings,
  free = false,
): Promise<NewGame> {
  const data = await rpc<GameEnvelope>('create_game', {
    p_category_ids: categoryIds,
    p_team_a: teamA,
    p_team_b: teamB,
    p_settings: settings,
    p_free: free,
  });
  return { gameId: data.game_id, cells: toCells(data.cells), isFree: free };
}

/** Deals a past game's exact board again as a new match. */
export async function replayGame(sourceGameId: string): Promise<NewGame> {
  const data = await rpc<GameEnvelope>('replay_game', { p_game_id: sourceGameId });
  return { gameId: data.game_id, cells: toCells(data.cells) };
}

export function markQuestionSeen(questionId: string, gameId: string | null): void {
  void rpc('mark_question_seen', {
    p_question_id: questionId,
    p_game_id: gameId,
  }).catch((err: unknown) => {
    console.warn('mark_question_seen failed', err);
  });
}

export function finishGame(
  gameId: string,
  scoreA: number,
  scoreB: number,
  status: 'finished' | 'abandoned' = 'finished',
): void {
  void rpc('finish_game', {
    p_game_id: gameId,
    p_score_a: scoreA,
    p_score_b: scoreB,
    p_status: status,
  }).catch((err: unknown) => {
    console.warn('finish_game failed', err);
  });
}
