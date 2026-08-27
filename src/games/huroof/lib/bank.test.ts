import { describe, expect, it } from 'vitest';
import {
  buildBank,
  buildBoard,
  cellsFromLetters,
  coverage,
  coveredLetters,
  emptyLetters,
  NotEnoughLettersError,
  shuffle,
} from './bank';
import { HEX_COUNT, PLAYABLE_LETTERS, answerLetter } from './letters';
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
      expect(PLAYABLE_LETTERS).toContain(letter);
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

  it('covers the whole alphabet, so a board can always be built', () => {
    expect(emptyLetters(bank)).toEqual([]);
    expect(coveredLetters(bank)).toHaveLength(PLAYABLE_LETTERS.length);
  });

  it('reports coverage for every letter', () => {
    const cov = coverage(bank);
    expect(Object.keys(cov)).toHaveLength(PLAYABLE_LETTERS.length);
    for (const l of PLAYABLE_LETTERS) expect(cov[l]).toBeGreaterThan(0);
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
  it('names the letters that are empty', () => {
    const bank = buildBank([{ textAr: 'س', answerAr: 'مصر' }]);
    const empty = emptyLetters(bank);
    expect(empty).toHaveLength(PLAYABLE_LETTERS.length - 1);
    expect(empty).not.toContain('م');
  });

  it('files ث ذ ظ rather than refusing them', () => {
    const bank = buildBank([
      { textAr: 'س', answerAr: 'ثعلب' },
      { textAr: 'س', answerAr: 'ذهب' },
      { textAr: 'س', answerAr: 'ظل' },
    ]);
    expect(bank.rejected).toEqual([]);
    expect(coveredLetters(bank)).toEqual(['ث', 'ذ', 'ظ']);
  });

  it('records why an answer was refused instead of dropping it', () => {
    const bank = buildBank([{ textAr: 'س', answerAr: 'Paris' }]);
    expect(bank.byId.size).toBe(0);
    expect(bank.rejected.map((r) => r.reason)).toEqual(['not-arabic']);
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

  it('deals HEX_COUNT distinct letters drawn from the alphabet', () => {
    const cells = buildBoard(bank, prng());
    const letters = cells.map((c) => c.letter);
    expect(new Set(letters).size).toBe(HEX_COUNT);
    for (const l of letters) expect(PLAYABLE_LETTERS).toContain(l);
  });

  it('leaves a different three out from game to game', () => {
    // The point of a 28-letter alphabet on a 25-hexagon board: which letters
    // sit out should vary, or the extra three are decoration.
    const left = (seed: number) => {
      const on = new Set(buildBoard(bank, prng(seed)).map((c) => c.letter));
      return PLAYABLE_LETTERS.filter((l) => !on.has(l)).join('');
    };
    const seen = new Set([left(1), left(2), left(3), left(4), left(5)]);
    expect(seen.size).toBeGreaterThan(1);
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

  it('still builds with three letters empty — that is what the spare three are for', () => {
    const thin = buildBank(
      DEMO_QUESTIONS.filter((q) => !['ث', 'ذ', 'ظ'].includes(q.answerAr[0]!)),
    );
    expect(emptyLetters(thin)).toEqual(['ث', 'ذ', 'ظ']);
    expect(buildBoard(thin, prng())).toHaveLength(BOARD_SIZE * BOARD_SIZE);
  });

  it('refuses to build once a fourth letter goes empty, and says how short', () => {
    const thin = buildBank([{ textAr: 'س', answerAr: 'مصر' }]);
    expect(() => buildBoard(thin, prng())).toThrow(NotEnoughLettersError);
    try {
      buildBoard(thin, prng());
    } catch (e) {
      expect((e as NotEnoughLettersError).covered).toBe(1);
      expect((e as NotEnoughLettersError).empty).toContain('ب');
      expect((e as Error).message).toContain('المغطّاة');
    }
  });
});

describe('cellsFromLetters', () => {
  // Whatever 25 the database dealt; the client places them, it does not choose.
  const letters = PLAYABLE_LETTERS.slice(0, HEX_COUNT);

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
