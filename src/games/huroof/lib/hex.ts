/**
 * The board: coordinates, neighbours, and where each hexagon is drawn.
 *
 * Odd-r offset layout — a square block of 5 rows × 5 columns, with the odd
 * rows nudged half a hexagon sideways. Columns are `c`, rows are `r`, both
 * 0 … BOARD_SIZE-1.
 *
 * الأخضر connects the top row to the bottom row; البرتقالي connects column 0
 * to the last column. Because the drawing is mirrored for RTL, column 0 is on
 * the *right* of the screen.
 *
 * The offset layout still cannot be drawn: every one of the 33,554,432 filled
 * boards was checked, and exactly one team connects on every single one. It is
 * not perfectly balanced though — see connect.test.ts.
 */

import { BOARD_SIZE } from '../types';

export interface Cell2D {
  c: number;
  r: number;
}

export function inBounds({ c, r }: Cell2D, size = BOARD_SIZE): boolean {
  return c >= 0 && c < size && r >= 0 && r < size;
}

export function indexOf({ c, r }: Cell2D, size = BOARD_SIZE): number {
  return r * size + c;
}

export function coordsOf(index: number, size = BOARD_SIZE): Cell2D {
  return { c: index % size, r: Math.floor(index / size) };
}

export function allCoords(size = BOARD_SIZE): Cell2D[] {
  const out: Cell2D[] = [];
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) out.push({ c, r });
  return out;
}

/**
 * The six directions, which differ by row parity — that is the whole point of
 * an offset layout, and the easiest thing to get wrong.
 */
export function directions(row: number): readonly Cell2D[] {
  return row % 2 === 1
    ? [
        { c: 1, r: 0 }, { c: -1, r: 0 },
        { c: 0, r: -1 }, { c: 1, r: -1 },
        { c: 0, r: 1 }, { c: 1, r: 1 },
      ]
    : [
        { c: 1, r: 0 }, { c: -1, r: 0 },
        { c: -1, r: -1 }, { c: 0, r: -1 },
        { c: -1, r: 1 }, { c: 0, r: 1 },
      ];
}

export function neighbourIndices(index: number, size = BOARD_SIZE): number[] {
  const { c, r } = coordsOf(index, size);
  const out: number[] = [];
  for (const d of directions(r)) {
    const n = { c: c + d.c, r: r + d.r };
    if (inBounds(n, size)) out.push(indexOf(n, size));
  }
  return out;
}

/* ── Drawing ───────────────────────────────────────────── */

export interface Point {
  x: number;
  y: number;
}

export interface HexLayout {
  centres: Point[];
  width: number;
  height: number;
  radius: number;
}

/**
 * @param radius the hexagon's circumradius, not the board dimension.
 */
export function layout(radius: number, size = BOARD_SIZE): HexLayout {
  const w = Math.sqrt(3) * radius; // full width of a pointy-top hexagon
  const vStep = 1.5 * radius;
  const width = w * (size + 0.5);
  const height = vStep * (size - 1) + 2 * radius;

  const centres = allCoords(size).map(({ c, r }) => {
    const raw = w * (c + 0.5 * (r % 2)) + w / 2;
    return { x: width - raw, y: vStep * r + radius }; // mirrored: c=0 sits right
  });

  return { centres, width, height, radius };
}

/** The six corners of a pointy-top hexagon, as an SVG points string. */
export function hexPoints(cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 90);
    pts.push(
      `${(cx + radius * Math.cos(a)).toFixed(2)},${(cy + radius * Math.sin(a)).toFixed(2)}`,
    );
  }
  return pts.join(' ');
}
