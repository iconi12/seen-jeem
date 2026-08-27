import { describe, expect, it, vi } from 'vitest';
import { retryFinish } from './finishRetry';

/** No real sleeping — the delays are the point of the retry, not of the test. */
const nowait = () => Promise.resolve();

describe('retryFinish', () => {
  it('calls once when the call works', async () => {
    const call = vi.fn().mockResolvedValue(undefined);
    const r = await retryFinish(call, { wait: nowait });
    expect(r).toEqual({ ok: true, attempts: 1 });
    expect(call).toHaveBeenCalledTimes(1);
  });

  // The case that matters: a flaky network must not cost the room its
  // expiry just because the first attempt landed badly.
  it('survives a call that fails twice and then works', async () => {
    let n = 0;
    const call = vi.fn(async () => {
      if (++n < 3) throw new Error('boom');
    });
    const r = await retryFinish(call, { wait: nowait });
    expect(r).toEqual({ ok: true, attempts: 3 });
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last try and reports failure', async () => {
    const call = vi.fn().mockRejectedValue(new Error('always'));
    const warn = vi.fn();
    const r = await retryFinish(call, { wait: nowait, warn });
    expect(r).toEqual({ ok: false, attempts: 3 });
    expect(call).toHaveBeenCalledTimes(3);
  });

  // A silent failure here is exactly what this replaced. If the warning
  // ever goes away, so does the only trace that a room never expired.
  it('says what the failure cost, not just that it failed', async () => {
    const warn = vi.fn();
    await retryFinish(() => Promise.reject(new Error('nope')), { wait: nowait, warn });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('may not have expired');
  });

  it('does not warn when the call eventually works', async () => {
    let n = 0;
    const warn = vi.fn();
    await retryFinish(
      async () => {
        if (++n < 2) throw new Error('once');
      },
      { wait: nowait, warn },
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('backs off further on each attempt', async () => {
    const waits: number[] = [];
    await retryFinish(() => Promise.reject(new Error('x')), {
      delayMs: 100,
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
      warn: () => {},
    });
    // Two waits for three tries — the last failure is not followed by one.
    expect(waits).toEqual([100, 200]);
  });

  it('never throws, whatever the call does', async () => {
    await expect(
      retryFinish(
        () => {
          throw new Error('synchronous');
        },
        { wait: nowait, warn: () => {} },
      ),
    ).resolves.toEqual({ ok: false, attempts: 3 });
  });

  it('reports failure rather than success when asked for no tries at all', async () => {
    const call = vi.fn();
    const r = await retryFinish(call, { tries: 0, wait: nowait });
    expect(r.ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
  });
});
