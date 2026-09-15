/**
 * The bell — synthesised, not a file.
 *
 * Three devices ring at the same instant when somebody buzzes: the phone
 * that pressed, the main screen, and the host's phone. The sound is what
 * tells a noisy room that the race is over, before anybody has read a name
 * off a screen.
 *
 * WHY NOT AN MP3. A struck bell is five decaying sine partials, which is
 * about thirty lines here — against an asset to host, a fetch that can fail
 * on a hotel wifi in the middle of a game, a licence to keep track of, and a
 * file that would have to be cached before the first ring to be any use. The
 * synthesised one is ready the moment the page is.
 *
 * WHY THE PARTIALS ARE NOT HARMONIC. A bell is not a string. Its overtones
 * sit at ratios like 2.4 and 5.4 of the fundamental rather than 2 and 3, and
 * it is precisely that inharmonicity that makes metal sound like metal
 * instead of like an organ. The numbers below are the classic ones for a
 * struck bell, rounded.
 *
 * AUTOPLAY. A browser will not make a sound until the user has interacted
 * with that page. The player's phone has a press to its name, but the main
 * screen and the host's phone can sit untouched right up to the first ring —
 * so `primeBell` is wired to the first interaction of any kind on the page,
 * and `bellBlocked` lets a screen say so and offer a tap.
 */

/** One partial of the strike: a ratio of the fundamental, and how it fades. */
export interface BellPartial {
  /** Multiple of the fundamental frequency. */
  ratio: number;
  /** Peak gain, before the sum is scaled to stay under 1. */
  gain: number;
  /** Seconds from strike to silence. Higher partials die first. */
  decay: number;
}

export const BELL_FUNDAMENTAL_HZ = 660;

/**
 * The strike. Ordered low to high, and the decays shorten as they climb —
 * that ordering IS the sound: a bell starts bright and clangy and settles
 * into a hum. Reverse it and you get something like a synth pad.
 */
export const BELL_PARTIALS: readonly BellPartial[] = [
  { ratio: 0.5, gain: 0.22, decay: 1.5 }, // the hum, under the strike note
  { ratio: 1.0, gain: 1.0, decay: 1.2 },
  { ratio: 2.0, gain: 0.5, decay: 0.8 },
  { ratio: 2.4, gain: 0.45, decay: 0.6 }, // the inharmonic one; the "clang"
  { ratio: 3.0, gain: 0.25, decay: 0.4 },
  { ratio: 5.4, gain: 0.14, decay: 0.22 },
];

/** How long the whole thing lasts — the longest partial. */
export const BELL_DURATION_S = BELL_PARTIALS.reduce((m, p) => Math.max(m, p.decay), 0);

/** Peak output, so the sum of the partials cannot clip. */
export const BELL_PEAK = 0.5;

/** The scale that keeps the sum of the partials under `BELL_PEAK`. */
export function bellScale(partials: readonly BellPartial[] = BELL_PARTIALS): number {
  const total = partials.reduce((sum, p) => sum + p.gain, 0);
  return total === 0 ? 0 : BELL_PEAK / total;
}

type Ctx = AudioContext;

let ctx: Ctx | null = null;
let blocked = true;

function AudioCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Everyone who wants to know when sound becomes available, or stops being. */
const watchers = new Set<(blocked: boolean) => void>();

/**
 * The truth, read from the context and nothing else.
 *
 * `blocked` below is only a record of what the watchers were last told.
 * Deriving the truth from it as well was a loop that could never open: the
 * check said "blocked if the flag says blocked", so the flag started true
 * and stayed true while the sound worked perfectly and every screen went on
 * offering to turn it on.
 */
function reallyBlocked(): boolean {
  return ctx === null || ctx.state !== 'running';
}

function announce(): void {
  const now = reallyBlocked();
  if (now === blocked) return;
  blocked = now;
  for (const w of watchers) w(now);
}

/** Subscribe to the blocked/unblocked state. Returns an unsubscribe. */
export function watchBell(cb: (blocked: boolean) => void): () => void {
  watchers.add(cb);
  return () => watchers.delete(cb);
}

/**
 * Get the context, building it if this is the first call.
 *
 * Does NOT wait for a suspended context to wake — `playBell` needs one
 * synchronously, and a bell that arrives a tick late is a bell that arrives
 * after the thing it was announcing.
 */
function ensureCtx(): Ctx | null {
  const Ctor = AudioCtor();
  if (!Ctor) return null;
  try {
    if (!ctx) {
      ctx = new Ctor();
      // The browser can suspend and resume on its own — a tab going to the
      // background and coming back is the common one — so follow the real
      // state rather than remembering what it was when we asked.
      ctx.addEventListener?.('statechange', announce);
    }
    return ctx;
  } catch {
    // Some embedded browsers refuse to construct one at all.
    return null;
  }
}

/**
 * Make the audio context, or wake a suspended one.
 *
 * ASYNCHRONOUS, and that is the point: `resume()` returns a promise, and
 * reading `ctx.state` on the line after calling it reads the state from
 * BEFORE it resumed. Doing that is what left the "turn the sound on" chip
 * on screen after it had been tapped and the sound was already working.
 *
 * Safe to call on every interaction — it does nothing once running.
 */
export async function primeBell(): Promise<boolean> {
  const audio = ensureCtx();
  if (!audio) return false;
  try {
    if (audio.state === 'suspended') await audio.resume();
  } catch {
    /* a refusal is just silence */
  }
  announce();
  return !bellBlocked();
}

