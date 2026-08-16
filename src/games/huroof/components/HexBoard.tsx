import { hexPoints, layout } from '../lib/hex';
import type { Cell } from '../types';

const RADIUS = 46;
/** Room for the four coloured edge bars. */
const PAD = 18;

/**
 * The board, as one SVG.
 *
 * The four edges are painted rather than captioned: green along the top and
 * bottom because الأخضر joins those, orange down both sides for البرتقالي.
 * A legend would say the same thing in words nobody reads mid-game.
 *
 * SVG rather than CSS shapes because a hexagon needs a real polygon for the
 * hit area too — with clip-path the corners stay clickable and neighbouring
 * hexagons steal each other's taps.
 */
export function HexBoard({
  cells,
  active,
  onPick,
  interactive = true,
}: {
  cells: readonly Cell[];
  active?: number | null;
  onPick?: (index: number) => void;
  interactive?: boolean;
}) {
  const l = layout(RADIUS);
  const W = l.width + PAD * 2;
  const H = l.height + PAD * 2;
  const bar = PAD * 0.45;

  return (
    <svg
      className="hf-board"
      viewBox={`0 0 ${W} ${H}`}
      role={interactive ? 'group' : 'img'}
      aria-label="لوحة الحروف"
    >
      <g className="hf-edge hf-edge--a" aria-hidden="true">
        <rect x={PAD} y={0} width={l.width} height={bar} rx={bar / 2} />
        <rect x={PAD} y={H - bar} width={l.width} height={bar} rx={bar / 2} />
      </g>
      <g className="hf-edge hf-edge--b" aria-hidden="true">
        <rect x={0} y={PAD} width={bar} height={l.height} rx={bar / 2} />
        <rect x={W - bar} y={PAD} width={bar} height={l.height} rx={bar / 2} />
      </g>

      {cells.map((cell, i) => {
        const p = l.centres[i]!;
        const cx = p.x + PAD;
        const cy = p.y + PAD;
        const owned = cell.owner ? ` hf-hex--${cell.owner === 'A' ? 'a' : 'b'}` : '';
        const isActive = active === i ? ' hf-hex--active' : '';
        const clickable = interactive && !cell.owner && onPick;

        return (
          <g
            key={`${cell.c},${cell.r}`}
            className={`hf-hex${owned}${isActive}${clickable ? ' hf-hex--open' : ''}`}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={
              cell.owner
                ? `${cell.letter} — ${cell.owner === 'A' ? 'للأخضر' : 'للبرتقالي'}`
                : `الحرف ${cell.letter}`
            }
            onClick={clickable ? () => onPick(i) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPick(i);
                    }
                  }
                : undefined
            }
          >
            <polygon points={hexPoints(cx, cy, RADIUS - 3)} />
            <text x={cx} y={cy} dominantBaseline="central" textAnchor="middle">
              {cell.letter}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
