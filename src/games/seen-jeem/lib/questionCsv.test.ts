import { describe, expect, it } from 'vitest';
import { onlyNewQuestions, parseQuestionCsv } from './questionCsv';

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

  // A picture category asks one prompt over and over and the picture is
  // what changes. Keying the duplicate check on the prompt alone threw
  // away every row after the first before the file left the browser.
  it('keeps rows that share a question but answer it differently', () => {
    const r = parseQuestionCsv(
      HEAD +
        'ما هو اسم هذي الشخصية؟,عنترة,100\n' +
        'ما هو اسم هذي الشخصية؟,الخنساء,100\n' +
        'ما هو اسم هذي الشخصية؟,المتنبي,300\n' +
        'ما هو اسم هذي الشخصية؟,ابن بطوطة,500',
    );
    expect(r.issues).toEqual([]);
    expect(r.rows).toHaveLength(4);
    expect(r.rows.map((x) => x.answer_ar)).toEqual([
      'عنترة',
      'الخنساء',
      'المتنبي',
      'ابن بطوطة',
    ]);
  });

  it('still refuses a row that repeats both the question and the answer', () => {
    const r = parseQuestionCsv(
      HEAD + 'من هذا؟,عنترة,100\nمن هذا؟,الخنساء,100\nمن هذا؟,عنترة,300',
    );
    expect(r.rows).toHaveLength(2);
    expect(r.issues[0]?.message).toBe('مكرّر للسطر 2');
  });

  // The two halves are joined to form the key, so the joiner has to be a
  // character that cannot appear in either — otherwise ("a b", "c") and
  // ("a", "b c") would key the same and one would be thrown away.
  it('does not confuse a question ending in a word with an answer starting with it', () => {
    const r = parseQuestionCsv(HEAD + 'س ص,ع,100\nس,ص ع,300');
    expect(r.issues).toEqual([]);
    expect(r.rows).toHaveLength(2);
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
  it('uses Western digits for the referenced line, like the rest of the UI', () => {
    const r = parseQuestionCsv(
      'question,answer,points\nنفس السؤال,ج,100\nنفس السؤال,ج,300',
    );
    expect(r.issues[0]?.message).toBe('مكرّر للسطر 2');
  });

  describe('pictures', () => {
    const head = 'question,answer,points,image,answer_image\n';

    it('reads both picture columns when they are there', () => {
      const r = parseQuestionCsv(
        `${head}من هذا؟,زيد,100,https://x.test/q.png,https://x.test/a.png\n`,
      );
      expect(r.issues).toEqual([]);
      expect(r.rows[0]).toMatchObject({
        image_url: 'https://x.test/q.png',
        answer_image_url: 'https://x.test/a.png',
      });
    });

    it('leaves them off entirely when the columns are absent', () => {
      // The old two-column files must import exactly as before, and must not
      // start sending empty strings the database would store as a broken URL.
      const r = parseQuestionCsv('question,answer,points\nس,ج,100\n');
      expect(r.issues).toEqual([]);
      expect(r.rows[0]).not.toHaveProperty('image_url');
      expect(r.rows[0]).not.toHaveProperty('answer_image_url');
    });

    it('leaves them off when the cell is blank', () => {
      const r = parseQuestionCsv(`${head}س,ج,100,,\n`);
      expect(r.rows[0]).not.toHaveProperty('image_url');
    });

    it('refuses http, naming the line and which picture', () => {
      const r = parseQuestionCsv(`${head}س,ج,100,http://x.test/q.png,\n`);
      expect(r.rows).toEqual([]);
      expect(r.issues[0]).toMatchObject({ line: 2 });
      expect(r.issues[0]!.message).toContain('صورة السؤال');
      expect(r.issues[0]!.message).toContain('https');
    });

    it('refuses a URL with a space', () => {
      const r = parseQuestionCsv(`${head}س,ج,100,,"https://x.test/a b.png"\n`);
      expect(r.rows).toEqual([]);
      expect(r.issues[0]!.message).toContain('صورة الإجابة');
    });

    it('accepts the Arabic column headings', () => {
      const r = parseQuestionCsv(
        'السؤال,الإجابة,النقاط,صورة\nس,ج,100,https://x.test/q.png\n',
      );
      expect(r.issues).toEqual([]);
      expect(r.rows[0]!.image_url).toBe('https://x.test/q.png');
    });

    it('still treats a wholly blank row as blank, not as an error', () => {
      const r = parseQuestionCsv(`${head}س,ج,100,,\n,,,,\n`);
      expect(r.issues).toEqual([]);
      expect(r.rows).toHaveLength(1);
    });
  });
});

describe('onlyNewQuestions (re-uploading a category file)', () => {
  const file = parseQuestionCsv(
    [
      'question,answer,points,video',
      'سؤال قديم,جواب,100,',
      'سؤال جديد,جواب,300,new.mp4',
      'ما اسم الشخصية؟,سالم,500,',
      'ما اسم الشخصية؟,نورة,500,',
    ].join('\n'),
  );

  it('drops the rows the category already holds and keeps the rest', () => {
    const r = onlyNewQuestions(file, [
      { text_ar: 'سؤال قديم', answer_ar: 'جواب' },
      { text_ar: 'ما اسم الشخصية؟', answer_ar: 'سالم' },
    ]);
    expect(r.existing).toBe(2);
    expect(r.parsed.rows.map((q) => q.answer_ar)).toEqual(['جواب', 'نورة']);
    expect(r.parsed.rows[0]?.text_ar).toBe('سؤال جديد');
  });

  it('matches on question AND answer, like the database', () => {
    // Same prompt, different answer: a different picture question.
    const r = onlyNewQuestions(file, [{ text_ar: 'ما اسم الشخصية؟', answer_ar: 'خالد' }]);
    expect(r.existing).toBe(0);
    expect(r.parsed.rows).toHaveLength(4);
  });

  it('ignores spacing differences against what is stored', () => {
    const r = onlyNewQuestions(file, [{ text_ar: '  سؤال   قديم ', answer_ar: 'جواب ' }]);
    expect(r.existing).toBe(1);
  });

  it('recounts levels, games and clips for the new rows only', () => {
    const r = onlyNewQuestions(file, [{ text_ar: 'سؤال قديم', answer_ar: 'جواب' }]);
    expect(r.parsed.counts).toEqual({ 100: 0, 300: 1, 500: 2 });
    expect(r.parsed.games).toBe(0);
    expect(r.parsed.mediaFiles).toEqual(['new.mp4']);

    const none = onlyNewQuestions(file, [{ text_ar: 'سؤال جديد', answer_ar: 'جواب' }]);
    expect(none.parsed.mediaFiles).toEqual([]);
  });

  it('keeps the file issues, so a broken row is still reported', () => {
    const broken = parseQuestionCsv('question,answer,points\nسؤال,جواب,200\n');
    const r = onlyNewQuestions(broken, []);
    expect(r.parsed.issues).toHaveLength(1);
    expect(r.parsed.rows).toEqual([]);
  });

  it('with nothing stored, everything is new', () => {
    const r = onlyNewQuestions(file, []);
    expect(r.existing).toBe(0);
    expect(r.parsed.rows).toEqual(file.rows);
    expect(r.parsed.counts).toEqual(file.counts);
  });
});
