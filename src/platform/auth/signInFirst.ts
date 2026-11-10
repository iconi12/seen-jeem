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

/**
 * Drafts taken back during this render, kept for a moment. React in
 * development runs a component's setup twice; without this the first run
 * took the draft and the second found nothing.
 */
const justTaken = new Map<string, unknown>();

/** Takes the kept choices back (once per page visit). */
export function takeDraft<T>(key: string): T | null {
  if (justTaken.has(key)) return justTaken.get(key) as T | null;
  let value: T | null = null;
  try {
    const raw = window.sessionStorage.getItem(`sj:draft:${key}`);
    if (raw) {
      window.sessionStorage.removeItem(`sj:draft:${key}`);
      value = JSON.parse(raw) as T;
    }
  } catch {
    value = null;
  }
  justTaken.set(key, value);
  // Not window.setTimeout: this also runs when the page is drawn at build
  // time (scripts/prerender.mjs), where there is no window.
  setTimeout(() => justTaken.delete(key), 0);
  return value;
}
