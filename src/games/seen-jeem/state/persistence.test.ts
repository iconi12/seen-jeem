import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadGame, saveGame } from './persistence';
import { initialState } from './gameReducer';
import { buildCells } from '../lib/board';
import { DEFAULT_SELECTION, getCategory } from '../data/categories';
import type { Category, GameState } from '../types';
import { CELLS_PER_GAME, TIMER_UNLIMITED } from '../types';

/**
 * These tests exist for one reason: a match already in progress when the
 * timer shipped. Its saved state has no `remaining`, no `timerStage` and no
 * `settings.timerSeconds`, and reading it back without repair puts NaN on
 * the clock — mid-game, on someone's TV.
 */

const STORE_KEY = 'sj:seen-jeem:state';

function stubStorage() {
  const map = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  };
  return map;
}

function playableState(): GameState {
  const cells = buildCells(
    DEFAULT_SELECTION.map(getCategory).filter((c): c is Category => Boolean(c)),
    () => 0.5,
  );
  expect(cells).toHaveLength(CELLS_PER_GAME);
  return { ...initialState(), phase: 'board', cells };
}

let store: Map<string, string>;

beforeEach(() => {
  store = stubStorage();
});

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe('saving and loading a match', () => {
  it('round-trips the timer settings', () => {
    const state: GameState = {
      ...playableState(),
      settings: { lifelinesEnabled: true, timerSeconds: 30 },
      remaining: 17,
      timerStage: 'steal',
    };
    saveGame(state);
    const back = loadGame();
    expect(back?.settings.timerSeconds).toBe(30);
    expect(back?.remaining).toBe(17);
    expect(back?.timerStage).toBe('steal');
  });
});

describe('a match saved before the timer existed', () => {
  /** Exactly what the old build wrote: settings with one key, no clock. */
  function writeLegacySave() {
    const legacy = playableState() as unknown as Record<string, unknown>;
    legacy.settings = { lifelinesEnabled: true };
    delete legacy.remaining;
    delete legacy.timerStage;
    store.set(STORE_KEY, JSON.stringify({ version: 1, state: legacy }));
  }

  it('still loads instead of being thrown away', () => {
    writeLegacySave();
    expect(loadGame()).not.toBeNull();
  });

  it('finishes with no limit — which is what it was actually started with', () => {
    writeLegacySave();
    expect(loadGame()?.settings.timerSeconds).toBe(TIMER_UNLIMITED);
  });

  it('never puts NaN on the clock', () => {
    writeLegacySave();
    const back = loadGame();
    expect(back?.remaining).toBe(0);
    expect(Number.isNaN(back?.remaining)).toBe(false);
    expect(back?.timerStage).toBe('idle');
  });

  it('repairs a nonsense timer length rather than trusting it', () => {
    const bad = playableState() as unknown as Record<string, unknown>;
    bad.settings = { lifelinesEnabled: true, timerSeconds: 45 };
    store.set(STORE_KEY, JSON.stringify({ version: 1, state: bad }));
    expect(loadGame()?.settings.timerSeconds).toBe(TIMER_UNLIMITED);
  });

  it('repairs a nonsense stage rather than trusting it', () => {
    const bad = playableState() as unknown as Record<string, unknown>;
    bad.timerStage = 'stealing';
    store.set(STORE_KEY, JSON.stringify({ version: 1, state: bad }));
    expect(loadGame()?.timerStage).toBe('idle');
  });
});
