import { describe, expect, it, vi } from 'vitest';
import {
  TICK_DURATION_S,
  TICK_FROM_SECONDS,
  scheduleTick,
  tickFrequency,
  BELL_DURATION_S,
  BELL_FUNDAMENTAL_HZ,
  BELL_PARTIALS,
  BELL_PEAK,
  bellScale,
  scheduleBell,
} from './bell';

describe('the bell spec', () => {
  it('is inharmonic — a bell, not an organ', () => {
    // Whole-number ratios are what a string does. The 2.4 and the 5.4 are
    // the reason this sounds like struck metal; if somebody "tidies" them to
    // 2 and 5 the sound changes completely, so it is asserted.
    const ratios = BELL_PARTIALS.map((p) => p.ratio);
    expect(ratios).toContain(2.4);
    expect(ratios).toContain(5.4);
    expect(ratios.some((r) => !Number.isInteger(r) && r > 1)).toBe(true);
  });

  it('has a hum below the strike note', () => {
    expect(BELL_PARTIALS.some((p) => p.ratio < 1)).toBe(true);
  });

  it('lets the high partials die first', () => {
    // Bright at the strike, settling to a hum. Reversed, it swells like a
    // pad instead of ringing.
    const above = BELL_PARTIALS.filter((p) => p.ratio >= 1);
    for (let i = 1; i < above.length; i++) {
      expect(above[i]!.decay).toBeLessThanOrEqual(above[i - 1]!.decay);
    }
  });

  it('keeps every frequency audible and sane', () => {
    for (const p of BELL_PARTIALS) {
      const hz = BELL_FUNDAMENTAL_HZ * p.ratio;
      expect(hz).toBeGreaterThan(100);
      expect(hz).toBeLessThan(18000);
      expect(p.gain).toBeGreaterThan(0);
      expect(p.decay).toBeGreaterThan(0);
    }
  });

  it('is short enough not to run into the next thing that happens', () => {
    expect(BELL_DURATION_S).toBeLessThan(2);
  });
});

describe('bellScale', () => {
  it('scales the partials so their sum cannot clip', () => {
    const sum = BELL_PARTIALS.reduce((t, p) => t + p.gain * bellScale(), 0);
    expect(sum).toBeCloseTo(BELL_PEAK, 5);
    expect(sum).toBeLessThan(1);
  });

  it('survives an empty partial list rather than dividing by zero', () => {
    expect(bellScale([])).toBe(0);
  });
});

/* ── The graph ─────────────────────────────────────────────
   A fake AudioContext, because jsdom has none and because the thing worth
   checking is the SHAPE of what gets built: one oscillator per partial, an
   attack that is a ramp rather than a jump, and every node stopped. */

function fakeCtx() {
  const oscs: {
    type: string;
    frequency: { value: number };
    started: number | null;
    stopped: number | null;
  }[] = [];
  const ramps: { to: number; at: number; kind: string }[] = [];

  const gain = () => ({
    gain: {
      value: 1,
      setValueAtTime: (v: number, at: number) => ramps.push({ to: v, at, kind: 'set' }),
      linearRampToValueAtTime: (v: number, at: number) =>
        ramps.push({ to: v, at, kind: 'linear' }),
      exponentialRampToValueAtTime: (v: number, at: number) =>
        ramps.push({ to: v, at, kind: 'exp' }),
    },
    connect: () => {},
    disconnect: () => {},
  });

  return {
    ctx: {
      currentTime: 0,
      destination: {},
      createGain: gain,
      createOscillator: () => {
        const o = {
          type: 'sine',
          frequency: { value: 0 },
          started: null as number | null,
          stopped: null as number | null,
          connect: () => {},
          disconnect: () => {},
          onended: null as (() => void) | null,
          start(at: number) {
            o.started = at;
          },
          stop(at: number) {
            o.stopped = at;
          },
        };
        oscs.push(o);
        return o;
      },
    } as unknown as AudioContext,
    oscs,
    ramps,
  };
}

