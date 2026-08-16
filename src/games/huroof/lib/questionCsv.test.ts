import { describe, expect, it } from 'vitest';
import { parseHuroofCsv } from './questionCsv';
import { BOARD_LETTERS } from './letters';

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

  it('names the row and the answer when an answer has no hexagon', () => {
    const r = parseHuroofCsv(`${header}حيوان,ثعلب\nعاصمة فرنسا,Paris\n`);
    expect(r.rows).toEqual([]);
    expect(r.issues).toHaveLength(2);
    expect(r.issues[0]).toMatchObject({ line: 2 });
    expect(r.issues[0]!.message).toContain('ثعلب');
    expect(r.issues[0]!.message).toContain('ث');
    expect(r.issues[1]!.message).toContain('لا تبدأ بحرف عربي');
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

  it('lists the letters the file still leaves empty', () => {
    // The important number in this whole screen. A file covering 24 letters
    // builds no board at all, so "missing: ض" has to be impossible to miss.
    const r = parseHuroofCsv(`${header}سؤال,مصر\n`);
    expect(r.missing).toHaveLength(24);
    expect(r.missing).not.toContain('م');
    expect(r.counts['م']).toBe(1);
  });

  it('is happy when every letter is covered', () => {
    const body = BOARD_LETTERS.map((l, i) => `سؤال رقم ${i},${l}كلمة`).join('\n');
    const r = parseHuroofCsv(`${header}${body}\n`);
    expect(r.missing).toEqual([]);
    expect(r.rows).toHaveLength(25);
  });

  it('counts under the derived letter, not the answer letter as typed', () => {
    // الرباط is ر, not ا — the same article rule the database applies.
    const r = parseHuroofCsv(`${header}س,الرباط\n`);
    expect(r.counts['ر']).toBe(1);
    expect(r.counts['ا']).toBe(0);
  });
});
