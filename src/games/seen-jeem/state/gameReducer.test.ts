import { beforeEach, describe, expect, it } from 'vitest';
import {
  clockTeam,
  gameReducer,
  initialState,
  usedCount,
  winnerOf,
  type Action,
} from './gameReducer';
import { DEFAULT_SELECTION, getCategory } from '../data/categories';
import type { Category } from '../types';
import { buildCells } from '../lib/board';
import type { GameState, TeamIndex } from '../types';
import {
  CATEGORIES_PER_GAME,
  CELLS_PER_GAME,
  DEFAULT_TEAM_NAMES,
  EXTRA_TIME_SECONDS,
  SCORE_STEP,
  STEAL_SECONDS,
  TIMER_CHOICES,
  TIMER_UNLIMITED,
  type TimerSeconds,
} from '../types';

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
  return buildCells(
    DEFAULT_SELECTION.map(getCategory).filter((c): c is Category => Boolean(c)),
    rng,
  );
}

function selected(): GameState {
  return gameReducer(initialState(), { type: 'setCategories', ids: [...DEFAULT_SELECTION] });
}

/** A started game with the question clock set to a given length. */
function startedWith(seconds: TimerSeconds): GameState {
  const timed = gameReducer(selected(), { type: 'setTimer', seconds });
  return gameReducer(timed, { type: 'startGame', cells: fixtureCells(), gameId: null });
}

