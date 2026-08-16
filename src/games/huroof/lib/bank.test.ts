import { describe, expect, it } from 'vitest';
import {
  buildBank,
  buildBoard,
  cellsFromLetters,
  coverage,
  missingLetters,
  MissingLettersError,
  shuffle,
} from './bank';
import { BOARD_LETTERS, answerLetter } from './letters';
import { BOARD_SIZE } from '../types';
import { DEMO_QUESTIONS } from './demoBank';

/** Deterministic PRNG, so a failing board is reproducible. */
function prng(seed = 12345) {
  let s = seed;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

describe('the demo bank', () => {
  const bank = buildBank();

  it('files every question under a real board letter', () => {
    for (const [letter, ids] of bank.byLetter) {
      expect(BOARD_LETTERS).toContain(letter);
      for (const id of ids) {
        const q = bank.byId.get(id)!;
        const derived = answerLetter(q.answerAr);
        expect(derived.ok).toBe(true);
        if (derived.ok) expect(derived.letter).toBe(letter);
      }
    }
  });

  it('rejects nothing — every demo answer is usable', () => {
    expect(bank.rejected).toEqual([]);
  });

  it('covers all 25 letters, so a board can actually be built', () => {
    // The whole game hinges on this. A single empty letter and there is no
    // board at all, unlike سين جيم where a thin category is simply not offered.
    expect(missingLetters(bank)).toEqual([]);
  });

  it('reports coverage for every letter', () => {
    const cov = coverage(bank);
    expect(Object.keys(cov)).toHaveLength(25);
    for (const l of BOARD_LETTERS) expect(cov[l]).toBeGreaterThan(0);
  });

  it('holds every demo question', () => {
    expect(bank.byId.size).toBe(DEMO_QUESTIONS.length);
  });

  it('has no duplicate question text', () => {
    const texts = [...bank.byId.values()].map((q) => q.textAr.trim());
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('a bank with holes', () => {
  it('names the letters that are missing', () => {
    const bank = buildBank([{ textAr: 'س', answerAr: 'مصر' }]);
    const missing = missingLetters(bank);
    expect(missing).toHaveLength(24);
    expect(missing).not.toContain('م');
  });

  it('records why an answer was refused instead of dropping it', () => {
    const bank = buildBank([
      { textAr: 'س', answerAr: 'ثعلب' },
      { textAr: 'س', answerAr: 'Paris' },
    ]);
    expect(bank.byId.size).toBe(0);
    expect(bank.rejected.map((r) => r.reason)).toEqual(['dropped', 'not-arabic']);
  });
});

describe('shuffle', () => {
  it('keeps every element', () => {
    const out = shuffle([1, 2, 3, 4, 5], prng());
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('does not mutate its input', () => {
    const input = [1, 2, 3];
    shuffle(input, prng());
    expect(input).toEqual([1, 2, 3]);
  });

  it('is deterministic for a given source', () => {
    expect(shuffle([1, 2, 3, 4, 5], prng(7))).toEqual(shuffle([1, 2, 3, 4, 5], prng(7)));
  });
});

describe('buildBoard', () => {
  const bank = buildBank();

  it('fills the rhombus', () => {
    const cells = buildBoard(bank, prng());
    expect(cells).toHaveLength(BOARD_SIZE * BOARD_SIZE);
  });

  it('uses each of the 25 letters exactly once', () => {
    const cells = buildBoard(bank, prng());
    expect([...cells.map((c) => c.letter)].sort()).toEqual([...BOARD_LETTERS].sort());
  });

  it('starts with every hexagon unclaimed', () => {
    expect(buildBoard(bank, prng()).every((c) => c.owner === null)).toBe(true);
  });

  it('gives every hexagon at least one question', () => {
    for (const c of buildBoard(bank, prng())) {
      expect(c.questionIds.length).toBeGreaterThan(0);
    }
  });

  it('only gives a hexagon questions whose answers match its letter', () => {
    for (const c of buildBoard(bank, prng())) {
      for (const id of c.questionIds) {
        const r = answerLetter(bank.byId.get(id)!.answerAr);
        expect(r.ok && r.letter).toBe(c.letter);
      }
    }
  });

  it('shuffles placement between games', () => {
    const a = buildBoard(bank, prng(1)).map((c) => c.letter).join('');
    const b = buildBoard(bank, prng(2)).map((c) => c.letter).join('');
    expect(a).not.toBe(b);
  });

  it('refuses to build when a letter has no questions, and says which', () => {
    const thin = buildBank([{ textAr: 'س', answerAr: 'مصر' }]);
    expect(() => buildBoard(thin, prng())).toThrow(MissingLettersError);
    try {
      buildBoard(thin, prng());
    } catch (e) {
      expect((e as MissingLettersError).letters).toContain('ب');
      expect((e as Error).message).toContain('لا توجد أسئلة');
    }
  });
});

describe('cellsFromLetters', () => {
  const letters = [...BOARD_LETTERS];

  it('fills the board in the order the database gave', () => {
    const cells = cellsFromLetters(letters);
    expect(cells).toHaveLength(BOARD_SIZE * BOARD_SIZE);
    expect(cells.map((c) => c.letter)).toEqual(letters);
  });

  it('lays them out row by row, so index i is board index i', () => {
    // huroof_host_cell(token, i) reads games.board[i]. If this mapping ever
    // stopped matching, the host's phone would quietly serve the questions
    // of a different hexagon — which is the kind of bug nobody notices until
    // somebody is asked for a ب word under م.
    const cells = cellsFromLetters(letters);
    expect(cells[0]).toMatchObject({ c: 0, r: 0 });
    expect(cells[BOARD_SIZE]).toMatchObject({ c: 0, r: 1 });
    expect(cells.at(-1)).toMatchObject({ c: BOARD_SIZE - 1, r: BOARD_SIZE - 1 });
  });

  it('carries no question ids — the browser is not told them', () => {
    expect(cellsFromLetters(letters).every((c) => c.questionIds.length === 0)).toBe(true);
  });

  it('starts every hexagon unclaimed', () => {
    expect(cellsFromLetters(letters).every((c) => c.owner === null)).toBe(true);
  });

  it('refuses a board that is not 25 letters', () => {
    expect(() => cellsFromLetters(letters.slice(0, 24))).toThrow(/expected 25/);
  });
});
