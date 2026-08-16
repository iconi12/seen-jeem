import { describe, expect, it } from 'vitest';
import {
  allCoords,
  coordsOf,
  directions,
  hexPoints,
  indexOf,
  inBounds,
  layout,
  neighbourIndices,
} from './hex';
import { BOARD_SIZE } from '../types';

describe('coordinates', () => {
  it('covers the square exactly once', () => {
    const all = allCoords();
    expect(all).toHaveLength(BOARD_SIZE * BOARD_SIZE);
    expect(new Set(all.map((x) => `${x.c},${x.r}`)).size).toBe(all.length);
  });

  it('round-trips index ↔ coordinates', () => {
    for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
      expect(indexOf(coordsOf(i))).toBe(i);
    }
  });

  it('rejects coordinates off the board', () => {
    expect(inBounds({ c: -1, r: 0 })).toBe(false);
    expect(inBounds({ c: 0, r: BOARD_SIZE })).toBe(false);
    expect(inBounds({ c: 0, r: 0 })).toBe(true);
  });
});

describe('neighbours', () => {
  it('is symmetric — if A borders B then B borders A', () => {
    for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
      for (const j of neighbourIndices(i)) {
        expect(neighbourIndices(j), `${i} ↔ ${j}`).toContain(i);
      }
    }
  });

  it('never includes the cell itself, and never repeats', () => {
    for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
      const ns = neighbourIndices(i);
      expect(ns).not.toContain(i);
      expect(new Set(ns).size).toBe(ns.length);
    }
  });

  it('offers six directions from every row', () => {
    expect(directions(0)).toHaveLength(6);
    expect(directions(1)).toHaveLength(6);
  });

  it('leans the other way on odd rows — the whole point of an offset board', () => {
    // An even row sits half a hexagon left of the odd row below it, so its
    // downward neighbours are (c-1, r+1) and (c, r+1); an odd row's are
    // (c, r+1) and (c+1, r+1). Getting this backwards makes a board that
    // looks connected and is not.
    const even = directions(0).filter((d) => d.r === 1).map((d) => d.c).sort();
    const odd = directions(1).filter((d) => d.r === 1).map((d) => d.c).sort();
    expect(even).toEqual([-1, 0]);
    expect(odd).toEqual([0, 1]);
  });

  it('gives an interior hexagon all six', () => {
    expect(neighbourIndices(indexOf({ c: 2, r: 2 }))).toHaveLength(6);
  });

  it('connects every column top to bottom, so a side is a real chain', () => {
    for (const c of [0, BOARD_SIZE - 1]) {
      for (let r = 0; r < BOARD_SIZE - 1; r++) {
        expect(
          neighbourIndices(indexOf({ c, r })),
          `column ${c} breaks between rows ${r} and ${r + 1}`,
        ).toContain(indexOf({ c, r: r + 1 }));
      }
    }
  });

  it('connects every row end to end', () => {
    for (const r of [0, BOARD_SIZE - 1]) {
      for (let c = 0; c < BOARD_SIZE - 1; c++) {
        expect(neighbourIndices(indexOf({ c, r }))).toContain(indexOf({ c: c + 1, r }));
      }
    }
  });
});

describe('layout', () => {
  const l = layout(40);

  it('places one centre per hexagon', () => {
    expect(l.centres).toHaveLength(BOARD_SIZE * BOARD_SIZE);
  });

  it('mirrors for RTL, so column 0 sits on the right', () => {
    const right = l.centres[indexOf({ c: 0, r: 0 })]!;
    const left = l.centres[indexOf({ c: BOARD_SIZE - 1, r: 0 })]!;
    expect(right.x).toBeGreaterThan(left.x);
  });

  it('lines the rows up as a square block, not a leaning rhombus', () => {
    // Rows two apart share the same offset; the old rhombus drifted a full
    // hexagon every row and ended up a parallelogram.
    const r0 = l.centres[indexOf({ c: 0, r: 0 })]!.x;
    const r2 = l.centres[indexOf({ c: 0, r: 2 })]!.x;
    const r4 = l.centres[indexOf({ c: 0, r: 4 })]!.x;
    expect(r2).toBeCloseTo(r0, 5);
    expect(r4).toBeCloseTo(r0, 5);
  });

  it('nudges the odd rows half a hexagon', () => {
    const w = Math.sqrt(3) * 40;
    const even = l.centres[indexOf({ c: 0, r: 0 })]!.x;
    const odd = l.centres[indexOf({ c: 0, r: 1 })]!.x;
    expect(Math.abs(even - odd)).toBeCloseTo(w / 2, 5);
  });

  it('keeps every hexagon inside the reported box', () => {
    for (const p of l.centres) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(l.width);
      expect(p.y).toBeLessThanOrEqual(l.height);
    }
  });

  it('draws neighbours exactly one hexagon apart', () => {
    const step = Math.sqrt(3) * 40;
    for (const [a, b] of [
      [indexOf({ c: 0, r: 0 }), indexOf({ c: 1, r: 0 })],
      [indexOf({ c: 1, r: 0 }), indexOf({ c: 0, r: 1 })],
      [indexOf({ c: 2, r: 3 }), indexOf({ c: 3, r: 4 })],
    ]) {
      const p = l.centres[a!]!;
      const q = l.centres[b!]!;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(step, 4);
    }
  });
});

describe('hexPoints', () => {
  it('draws six corners', () => {
    expect(hexPoints(0, 0, 10).split(' ')).toHaveLength(6);
  });

  it('is pointy-top — the first corner sits directly above the centre', () => {
    const [first] = hexPoints(100, 100, 10).split(' ');
    const [x, y] = first!.split(',').map(Number);
    expect(x).toBeCloseTo(100, 1);
    expect(y).toBeCloseTo(90, 1);
  });
});
