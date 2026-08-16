import { describe, expect, it } from 'vitest';
import {
  answerLetter,
  BOARD_LETTERS,
  DROPPED_LETTERS,
  describeLetterError,
} from './letters';

/** Convenience: the letter, or '!' + the reason it was refused. */
function L(s: string): string {
  const r = answerLetter(s);
  return r.ok ? r.letter : `!${r.error}`;
}

describe('the letter set', () => {
  it('is exactly 25 letters', () => {
    expect(BOARD_LETTERS).toHaveLength(25);
    expect(new Set(BOARD_LETTERS).size).toBe(25);
  });

  it('together with the dropped three accounts for the whole alphabet', () => {
    const alphabet = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
    expect(alphabet).toHaveLength(28);
    expect([...BOARD_LETTERS, ...DROPPED_LETTERS].sort()).toEqual([...alphabet].sort());
  });

  it('contains no hamza form — those are not letters on this board', () => {
    for (const form of ['أ', 'إ', 'آ', 'ء', 'ؤ', 'ئ', 'ة', 'ى']) {
      expect(BOARD_LETTERS).not.toContain(form);
    }
  });
});

describe('answerLetter', () => {
  it('takes the first letter of a plain answer', () => {
    expect(L('مراكش')).toBe('م');
    expect(L('علي')).toBe('ع');
  });

  it('strips the definite article', () => {
    expect(L('الرباط')).toBe('ر');
    expect(L('الفلك')).toBe('ف');
    expect(L('السعودية')).toBe('س');
  });

  it('leaves ال alone when the word is too short to be carrying an article', () => {
    // الف is ألف — "a thousand" — not "the ف".
    expect(L('الف')).toBe('ا');
  });

  it('keeps الله under ا rather than ل', () => {
    expect(L('الله')).toBe('ا');
    expect(L('الذي')).toBe('ا');
  });

  it('folds every hamza form to ا', () => {
    expect(L('أسد')).toBe('ا');
    expect(L('إيران')).toBe('ا');
    expect(L('آدم')).toBe('ا');
    expect(L('ءامن')).toBe('ا');
  });

  it('strips the article first, then folds', () => {
    expect(L('الأردن')).toBe('ا');
    expect(L('الإمارات')).toBe('ا');
  });

  it('folds the other written forms', () => {
    expect(L('ىسار')).toBe('ي');
    expect(L('ؤلئك')).toBe('و');
  });

  it('ignores diacritics and tatweel', () => {
    expect(L('الْقَاهِرَة')).toBe('ق');
    expect(L('مـــصر')).toBe('م');
  });

  it('ignores leading quotes and whitespace', () => {
    expect(L('  "الكويت"  ')).toBe('ك');
  });

  it('uses only the first word', () => {
    expect(L('المملكة العربية السعودية')).toBe('م');
    expect(L('البحر الأحمر')).toBe('ب');
  });

  it('refuses a letter that is not on the board', () => {
    expect(L('ثعلب')).toBe('!dropped');
    expect(L('ذئب')).toBe('!dropped');
    expect(L('ظبي')).toBe('!dropped');
  });

  it('refuses a dropped letter even behind an article', () => {
    expect(L('الثلج')).toBe('!dropped');
    expect(L('الذهب')).toBe('!dropped');
  });

  it('refuses non-Arabic and empty answers', () => {
    expect(L('Paris')).toBe('!not-arabic');
    expect(L('12')).toBe('!not-arabic');
    expect(L('')).toBe('!empty');
    expect(L('   ')).toBe('!empty');
    expect(L(null as unknown as string)).toBe('!empty');
  });

  it('never returns a letter that is not on the board', () => {
    const samples = [
      'مصر', 'الأردن', 'ثعلب', 'ذهب', 'ظل', 'Paris', '', 'أ', 'ة', 'ىى', 'ؤ', 'ء',
    ];
    for (const s of samples) {
      const r = answerLetter(s);
      if (r.ok) expect(BOARD_LETTERS).toContain(r.letter);
    }
  });

  it('explains every refusal in Arabic', () => {
    const dropped = answerLetter('ثعلب');
    expect(dropped.ok).toBe(false);
    if (!dropped.ok) expect(describeLetterError(dropped)).toContain('ث');

    const empty = answerLetter('');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(describeLetterError(empty)).toContain('فارغة');
  });
});
