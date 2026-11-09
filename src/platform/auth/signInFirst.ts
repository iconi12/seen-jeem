import type { NavigateFunction } from 'react-router-dom';

/**
 * Browsing and setting a game up need no account; starting one does. A
 * start button calls this when nobody is signed in: it remembers the
 * screen's choices (so nothing has to be picked again), sends the player
 * to sign in, and sign-in brings them back to `from`.
 */
export function signInFirst(navigate: NavigateFunction, from: string): void {
  navigate('/signin', { state: { from } });
}

/** A setup screen's choices, kept for the trip through sign-in. */
export function stashDraft(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(`sj:draft:${key}`, JSON.stringify(value));
  } catch {
    /* private mode: they pick again, nothing worse */
  }
}

/** Takes the kept choices back (once). */
export function takeDraft<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(`sj:draft:${key}`);
    if (!raw) return null;
    window.sessionStorage.removeItem(`sj:draft:${key}`);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
