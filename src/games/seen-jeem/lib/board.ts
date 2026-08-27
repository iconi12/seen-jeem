import type { Category, Cell, Level, Question } from '../types';
import { LEVELS, QUESTIONS_PER_LEVEL } from '../types';

/** Injectable RNG so tests can run deterministically. */
export type Rng = () => number;

const defaultRng: Rng = Math.random;

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i] as T;
    const b = out[j] as T;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

/**
 * True when a category has at least QUESTIONS_PER_LEVEL questions at every
 * level. Categories that fail this must not be selectable.
 */
export function isCategoryPlayable(category: Category): boolean {
  return LEVELS.every(
    (level) => category.questions.filter((q) => q.level === level).length >= QUESTIONS_PER_LEVEL,
  );
}

function pickForLevel(category: Category, level: Level, rng: Rng): Question[] {
  const pool = category.questions.filter((q) => q.level === level);
  return shuffle(pool, rng).slice(0, QUESTIONS_PER_LEVEL);
}

/**
 * Builds the 36-cell board for the chosen categories.
 *
 * Cells are ordered column-major by row so that a CSS grid with 6 columns
 * lays them out as: two 100 rows, two 300 rows, two 500 rows.
 * No question repeats within a game.
 *
 * Takes the categories themselves, not their ids. Looking them up in here
 * meant this module imported the built-in question bank, and one unrelated
 * import of `emptyCategoryPoints` from this file was enough to compile
 * every question AND ANSWER into the JavaScript served to every visitor.
 * The live game gets its questions from the database; whoever wants the
 * built-in bank now has to ask for it.
 */
export function buildCells(categories: readonly Category[], rng: Rng = defaultRng): Cell[] {

  // Per category, a flat list of 6 questions ordered by level.
  const picked = categories.map((cat) => LEVELS.flatMap((level) => pickForLevel(cat, level, rng)));

  const rowCount = LEVELS.length * QUESTIONS_PER_LEVEL;
  const cells: Cell[] = [];

  for (let row = 0; row < rowCount; row++) {
    for (let col = 0; col < categories.length; col++) {
      const cat = categories[col];
      const q = picked[col]?.[row];
      if (!cat || !q) continue;
      cells.push({
        key: `${cat.id}-${row}`,
        categoryId: cat.id,
        categoryName: cat.name,
        questionId: q.id,
        level: q.level,
        value: q.value,
        text: q.text,
        answer: q.answer,
        used: false,
        awardedTo: null,
      });
    }
  }

  return cells;
}

export function emptyCategoryPoints(
  categoryIds: readonly string[],
): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const id of categoryIds) out[id] = [0, 0];
  return out;
}

/** Highest score obtainable by a single team, ignoring lifelines. */
export function maxBoardScore(cells: readonly Cell[]): number {
  return cells.reduce((sum, c) => sum + c.value, 0);
}

export function pickRandomCategories(
  allIds: readonly string[],
  count: number,
  rng: Rng = defaultRng,
): string[] {
  return shuffle(allIds, rng).slice(0, count);
}
