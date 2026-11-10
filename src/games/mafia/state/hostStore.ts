import type { KeyPairJwk } from '../lib/crypto';
import type { HostState } from '../types';

/**
 * The main screen's game, kept in localStorage so a reload mid-game picks
 * up where it was, with the same room code and the same players.
 *
 * «افتحوا غرفة» on the game's page (/mafia/setup, where «ابدأوا» on the
 * games page and the home page lands) clears it and opens a fresh room; «استكمال اللعبة السابقة» (/mafia/play)
 * resumes it. Reloading /mafia/play resumes too.
 */

const STORE_KEY = 'sj:mafia:host';

export interface SavedHost {
  state: HostState;
  keys: KeyPairJwk | null;
}

export function loadHost(): SavedHost | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedHost;
    return saved?.state?.code ? saved : null;
  } catch {
    return null;
  }
}

export function saveHost(s: SavedHost): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* private mode: the game still runs, it just will not survive a reload */
  }
}

export function clearHost(): void {
  try {
    window.localStorage.removeItem(STORE_KEY);
  } catch {
    /* ignore */
  }
}

/** A game worth offering to resume: players in it, and not finished. */
export function hasSavedMafiaGame(): boolean {
  const s = loadHost()?.state;
  if (!s || s.phase === 'over') return false;
  return s.phase !== 'lobby' || s.players.length > 0;
}
