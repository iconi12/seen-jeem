import { describe, expect, it } from 'vitest';
import { findWinner } from './connect';
import { allCoords, indexOf } from './hex';
import { BOARD_SIZE, type Cell, type Team } from '../types';

/**
 * Builds a board from BOARD_SIZE rows of BOARD_SIZE characters:
 * `.` empty, `A` أخضر, `B` برتقالي. Row 0 is the top; within a row the first
 * character is column 0.
 *
 * Remember the rows are offset: an even row sits half a hexagon to the left of
 * the odd row below it. So descending from an even row reaches columns c-1 and
 * c, and from an odd row columns c and c+1. A fixture drawn as a straight
 * diagonal is usually not connected.
 */
function board(...rows: string[]): Cell[] {
  expect(rows).toHaveLength(BOARD_SIZE);
  return allCoords().map(({ c, r }) => {
    const ch = rows[r]!.replace(/\s/g, '')[c];
    expect(ch, `row ${r} is too short`).toBeDefined();
    return {
      c,
      r,
      letter: 'ا',
      owner: ch === 'A' || ch === 'B' ? (ch as Team) : null,
      questionIds: [],
    };
  });
}

describe('findWinner', () => {
  it('finds nobody on an empty board', () => {
    expect(findWinner(board('.....', '.....', '.....', '.....', '.....'))).toBeNull();
  });

  it('gives الأخضر a column — top to bottom', () => {
    expect(findWinner(board('..A..', '..A..', '..A..', '..A..', '..A..'))).toBe('A');
  });

  it('does not give الأخضر a row — that is not its direction', () => {
    expect(findWinner(board('.....', '.....', 'AAAAA', '.....', '.....'))).toBeNull();
  });

  it('gives البرتقالي a row — side to side', () => {
    expect(findWinner(board('.....', '.....', 'BBBBB', '.....', '.....'))).toBe('B');
  });

  it('does not give البرتقالي a column', () => {
    expect(findWinner(board('..B..', '..B..', '..B..', '..B..', '..B..'))).toBeNull();
  });

  it('refuses a chain with a one-hexagon gap in it', () => {
    expect(findWinner(board('..A..', '..A..', '.....', '..A..', '..A..'))).toBeNull();
  });

  it('accepts a chain that winds the way the offset allows', () => {
    // even→down-left, odd→down-right: (2,0) (1,1) (2,2) (2,3) (3,4)
    expect(findWinner(board('..A..', '.A...', '..A..', '..A..', '...A.'))).toBe('A');
  });

  it('rejects a chain that drifts the impossible way', () => {
    // (2,0) → (3,1) is not an edge: an even row cannot descend to the right.
    // The lower four hexagons connect to each other but never to row 0.
    expect(findWinner(board('..A..', '...A.', '....A', '....A', '....A'))).toBeNull();
  });

  it('does not let a chain travel through the other team', () => {
    expect(findWinner(board('..A..', '..A..', '..B..', '..A..', '..A..'))).toBeNull();
  });

  it('keeps both edge columns connected end to end', () => {
    expect(findWinner(board('A....', 'A....', 'A....', 'A....', 'A....'))).toBe('A');
    expect(findWinner(board('....A', '....A', '....A', '....A', '....A'))).toBe('A');
  });

  it('is one hexagon away, then complete', () => {
    const almost = board('..A..', '..A..', '..A..', '..A..', '.....');
    expect(findWinner(almost)).toBeNull();
    almost[indexOf({ c: 2, r: 4 })]!.owner = 'A';
    expect(findWinner(almost)).toBe('A');
  });
});

describe('the no-draw property', () => {
  /**
   * The spec promises a filled board always has exactly one winner, which is
   * what makes tie-break rules unnecessary. That promise was checked
   * exhaustively against this adjacency — all 33,554,432 filled boards, zero
   * draws and zero double-wins, for both this square layout and the rhombus it
   * replaced.
   *
   * The square is *not* symmetric though: over those boards الأخضر connects on
   * 53.46% and البرتقالي on 46.54%, a 6.9-point spread. The rhombus was an
   * exact 50/50. The square is easier to read; the rhombus was fairer.
   *
   * What runs here is a sampled version of that sweep, to catch a regression in
   * the adjacency without a 4-second test.
   */
  it('gives exactly one winner on every filled board', () => {
    let seed = 0x2f6e2b1;
    const rnd = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x100000000;
    };

    const cells = allCoords().map(({ c, r }) => ({
      c, r, letter: 'ا', owner: null as Team | null, questionIds: [] as string[],
    }));

    const tally = { A: 0, B: 0 };
    for (let round = 0; round < 3000; round++) {
      for (const cell of cells) cell.owner = rnd() < 0.5 ? 'A' : 'B';
      const w = findWinner(cells);
      expect(w, `round ${round} had no winner`).not.toBeNull();
      tally[w!]++;
    }

    // Both must occur, or a broken edge assignment could pass vacuously.
    expect(tally.A).toBeGreaterThan(0);
    expect(tally.B).toBeGreaterThan(0);
    expect(tally.A + tally.B).toBe(3000);
  });

  it('handles the all-one-colour extremes', () => {
    const allA = allCoords().map(({ c, r }) => ({
      c, r, letter: 'ا', owner: 'A' as Team, questionIds: [] as string[],
    }));
    expect(findWinner(allA)).toBe('A');
    expect(findWinner(allA.map((x) => ({ ...x, owner: 'B' as Team })))).toBe('B');
  });
});
