/**
 * Retrying the end-of-match call.
 *
 * `huroof_finish` is what EXPIRES THE ROOM, so a lost call leaves a
 * photographed QR code working indefinitely and leaves the match counted
 * as still in progress. It used to be `.catch(() => {})`, on the
 * reasoning that a failure is worth nothing to the people in the room —
 * true of the failure, not true of its consequences.
 *
 * So it retries, quietly. Nothing here may interrupt the room: no screen
 * changes, no message, no throw. The only visible trace of a call that
 * never lands is a console warning naming what it cost.
 *
 * Lives in its own file so the loop that ships is the loop under test.
 */

export interface FinishRetryResult {
  /** True when the call eventually landed. */
  ok: boolean;
  /** How many times it was attempted. */
  attempts: number;
}

export interface FinishRetryOptions {
  /** Attempts in total, including the first. */
  tries?: number;
  /** Base delay; attempt n waits `delayMs * n`. */
  delayMs?: number;
  /** Injectable so a test does not actually sleep. */
  wait?: (ms: number) => Promise<void>;
  /** Injectable so a test can read what was reported. */
  warn?: (message: string, error: unknown) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function retryFinish(
  call: () => Promise<unknown>,
  opts: FinishRetryOptions = {},
): Promise<FinishRetryResult> {
  const tries = opts.tries ?? 3;
  const delayMs = opts.delayMs ?? 800;
  const wait = opts.wait ?? sleep;
  const warn =
    opts.warn ?? ((m: string, e: unknown) => console.warn(m, e));

  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      await call();
      return { ok: true, attempts: attempt };
    } catch (err) {
      if (attempt === tries) {
        warn('huroof_finish failed; the room may not have expired', err);
        return { ok: false, attempts: attempt };
      }
      await wait(delayMs * attempt);
    }
  }

  // Unreachable while tries >= 1, and a guard rather than a cast: `tries: 0`
  // must not silently report success on a call that never happened.
  return { ok: false, attempts: 0 };
}
