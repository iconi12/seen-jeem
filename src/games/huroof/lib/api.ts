/**
 * حروف — the four calls the app makes to Postgres.
 *
 * The important line in this file is the one that is *not* here: nothing
 * fetches the whole bank. The main screen asks for 25 letters and gets 25
 * letters; only the host's phone, holding the room token, can ask for a
 * hexagon's questions, and it asks one hexagon at a time. That is what keeps
 * the answers off the wall and out of the JavaScript bundle.
 */

import { getSupabase } from '@platform/lib/supabase';
import { ar } from '@platform/lib/arabic';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params?: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new HuroofError(error.message);
  return data as T;
}

/**
 * A Postgres error carried up with its raw text intact, so callers can tell
 * "mint another code and try again" apart from "there is nothing to play".
 */
export class HuroofError extends Error {
  constructor(public readonly raw: string) {
    super(raw);
    this.name = 'HuroofError';
  }

  get codeTaken(): boolean {
    return this.raw.includes('room_code_taken');
  }

  /**
   * When the bank is too thin to deal a board: how many letters are covered,
   * how many are needed, and which are empty.
   *
   * The alphabet is larger than the board, so a few empty letters are fine —
   * the failure is a shortfall, not the presence of an empty letter.
   */
  get shortfall(): { covered: number; needed: number; empty: string[] } | null {
    const m = /not_enough_letters:\s*(\d+)\s+of\s+(\d+)\s+covered,\s*empty:\s*(.*)/.exec(
      this.raw,
    );
    if (!m) return null;
    return {
      covered: Number(m[1]),
      needed: Number(m[2]),
      empty: m[3]!.split('،').map((s) => s.trim()).filter(Boolean),
    };
  }

  /** What to put on screen in Arabic. */
  get arabic(): string {
    const short = this.shortfall;
    if (short) {
      return (
        `الحروف المغطّاة ${short.covered} من ${short.needed} المطلوبة لبناء اللوحة` +
        (short.empty.length ? ` — بلا أسئلة: ${short.empty.join('، ')}` : '') +
        '.'
      );
    }
    if (this.raw.includes('entitlement_required')) {
      // There is no subscription to renew; games are bought in packages.
      return 'ما عندكم ألعاب متبقية — اشتروا باقة وترجعون تلعبون.';
    }
    if (this.raw.includes('free_play_used')) {
      return 'لعبتكم المجانية استخدمتوها — اشتروا باقة وكمّلوا اللعب بكل الأسئلة.';
    }
    if (this.raw.includes('free_no_more_questions')) {
      return 'اللعبة المجانية فيها عشرة أسئلة لكل حرف، وخلصت أسئلة هذا الحرف.';
    }
    if (this.raw.includes('not_authenticated')) return 'سجّلوا الدخول أولاً.';
    if (this.raw.includes('hex_question_cap')) {
      return 'وصلتم أقصى عدد أسئلة لهذا الحرف في هذه اللعبة.';
    }
    if (this.raw.includes('bad_or_expired_token')) {
      return 'انتهت صلاحية الرمز. اطلبوا رمزاً جديداً من الشاشة الرئيسية.';
    }
    return 'تعذّر الاتصال بالخادم. حاولوا مرة أخرى.';
  }
}

/* ── The main screen ─────────────────────────────────────── */

export interface StartedGame {
  gameId: string;
  code: string;
  hostToken: string;
  /** The 25 board letters, already shuffled by the database. */
  letters: string[];
  /** Dealt from the samples: the demo, not a purchased game. */
  isFree: boolean;
}

interface StartRow {
  game_id: string;
  code: string;
  host_token: string;
  letters: string[];
  is_free?: boolean;
}

export async function startGame(input: {
  code: string;
  hostToken: string;
  teamA: string;
  teamB: string;
  /**
   * The demo. Deals the ten sample questions per letter, in an order fixed
   * by the content rather than by the moment — so a second account gets the
   * identical board and the free tier cannot be farmed with a new email.
   */
  free?: boolean;
}): Promise<StartedGame> {
  const row = await rpc<StartRow>('huroof_start', {
    p_code: input.code,
    p_host_token: input.hostToken,
    p_team_a: input.teamA,
    p_team_b: input.teamB,
    p_free: input.free ?? false,
  });
  return {
    gameId: row.game_id,
    code: row.code,
    hostToken: row.host_token,
    letters: row.letters,
    isFree: row.is_free ?? false,
  };
}

export function finishGame(gameId: string, winner: string): Promise<void> {
  return rpc<void>('huroof_finish', { p_game_id: gameId, p_winner: winner });
}

/* ── The host's phone ────────────────────────────────────── */

export interface HostQuestion {
  id: string;
  textAr: string;
  answerAr: string;
  /** True when this account has already been served this question. */
  isRepeat: boolean;
}

interface HostCellRow {
  question_id: string;
  text_ar: string;
  answer_ar: string;
  is_repeat: boolean;
}

/**
 * The one call in the app that returns an answer. Anonymous, because the
 * host's phone has no account — the room token is its whole credential.
 */
export async function hostCell(hostToken: string, hex: number): Promise<HostQuestion[]> {
  const rows = await rpc<HostCellRow[] | null>('huroof_host_cell', {
    p_host_token: hostToken,
    p_hex: hex,
  });
  return (rows ?? []).map((r) => ({
    id: r.question_id,
    textAr: ar(r.text_ar),
    answerAr: ar(r.answer_ar),
    isRepeat: r.is_repeat,
  }));
}

/**
 * Another shortlist for the same hexagon — the «التالي» button.
 *
 * The server APPENDS these to the board rather than only returning them, so
 * a host phone that reloads still has them. Returns an empty list when the
 * letter has nothing left, which is an answer and not a failure.
 */
export async function hostMore(hostToken: string, hex: number): Promise<HostQuestion[]> {
  const rows = await rpc<HostCellRow[] | null>('huroof_host_more', {
    p_host_token: hostToken,
    p_hex: hex,
  });
  return (rows ?? []).map((r) => ({
    id: r.question_id,
    textAr: ar(r.text_ar),
    answerAr: ar(r.answer_ar),
    isRepeat: r.is_repeat,
  }));
}

/**
 * Called when the host reveals an answer — not when the hexagon opens, so
 * flicking through the candidates does not burn them.
 */
export function hostSeen(hostToken: string, questionId: string): Promise<void> {
  return rpc<void>('huroof_host_seen', {
    p_host_token: hostToken,
    p_question_id: questionId,
  });
}

/* ── Admin / setup readout ───────────────────────────────── */

export interface LetterCoverage {
  letter: string;
  count: number;
}

export async function coverage(): Promise<LetterCoverage[]> {
  const rows = await rpc<{ letter: string; question_count: number }[] | null>(
    'huroof_coverage',
  );
  return (rows ?? []).map((r) => ({ letter: r.letter, count: r.question_count }));
}
