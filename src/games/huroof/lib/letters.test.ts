import { describe, expect, it } from 'vitest';
import { answerLetter, HEX_COUNT, PLAYABLE_LETTERS, describeLetterError } from './letters';

/** Convenience: the letter, or '!' + the reason it was refused. */
function L(s: string): string {
  const r = answerLetter(s);
  return r.ok ? r.letter : `!${r.error}`;
}

describe('the letter set', () => {
  it('is the whole alphabet — every letter can hold questions', () => {
    // This is the regression. An earlier version shipped 25 letters and left
    // ث ذ ظ out, which meant "ثعلب" was an answer the database would not
    // store at all. The board being smaller than the alphabet is a *board*
    // fact, not an alphabet one.
    const alphabet = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
    expect(alphabet).toHaveLength(28);
    expect([...PLAYABLE_LETTERS].sort()).toEqual([...alphabet].sort());
  });

  it('is bigger than the board, so a few empty letters are survivable', () => {
    expect(HEX_COUNT).toBe(25);
    expect(PLAYABLE_LETTERS.length).toBeGreaterThan(HEX_COUNT);
  });

  it('contains no hamza form — those are not letters of their own', () => {
    for (const form of ['أ', 'إ', 'آ', 'ء', 'ؤ', 'ئ', 'ة', 'ى']) {
      expect(PLAYABLE_LETTERS).not.toContain(form);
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

  it('files ث ذ ظ like any other letter', () => {
    expect(L('ثعلب')).toBe('ث');
    expect(L('ذئب')).toBe('ذ');
    expect(L('ظبي')).toBe('ظ');
  });

  it('files them behind an article too', () => {
    expect(L('الثلج')).toBe('ث');
    expect(L('الذهب')).toBe('ذ');
    expect(L('الظلام')).toBe('ظ');
  });

  it('refuses non-Arabic and empty answers', () => {
    expect(L('Paris')).toBe('!not-arabic');
    expect(L('12')).toBe('!not-arabic');
    expect(L('')).toBe('!empty');
    expect(L('   ')).toBe('!empty');
    expect(L(null as unknown as string)).toBe('!empty');
  });

  it('never returns anything outside the alphabet', () => {
    const samples = [
      'مصر', 'الأردن', 'ثعلب', 'ذهب', 'ظل', 'Paris', '', 'أ', 'ة', 'ىى', 'ؤ', 'ء',
    ];
    for (const s of samples) {
      const r = answerLetter(s);
      if (r.ok) expect(PLAYABLE_LETTERS).toContain(r.letter);
    }
  });

  it('explains every refusal in Arabic', () => {

    const empty = answerLetter('');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(describeLetterError(empty)).toContain('فارغة');
  });
});