/** Opens the first cell and burns `seconds` ticks off the clock. */
function openAndWait(state: GameState, seconds: number): GameState {
  let next = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
  for (let i = 0; i < seconds; i++) next = gameReducer(next, { type: 'tick' });
  return next;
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

  it('offers a question timer, defaulting to sixty seconds', () => {
    expect(state.settings.timerSeconds).toBe(60);
  });

  it('takes the three choices and nothing else', () => {
    expect(TIMER_CHOICES.map((c) => c.value)).toEqual([30, 60, TIMER_UNLIMITED]);
    for (const choice of TIMER_CHOICES) {
      const next = gameReducer(state, { type: 'setTimer', seconds: choice.value });
      expect(next.settings.timerSeconds).toBe(choice.value);
      // Changing the clock must not disturb anything else in settings.
      expect(next.settings.lifelinesEnabled).toBe(state.settings.lifelinesEnabled);
    }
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
    expect(next.elapsed).toBe(0);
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

describe('team names', () => {
  it('starts blank so setup can show them as placeholders', () => {
    expect(initialState().teams.map((t) => t.name)).toEqual(['', '']);
  });

  it('falls back to the defaults when left blank at kickoff', () => {
    expect(started().teams.map((t) => t.name)).toEqual([...DEFAULT_TEAM_NAMES]);
  });

  it('keeps a name the player actually typed', () => {
    const named = run(
      selected(),
      { type: 'setTeamName', team: 0, name: 'الصقور' },
      { type: 'startGame', cells: fixtureCells(), gameId: null },
    );
    expect(named.teams[0].name).toBe('الصقور');
    expect(named.teams[1].name).toBe(DEFAULT_TEAM_NAMES[1]);
  });

  it('treats a whitespace-only name as blank', () => {
    const named = run(
      selected(),
      { type: 'setTeamName', team: 0, name: '   ' },
      { type: 'startGame', cells: fixtureCells(), gameId: null },
    );
    expect(named.teams[0].name).toBe(DEFAULT_TEAM_NAMES[0]);
  });
});

describe('reviewing an answered question', () => {
  function answeredFirstCell() {
    const state = started();
    return run(
      state,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
  }

  it('reopens straight to the answer', () => {
    const after = answeredFirstCell();
    const review = gameReducer(after, { type: 'reviewCell', key: after.cells[0]!.key });
    expect(review.phase).toBe('reveal');
    expect(review.currentCellKey).toBe(after.cells[0]!.key);
  });

  it('cannot award points a second time', () => {
    const after = answeredFirstCell();
    const scoreBefore = after.teams[0].score;
    const review = gameReducer(after, { type: 'reviewCell', key: after.cells[0]!.key });
    const cheated = gameReducer(review, { type: 'award', team: 0 });
    expect(cheated.teams[0].score).toBe(scoreBefore);
    expect(cheated.teams[1].score).toBe(0);
  });

  it('does not advance the turn or the used count', () => {
    const after = answeredFirstCell();
    const review = gameReducer(after, { type: 'reviewCell', key: after.cells[0]!.key });
    const back = gameReducer(review, { type: 'backToBoard' });
    expect(back.activeTeam).toBe(after.activeTeam);
    expect(usedCount(back)).toBe(usedCount(after));
  });

  it('refuses to review a question that has not been answered', () => {
    const state = started();
    const next = gameReducer(state, { type: 'reviewCell', key: state.cells[5]!.key });
    expect(next).toBe(state);
  });
});

describe('manual score controls', () => {
  it('adjusts by the ±50 step', () => {
    let state = started();
    state = gameReducer(state, { type: 'adjustScore', team: 0, delta: SCORE_STEP });
    expect(state.teams[0].score).toBe(50);
    state = gameReducer(state, { type: 'adjustScore', team: 0, delta: -SCORE_STEP });
    expect(state.teams[0].score).toBe(0);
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

  it('survives opening the question, so دبل can be armed on the board', () => {
    const state = started();
    const armed = gameReducer(state, { type: 'useLifeline', key: 'double' });
    expect(armed.doubleActive).toBe(true);

    const opened = gameReducer(armed, { type: 'pickCell', key: state.cells[0]!.key });
    expect(opened.doubleActive).toBe(true);

    const awarded = run(opened, { type: 'reveal' }, { type: 'award', team: 0 });
    expect(awarded.teams[0].score).toBe(state.cells[0]!.value * 2);
  });

  it('is not spent by backing out of a question', () => {
    const state = started();
    const armed = gameReducer(state, { type: 'useLifeline', key: 'double' });
    const backedOut = run(
      armed,
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'backToBoard' },
    );
    expect(backedOut.doubleActive).toBe(true);

    // Still doubles on whichever question they open next.
    const awarded = run(
      backedOut,
      { type: 'pickCell', key: state.cells[1]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(awarded.teams[0].score).toBe(state.cells[1]!.value * 2);
  });

  it('clears the double after it pays out', () => {
    const state = started();
    const after = run(
      state,
      { type: 'useLifeline', key: 'double' },
      { type: 'pickCell', key: state.cells[0]!.key },
      { type: 'reveal' },
      { type: 'award', team: 0 },
    );
    expect(after.doubleActive).toBe(false);
  });

  it('cannot be spent twice', () => {
    const state = started();
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    const once = gameReducer(opened, { type: 'useLifeline', key: 'extraTime' });
    expect(once.teams[0].lifelines.extraTime).toBe(true);
    const twice = gameReducer(once, { type: 'useLifeline', key: 'extraTime' });
    expect(twice).toBe(once);
  });

  it('extra time only records the spend when there is no clock to extend', () => {
    const state = startedWith(TIMER_UNLIMITED);
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    const next = gameReducer(opened, { type: 'useLifeline', key: 'extraTime' });
    expect(next.elapsed).toBe(opened.elapsed);
    expect(next.remaining).toBe(opened.remaining);
    expect(next.teams[0].lifelines.extraTime).toBe(true);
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

describe('stopwatch', () => {
  it('starts a question at zero', () => {
    const state = started();
    const opened = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    expect(opened.elapsed).toBe(0);
  });

  it('counts up while a question is open', () => {
    let state = started();
    state = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    for (let i = 0; i < 75; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.elapsed).toBe(75);
  });

  it('has no upper bound', () => {
    let state = started();
    state = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    for (let i = 0; i < 4000; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.elapsed).toBe(4000);
  });

  it('does not run on the board', () => {
    const state = started();
    expect(gameReducer(state, { type: 'tick' }).elapsed).toBe(state.elapsed);
  });

  it('resets for the next question', () => {
    let state = started();
    state = gameReducer(state, { type: 'pickCell', key: state.cells[0]!.key });
    for (let i = 0; i < 30; i++) state = gameReducer(state, { type: 'tick' });
    state = run(state, { type: 'reveal' }, { type: 'award', team: 0 });
    state = gameReducer(state, { type: 'pickCell', key: state.cells[1]!.key });
    expect(state.elapsed).toBe(0);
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

describe('the question timer', () => {
  it('starts a question on the full clock', () => {
    for (const seconds of [30, 60] as const) {
      const opened = openAndWait(startedWith(seconds), 0);
      expect(opened.remaining).toBe(seconds);
      expect(opened.timerStage).toBe('main');
    }
  });

  it('counts down a second per tick', () => {
    const state = openAndWait(startedWith(30), 11);
    expect(state.remaining).toBe(19);
    // The stopwatch keeps counting up underneath, so how long a question
    // actually took is still known.
    expect(state.elapsed).toBe(11);
  });

  it('runs no clock at all on «بلا وقت»', () => {
    const state = openAndWait(startedWith(TIMER_UNLIMITED), 90);
    expect(state.timerStage).toBe('idle');
    expect(state.remaining).toBe(0);
    expect(state.elapsed).toBe(90);
  });

  it('hands the question to the other team when it hits zero', () => {
    const state = openAndWait(startedWith(30), 30);
    expect(state.timerStage).toBe('handover');
    // The active team is untouched — the steal is a stage, not a turn, and
    // whose turn it is next is settled by the award.
    expect(state.activeTeam).toBe(0);
    expect(clockTeam(state)).toBe(1);
    expect(state.remaining).toBe(STEAL_SECONDS);
  });

  it('holds the fifteen seconds still while the red card is up', () => {
    let state = openAndWait(startedWith(30), 30);
    for (let i = 0; i < 5; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.timerStage).toBe('handover');
    expect(state.remaining).toBe(STEAL_SECONDS);
  });

  it('starts the steal when the card comes down', () => {
    const handover = openAndWait(startedWith(60), 60);
    const stealing = gameReducer(handover, { type: 'startSteal' });
    expect(stealing.timerStage).toBe('steal');
    expect(stealing.remaining).toBe(STEAL_SECONDS);
    const later = gameReducer(stealing, { type: 'tick' });
    expect(later.remaining).toBe(STEAL_SECONDS - 1);
  });

  it('ignores startSteal at any other moment', () => {
    const running = openAndWait(startedWith(60), 3);
    expect(gameReducer(running, { type: 'startSteal' })).toBe(running);
  });

  it('ends with nobody when the steal runs out too', () => {
    let state = gameReducer(openAndWait(startedWith(30), 30), { type: 'startSteal' });
    for (let i = 0; i < STEAL_SECONDS; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.timerStage).toBe('over');
    expect(state.remaining).toBe(0);
  });

  it('never counts past zero once it is over', () => {
    let state = gameReducer(openAndWait(startedWith(30), 30), { type: 'startSteal' });
    for (let i = 0; i < STEAL_SECONDS + 40; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.remaining).toBe(0);
    expect(state.timerStage).toBe('over');
  });

  it('gives the next question a fresh clock', () => {
    const over = openAndWait(startedWith(30), 30);
    const back = gameReducer(over, { type: 'backToBoard' });
    expect(back.timerStage).toBe('idle');
    const again = gameReducer(back, { type: 'pickCell', key: back.cells[1]!.key });
    expect(again.remaining).toBe(30);
    expect(again.timerStage).toBe('main');
  });

  it('stops the clock the moment the answer is shown', () => {
    const running = openAndWait(startedWith(60), 4);
    const revealed = gameReducer(running, { type: 'reveal' });
    expect(revealed.timerStage).toBe('idle');
    expect(gameReducer(revealed, { type: 'tick' })).toBe(revealed);
  });
});

describe('وقت إضافي against a running clock', () => {
  it('adds fifteen to what is LEFT, not to what the game was set to', () => {
    // The example from the request: pressed with 32 showing, reads 47.
    const state = openAndWait(startedWith(60), 28);
    expect(state.remaining).toBe(32);
    const extended = gameReducer(state, { type: 'useLifeline', key: 'extraTime' });
    expect(extended.remaining).toBe(32 + EXTRA_TIME_SECONDS);
    expect(extended.remaining).toBe(47);
  });

  it('can push a thirty-second question past its own length', () => {
    const state = openAndWait(startedWith(30), 2);
    const extended = gameReducer(state, { type: 'useLifeline', key: 'extraTime' });
    expect(extended.remaining).toBe(43);
  });

  it('buys the team the extra second it was pressed for', () => {
    let state = openAndWait(startedWith(30), 29);
    expect(state.remaining).toBe(1);
    state = gameReducer(state, { type: 'useLifeline', key: 'extraTime' });
    for (let i = 0; i < 15; i++) state = gameReducer(state, { type: 'tick' });
    // Still the first team's question — without the lifeline it would have
    // gone to the other team fifteen ticks ago.
    expect(state.timerStage).toBe('main');
    expect(state.remaining).toBe(1);
  });

  it('is spent by the STEALING team during a steal', () => {
    const stealing = gameReducer(openAndWait(startedWith(30), 30), { type: 'startSteal' });
    const extended = gameReducer(stealing, { type: 'useLifeline', key: 'extraTime' });
    expect(extended.teams[1].lifelines.extraTime).toBe(true);
    expect(extended.teams[0].lifelines.extraTime).toBe(false);
    expect(extended.remaining).toBe(STEAL_SECONDS + EXTRA_TIME_SECONDS);
  });

  it('is refused — and not burned — once the time is over', () => {
    let state = gameReducer(openAndWait(startedWith(30), 30), { type: 'startSteal' });
    for (let i = 0; i < STEAL_SECONDS; i++) state = gameReducer(state, { type: 'tick' });
    expect(state.timerStage).toBe('over');
    const after = gameReducer(state, { type: 'useLifeline', key: 'extraTime' });
    expect(after).toBe(state);
    expect(after.teams[1].lifelines.extraTime).toBe(false);
  });
});
