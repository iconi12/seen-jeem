import { describe, expect, it } from 'vitest';
import { parseCsv, parseCsvRecords } from './csv.mjs';
import { gamesSupported, normalise, summarise, validateHeaders, validateRows } from './validate.mjs';

describe('parseCsv', () => {
  it('parses a simple grid', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps commas inside quoted fields', () => {
    expect(parseCsv('a,"b,c",d')).toEqual([['a', 'b,c', 'd']]);
  });

  it('handles escaped double quotes', () => {
    expect(parseCsv('"say ""hi""",x')).toEqual([['say "hi"', 'x']]);
  });

  it('handles newlines inside quoted fields', () => {
    expect(parseCsv('"line1\nline2",b')).toEqual([['line1\nline2', 'b']]);
  });

  it('normalises CRLF', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('strips the Excel BOM from the first header', () => {
    const { headers } = parseCsvRecords('﻿category_slug,level\nhis,1');
    expect(headers[0]).toBe('category_slug');
  });

  it('skips blank lines', () => {
    expect(parseCsv('a\n\nb')).toEqual([['a'], ['b']]);
  });

  it('preserves an intentionally empty quoted field', () => {
    expect(parseCsv('a,"",c')).toEqual([['a', '', 'c']]);
  });

  it('round-trips Arabic text unchanged', () => {
    const rows = parseCsv('his,1,من هو أول خليفة في الإسلام؟,أبو بكر الصديق');
    expect(rows[0][2]).toBe('من هو أول خليفة في الإسلام؟');
    expect(rows[0][3]).toBe('أبو بكر الصديق');
  });

  it('returns nothing for empty input', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsvRecords('')).toEqual({ headers: [], records: [] });
  });
});

describe('parseCsvRecords', () => {
  it('keys records by lowercased, trimmed headers', () => {
    const { records } = parseCsvRecords(' Category_Slug , Level \nhis, 2 ');
    expect(records[0]).toEqual({ category_slug: 'his', level: '2' });
  });

  it('fills missing trailing cells with empty strings', () => {
    const { records } = parseCsvRecords('a,b,c\n1,2');
    expect(records[0]).toEqual({ a: '1', b: '2', c: '' });
  });
});

describe('validateHeaders', () => {
  it('accepts a complete header row', () => {
    expect(validateHeaders(['category_slug', 'level', 'question', 'answer'])).toEqual([]);
  });

  it('names every missing column', () => {
    const problems = validateHeaders(['category_slug']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('level');
    expect(problems[0]).toContain('question');
    expect(problems[0]).toContain('answer');
  });
});

describe('normalise', () => {
  it('collapses runs of whitespace', () => {
    expect(normalise('  ما   هو\n هذا؟ ')).toBe('ما هو هذا؟');
  });
});

describe('validateRows', () => {
  const known = ['his', 'geo'];
  const row = (over = {}) => ({
    category_slug: 'his',
    level: '1',
    question: 'سؤال',
    answer: 'إجابة',
    ...over,
  });

  it('accepts a well-formed row', () => {
    const { valid, errors } = validateRows([row()], known);
    expect(errors).toEqual([]);
    expect(valid[0]).toEqual({
      category_slug: 'his',
      level: 1,
      text_ar: 'سؤال',
      answer_ar: 'إجابة',
    });
  });

  it('rejects an unknown category', () => {
    const { errors, valid } = validateRows([row({ category_slug: 'nope' })], known);
    expect(valid).toHaveLength(0);
    expect(errors[0].message).toContain('unknown category');
  });

  it('rejects an out-of-range level', () => {
    for (const level of ['0', '4', 'x', '', '1.5']) {
      const { errors } = validateRows([row({ level })], known);
      expect(errors[0].message).toContain('level must be 1, 2 or 3');
    }
  });

  it('rejects blank question or answer', () => {
    expect(validateRows([row({ question: '   ' })], known).errors[0].message).toContain(
      'question is empty',
    );
    expect(validateRows([row({ answer: '' })], known).errors[0].message).toContain(
      'answer is empty',
    );
  });

  it('reports line numbers matching the spreadsheet', () => {
    // Row 1 is the header, so the first data record is line 2.
    const { errors } = validateRows([row(), row({ level: '9' })], known);
    expect(errors[0].line).toBe(3);
  });

  it('catches duplicates within the same file', () => {
    const { errors, duplicates, valid } = validateRows([row(), row()], known);
    expect(duplicates).toBe(1);
    expect(valid).toHaveLength(1);
    expect(errors[0].message).toContain('duplicate of line 2');
  });

  it('treats whitespace-only differences as duplicates', () => {
    const { duplicates } = validateRows(
      [row({ question: 'ما هذا؟' }), row({ question: 'ما   هذا؟' })],
      known,
    );
    expect(duplicates).toBe(1);
  });

  it('allows the same question text in a different category', () => {
    const { valid, errors } = validateRows(
      [row(), row({ category_slug: 'geo' })],
      known,
    );
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(2);
  });

  it('ignores entirely blank rows', () => {
    const blank = { category_slug: '', level: '', question: '', answer: '' };
    const { valid, errors } = validateRows([blank], known);
    expect(valid).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  it('skips the known-category check when no slugs are supplied', () => {
    const { errors } = validateRows([row({ category_slug: 'anything' })], []);
    expect(errors).toEqual([]);
  });
});

describe('gamesSupported', () => {
  it('is bounded by the weakest level', () => {
    expect(gamesSupported({ 1: 20, 2: 20, 3: 4 })).toBe(2);
  });

  it('is zero when a level cannot fill one board', () => {
    expect(gamesSupported({ 1: 10, 2: 10, 3: 1 })).toBe(0);
  });

  it('matches the seeded bank: 2 per level supports exactly one game', () => {
    expect(gamesSupported({ 1: 2, 2: 2, 3: 2 })).toBe(1);
  });

  it('needs 120 questions for 20 games', () => {
    expect(gamesSupported({ 1: 40, 2: 40, 3: 40 })).toBe(20);
  });
});

describe('summarise', () => {
  it('counts rows per category and level', () => {
    const rows = [
      { category_slug: 'his', level: 1 },
      { category_slug: 'his', level: 1 },
      { category_slug: 'his', level: 3 },
      { category_slug: 'geo', level: 2 },
    ];
    const out = summarise(rows);
    expect(out.his).toEqual({ 1: 2, 2: 0, 3: 1, total: 3 });
    expect(out.geo.total).toBe(1);
  });
});
