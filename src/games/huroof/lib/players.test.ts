import { describe, expect, it } from 'vitest';
import {
  isUsableName, mayRing, nameTaken, normaliseName, teamCounts, teamOf, withPlayer,
  type Player,
} from './players';
import type { Team } from '../types';

const P = (id: string, name: string, team: Team = 'A'): Player => ({ id, name, team });

describe('normaliseName', () => {
  it('folds surrounding and doubled spaces', () => {
    expect(normaliseName('  سعود  ')).toBe('سعود');
    expect(normaliseName('أبو  خالد')).toBe('أبو خالد');
  });

  it('folds harakat, which nobody types the same way twice', () => {
    expect(normaliseName('سُعود')).toBe(normaliseName('سعود'));
    expect(normaliseName('مُحَمَّد')).toBe(normaliseName('محمد'));
  });

  it('folds tatweel', () => {
    expect(normaliseName('ســعود')).toBe(normaliseName('سعود'));
  });

  it('folds Latin case', () => {
    expect(normaliseName('Saud')).toBe(normaliseName('saud'));
  });

  it('does NOT fold أ into ا — they are different names', () => {
    // Telling somebody their name is taken when a different person holds it
    // is worse than the bug this file exists to fix.
    expect(normaliseName('أسما')).not.toBe(normaliseName('اسما'));
    expect(normaliseName('سما')).not.toBe(normaliseName('أسما'));
  });

  it('does not fold ة into ه', () => {
    expect(normaliseName('حمزة')).not.toBe(normaliseName('حمزه'));
  });
});

describe('isUsableName', () => {
  it('rejects a name that is only spaces or decoration', () => {
    expect(isUsableName('   ')).toBe(false);
    expect(isUsableName('ـــ')).toBe(false);
    expect(isUsableName('')).toBe(false);
  });

  it('accepts a real one', () => {
    expect(isUsableName('سعود')).toBe(true);
  });
});

describe('nameTaken', () => {
  const room = [P('a', 'سعود'), P('b', 'نورة')];

  it('catches the exact repeat that broke the buzzer', () => {
    expect(nameTaken(room, 'سعود', 'c')).toBe(true);
  });

  it('catches it however it was typed', () => {
    expect(nameTaken(room, ' سُعـود ', 'c')).toBe(true);
  });

  it('lets a genuinely different name in', () => {
    expect(nameTaken(room, 'سعد', 'c')).toBe(false);
  });

  it('never tells a player their OWN name is taken', () => {
    // This is what a reload looks like: same id, same name, coming back.
    expect(nameTaken(room, 'سعود', 'a')).toBe(false);
  });

  it('is empty-room safe', () => {
    expect(nameTaken([], 'سعود', 'a')).toBe(false);
  });
});

describe('withPlayer', () => {
  it('adds a new player', () => {
    expect(withPlayer([P('a', 'سعود')], P('b', 'نورة')).map((p) => p.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('replaces rather than duplicating when the same phone rejoins', () => {
    const after = withPlayer([P('a', 'سعود'), P('b', 'نورة')], P('a', 'سعود'));
    expect(after).toHaveLength(2);
    expect(after.filter((p) => p.id === 'a')).toHaveLength(1);
  });

  it('lets a player rename without cloning themselves', () => {
    const after = withPlayer([P('a', 'سعود')], P('a', 'أبو سعود'));
    expect(after).toEqual([P('a', 'أبو سعود')]);
  });

  it('lets a player switch teams without cloning themselves', () => {
    const after = withPlayer([P('a', 'سعود', 'A')], P('a', 'سعود', 'B'));
    expect(after).toHaveLength(1);
    expect(after[0]?.team).toBe('B');
  });
});

describe('mayRing', () => {
  const room = [P('a', 'سعود', 'A'), P('b', 'نورة', 'B')];

  it('lets anybody ring when the bell is open', () => {
    expect(mayRing(room, 'a', null)).toBe(true);
    expect(mayRing(room, 'b', null)).toBe(true);
  });

  it('lets only the head-start team ring while the bell is theirs', () => {
    expect(mayRing(room, 'a', 'A')).toBe(true);
    expect(mayRing(room, 'b', 'A')).toBe(false);
  });

  it('refuses a phone that never joined, open bell or not', () => {
    // No team means no side. A device that skipped the join screen — or one
    // left over from a previous room — must not be able to ring.
    expect(mayRing(room, 'ghost', null)).toBe(false);
    expect(mayRing(room, 'ghost', 'A')).toBe(false);
  });
});

describe('teamOf and teamCounts', () => {
  it('reports a player\u2019s side', () => {
    expect(teamOf([P('a', 'سعود', 'B')], 'a')).toBe('B');
    expect(teamOf([], 'a')).toBeNull();
  });

  it('counts both sides, including an empty one', () => {
    expect(teamCounts([P('a', 'س', 'A'), P('b', 'ن', 'A')])).toEqual({ A: 2, B: 0 });
    expect(teamCounts([])).toEqual({ A: 0, B: 0 });
  });
});