describe('scheduleBell', () => {
  it('builds one oscillator per partial, at the right frequencies', () => {
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, oscs } = fakeCtx();
    scheduleBell(ctx, 0);
    expect(oscs).toHaveLength(BELL_PARTIALS.length);
    expect(oscs.map((o) => Math.round(o.frequency.value))).toEqual(
      BELL_PARTIALS.map((p) => Math.round(BELL_FUNDAMENTAL_HZ * p.ratio)),
    );
    vi.unstubAllGlobals();
  });

  it('ramps the attack instead of jumping — six clicks at once is a click', () => {
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, ramps } = fakeCtx();
    scheduleBell(ctx, 0);
    const attacks = ramps.filter((r) => r.kind === 'linear');
    expect(attacks).toHaveLength(BELL_PARTIALS.length);
    for (const a of attacks) {
      expect(a.at).toBeGreaterThan(0);
      expect(a.at).toBeLessThan(0.02);
    }
    vi.unstubAllGlobals();
  });

  it('stops every oscillator, so a long game does not leak nodes', () => {
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, oscs } = fakeCtx();
    scheduleBell(ctx, 0);
    for (const o of oscs) {
      expect(o.started).toBe(0);
      expect(o.stopped).not.toBeNull();
      expect(o.stopped!).toBeLessThan(BELL_DURATION_S + 0.5);
    }
    vi.unstubAllGlobals();
  });

  it('honours a start time in the future', () => {
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, oscs } = fakeCtx();
    scheduleBell(ctx, 5);
    expect(oscs.every((o) => o.started === 5)).toBe(true);
    vi.unstubAllGlobals();
  });
});


/* ── The tick ──────────────────────────────────────────────
   The last five seconds of a countdown, on the main screen only. */

describe('tickFrequency', () => {
  it('has a note for each of the last five seconds', () => {
    for (let n = 1; n <= TICK_FROM_SECONDS; n++) {
      expect(tickFrequency(n)).toBeGreaterThan(0);
    }
  });

  it('rises as the time runs out', () => {
    // Rising rather than constant: a constant tick says time is passing, a
    // rising one says how much is left. Reversed, it would count UP.
    for (let n = TICK_FROM_SECONDS; n > 1; n--) {
      expect(tickFrequency(n - 1)!).toBeGreaterThan(tickFrequency(n)!);
    }
  });

  it('is silent outside the last five', () => {
    expect(tickFrequency(6)).toBeNull();
    expect(tickFrequency(15)).toBeNull();
    // Zero is the moment the clock ends and something else happens; a tick
    // there would land on top of it.
    expect(tickFrequency(0)).toBeNull();
    expect(tickFrequency(-1)).toBeNull();
  });

  it('ignores a fractional second rather than rounding one in', () => {
    expect(tickFrequency(4.5)).toBeNull();
  });

  it('starts where the clock already turns red', () => {
    // One threshold for the eye and the ear. `.hf-clock--last` uses five.
    expect(TICK_FROM_SECONDS).toBe(5);
  });
});

describe('scheduleTick', () => {
  it('is ONE oscillator, against the bell\u2019s six', () => {
    // The two sounds must never be mistaken for each other.
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, oscs } = fakeCtx();
    scheduleTick(ctx, 880, 0);
    expect(oscs).toHaveLength(1);
    expect(oscs[0]!.frequency.value).toBe(880);
    vi.unstubAllGlobals();
  });

  it('is short and dry, so one tick cannot smear into the next', () => {
    // The gap between ticks is a whole second; the sound is a tenth of it.
    expect(TICK_DURATION_S).toBeLessThan(0.2);
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, oscs } = fakeCtx();
    scheduleTick(ctx, 880, 0);
    expect(oscs[0]!.stopped!).toBeLessThan(0.2);
    vi.unstubAllGlobals();
  });

  it('is quieter than the bell — it counts, it does not announce', () => {
    vi.stubGlobal('window', { setTimeout: () => 0 });
    const { ctx, ramps } = fakeCtx();
    scheduleTick(ctx, 880, 0);
    const peak = Math.max(...ramps.filter((r) => r.kind === 'linear').map((r) => r.to));
    expect(peak).toBeLessThan(BELL_PEAK);
    vi.unstubAllGlobals();
  });
});
