import { describe, expect, it } from 'vitest';
import { parseQuestionCsv } from './questionCsv';

const HEAD = 'question,answer,points\n';

describe('parseQuestionCsv', () => {
  it('parses a well-formed file', () => {
    const r = parseQuestionCsv(HEAD + 'من هو أول خليفة؟,أبو بكر,100');
    expect(r.issues).toEqual([]);
    expect(r.rows).toEqual([
      { text_ar: 'من هو أول خليفة؟', answer_ar: 'أبو بكر', points: 100 },
    ]);
  });

  it('accepts Arabic column headers', () => {
    const r = parseQuestionCsv('السؤال,الإجابة,النقاط\nما عاصمة عُمان؟,مسقط,300');
    expect(r.issues).toEqual([]);
    expect(r.rows[0]?.points).toBe(300);
  });

  it('accepts Arabic-Indic digits in the points column', () => {
    const r = parseQuestionCsv(HEAD + 'سؤال,إجابة,٥٠٠');
    expect(r.issues).toEqual([]);
    expect(r.rows[0]?.points).toBe(500);
  });

  it('keeps commas inside quoted questions', () => {
    const r = parseQuestionCsv(HEAD + '"سؤال، فيه فاصلة",إجابة,100');
    expect(r.rows[0]?.text_ar).toBe('سؤال، فيه فاصلة');
  });

  it('rejects a point value that is not 100, 300 or 500', () => {
    for (const bad of ['250', '0', '', 'abc', '1']) {
      const r = parseQuestionCsv(HEAD + `سؤال,إجابة,${bad}`);
      expect(r.rows).toHaveLength(0);
      expect(r.issues[0]?.message).toContain('النقاط');
    }
  });

  it('names missing columns rather than silently importing nothing', () => {
    const r = parseQuestionCsv('question,answer\nسؤال,إجابة');
    expect(r.rows).toHaveLength(0);
    expect(r.issues[0]?.message).toContain('points');
  });

  it('reports spreadsheet line numbers', () => {
    const r = parseQuestionCsv(HEAD + 'س,ج,100\nس٢,ج٢,999');
    expect(r.issues[0]?.line).toBe(3);
  });

  it('flags duplicates within the file', () => {
    const r = parseQuestionCsv(HEAD + 'نفس السؤال,ج,100\nنفس السؤال,ج,300');
    expect(r.rows).toHaveLength(1);
    expect(r.issues[0]?.message).toContain('مكرّر');
  });

  it('treats whitespace-only differences as duplicates', () => {
    const r = parseQuestionCsv(HEAD + 'ما هذا؟,ج,100\nما   هذا؟,ج,300');
    expect(r.rows).toHaveLength(1);
  });

  it('skips blank rows without complaining', () => {
    const r = parseQuestionCsv(HEAD + 'س,ج,100\n,,\n');
    expect(r.issues).toEqual([]);
    expect(r.rows).toHaveLength(1);
  });

  it('rejects a blank question or answer', () => {
    expect(parseQuestionCsv(HEAD + ' ,ج,100').issues[0]?.message).toContain('السؤال');
    expect(parseQuestionCsv(HEAD + 'س, ,100').issues[0]?.message).toContain('الإجابة');
  });

  it('counts questions per point value', () => {
    const r = parseQuestionCsv(HEAD + 'أ,ج,100\nب,ج,100\nج,ج,300\nد,ج,500');
    expect(r.counts).toEqual({ 100: 2, 300: 1, 500: 1 });
  });

  it('reports how many complete games the file can serve', () => {
    // Two of each value is exactly one game.
    const rows = ['أ,ج,100', 'ب,ج,100', 'ج,ج,300', 'د,ج,300', 'ه,ج,500', 'و,ج,500'];
    expect(parseQuestionCsv(HEAD + rows.join('\n')).games).toBe(1);
  });

  it('is bounded by the weakest point value, not the total', () => {
    const many = Array.from({ length: 20 }, (_, i) => `س${i},ج,100`);
    const r = parseQuestionCsv(HEAD + [...many, 'أ,ج,300', 'ب,ج,300', 'ج,ج,500'].join('\n'));
    expect(r.counts[100]).toBe(20);
    expect(r.games).toBe(0); // only one 500 — cannot fill a single board
  });

  it('handles an empty file', () => {
    const r = parseQuestionCsv('');
    expect(r.rows).toHaveLength(0);
    expect(r.issues[0]?.message).toContain('فارغ');
  });

  it('strips the Excel BOM from the first header', () => {
    const r = parseQuestionCsv('﻿' + HEAD + 'س,ج,100');
    expect(r.issues).toEqual([]);
    expect(r.rows).toHaveLength(1);
  });

  it('handles CRLF line endings', () => {
    const r = parseQuestionCsv('question,answer,points\r\nس,ج,100\r\n');
    expect(r.issues).toEqual([]);
    expect(r.rows).toHaveLength(1);
  });
});

describe('issue messages', () => {
  it('uses Arabic-Indic digits for the referenced line, like the rest of the UI', () => {
    const r = parseQuestionCsv(
      'question,answer,points\nنفس السؤال,ج,100\nنفس السؤال,ج,300',
    );
    expect(r.issues[0]?.message).toBe('مكرّر للسطر ٢');
  });
});
