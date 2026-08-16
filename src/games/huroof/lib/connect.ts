/**
 * Win detection.
 *
 * Union-find over the 25 hexagons plus four virtual nodes, one per edge of
 * the rhombus. Claiming a hexagon unions it with its same-colour neighbours
 * and, if it sits on one of its own team's edges, with that edge's node.
 * الأخضر has won the moment TOP and BOTTOM share a root.
 *
 * Chosen over a flood fill because it answers the question exactly and in
 * near-constant time, and because it is trivial to test against boards built
 * by hand.
 */

import { BOARD_SIZE, type Cell, type Team } from '../types';
import { neighbourIndices } from './hex';

class DisjointSet {
  private parent: number[];
  private rank: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array<number>(n).fill(0);
  }

  find(a: number): number {
    let root = a;
    while (this.parent[root] !== root) root = this.parent[root]!;
    // Path compression, iterative so a long chain cannot blow the stack.
    let cur = a;
    while (this.parent[cur] !== root) {
      const next = this.parent[cur]!;
      this.parent[cur] = root;
      cur = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra]! < this.rank[rb]!) this.parent[ra] = rb;
    else if (this.rank[ra]! > this.rank[rb]!) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra] = this.rank[ra]! + 1;
    }
  }

  connected(a: number, b: number): boolean {
    return this.find(a) === this.find(b);
  }
}

/**
 * @returns the team with a completed connection, or null.
 *
 * Both teams are evaluated in one pass. They can never interfere: a hexagon
 * has a single owner, and only same-owner hexagons are ever unioned.
 */
export function findWinner(cells: readonly Cell[], size = BOARD_SIZE): Team | null {
  const n = cells.length;
  const TOP = n;
  const BOTTOM = n + 1;
  const RIGHT = n + 2; // the c = 0 column
  const LEFT = n + 3; // the last column

  const ds = new DisjointSet(n + 4);

  for (let i = 0; i < n; i++) {
    const cell = cells[i]!;
    if (!cell.owner) continue;

    if (cell.owner === 'A') {
      if (cell.r === 0) ds.union(i, TOP);
      if (cell.r === size - 1) ds.union(i, BOTTOM);
    } else {
      if (cell.c === 0) ds.union(i, RIGHT);
      if (cell.c === size - 1) ds.union(i, LEFT);
    }

    for (const j of neighbourIndices(i, size)) {
      if (j > i) continue; // each edge once
      if (cells[j]!.owner === cell.owner) ds.union(i, j);
    }
  }

  if (ds.connected(TOP, BOTTOM)) return 'A';
  if (ds.connected(RIGHT, LEFT)) return 'B';
  return null;
}
