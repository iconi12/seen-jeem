import { describe, expect, it } from 'vitest';
import { activeCell, gameReducer, startFrom, type Action } from './gameReducer';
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

  it('KEEPS the hexagon open when nobody answers', () => {
    // The rule that changed. A letter is played until somebody takes it —
    // a wrong answer costs the head start, not the letter. It used to end
    // the round and put the letter back on the board unclaimed.
    const start = fresh();
    const s = run(start, { type: 'pick', index: 3 }, { type: 'award', team: null });
    expect(s.phase).toBe('open');
    expect(s.active).toBe(3);
    expect(s.cells[3]?.owner).toBeNull();
    expect(s.claimed).toBe(0);
  });

  it('and the bell opens to the room', () => {
    let s = claim(fresh(), 0, 'A');           // A takes one, so A picks next
    s = run(s, { type: 'pick', index: 3 }, { type: 'startBell' });
    expect(s.bellFor).toBe('A');
    s = gameReducer(s, { type: 'award', team: null });
    expect(s.bellFor).toBeNull();
    expect(s.bellOpen).toBe(true);
  });

  it('so the other team can then take the same hexagon', () => {
    let s = claim(fresh(), 0, 'A');
    s = run(s, { type: 'pick', index: 3 }, { type: 'award', team: null },
               { type: 'award', team: 'B' });
    expect(s.cells[3]?.owner).toBe('B');
    expect(s.turn).toBe('B');
    expect(s.phase).toBe('board');
  });
});

describe('the bell', () => {
  it('stays closed after a letter is picked, until «ابدأ الوقت»', () => {
    let s = claim(fresh(), 0, 'B');
    s = gameReducer(s, { type: 'pick', index: 3 });
    expect(s.phase).toBe('open');
    expect(s.bellOpen).toBe(false);
    s = gameReducer(s, { type: 'startBell' });
    expect(s.bellOpen).toBe(true);
  });

  it('opens only once per letter — a second «ابدأ الوقت» changes nothing', () => {
    let s = claim(fresh(), 0, 'B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'startBell' }, { type: 'miss', team: 'B' });
    expect(gameReducer(s, { type: 'startBell' })).toBe(s);
  });

  it('cannot be started with no letter open', () => {
    const s = fresh();
    expect(gameReducer(s, { type: 'startBell' })).toBe(s);
  });

  it('is open to both teams on the first hexagon of the game — no «ابدأ الوقت» needed', () => {
    // Nobody has earned a head start yet, so there is nothing to wait for.
    const s = gameReducer(fresh(), { type: 'pick', index: 3 });
    expect(s.bellOpen).toBe(true);
    expect(s.bellFor).toBeNull();
    // And a «ابدأ الوقت» sent anyway changes nothing.
    expect(gameReducer(s, { type: 'startBell' })).toBe(s);
  });

  it('belongs to whoever chose the letter after that', () => {
    let s = claim(fresh(), 0, 'B');
    expect(s.turn).toBe('B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'startBell' });
    expect(s.bellFor).toBe('B');
    expect(s.bellStage).toBe('start');
  });

  it('opens to both at once when the head start is set to 0', () => {
    let s = startFrom(cells(), 'A', {}, { head: 0 });
    s = claim(s, 0, 'B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'startBell' });
    expect(s.bellFor).toBeNull();
  });

  it('opens to the room when the head start runs out', () => {
    let s = claim(fresh(), 0, 'B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'openBell' });
    expect(s.bellFor).toBeNull();
    // And the hexagon is still in play.
    expect(s.phase).toBe('open');
    expect(s.active).toBe(3);
  });

  it('cannot be re-closed once open — openBell only ever opens', () => {
    let s = claim(fresh(), 0, 'B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'openBell' }, { type: 'openBell' });
    expect(s.bellFor).toBeNull();
  });

  it('is ignored when no hexagon is open', () => {
    const s = fresh();
    expect(gameReducer(s, { type: 'openBell' })).toBe(s);
  });

  it('clears when the hexagon is taken', () => {
    let s = claim(fresh(), 0, 'B');
    s = run(s, { type: 'pick', index: 3 }, { type: 'award', team: 'B' });
    expect(s.bellFor).toBeNull();
  });

  it('is fresh for each new hexagon', () => {
    let s = claim(fresh(), 0, 'A');
    s = run(s, { type: 'pick', index: 3 }, { type: 'openBell' },
               { type: 'award', team: 'B' });
    // B took it, so B picks next and the head start is B's.
    s = run(s, { type: 'pick', index: 7 });
    expect(s.bellOpen).toBe(false);
    s = gameReducer(s, { type: 'startBell' });
    expect(s.bellFor).toBe('B');
  });
});

describe('a miss', () => {
  // B took the first letter, so B has the head start on the next.
  const started = () => run(claim(fresh(), 0, 'B'), { type: 'pick', index: 3 }, { type: 'startBell' });

  it('hands the bell to the other team alone', () => {
    const s = gameReducer(started(), { type: 'miss', team: 'B' });
    expect(s.bellFor).toBe('A');
    expect(s.bellStage).toBe('other');
  });

  it('a head start that runs out with no ring counts the same', () => {
    // The main screen sends the team whose window ran out.
    const s = gameReducer(started(), { type: 'miss', team: null });
    expect(s.bellFor).toBe('A');
  });

  it('then opens to both if the other team misses too', () => {
    const s = run(started(), { type: 'miss', team: 'B' }, { type: 'miss', team: 'A' });
    expect(s.bellFor).toBeNull();
    expect(s.bellStage).toBe('free');
    // And stays open to both, however many misses follow.
    expect(gameReducer(s, { type: 'miss', team: 'B' }).bellFor).toBeNull();
  });

  it('skips the other team when their time is set to 0', () => {
    let s = startFrom(cells(), 'A', {}, { other: 0 });
    s = run(claim(s, 0, 'B'), { type: 'pick', index: 3 }, { type: 'startBell' },
            { type: 'miss', team: 'B' });
    expect(s.bellFor).toBeNull();
  });

  it('on the first letter (open to both), gives the other team its turn', () => {
    const s = run(fresh(), { type: 'pick', index: 3 }, { type: 'startBell' },
                  { type: 'miss', team: 'A' });
    expect(s.bellFor).toBe('B');
    expect(s.bellStage).toBe('other');
  });

  it('is ignored while the bell is still closed', () => {
    const s = run(claim(fresh(), 0, 'B'), { type: 'pick', index: 3 });
    expect(gameReducer(s, { type: 'miss', team: 'B' })).toBe(s);
  });

  it('keeps the letter in play', () => {
    const s = gameReducer(started(), { type: 'miss', team: 'B' });
    expect(s.phase).toBe('open');
    expect(s.active).toBe(3);
  });
});

describe('the room’s times', () => {
  it('default to 15, 10 and 10 seconds', () => {
    expect(fresh().timers).toEqual({ head: 15, answer: 10, other: 10 });
  });

  it('are whole seconds from 0 to 120', () => {
    const s = startFrom(cells(), 'A', {}, { head: 500, answer: -3, other: 7.6 });
    expect(s.timers).toEqual({ head: 120, answer: 0, other: 8 });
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
