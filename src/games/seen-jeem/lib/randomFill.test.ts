import { describe, expect, it } from 'vitest';
import { fillRandom } from './randomFill';

const ALL = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

describe('«اختيار عشوائي»', () => {
  it('keeps what was chosen, in order, and adds only the rest', () => {
    const out = fillRandom(['c', 'h', 'a'], ALL, 6);
    expect(out.slice(0, 3)).toEqual(['c', 'h', 'a']);
    expect(out).toHaveLength(6);
    expect(new Set(out).size).toBe(6);
  });

  it('adds two when four are chosen', () => {
    const chosen = ['a', 'b', 'c', 'd'];
    const out = fillRandom(chosen, ALL, 6);
    expect(out.slice(0, 4)).toEqual(chosen);
    expect(out.slice(4).every((id) => !chosen.includes(id))).toBe(true);
    expect(out).toHaveLength(6);
  });

  it('picks all six when nothing is chosen', () => {
    const out = fillRandom([], ALL, 6);
    expect(out).toHaveLength(6);
    expect(new Set(out).size).toBe(6);
  });

  it('leaves a full selection exactly as it is', () => {
    const chosen = ['j', 'i', 'h', 'g', 'f', 'e'];
    expect(fillRandom(chosen, ALL, 6)).toEqual(chosen);
  });

  it('adds what there is when fewer categories are left than places', () => {
    expect(fillRandom(['a'], ['a', 'b', 'c'], 6).sort()).toEqual(['a', 'b', 'c']);
  });

  it('drops a chosen category that is no longer playable', () => {
    const out = fillRandom(['gone', 'a'], ALL, 6);
    expect(out).not.toContain('gone');
    expect(out[0]).toBe('a');
    expect(out).toHaveLength(6);
  });

  it('gives different additions for different draws', () => {
    const low = fillRandom(['a'], ALL, 6, () => 0);
    const high = fillRandom(['a'], ALL, 6, () => 0.999);
    expect(low).not.toEqual(high);
  });
});
