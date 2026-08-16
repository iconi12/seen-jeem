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
  | { type: 'close' };

export const EMPTY: HuroofState = {
  cells: [],
  names: { ...DEFAULT_TEAM_NAMES },
  turn: 'A',
  phase: 'board',
  active: null,
  winner: null,
  claimed: 0,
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
      return { ...state, phase: 'open', active: action.index };
    }

    case 'award': {
      if (state.phase !== 'open' || state.active === null) return state;

      // Nobody got it. The hexagon stays open for a later turn and the pick
      // passes on. (With buzzers the race simply re-runs — see spec §2.)
      if (action.team === null) {
        return { ...state, phase: 'board', active: null, turn: other(state.turn) };
      }

      const cells = state.cells.map((c, i) =>
        i === state.active ? { ...c, owner: action.team } : c,
      );
      const winner = findWinner(cells);

      return {
        ...state,
        cells,
        winner,
        // Taking a hexagon also buys the right to choose the next one.
        turn: action.team,
        phase: winner ? 'done' : 'board',
        active: null,
        claimed: state.claimed + 1,
      };
    }

    case 'close':
      if (state.phase !== 'open') return state;
      return { ...state, phase: 'board', active: null };

    default:
      return state;
  }
}
