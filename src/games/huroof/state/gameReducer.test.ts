import { describe, expect, it } from 'vitest';
import { activeCell, gameReducer, other, startFrom, type Action } from './gameReducer';
import { allCoords, indexOf } from '../lib/hex';
import { BOARD_SIZE, DEFAULT_TEAM_NAMES, type Cell, type HuroofState } from '../types';

function cells(): Cell[] {
  return allCoords().map(({ c, r }) => ({
    c,
    r,
    letter: 'ا',
    owner: null,
    questionIds: ['q1', 'q2', 'q3'],
  }));
}

function fresh(): HuroofState {
  return startFrom(cells(), 'A', { A: 'النمور', B: 'الصقور' });
}

function run(state: HuroofState, ...actions: Action[]): HuroofState {
  return actions.reduce(gameReducer, state);
}

/** Pick a hexagon and award it — one full round. */
function claim(state: HuroofState, index: number, team: 'A' | 'B'): HuroofState {
  return run(state, { type: 'pick', index }, { type: 'award', team });
}

describe('startFrom', () => {
  it('opens on the board with nothing claimed', () => {
    const s = fresh();
    expect(s.phase).toBe('board');
    expect(s.active).toBeNull();
    expect(s.winner).toBeNull();
    expect(s.claimed).toBe(0);
    expect(s.cells.every((c) => c.owner === null)).toBe(true);
  });

  it('honours the coin flip', () => {
    expect(startFrom(cells(), 'B').turn).toBe('B');
  });

  it('falls back to the default names when a field is left blank', () => {
    const s = startFrom(cells(), 'A', { A: '   ', B: 'الصقور' });
    expect(s.names.A).toBe(DEFAULT_TEAM_NAMES.A);
    expect(s.names.B).toBe('الصقور');
  });
});

describe('opening a hexagon', () => {
  it('marks it open without revealing anything', () => {
    const s = gameReducer(fresh(), { type: 'pick', index: 7 });
    expect(s.phase).toBe('open');
    expect(s.active).toBe(7);
    expect(activeCell(s)?.c).toBe(7 % BOARD_SIZE);
  });

  it('carries no question or answer in the shared state', () => {
    // The main screen renders from this object. If a question ever reaches it,
    // the whole room can read the answer off the wall.
    const s = gameReducer(fresh(), { type: 'pick', index: 7 });
    const json = JSON.stringify(s);
    expect(json).not.toContain('textAr');
    expect(json).not.toContain('answerAr');
    expect(Object.keys(s)).not.toContain('cursor');
  });

  it('refuses a hexagon that is already claimed', () => {
    const s = claim(fresh(), 7, 'A');
    expect(gameReducer(s, { type: 'pick', index: 7 }).phase).toBe('board');
  });

  it('refuses an index that is not on the board', () => {
    expect(gameReducer(fresh(), { type: 'pick', index: 999 }).phase).toBe('board');
    expect(gameReducer(fresh(), { type: 'pick', index: -1 }).phase).toBe('board');
  });

  it('refuses a second pick while one is already open', () => {
    const s = run(fresh(), { type: 'pick', index: 3 }, { type: 'pick', index: 4 });
    expect(s.active).toBe(3);
  });

  it('refuses once the game is won', () => {
    let s = fresh();
    for (let r = 0; r < BOARD_SIZE; r++) s = claim(s, indexOf({ c: 2, r }), 'A');
    expect(s.winner).toBe('A');
    expect(gameReducer(s, { type: 'pick', index: 0 }).phase).toBe('done');
  });
});

describe('awarding a hexagon', () => {
  it('does nothing unless a hexagon is open', () => {
    const s = gameReducer(fresh(), { type: 'award', team: 'A' });
    expect(s.claimed).toBe(0);
    expect(s.phase).toBe('board');
  });

  it('gives the hexagon to the team and returns to the board', () => {
    const s = claim(fresh(), 3, 'B');
    expect(s.cells[3]?.owner).toBe('B');
    expect(s.phase).toBe('board');
    expect(s.claimed).toBe(1);
  });

  it('hands the next pick to whoever took it', () => {
    expect(claim(fresh(), 3, 'B').turn).toBe('B');
  });

  it('leaves the hexagon open when nobody answers, and passes the pick', () => {
    const start = fresh();
    const s = run(start, { type: 'pick', index: 3 }, { type: 'award', team: null });
    expect(s.cells[3]?.owner).toBeNull();
    expect(s.claimed).toBe(0);
    expect(s.turn).toBe(other(start.turn));
    expect(s.phase).toBe('board');
  });

  it('lets an unanswered hexagon be picked again later', () => {
    let s = run(fresh(), { type: 'pick', index: 3 }, { type: 'award', team: null });
    s = claim(s, 3, 'A');
    expect(s.cells[3]?.owner).toBe('A');
  });
});

describe('winning', () => {
  it('ends the game when a chain completes', () => {
    let s = fresh();
    for (let r = 0; r < BOARD_SIZE; r++) {
      expect(s.winner).toBeNull();
      s = claim(s, indexOf({ c: 1, r }), 'A');
    }
    expect(s.winner).toBe('A');
    expect(s.phase).toBe('done');
  });

  it('does not end early on a chain that is one hexagon short', () => {
    let s = fresh();
    for (let r = 0; r < BOARD_SIZE - 1; r++) s = claim(s, indexOf({ c: 1, r }), 'A');
    expect(s.winner).toBeNull();
    expect(s.phase).toBe('board');
  });

  it('recognises البرتقالي connecting side to side', () => {
    let s = fresh();
    for (let c = 0; c < BOARD_SIZE; c++) s = claim(s, indexOf({ c, r: 2 }), 'B');
    expect(s.winner).toBe('B');
  });

  it('ignores everything once the game is done', () => {
    let s = fresh();
    for (let r = 0; r < BOARD_SIZE; r++) s = claim(s, indexOf({ c: 1, r }), 'A');
    const frozen = s;
    for (const a of [
      { type: 'pick', index: 0 },
      { type: 'award', team: 'B' },
      { type: 'close' },
    ] as Action[]) {
      expect(gameReducer(frozen, a)).toEqual(frozen);
    }
  });
});

describe('backing out', () => {
  it('closes an open hexagon without claiming it', () => {
    const s = run(fresh(), { type: 'pick', index: 4 }, { type: 'close' });
    expect(s.phase).toBe('board');
    expect(s.active).toBeNull();
    expect(s.cells[4]?.owner).toBeNull();
  });

  it('leaves the turn alone', () => {
    const start = fresh();
    expect(run(start, { type: 'pick', index: 4 }, { type: 'close' }).turn).toBe(start.turn);
  });

  it('does nothing from the board', () => {
    const start = fresh();
    expect(gameReducer(start, { type: 'close' })).toEqual(start);
  });
});

describe('purity', () => {
  it('never mutates the state it is given', () => {
    const start = fresh();
    const snapshot = JSON.stringify(start);
    run(start, { type: 'pick', index: 2 }, { type: 'award', team: 'A' });
    expect(JSON.stringify(start)).toBe(snapshot);
  });

  it('is deterministic', () => {
    expect(claim(fresh(), 6, 'A')).toEqual(claim(fresh(), 6, 'A'));
  });
});
