import { beforeEach, describe, expect, it } from 'vitest';
import { gameReducer, initialState, usedCount, winnerOf, type Action } from './gameReducer';
import { DEFAULT_SELECTION } from '../data/categories';
import { buildCells } from '../lib/board';
import type { GameState, TeamIndex } from '../types';
import { CATEGORIES_PER_GAME, CELLS_PER_GAME, EXTRA_TIME_SECONDS } from '../types';

const rng = () => 0.5;

function run(state: GameState, ...actions: Action[]): GameState {
  return actions.reduce(gameReducer, state);
}

/**
 * In production the 36 cells come from the build_board() RPC. The reducer
 * only ever receives them, so tests supply them from the local fixture
 * bank via buildCells() with a deterministic RNG.
 */
function fixtureCells() {
  return buildCells(DEFAULT_SELECTION, rng);
}

function selected(): GameState {
  return gameReducer(initialState(), { type: 'setCategories', ids: [...DEFAULT_SELECTION] });
}

function started(): GameState {
  return gameReducer(selected(), {
    type: 'startGame',
    cells: fixtureCells(),
    gameId: null,
  });
}

describe('setup', () => {
  let state: GameState;
  beforeEach(() => {
    state = initialState();
  });

  it('starts on the setup phase with nothing selected', () => {
    expect(state.phase).toBe('setup');
    expect(state.selectedCategoryIds).toHaveLength(0);
    expect(state.gameId).toBeNull();
  });

  it('refuses a 7th category', () => {
    const full = selected();
    const next = gameReducer(full, { type: 'toggleCategory', id: 'tec' });
    expect(next.selectedCategoryIds).toHaveLength(CATEGORIES_PER_GAME);
    expect(next.selectedCategoryIds).not.toContain('tec');
  });

  it('deselects an already-selected category', () => {
    const full = selected();
    const id = full.selectedCategoryIds[0] as string;
    const next = gameReducer(full, { type: 'toggleCategory', id });
    expect(next.selectedCategoryIds).not.toContain(id);
    expect(next.selectedCategoryIds).toHaveLength(CATEGORIES_PER_GAME - 1);
  });

  it('caps setCategories at six', () => {
    const next = gameReducer(state, {
      type: 'setCategories',
      ids: ['his', 'geo', 'sci', 'spo', 'art', 'rid', 'tec', 'lit'],
    });
    expect(next.selectedCategoryIds).toHaveLength(CATEGORIES_PER_GAME);
  });

  it('setting the timer also resets the seconds remaining', () => {
    const next = gameReducer(state, { type: 'setTimer', seconds: 90 });
    expect(next.settings.timerSeconds).toBe(90);
    expect(next.secondsLeft).toBe(90);
  });
});

describe('starting a game', () => {
  it('builds a 36-cell board and zeroes both teams', () => {
    const state = started();
    expect(state.phase).toBe('board');
    expect(state.cells).toHaveLength(CELLS_PER_GAME);
    expect(state.teams.every((t) => t.score === 0 && t.shown === 0)).toBe(true);
    expect(state.activeTeam).toBe(0);
  });

  it('records the server game id', () => {
    const state = gameReducer(selected(), {
      type: 'startGame',
      cells: fixtureCells(),
      gameId: 'abc-123',
    });
    expect(state.gameId).toBe('abc-123');
  });

  it('clears lifelines from a previous match', () => {
    const dirty = run(started(), { type: 'pickCell', key: started().cells[0]!.key }, {
      type: 'useLifeline',
      key: 'double',
    });
    const restarted = gameReducer(dirty, {
      type: 'playAgain',
      cells: fixtureCells(),
      gameId: null,
    });
    expect(restarted.teams[0].lifelines.double).toBe(false);
    expect(restarted.teams[0].score).toBe(0);
  });
});

