import { clear, load, save } from '@platform/lib/storage';
import type { GameState } from '../types';
import { CELLS_PER_GAME, GAME_ID } from '../types';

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

export function loadGame(): GameState | null {
  const envelope = load<Envelope>(GAME_ID, KEY);
  if (!envelope || envelope.version !== VERSION) return null;
  if (!isValid(envelope.state)) return null;
  return envelope.state;
}

export function clearGame(): void {
  clear(GAME_ID, KEY);
}

export function hasSavedGame(): boolean {
  const state = loadGame();
  return !!state && state.phase !== 'finished' && state.cells.some((c) => !c.used);
}
