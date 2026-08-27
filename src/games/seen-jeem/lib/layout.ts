import type { Cell } from '../types';

/**
 * A category as it appears on the board: the name sits in the middle and
 * its six questions flank it, three down each side, ordered 100 / 300 / 500
 * from the top.
 */
export interface CategoryTile {
  categoryId: string;
  categoryName: string;
  categoryImageUrl?: string | null;
  /** Leading side (right in RTL). One cell per level. */
  start: Cell[];
  /** Trailing side (left in RTL). One cell per level. */
  end: Cell[];
}

/**
 * Groups the flat cell list into six tiles.
 *
 * The order is taken from the cells themselves rather than from
 * `selectedCategoryIds`, so a replayed game — which restores cells without
 * touching the selection — lays out identically to the original.
 *
 * Within a category the cells arrive ordered by level then pick, so the two
 * questions at each level split one to each side.
 */
export function toCategoryTiles(cells: readonly Cell[]): CategoryTile[] {
  const order: string[] = [];
  const grouped = new Map<string, Cell[]>();

  for (const cell of cells) {
    if (!grouped.has(cell.categoryId)) {
      grouped.set(cell.categoryId, []);
      order.push(cell.categoryId);
    }
    grouped.get(cell.categoryId)!.push(cell);
  }

  return order.map((categoryId) => {
    const group = grouped.get(categoryId) ?? [];
    const sorted = [...group].sort((a, b) => a.level - b.level);
    const start: Cell[] = [];
    const end: Cell[] = [];

    // Alternate sides so each level appears once on the right and once on
    // the left, giving two symmetric 100/300/500 columns.
    sorted.forEach((cell, i) => (i % 2 === 0 ? start : end).push(cell));

    return {
      categoryId,
      categoryName: group[0]?.categoryName ?? '',
      categoryImageUrl: group[0]?.categoryImageUrl ?? null,
      start,
      end,
    };
  });
}
