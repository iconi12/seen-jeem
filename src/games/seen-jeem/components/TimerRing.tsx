import { ar } from '@platform/lib/arabic';
import './game.css';

export function timerColor(secondsLeft: number): string {
  if (secondsLeft <= 5) return 'var(--danger)';
  if (secondsLeft <= 15) return 'var(--warn)';
  return 'var(--btn)';
}

export function TimerRing({ secondsLeft, total }: { secondsLeft: number; total: number }) {
  const pct = total > 0 ? Math.max(0, Math.min(1, secondsLeft / total)) * 100 : 0;
  const color = timerColor(secondsLeft);

  return (
    <div
      className="sj-ring"
      style={{
        background: `conic-gradient(${color} 0 ${pct}%, var(--btn-soft) ${pct}% 100%)`,
      }}
      role="timer"
      aria-live="off"
      aria-label={`الوقت المتبقّي ${secondsLeft} ثانية`}
    >
      <div className="sj-ring__inner">
        <span className="sj-ring__value" style={{ color }}>
          {ar(secondsLeft)}
        </span>
      </div>
    </div>
  );
}
