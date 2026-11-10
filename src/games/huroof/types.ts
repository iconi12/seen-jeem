/**
 * حروف — types.
 *
 * `A` is الأخضر and connects top ↔ bottom.
 * `B` is البرتقالي and connects right ↔ left.
 *
 * There is no score anywhere in this file, deliberately: the board is the
 * score, and the only question the game ever asks is whether a team's chain
 * reaches both of its edges.
 */

export type Team = 'A' | 'B';

export const TEAMS: readonly Team[] = ['A', 'B'];

/** Defaults only — setup lets the room name both teams. */
export const DEFAULT_TEAM_NAMES: Record<Team, string> = {
  A: 'الفريق الأول',
  B: 'الفريق الثاني',
};

/** The rhombus is BOARD_SIZE × BOARD_SIZE. Changing it changes nothing else. */
export const BOARD_SIZE = 5;

export interface Question {
  id: string;
  textAr: string;
  answerAr: string;
}

export interface Cell {
  /** Offset coordinates — column and row, both 0 … BOARD_SIZE-1. */
  c: number;
  r: number;
  letter: string;
  owner: Team | null;
  /** Candidate questions for this letter, in the order the host sees them. */
  questionIds: string[];
}

/**
 * `open` means a hexagon is highlighted on the main screen and the host's
 * phone is showing its questions. The main screen never sees a question, so
 * there is no separate reveal phase in the shared state — revealing the answer
 * is something the host does on their own device.
 */
export type Phase = 'board' | 'open' | 'done';

export interface HuroofState {
  cells: Cell[];
  names: Record<Team, string>;
  /**
   * Whose turn it is to CHOOSE a hexagon — the team that took the last one.
   *
   * Not to be confused with `bellFor`, which is about the hexagon already
   * open. They are the same team for the first fifteen seconds of a round
   * and then they are not, which is exactly why they are two fields.
   */
  turn: Team;
  phase: Phase;
  /** Index into `cells` of the open hexagon, or null on the board screen. */
  active: number | null;
  winner: Team | null;
  /** Hexagons claimed so far — drives the "how far in are we" readout. */
  claimed: number;

  /**
   * Who may ring the bell for the OPEN hexagon. `null` means everybody.
   *
   * After «ابدأ الوقت» the team that took the last letter has the bell
   * alone for `timers.head`. If they miss — a wrong answer, no ring in
   * time, or a ring not answered in time — it goes to the other team alone
   * for `timers.other`, and if they miss too it opens to both (see
   * `bellStage`). The very first hexagon of a game has no owner to favour,
   * so it starts open to both; a team that rings and misses there hands the
   * other team its `timers.other`.
   */
  bellFor: Team | null;

  /**
   * Whether the bell is live at all.
   *
   * Picking a letter used to start the head start at once — while the host
   * was still reading through the candidate questions, so the team's
   * seconds ran out before anything had been asked. Now a picked letter
   * opens with the bell CLOSED, and the host's «ابدأ الوقت» opens it.
   */
  bellOpen: boolean;

  /**
   * Where this letter is in its run of chances:
   *   'start' — the first window after «ابدأ الوقت» (the head start, or open
   *             to both on the first letter of the game);
   *   'other' — the first team missed, the other team has it alone;
   *   'free'  — both have had their go: open to both, no clock.
   */
  bellStage: BellStage;

  /** The room's chosen times for this game (setup), in seconds. */
  timers: Timers;
}

export type BellStage = 'start' | 'other' | 'free';

/**
 * The three times the room sets before a game, in whole seconds. 0 means
 * «off»:
 *   head   — how long the bell is the team's alone after «ابدأ الوقت».
 *            0: it opens to both at once.
 *   answer — how long a ring stands before it counts as a miss.
 *            0: no limit, the host decides.
 *   other  — after the first team misses, how long the bell is the other
 *            team's alone. 0: it opens to both at once.
 */
export interface Timers {
  head: number;
  answer: number;
  other: number;
}

export const DEFAULT_TIMERS: Timers = { head: 15, answer: 10, other: 10 };

export const TIMER_MAX_SECONDS = 120;

/** Whole seconds, 0 … TIMER_MAX_SECONDS; anything unreadable becomes the default. */
export function cleanTimers(t: Partial<Record<keyof Timers, unknown>> | null | undefined): Timers {
  const one = (v: unknown, fallback: number): number => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n)) return fallback;
    return Math.min(TIMER_MAX_SECONDS, Math.max(0, Math.round(n)));
  };
  return {
    head: one(t?.head, DEFAULT_TIMERS.head),
    answer: one(t?.answer, DEFAULT_TIMERS.answer),
    other: one(t?.other, DEFAULT_TIMERS.other),
  };
}
