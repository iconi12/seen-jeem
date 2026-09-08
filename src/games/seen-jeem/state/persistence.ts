import { clear, load, save } from '@platform/lib/storage';
import type { GameState, TimerStage } from '../types';
import { CELLS_PER_GAME, GAME_ID, TIMER_UNLIMITED } from '../types';

const KEY = 'state';
const VERSION = 1;

interface Envelope {
  version: number;
  state: GameState;
}

/** Basic shape check so a stale or corrupt save can't crash the app. */
function isValid(state: unknown): state is GameState {
  if (!state || typeof state !== 'object') return false;
  const s = state as Partial<GameState>;
  return (
    Array.isArray(s.cells) &&
    Array.isArray(s.teams) &&
    s.teams.length === 2 &&
    typeof s.phase === 'string' &&
    !!s.settings
  );
}

export function saveGame(state: GameState): void {
  // Only a game in progress is worth resuming.
  if (state.phase === 'setup' || state.cells.length !== CELLS_PER_GAME) return;
  save<Envelope>(GAME_ID, KEY, { version: VERSION, state });
}

/**
 * Fills in the timer fields for a match saved before the timer existed.
 *
 * Bumping VERSION instead would have been one line, but it throws away a
 * match that is in progress at the moment the deploy lands. And «بلا وقت»
 * is not a fallback here, it is the truth: a game started before this
 * feature shipped genuinely had no limit, so it should finish without one.
 */
function withTimer(state: GameState): GameState {
  const seconds = state.settings.timerSeconds;
  const known = seconds === 0 || seconds === 30 || seconds === 60;
  return {
    ...state,
    settings: { ...state.settings, timerSeconds: known ? seconds : TIMER_UNLIMITED },
    remaining: typeof state.remaining === 'number' ? state.remaining : 0,
    timerStage: STAGES.includes(state.timerStage) ? state.timerStage : 'idle',
  };
}

const STAGES: readonly TimerStage[] = ['idle', 'main', 'handover', 'steal', 'over'];

export function loadGame(): GameState | null {
  const envelope = load<Envelope>(GAME_ID, KEY);
  if (!envelope || envelope.version !== VERSION) return null;
  if (!isValid(envelope.state)) return null;
  return withTimer(envelope.state);
}

export function clearGame(): void {
  clear(GAME_ID, KEY);
}

export function hasSavedGame(): boolean {
  const state = loadGame();
  return !!state && state.phase !== 'finished' && state.cells.some((c) => !c.used);
}
