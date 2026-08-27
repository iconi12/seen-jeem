import { describe, expect, it } from 'vitest';
import { buildCells } from './board';
import { toCategoryTiles } from './layout';
import { DEFAULT_SELECTION, getCategory } from '../data/categories';
import type { Category } from '../types';
import { CATEGORIES_PER_GAME } from '../types';

const rng = () => 0.5;
const cells = () => buildCells(
    DEFAULT_SELECTION.map(getCategory).filter((c): c is Category => Boolean(c)),
    rng,
  );

describe('toCategoryTiles', () => {
  it('produces one tile per category', () => {
    expect(toCategoryTiles(cells())).toHaveLength(CATEGORIES_PER_GAME);
  });

  it('gives each tile three cells on each side', () => {
    for (const tile of toCategoryTiles(cells())) {
      expect(tile.start).toHaveLength(3);
      expect(tile.end).toHaveLength(3);
    }
  });

  it('orders both sides 100 / 300 / 500 from the top', () => {
    for (const tile of toCategoryTiles(cells())) {
      expect(tile.start.map((c) => c.value)).toEqual([100, 300, 500]);
      expect(tile.end.map((c) => c.value)).toEqual([100, 300, 500]);
    }
  });

  it('keeps every cell exactly once', () => {
    const all = cells();
    const laid = toCategoryTiles(all).flatMap((t) => [...t.start, ...t.end]);
    expect(laid).toHaveLength(all.length);
    expect(new Set(laid.map((c) => c.key)).size).toBe(all.length);
  });

  it('never puts the same question on both sides of a tile', () => {
    for (const tile of toCategoryTiles(cells())) {
      const keys = [...tile.start, ...tile.end].map((c) => c.key);
      expect(new Set(keys).size).toBe(6);
    }
  });

  it('takes category order from the cells, so replays lay out identically', () => {
    const all = cells();
    const tiles = toCategoryTiles(all);
    const firstAppearance: string[] = [];
    for (const c of all) {
      if (!firstAppearance.includes(c.categoryId)) firstAppearance.push(c.categoryId);
    }
    expect(tiles.map((t) => t.categoryId)).toEqual(firstAppearance);
  });

  it('carries the category name onto the tile', () => {
    for (const tile of toCategoryTiles(cells())) {
      expect(tile.categoryName.length).toBeGreaterThan(0);
    }
  });

  it('handles an empty board without throwing', () => {
    expect(toCategoryTiles([])).toEqual([]);
  });
});
