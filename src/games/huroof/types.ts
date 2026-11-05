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
   * Choosing a letter buys the team that chose it a head start: for
   * BELL_EXCLUSIVE_MS the bell is theirs alone. It opens to the room when
   * that time runs out, or the moment they ring and do not take the
   * hexagon — a chance spent is a chance spent, so the rest of the
   * fifteen seconds goes with it.
   *
   * The very first hexagon of a game has no owner to favour, so it starts
   * open to both.
   */
  bellFor: Team | null;
}

/** The head start a team gets on the letter it chose. */
export const BELL_EXCLUSIVE_MS = 15_000;

/**
 * How long a ring stands before the bell clears itself.
 *
 * Without it a room that forgets to award — somebody walks off with the
 * host's phone, an argument runs long — is stuck: the bell reads as taken
 * and nobody else can ring. Ten seconds is about as long as an answer
 * takes out loud.
 */
export const BELL_ANSWER_MS = 10_000;
