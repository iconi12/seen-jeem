import { describe, expect, it } from 'vitest';
import { parseHuroofCsv } from './questionCsv';
import { HEX_COUNT, PLAYABLE_LETTERS } from './letters';

const header = 'question,answer\n';

describe('parseHuroofCsv', () => {
  it('reads the two columns and derives the hexagon', () => {
    const r = parseHuroofCsv(`${header}ما عاصمة المغرب؟,الرباط\nأطول نهر,النيل\n`);
    expect(r.issues).toEqual([]);
    expect(r.rows).toEqual([
      { text_ar: 'ما عاصمة المغرب؟', answer_ar: 'الرباط', letter: 'ر' },
      { text_ar: 'أطول نهر', answer_ar: 'النيل', letter: 'ن' },
    ]);
  });

  it('accepts Arabic column headings, because that is what people type', () => {
    const r = parseHuroofCsv('السؤال,الإجابة\nحيوان مفترس,أسد\n');
    expect(r.issues).toEqual([]);
    expect(r.rows[0]).toMatchObject({ answer_ar: 'أسد', letter: 'ا' });
  });

  it('says which columns are missing rather than importing nothing quietly', () => {
    const r = parseHuroofCsv('question,points\nس,100\n');
    expect(r.issues[0]!.message).toContain('answer');
    expect(r.rows).toEqual([]);
  });

  it('names the row and the answer when an answer is not Arabic at all', () => {
    const r = parseHuroofCsv(`${header}عاصمة فرنسا,Paris\nرقم,12\n`);
    expect(r.rows).toEqual([]);
    expect(r.issues).toHaveLength(2);
    expect(r.issues[0]).toMatchObject({ line: 2 });
    expect(r.issues[0]!.message).toContain('Paris');
    expect(r.issues[0]!.message).toContain('لا تبدأ بحرف عربي');
  });

  it('catches a duplicate question, which the database would silently absorb', () => {
    const r = parseHuroofCsv(`${header}سؤال,مصر\nسؤال,مراكش\n`);
    expect(r.rows).toHaveLength(1);
    expect(r.issues[0]!.message).toContain('مكرّر');
  });

  it('ignores blank lines instead of calling them errors', () => {
    const r = parseHuroofCsv(`${header}سؤال,مصر\n\n , \n`);
    expect(r.rows).toHaveLength(1);
    expect(r.issues).toEqual([]);
  });

  it('reports a half-empty question or answer as the row it is', () => {
    const r = parseHuroofCsv(`${header}سؤال,\n,مصر\n`);
    expect(r.issues.map((i) => i.message)).toEqual(['الإجابة فارغة', 'السؤال فارغ']);
  });

  it('reports how far short of a board the file falls', () => {
    // The important number on this screen. The board needs 25 letters covered
    // out of 28, so "covers 1" has to be impossible to misread as nearly done.
    const r = parseHuroofCsv(`${header}سؤال,مصر\n`);
    expect(r.covered).toBe(1);
    expect(r.enough).toBe(false);
    expect(r.missing).toHaveLength(PLAYABLE_LETTERS.length - 1);
    expect(r.missing).not.toContain('م');
    expect(r.counts['م']).toBe(1);
  });

  it('is enough at 25 letters even with three still empty', () => {
    const body = PLAYABLE_LETTERS.slice(0, HEX_COUNT)
      .map((l, i) => `سؤال رقم ${i},${l}كلمة`)
      .join('\n');
    const r = parseHuroofCsv(`${header}${body}\n`);
    expect(r.covered).toBe(HEX_COUNT);
    expect(r.enough).toBe(true);
    expect(r.missing).toHaveLength(PLAYABLE_LETTERS.length - HEX_COUNT);
  });

  it('accepts a ث ذ ظ answer like any other', () => {
    const r = parseHuroofCsv(`${header}س,ثعلب\nس٢,ذهب\nس٣,ظل\n`);
    expect(r.issues).toEqual([]);
    expect(r.rows.map((x) => x.letter)).toEqual(['ث', 'ذ', 'ظ']);
  });

  it('counts under the derived letter, not the answer letter as typed', () => {
    // الرباط is ر, not ا — the same article rule the database applies.
    const r = parseHuroofCsv(`${header}س,الرباط\n`);
    expect(r.counts['ر']).toBe(1);
    expect(r.counts['ا']).toBe(0);
  });
});
