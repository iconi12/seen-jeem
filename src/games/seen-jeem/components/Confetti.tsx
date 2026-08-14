import { useMemo } from 'react';
import './game.css';

const COLORS = ['#4B0082', '#6D83E8', '#DDE4FB', '#1FA97A', '#E0A21B', '#DCCBEC'] as const;
const COUNT = 90;

export function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: COUNT }, (_, i) => ({
        id: i,
        left: `${((i * 7.3) % 100).toFixed(2)}%`,
        color: COLORS[i % COLORS.length] as string,
        width: i % 3 ? 9 : 7,
        height: i % 3 ? 14 : 7,
        radius: i % 3 ? 2 : 999,
        duration: `${3 + (i % 5) * 0.6}s`,
        delay: `${((i % 11) * 0.32).toFixed(2)}s`,
      })),
    [],
  );

  return (
    <div className="sj-confetti" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          style={{
            left: p.left,
            width: p.width,
            height: p.height,
            background: p.color,
            borderRadius: p.radius,
            animationDuration: p.duration,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  );
}
