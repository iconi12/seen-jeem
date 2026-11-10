import { mediaUrl } from './images';
/**
 * Fetching pictures before they are needed, so a screen opens with them
 * already there instead of popping in.
 *
 * Each picture is requested exactly the way the page will later ask for it
 * (`referrerPolicy="no-referrer"`, like QuestionImage and CategoryImage),
 * so the browser serves the page from the copy it already has. A broken
 * link fails here quietly, as it would on screen.
 */

/**
 * The images being loaded or loaded, kept so the browser does not drop a
 * request half-way when nothing else refers to it. Capped, oldest first.
 */
const held = new Map<string, HTMLImageElement>();
const MAX_HELD = 600;

export type Priority = 'high' | 'low' | 'auto';

/** Starts loading these pictures; already-requested ones are skipped. */
export function preloadImages(
  urls: readonly (string | null | undefined)[],
  priority: Priority = 'auto',
): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const stored of urls) {
    // The same address the page will show (lib/images.ts), or the preload
    // would fetch a file nothing then uses.
    const url = mediaUrl(stored);
    if (!url || held.has(url)) continue;
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = priority;
    img.src = url;
    held.set(url, img);
    if (held.size > MAX_HELD) {
      const oldest = held.keys().next().value;
      if (oldest) held.delete(oldest);
    }
  }
}

/**
 * Whether background downloads are welcome: not when the visitor has asked
 * their browser to save data, and not on a very slow connection. Loading
 * for a game that has started ignores this — those pictures are needed.
 */
export function backgroundAllowed(): boolean {
  const c = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!c) return true;
  return !c.saveData && c.effectiveType !== 'slow-2g' && c.effectiveType !== '2g';
}

/** Runs once the browser is idle, so it never slows the page being opened. */
export function whenIdle(fn: () => void, timeout = 2500): void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout });
  else window.setTimeout(fn, 1200);
}
