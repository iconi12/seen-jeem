import { ar } from '@platform/lib/arabic';
import type { TimerStage } from '../types';
import './game.css';

/** mm:ss, zero-padded, in Arabic-Indic digits to match the rest of the UI. */
export function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ar(pad(minutes))}:${ar(pad(seconds))}`;
}

/**
 * Counts up from 00:00 with no limit.
 *
 * What «بلا وقت» shows. There is no deadline, so there is nothing for a
 * progress ring to represent and no thresholds to cross — it just reports
 * how long the question has been open.
 */
export function Stopwatch({ elapsed }: { elapsed: number }) {
  return (
    <div className="sj-stopwatch" role="timer" aria-live="off">
      <span className="sj-stopwatch__value" dir="ltr">
        {formatElapsed(elapsed)}
      </span>
    </div>
  );
}

/** Amber at ten seconds, red at five — and red for the whole steal. */
export function urgencyClass(remaining: number, stage: TimerStage): string {
  if (stage === 'over') return 'sj-stopwatch--out';
  if (stage === 'steal') return 'sj-stopwatch--steal';
  if (remaining <= 5) return 'sj-stopwatch--danger';
  if (remaining <= 10) return 'sj-stopwatch--warn';
  return '';
}

/**
 * Counts down to 00:00.
 *
 * `aria-live` stays off for the same reason the stopwatch's does: a screen
 * reader announcing every second would talk over the question. The moment
 * that actually matters — the clock running out — is announced by the red
 * card, which is an alert.
 */
export function Countdown({ remaining, stage }: { remaining: number; stage: TimerStage }) {
  const classes = ['sj-stopwatch', 'sj-stopwatch--count', urgencyClass(remaining, stage)]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} role="timer" aria-live="off">
      <span className="sj-stopwatch__value" dir="ltr">
        {formatElapsed(Math.max(0, remaining))}
      </span>
    </div>
  );
}
