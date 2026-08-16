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

export const DEFAULT_TEAM_NAMES: Record<Team, string> = {
  A: 'الأخضر',
  B: 'البرتقالي',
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
  /** Whose turn it is to choose a hexagon. */
  turn: Team;
  phase: Phase;
  /** Index into `cells` of the open hexagon, or null on the board screen. */
  active: number | null;
  winner: Team | null;
  /** Hexagons claimed so far — drives the "how far in are we" readout. */
  claimed: number;
}
