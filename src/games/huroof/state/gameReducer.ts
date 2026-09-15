/**
 * حروف — the game reducer.
 *
 * Pure and synchronous. The board is built elsewhere and handed in, so nothing
 * here reaches for Math.random or the clock and every transition is directly
 * testable.
 *
 * This is the *shared* state — what the main screen shows and what the host's
 * phone mirrors. Which of the five candidate questions the host happens to be
 * reading, and whether they have revealed the answer, are deliberately not in
 * here: the room does not need to know, and the main screen must never be able
 * to show them.
 */

import type { Cell, HuroofState, Team } from '../types';
import { DEFAULT_TEAM_NAMES } from '../types';
import { findWinner } from '../lib/connect';

export type Action =
  | { type: 'start'; cells: Cell[]; names?: Partial<Record<Team, string>>; first: Team }
  | { type: 'pick'; index: number }
  | { type: 'award'; team: Team | null }
  /**
   * The head start is over: the bell belongs to the room now.
   *
   * Dispatched by the main screen when the fifteen seconds run out. It is
   * an action rather than a clock reading inside the reducer because the
   * reducer is pure — no Date.now, no timers — which is what makes every
   * one of these transitions testable without waiting for real seconds.
   */
  | { type: 'openBell' }
  | { type: 'close' };

export const EMPTY: HuroofState = {
  cells: [],
  names: { ...DEFAULT_TEAM_NAMES },
  turn: 'A',
  phase: 'board',
  active: null,
  winner: null,
  claimed: 0,
  bellFor: null,
};

export function other(team: Team): Team {
  return team === 'A' ? 'B' : 'A';
}

export function startFrom(
  cells: Cell[],
  first: Team,
  names?: Partial<Record<Team, string>>,
): HuroofState {
  return {
    ...EMPTY,
    cells,
    names: {
      A: names?.A?.trim() || DEFAULT_TEAM_NAMES.A,
      B: names?.B?.trim() || DEFAULT_TEAM_NAMES.B,
    },
    turn: first,
  };
}

export function activeCell(state: HuroofState): Cell | null {
  return state.active === null ? null : (state.cells[state.active] ?? null);
}

export function gameReducer(state: HuroofState, action: Action): HuroofState {
  switch (action.type) {
    case 'start':
      return startFrom(action.cells, action.first, action.names);

    case 'pick': {
      if (state.phase !== 'board' || state.winner) return state;
      const cell = state.cells[action.index];
      // Claimed hexagons are history; they cannot be reopened or stolen.
      if (!cell || cell.owner) return state;
      return {
        ...state,
        phase: 'open',
        active: action.index,
        // The first hexagon of the game is nobody's: no team has earned a
        // head start yet, so the bell is open to the room from the off.
        // `claimed` is the honest test for "first" — a hexagon is never
        // left unclaimed, so zero claimed means nothing has been played.
        bellFor: state.claimed === 0 ? null : state.turn,
      };
    }

    case 'openBell':
      if (state.phase !== 'open' || state.bellFor === null) return state;
      return { ...state, bellFor: null };

    case 'award': {
      if (state.phase !== 'open' || state.active === null) return state;

      // Nobody got it — and the hexagon does NOT close.
      //
      // It used to: the round ended, the pick passed to the other team and
      // the letter went back on the board unclaimed. That is not the game.
      // A letter is played until somebody takes it; what a wrong answer
      // costs is the head start, not the letter. So the hexagon stays
      // open, the bell opens to the room, and the race simply re-runs
      // with both teams in it.
      if (action.team === null) {
        return { ...state, bellFor: null };
      }

      const cells = state.cells.map((c, i) =>
        i === state.active ? { ...c, owner: action.team } : c,
      );
      const winner = findWinner(cells);

      return {
        ...state,
        cells,
        winner,
        // Taking a hexagon also buys the right to choose the next one —
        // and, through `pick`, the head start on it.
        turn: action.team,
        phase: winner ? 'done' : 'board',
        active: null,
        bellFor: null,
        claimed: state.claimed + 1,
      };
    }

    case 'close':
      if (state.phase !== 'open') return state;
      return { ...state, phase: 'board', active: null, bellFor: null };

    default:
      return state;
  }
}
