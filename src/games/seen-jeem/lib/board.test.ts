import { describe, expect, it } from 'vitest';
import { CATEGORIES, DEFAULT_SELECTION, getCategory } from '../data/categories';
import type { Category } from '../types';

// buildCells takes categories now, not ids — the lookup lives here so the
// shipped bundle never has to import the built-in question bank.
const pick = (ids: readonly string[]): Category[] =>
  ids.map(getCategory).filter((c): c is Category => Boolean(c));
import { buildCells, isCategoryPlayable, maxBoardScore, pickRandomCategories } from './board';
import { CELLS_PER_GAME, LEVEL_VALUES, LEVELS, QUESTIONS_PER_LEVEL } from '../types';

/** Deterministic RNG so board layout is reproducible in tests. */
const seededRng = () => 0.5;

describe('question bank', () => {
  it('has at least 2 questions per level in every category', () => {
    for (const cat of CATEGORIES) {
      expect(isCategoryPlayable(cat), `${cat.name} is not playable`).toBe(true);
    }
  });

  it('gives every question a value matching its level', () => {
    for (const cat of CATEGORIES) {
      for (const q of cat.questions) {
        expect(q.value).toBe(LEVEL_VALUES[q.level]);
      }
    }
  });

  it('has unique question ids across the whole bank', () => {
    const ids = CATEGORIES.flatMap((c) => c.questions.map((q) => q.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('buildCells', () => {
  it('builds exactly 36 cells', () => {
    expect(buildCells(pick(DEFAULT_SELECTION), seededRng)).toHaveLength(CELLS_PER_GAME);
  });

  it('never repeats a question within a game', () => {
    const cells = buildCells(pick(DEFAULT_SELECTION), seededRng);
    const ids = cells.map((c) => c.questionId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives each category exactly 2 questions per level', () => {
    const cells = buildCells(pick(DEFAULT_SELECTION), seededRng);
    for (const catId of DEFAULT_SELECTION) {
      for (const level of LEVELS) {
        const found = cells.filter((c) => c.categoryId === catId && c.level === level);
        expect(found).toHaveLength(QUESTIONS_PER_LEVEL);
      }
    }
  });

  it('orders cells row-major so a 6-column grid reads 100,100,300,300,500,500', () => {
    const cells = buildCells(pick(DEFAULT_SELECTION), seededRng);
    const firstColumnValues = [0, 1, 2, 3, 4, 5].map((row) => cells[row * 6]?.value);
    expect(firstColumnValues).toEqual([100, 100, 300, 300, 500, 500]);
  });

  it('puts the board maximum at 10,800', () => {
    expect(maxBoardScore(buildCells(pick(DEFAULT_SELECTION), seededRng))).toBe(10_800);
  });

  it('skips unknown category ids rather than throwing', () => {
    const cells = buildCells(pick(['his', 'nope']), seededRng);
    expect(cells.every((c) => c.categoryId === 'his')).toBe(true);
  });
});

describe('pickRandomCategories', () => {
  it('returns the requested count without duplicates', () => {
    const ids = CATEGORIES.map((c) => c.id);
    const picked = pickRandomCategories(ids, 6, seededRng);
    expect(picked).toHaveLength(6);
    expect(new Set(picked).size).toBe(6);
  });
});
