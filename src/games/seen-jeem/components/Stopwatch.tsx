import { ar } from '@platform/lib/arabic';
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
 * Replaces the old countdown ring: there is no deadline any more, so there
 * is nothing for a progress ring to represent and no amber/red thresholds
 * to cross. It just reports how long the question has been open.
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
