import type { ReactNode } from 'react';
import './Stat.css';

/**
 * A headline number and its label.
 *
 * Deliberately not a chart. A handful of standalone figures is a KPI row —
 * turning "٣ أقسام" into a one-bar bar chart spends a whole plot on a number
 * the reader could have just read.
 *
 * `tone` is a *status*, not decoration: it marks a number that means something
 * is wrong, and it always ships with the words beside it rather than relying
 * on the colour to carry the meaning on its own.
 */
export function Stat({
  label,
  value,
  hint,
  tone = 'plain',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'plain' | 'good' | 'bad';
}) {
  return (
    <div className={`astat astat--${tone}`}>
      <span className="astat__label">{label}</span>
      <span className="astat__value">{value}</span>
      {hint && <span className="astat__hint">{hint}</span>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="astats">{children}</div>;
}
