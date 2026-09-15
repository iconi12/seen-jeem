import { useCallback, useEffect, useRef, useState } from 'react';
import { bellBlocked, playBell, playTick, primeBell, watchBell } from './bell';

/**
 * The bell, wired to a screen.
 *
 * Two jobs, and the second is the awkward one:
 *
 *   • ring when a buzz lands, and ring ONCE — the room channel republishes
 *     the whole snapshot on every change, so "somebody has buzzed" is true
 *     for as long as the ring stands. Ringing on the state rather than on
 *     the transition into it would chime every second until the host
 *     awarded.
 *
 *   • get permission. A browser stays silent until the page has been
 *     interacted with. The player's phone has a press to its name, but the
 *     main screen and the host's phone can sit untouched right up to the
 *     first ring, so any interaction at all is used to wake the audio.
 */
export function useBell(): { blocked: boolean; prime: () => void } {
  const [blocked, setBlocked] = useState(true);

  const prime = useCallback(() => {
    // Await it: `resume()` is a promise, and reading the state on the next
    // line reads the state from before the resume.
    void primeBell().then((ok) => setBlocked(!ok));
  }, []);

  useEffect(() => {
    // Follow the context itself as well, so the chip clears no matter which
    // interaction woke the sound — including the document-level one below,
    // which never goes through `prime`'s promise.
    setBlocked(bellBlocked());
    return watchBell(setBlocked);
  }, []);

  useEffect(() => {
    // `pointerdown` and `keydown`, not `click`: a tap that turns into a
    // scroll never becomes a click, and on the main screen — which is a
    // television somebody is scrolling with a trackpad — that can be every
    // interaction there is.
    const on = () => prime();
    document.addEventListener('pointerdown', on, { passive: true });
    document.addEventListener('keydown', on);
    // Try immediately too: on a page reached by a router the browser often
    // still counts the click that navigated here.
    prime();
    return () => {
      document.removeEventListener('pointerdown', on);
      document.removeEventListener('keydown', on);
    };
  }, [prime]);

  return { blocked, prime };
}

/**
 * Ring once, on the edge into a ring — not while one stands.
 *
 * `key` is whatever identifies THIS ring: the id of whoever buzzed. Null
 * means no ring. A new non-null key rings; the same key repeated does not,
 * which is what makes this safe to call from a render driven by a snapshot
 * that arrives several times a second.
 */
export function useBellOn(key: string | null, enabled = true): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (key === null) {
      // Back to silence: arm for the next one.
      last.current = null;
      return;
    }
    if (last.current === key) return;
    last.current = key;
    if (enabled) playBell();
  }, [key, enabled]);
}


/**
 * Tick down the last seconds of a countdown.
 *
 * `secondsLeft` is null when nothing is counting. Fires once per whole
 * second and only on the way DOWN: the clock is recomputed four times a
 * second, so ticking on the value rather than on the change would be four
 * ticks a second, and a countdown that is restarted must not tick its way
 * back up.
 *
 * MAIN SCREEN ONLY. The room looks at one screen and the clock is on it;
 * a tick on every phone as well would be six devices counting slightly out
 * of step with each other, which is worse than silence.
 */
export function useTickOn(secondsLeft: number | null): void {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (secondsLeft === null) {
      last.current = null;
      return;
    }
    const before = last.current;
    last.current = secondsLeft;
    // Only downward, and only on a change. A fresh clock (null → 15) is a
    // change but not a count down to anything.
    if (before === null || secondsLeft >= before) return;
    playTick(secondsLeft);
  }, [secondsLeft]);
}
