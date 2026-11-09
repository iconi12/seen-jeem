import { describe, expect, it } from 'vitest';
import { GAMES, LIVE_GAMES } from './registry';
import { DOT_NEAR_DIGIT } from '../lib/arabic';

/**
 * The Arabic-Indic zero, ٠ (U+0660), is drawn as a small centred dot — the
 * same glyph as the middle dot · (U+00B7). Put one next to a number and the
 * reader sees a digit that nobody typed: `٦ فئات · ٣ مستويات` reads as
 * `٦ فئات ٣٠ مستويات`, and `٢٥ · ٢٥ حرفاً` reads as `٢٥٠`.
 *
 * This shipped to the games picker and was only caught by looking at a
 * screenshot, so it stays as a guard. Use a word or a comma between numbers,
 * never a dot.
 */
// The pattern itself now lives in lib/arabic.ts, where the repo-wide
// source scan in lib/copy.test.ts can share it.

describe('the registry', () => {
  it('gives every game a unique id and route', () => {
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length);
    expect(new Set(GAMES.map((g) => g.route)).size).toBe(GAMES.length);
  });

  it('namespaces every route at the top level', () => {
    for (const g of GAMES) {
      expect(g.route.startsWith('/')).toBe(true);
      expect(g.route.slice(1)).not.toContain('/');
    }
  });

  it('has all three games live', () => {
    expect(LIVE_GAMES.map((g) => g.id)).toEqual(['seen-jeem', 'huroof', 'mafia']);
  });

  it('gives every game text for the picker card', () => {
    for (const g of GAMES) {
      expect(g.nameAr.trim()).not.toBe('');
      expect(g.descriptionAr.trim()).not.toBe('');
      expect(g.factsAr.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('never puts a dot separator next to an Arabic-Indic digit', () => {
    for (const g of GAMES) {
      for (const text of [g.nameAr, g.descriptionAr, ...g.factsAr]) {
        expect(
          DOT_NEAR_DIGIT.test(text),
          `"${text}" — the dot will be read as ٠`,
        ).toBe(false);
      }
    }
  });
});

describe('the homoglyph guard itself', () => {
  it('catches both patterns that shipped', () => {
    expect(DOT_NEAR_DIGIT.test('٦ فئات · ٣ مستويات')).toBe(true);
    expect(DOT_NEAR_DIGIT.test('٢٥ خلية · ٢٥ حرفاً')).toBe(true);
  });

  it('allows numbers joined by a word or a comma', () => {
    expect(DOT_NEAR_DIGIT.test('٣٦ سؤالاً في كل لعبة')).toBe(false);
    expect(DOT_NEAR_DIGIT.test('ستّ فئات على ثلاثة مستويات')).toBe(false);
    expect(DOT_NEAR_DIGIT.test('٦ فئات و٣ مستويات')).toBe(false);
    expect(DOT_NEAR_DIGIT.test('٢٥ خلية، ٢٥ حرفاً')).toBe(false);
  });

  it('leaves a dot alone when no number is near it', () => {
    expect(DOT_NEAR_DIGIT.test('فطنة · الشروط · الخصوصية')).toBe(false);
  });
});
