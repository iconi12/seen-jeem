/**
 * Namespaced, fail-safe localStorage helpers.
 *
 * Keys are scoped per game (`sj:<gameId>:<key>`) so adding a second game to the
 * platform can never collide with Seen Jeem's saved state.
 */

const PREFIX = 'sj';

function key(gameId: string, name: string): string {
  return `${PREFIX}:${gameId}:${name}`;
}

function available(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.localStorage;
  } catch {
    return false;
  }
}

export function load<T>(gameId: string, name: string): T | null {
  if (!available()) return null;
  try {
    const raw = window.localStorage.getItem(key(gameId, name));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function save<T>(gameId: string, name: string, value: T): void {
  if (!available()) return;
  try {
    window.localStorage.setItem(key(gameId, name), JSON.stringify(value));
  } catch {
    /* quota exceeded or private mode — losing the save is acceptable */
  }
}

export function clear(gameId: string, name: string): void {
  if (!available()) return;
  try {
    window.localStorage.removeItem(key(gameId, name));
  } catch {
    /* ignore */
  }
}
