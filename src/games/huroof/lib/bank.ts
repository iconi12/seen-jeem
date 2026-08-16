/**
 * Turns the raw question list into a bank indexed by board letter, and
 * builds a board out of it.
 *
 * The letter is always derived, never declared — the same rule the importer
 * will apply — so a question can never be filed under a letter its answer
 * does not actually start with.
 */

import { BOARD_LETTERS, answerLetter } from './letters';
import { allCoords } from './hex';
import type { Cell, Question } from '../types';
import { SEED_QUESTIONS, type SeedQuestion } from '../data/questions';

export interface Bank {
  /** Every accepted question, by id. */
  byId: Map<string, Question>;
  /** Question ids per board letter. */
  byLetter: Map<string, string[]>;
  /** Answers that could not be filed, with the reason. */
  rejected: { answerAr: string; reason: string }[];
}

/** How many candidate questions each hexagon carries. */
export const CANDIDATES_PER_HEX = 5;

export function buildBank(source: readonly SeedQuestion[] = SEED_QUESTIONS): Bank {
  const byId = new Map<string, Question>();
  const byLetter = new Map<string, string[]>(BOARD_LETTERS.map((l) => [l, []]));
  const rejected: Bank['rejected'] = [];

  source.forEach((q, i) => {
    const r = answerLetter(q.answerAr);
    if (!r.ok) {
      rejected.push({ answerAr: q.answerAr, reason: r.error });
      return;
    }
    const id = `s${i}`;
    byId.set(id, { id, textAr: q.textAr, answerAr: q.answerAr });
    byLetter.get(r.letter)!.push(id);
  });

  return { byId, byLetter, rejected };
}

/** Board letters with no questions at all — the board cannot be built. */
export function missingLetters(bank: Bank): string[] {
  return BOARD_LETTERS.filter((l) => (bank.byLetter.get(l) ?? []).length === 0);
}

/** Questions per board letter, for the coverage grid. */
export function coverage(bank: Bank): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of BOARD_LETTERS) out[l] = (bank.byLetter.get(l) ?? []).length;
  return out;
}

/**
 * Fisher-Yates against a caller-supplied random source.
 *
 * The source is a parameter so the board builder stays deterministic under
 * test — nothing in this game calls Math.random on its own.
 */
export function shuffle<T>(items: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export class MissingLettersError extends Error {
  constructor(public readonly letters: string[]) {
    super(`لا توجد أسئلة للحروف: ${letters.join('، ')}`);
    this.name = 'MissingLettersError';
  }
}

/**
 * Lays the 25 letters onto the rhombus in a shuffled order and gives each
 * hexagon its candidate questions.
 *
 * @throws MissingLettersError if any board letter has no questions — better
 *         a named failure at build time than a hexagon nobody can answer.
 */
export function buildBoard(bank: Bank, rnd: () => number = Math.random): Cell[] {
  const missing = missingLetters(bank);
  if (missing.length) throw new MissingLettersError(missing);

  const letters = shuffle(BOARD_LETTERS, rnd);

  return allCoords().map(({ c, r }, i) => {
    const letter = letters[i]!;
    const pool = shuffle(bank.byLetter.get(letter) ?? [], rnd);
    return {
      c,
      r,
      letter,
      owner: null,
      questionIds: pool.slice(0, CANDIDATES_PER_HEX),
    };
  });
}
