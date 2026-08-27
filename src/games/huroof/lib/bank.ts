/**
 * Laying letters onto the board.
 *
 * Two routes arrive here. A real game gets its 25 letters from
 * `huroof_start`, already shuffled and already backed by questions the
 * browser never sees — `cellsFromLetters` just places them. The local
 * transport has no database, so it builds a bank out of the demo questions
 * and shuffles the letters itself.
 *
 * On both routes the letter is derived from the answer, never declared, so a
 * question cannot be filed under a letter its answer does not start with.
 */

import { HEX_COUNT, PLAYABLE_LETTERS, answerLetter } from './letters';
import { allCoords } from './hex';
import type { Cell, Question } from '../types';
import { DEMO_QUESTIONS, type SeedQuestion } from './demoBank';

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

export function buildBank(source: readonly SeedQuestion[] = DEMO_QUESTIONS): Bank {
  const byId = new Map<string, Question>();
  const byLetter = new Map<string, string[]>(PLAYABLE_LETTERS.map((l) => [l, []]));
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

/** Letters holding no questions. Three of these are survivable; four are not. */
export function emptyLetters(bank: Bank): string[] {
  return PLAYABLE_LETTERS.filter((l) => (bank.byLetter.get(l) ?? []).length === 0);
}

/** Letters that could take a hexagon. A board needs HEX_COUNT of them. */
export function coveredLetters(bank: Bank): string[] {
  return PLAYABLE_LETTERS.filter((l) => (bank.byLetter.get(l) ?? []).length > 0);
}

/** Questions per letter, for the coverage grid. */
export function coverage(bank: Bank): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of PLAYABLE_LETTERS) out[l] = (bank.byLetter.get(l) ?? []).length;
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

export class NotEnoughLettersError extends Error {
  constructor(
    public readonly covered: number,
    public readonly empty: string[],
  ) {
    super(
      `الحروف المغطّاة ${covered} من ${HEX_COUNT} المطلوبة` +
        (empty.length ? ` — بلا أسئلة: ${empty.join('، ')}` : ''),
    );
    this.name = 'NotEnoughLettersError';
  }
}

/**
 * Deals HEX_COUNT letters onto the rhombus and gives each hexagon its
 * candidate questions.
 *
 * The alphabet is larger than the board, so one shuffle does two jobs: it
 * picks WHICH letters play and where each lands. A letter with no questions
 * is simply not in the running — it sits the game out rather than being
 * banned from the alphabet, which is what an earlier version did.
 *
 * @throws NotEnoughLettersError when fewer than HEX_COUNT letters have any
 *         questions — a named failure beats a hexagon nobody can answer.
 */
export function buildBoard(bank: Bank, rnd: () => number = Math.random): Cell[] {
  const covered = coveredLetters(bank);
  if (covered.length < HEX_COUNT) {
    throw new NotEnoughLettersError(covered.length, emptyLetters(bank));
  }

  const letters = shuffle(covered, rnd).slice(0, HEX_COUNT);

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

/**
 * Places letters the database already chose and shuffled.
 *
 * `letters[i]` becomes the hexagon at board index i, which is the same index
 * `huroof_host_cell` expects — the main screen sends nothing but that number,
 * and the host's phone turns it back into questions. Keeping the two orders
 * identical is the whole contract between the screen and the phone.
 */
export function cellsFromLetters(letters: readonly string[]): Cell[] {
  const coords = allCoords();
  if (letters.length !== coords.length) {
    throw new Error(`expected ${coords.length} letters, got ${letters.length}`);
  }
  return coords.map(({ c, r }, i) => ({
    c,
    r,
    letter: letters[i]!,
    owner: null,
    // Deliberately empty: on a database game the candidates live in
    // `games.board` and only the host's token can reach them.
    questionIds: [],
  }));
}