/** Whether a ring would currently be silent. */
export function bellBlocked(): boolean {
  return reallyBlocked();
}

/**
 * Build the strike on an existing context. Separated from `playBell` so the
 * graph can be built against a test context without touching module state.
 */
export function scheduleBell(audio: Ctx, at: number = audio.currentTime): void {
  const scale = bellScale();
  const out = audio.createGain();
  out.gain.value = 1;
  out.connect(audio.destination);

  for (const p of BELL_PARTIALS) {
    const osc = audio.createOscillator();
    const g = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = BELL_FUNDAMENTAL_HZ * p.ratio;

    // A 4ms attack rather than none: a gain that jumps from 0 to full in one
    // sample is a click, and six of them at once is a click loud enough to
    // hear over the bell it is supposed to start.
    const peak = p.gain * scale;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.004);
    // Exponential, because that is how a struck object actually decays and
    // because a linear fade audibly "switches off" at the end.
    g.gain.exponentialRampToValueAtTime(0.0001, at + p.decay);

    osc.connect(g);
    g.connect(out);
    osc.start(at);
    osc.stop(at + p.decay + 0.02);
    // Let the graph go as soon as it has finished sounding. A game runs for
    // an hour; leaking six nodes a ring adds up.
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        /* already gone */
      }
    };
  }

  window.setTimeout(() => {
    try {
      out.disconnect();
    } catch {
      /* already gone */
    }
  }, (BELL_DURATION_S + 0.2) * 1000);
}

/* ══════════════════════════════════════════════════════════════
   The tick — the last five seconds of a countdown.
   ══════════════════════════════════════════════════════════════ */

/**
 * One note per remaining second, rising as the time runs out.
 *
 * Rising rather than constant, because a constant tick tells a room that
 * time is passing and a rising one tells them how much is left — which is
 * the only thing anybody needs to know at four seconds. The steps are
 * roughly a whole tone apart so the climb is obvious across a noisy room
 * rather than a difference you have to concentrate to hear.
 *
 * Five is where it starts because five is where the clock already turns
 * red. One threshold for the eye and the ear, not two.
 */
export const TICK_FROM_SECONDS = 5;

const TICK_HZ: Readonly<Record<number, number>> = {
  5: 880,
  4: 988,
  3: 1109,
  2: 1245,
  1: 1397,
};

/** The note for a given count, or null when this second is not a tick. */
export function tickFrequency(secondsLeft: number): number | null {
  if (!Number.isInteger(secondsLeft)) return null;
  return TICK_HZ[secondsLeft] ?? null;
}

/**
 * Short and dry — 90ms with an almost instant decay.
 *
 * Deliberately ONE oscillator against the bell's six: the two sounds must
 * never be mistaken for each other, and a tick that rings is a tick that
 * smears into the next one.
 */
export const TICK_DURATION_S = 0.09;

export function scheduleTick(audio: Ctx, hz: number, at: number = audio.currentTime): void {
  const osc = audio.createOscillator();
  const g = audio.createGain();
  // Triangle, not sine: a little edge carries over a room talking, and it
  // is still nothing like the bell.
  osc.type = 'triangle';
  osc.frequency.value = hz;

  // Quieter than the bell by design. The bell announces; the tick counts.
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(0.16, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, at + TICK_DURATION_S);

  osc.connect(g);
  g.connect(audio.destination);
  osc.start(at);
  osc.stop(at + TICK_DURATION_S + 0.02);
  osc.onended = () => {
    try {
      osc.disconnect();
      g.disconnect();
    } catch {
      /* already gone */
    }
  };
}

/**
 * Tick for `secondsLeft`, if that second has one.
 *
 * Returns false and makes no sound for anything outside the last five —
 * the caller does not have to know where the threshold is.
 */
export function playTick(secondsLeft: number): boolean {
  const hz = tickFrequency(secondsLeft);
  if (hz === null) return false;

  const audio = ensureCtx();
  if (audio && audio.state === 'suspended') void primeBell();
  const played = !!audio && audio.state === 'running';
  if (played) {
    try {
      scheduleTick(audio, hz);
    } catch {
      document.dispatchEvent(
        new CustomEvent('hf:tick', { detail: { second: secondsLeft, hz, played: false } }),
      );
      return false;
    }
  }
  document.dispatchEvent(
    new CustomEvent('hf:tick', { detail: { second: secondsLeft, hz, played } }),
  );
  return played;
}

/**
 * Ring it.
 *
 * Never throws and never blocks: a missing or blocked audio context means a
 * silent game, not a broken one. Also fires a `hf:bell` event on the
 * document — the room's screens have nothing to do with it, but it is what
 * makes "did it actually ring" answerable from outside.
 */
export function playBell(): boolean {
  const audio = ensureCtx();
  // Kick a suspended context awake for NEXT time, but do not wait for it —
  // this ring is either possible now or it is not.
  if (audio && audio.state === 'suspended') void primeBell();
  if (!audio || audio.state !== 'running') {
    document.dispatchEvent(new CustomEvent('hf:bell', { detail: { played: false } }));
    return false;
  }
  try {
    scheduleBell(audio);
    document.dispatchEvent(new CustomEvent('hf:bell', { detail: { played: true } }));
    return true;
  } catch {
    document.dispatchEvent(new CustomEvent('hf:bell', { detail: { played: false } }));
    return false;
  }
}

/** Test seam — forget the context so a fresh one is built. */
export function resetBell(): void {
  try {
    void ctx?.close();
  } catch {
    /* ignore */
  }
  ctx = null;
  blocked = true;
}