describe('picking and answering', () => {
  it('opens the question view for an unused cell', () => {
    const state = started();
    const next = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    expect(next.phase).toBe('question');
    expect(next.currentCellKey).toBe(state.cells[0]!.key);
    expect(next.secondsLeft).toBe(next.settings.timerSeconds);
  });

  it('ignores a pick on a used cell', () => {
    const state = started();
    const key = state.cells[0]!.key;
    const afterAward = run(
      state,
      { type: 'pickCell', key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    const again = gameReducer(afterAward, { type: 'pickCell', key });
    expect(again.phase).toBe('board');
    expect(again.currentCellKey).toBeNull();
  });

  it('awards the cell value and marks the cell used', () => {
    const state = started();
    const cell = state.cells[0]!;
    const next = run(
      state,
      { type: 'pickCell', key: cell.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(next.teams[0].score).toBe(cell.value);
    expect(next.teams[1].score).toBe(0);
    expect(next.cells.find((c) => c.key === cell.key)?.used).toBe(true);
    expect(usedCount(next)).toBe(1);
  });

  it('alternates the turn regardless of who scored', () => {
    const state = started();
    expect(state.activeTeam).toBe(0);
    const after = run(
      state,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(after.activeTeam).toBe(1);
    const after2 = run(
      after,
      { type: 'pickCell', key: after.cells[1]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(after2.activeTeam).toBe(0);
  });

  it('awards nobody without changing scores', () => {
    const state = started();
    const next = run(
      state,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: null },
    );
    expect(next.teams[0].score).toBe(0);
    expect(next.teams[1].score).toBe(0);
    expect(next.cells[0]!.used).toBe(true);
    expect(next.floating).toBeNull();
  });

  it('credits the category breakdown', () => {
    const state = started();
    const cell = state.cells[0]!;
    const next = run(
      state,
      { type: 'pickCell', key: cell.key },
      { type: 'reveal' },
      { type: 'award', team: 1 },
    );
    expect(next.categoryPoints[cell.categoryId]).toEqual([0, cell.value]);
  });
});

describe('lifelines', () => {
  it('doubles the awarded points exactly once', () => {
    const state = started();
    const cell = state.cells[0]!;
    const next = run(
      state,
      { type: 'pickCell', key: cell.key },
      { type: 'useLifeline', key: 'double' },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(next.teams[0].score).toBe(cell.value * 2);
    expect(next.doubleActive).toBe(false);
    expect(next.teams[0].lifelines.double).toBe(true);
  });

  it('cannot be spent twice', () => {
    const state = started();
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    const once = gameReducer(opened, { type: 'useLifeline', key: 'extraTime' });
    const twice = gameReducer(once, { type: 'useLifeline', key: 'extraTime' });
    expect(twice.secondsLeft).toBe(once.secondsLeft);
  });

  it('extra time adds 15 seconds', () => {
    const state = started();
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    const next = gameReducer(opened, { type: 'useLifeline', key: 'extraTime' });
    expect(next.secondsLeft).toBe(opened.secondsLeft + EXTRA_TIME_SECONDS);
  });

  it('is a no-op when lifelines are disabled in settings', () => {
    const off = gameReducer(selected(), {
      type: 'setSetting',
      key: 'lifelinesEnabled',
      value: false,
    });
    const state = gameReducer(off, { type: 'startGame', cells: fixtureCells(), gameId: null });
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    const next = gameReducer(opened, { type: 'useLifeline', key: 'double' });
    expect(next.doubleActive).toBe(false);
    expect(next.teams[0].lifelines.double).toBe(false);
  });
});

describe('timer', () => {
  it('counts down only during the question phase', () => {
    const state = started();
    expect(gameReducer(state, { type: 'tick' }).secondsLeft).toBe(state.secondsLeft);

    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    expect(gameReducer(opened, { type: 'tick' }).secondsLeft).toBe(opened.secondsLeft - 1);
  });

  it('never goes below zero', () => {
    let state = gameReducer(selected(), { type: 'setTimer', seconds: 30 });
    state = gameReducer(state, { type: 'startGame', cells: fixtureCells(), gameId: null });
    state = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    for (let i = 0; i < 60; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.secondsLeft).toBe(0);
  });

  it('does not tick when the timer is turned off', () => {
    let state = gameReducer(selected(), { type: 'setTimer', seconds: 0 });
    state = gameReducer(state, { type: 'startGame', cells: fixtureCells(), gameId: null });
    state = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    expect(gameReducer(state, { type: 'tick' }).secondsLeft).toBe(state.secondsLeft);
  });
});

describe('finishing', () => {
  it('flips to finished once all 36 cells are used', () => {
    let state = started();
    for (const cell of [...state.cells]) {
      state = run(
        state,
        { type: 'pickCell', key: cell.key },
        { type: 'reveal' },
        { type: 'award', team: 0 },
      );
    }
    expect(state.phase).toBe('finished');
    expect(usedCount(state)).toBe(CELLS_PER_GAME);
    expect(state.teams[0].score).toBe(10_800);
  });

  it('reports a tie as no winner', () => {
    const state = started();
    expect(winnerOf(state)).toBeNull();
  });

  it('reports the higher-scoring team as the winner', () => {
    const state = started();
    const next = run(
      state,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: 1 },
    );
    expect(winnerOf(next)?.name).toBe(next.teams[1].name);
  });

  it('ends early on endGame without marking cells used', () => {
    const next = gameReducer(started(), { type: 'endGame' });
    expect(next.phase).toBe('finished');
    expect(usedCount(next)).toBe(0);
  });
});

describe('manual score adjustment', () => {
  it('clamps at zero', () => {
    const state = started();
    const next = gameReducer(state, { type: 'adjustScore', team: 0 as TeamIndex, delta: -500 });
    expect(next.teams[0].score).toBe(0);
  });
});

describe('score count-up', () => {
  it('settles shown on score after enough frames', () => {
    let state = started();
    state = run(
      state,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    for (let i = 0; i < 40; i++) state = gameReducer(state, { type: 'animateScores' });
    expect(state.teams[0].shown).toBe(state.teams[0].score);
  });
});
