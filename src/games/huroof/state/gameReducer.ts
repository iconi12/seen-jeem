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

import type { Cell, HuroofState, Team, Timers } from '../types';
import { DEFAULT_TEAM_NAMES, DEFAULT_TIMERS, cleanTimers } from '../types';
import { findWinner } from '../lib/connect';

export type Action =
  | {
      type: 'start';
      cells: Cell[];
      names?: Partial<Record<Team, string>>;
      first: Team;
      timers?: Partial<Timers>;
    }
  | { type: 'pick'; index: number }
  | { type: 'award'; team: Team | null }
  /** The host's «ابدأ الوقت»: the bell opens for this letter's first window. */
  | { type: 'startBell' }
  /**
   * A chance spent: a wrong answer («إعادة الجرس»), a window that ran out
   * with no ring, or a ring not answered in time. `team` is who missed —
   * the ringer's team, or the team whose window ran out; null if unknown.
   *
   * Dispatched by the main screen, which owns the clocks. It is an action
   * rather than a clock reading inside the reducer because the reducer is
   * pure — no Date.now, no timers — which is what makes every one of these
   * transitions testable without waiting for real seconds.
   */
  | { type: 'miss'; team: Team | null }
  /** Open to both, no clock. */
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
  bellOpen: false,
  bellStage: 'free',
  timers: { ...DEFAULT_TIMERS },
};

export function other(team: Team): Team {
  return team === 'A' ? 'B' : 'A';
}

export function startFrom(
  cells: Cell[],
  first: Team,
  names?: Partial<Record<Team, string>>,
  timers?: Partial<Timers>,
): HuroofState {
  return {
    ...EMPTY,
    timers: cleanTimers(timers),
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
      return startFrom(action.cells, action.first, action.names, action.timers);

    case 'pick': {
      if (state.phase !== 'board' || state.winner) return state;
      const cell = state.cells[action.index];
      // Claimed hexagons are history; they cannot be reopened or stolen.
      if (!cell || cell.owner) return state;
      // The bell stays CLOSED until the host has a question ready and
      // presses «ابدأ الوقت» — see `startBell`. Except on the first letter
      // of the game: nobody has earned a head start yet, so there is nothing
      // to wait for — it opens to both at once. `claimed` is the honest test
      // for "first": a hexagon is never left unclaimed, so zero claimed
      // means nothing has been played.
      const first = state.claimed === 0;
      return {
        ...state,
        phase: 'open',
        active: action.index,
        bellOpen: first,
        bellStage: 'start',
        bellFor: null,
      };
    }

    case 'startBell': {
      if (state.phase !== 'open' || state.bellOpen) return state;
      // A head start of 0 seconds means: open to both at once. (The first
      // letter of the game never gets here — it opens on `pick`.)
      const both = state.claimed === 0 || state.timers.head <= 0;
      return { ...state, bellOpen: true, bellStage: 'start', bellFor: both ? null : state.turn };
    }

    case 'miss': {
      if (state.phase !== 'open' || !state.bellOpen) return state;
      // First window missed: the other team gets it alone — unless the room
      // set that time to 0, or we cannot tell who missed.
      if (state.bellStage === 'start') {
        const missed = action.team ?? state.bellFor;
        if (missed !== null && state.timers.other > 0) {
          return { ...state, bellStage: 'other', bellFor: other(missed) };
        }
      }
      // Both have had their go: open to both, no clock.
      return { ...state, bellStage: 'free', bellFor: null };
    }

    case 'openBell':
      if (state.phase !== 'open') return state;
      return { ...state, bellOpen: true, bellStage: 'free', bellFor: null };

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
        return { ...state, bellOpen: true, bellStage: 'free', bellFor: null };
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
        bellOpen: false,
        bellStage: 'free',
        claimed: state.claimed + 1,
      };
    }

    case 'close':
      if (state.phase !== 'open') return state;
      return { ...state, phase: 'board', active: null, bellFor: null, bellOpen: false, bellStage: 'free' };

    default:
      return state;
  }
}
