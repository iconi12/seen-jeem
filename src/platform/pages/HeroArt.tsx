import { HexBoard } from '@games/huroof/components/HexBoard';
import { cellsFromLetters } from '@games/huroof/lib/bank';
import { HEX_COUNT, PLAYABLE_LETTERS } from '@games/huroof/lib/letters';
import type { Team } from '@games/huroof/types';
import '@games/huroof/components/game.css';

/**
 * Landing-page artwork: a miniature of each game's real board.
 *
 * Every size inside these is expressed in `em`, and the only pixel value is
 * the `font-size` on the outer element. That is the whole responsive
 * strategy: a phone gets the same picture at a smaller scale rather than a
 * rearranged one with re-tuned paddings at a breakpoint.
 */

/* ── سين جيم ─────────────────────────────────────────────── */

const VALUES = ['١٠٠', '١٠٠', '٣٠٠', '٣٠٠', '٥٠٠', '٥٠٠'];

/**
 * @param rows how much of the board to show. The hero wants the whole thing;
 *        a game card only needs enough to be recognisable.
 */
export function BoardArt({ rows = VALUES.length }: { rows?: number }) {
  return (
    <div className="boardart" aria-hidden="true">
      <div className="boardart__row boardart__row--head">
        {['تاريخ', 'علوم', 'رياضة'].map((c) => (
          <span className="boardart__head" key={c}>
            {c}
          </span>
        ))}
      </div>
      {VALUES.slice(0, rows).map((v, row) => (
        <div className="boardart__row" key={row}>
          {[0, 1, 2].map((col) => {
            const used = (row + col) % 5 === 1;
            return (
              <span className={`boardart__cell${used ? ' is-used' : ''}`} key={col}>
                {used ? '✓' : v}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ── حروف ────────────────────────────────────────────────── */

// The board shows 25 of the 28 letters, so the artwork deals 25 too. A fixed
// stride rather than the alphabet in order: 28 and 9 are coprime, so the
// first 25 steps are all distinct and the result looks dealt, not sorted.
const ART_LETTERS = Array.from(
  { length: HEX_COUNT },
  (_, i) => PLAYABLE_LETTERS[(i * 9) % PLAYABLE_LETTERS.length]!,
);

// Part-way through, and deliberately not a win: الأخضر holds three of the five
// rows it needs, البرتقالي three of the five columns. A finished board on a
// landing page gives away the ending of a game nobody has played yet.
const CLAIMED: Record<number, Team> = {
  2: 'A',
  7: 'A',
  12: 'A',
  15: 'B',
  16: 'B',
  23: 'B',
};

const HUROOF_CELLS = cellsFromLetters(ART_LETTERS).map((cell, i) => ({
  ...cell,
  owner: CLAIMED[i] ?? null,
}));

/** The real board component, with a real board — so the art cannot drift. */
export function HexArt() {
  return (
    <div className="hexart" aria-hidden="true">
      <HexBoard cells={HUROOF_CELLS} interactive={false} />
    </div>
  );
}

/* ── The hero: both boards, stacked like cards on a table ── */

/**
 * حروف sits in front and to the left, سين جيم behind it to the right. The
 * two are offset far enough that the back card keeps its header row and
 * most of its cells — an overlap that hides the card behind it reads as a
 * rendering bug rather than as a deck.
 */
export function HeroArt() {
  return (
    <div className="heroart">
      <BoardArt />
      <HexArt />
    </div>
  );
}

/* ── The picker used by the games section ─────────────────── */

export function GameArt({ gameId }: { gameId: string }) {
  if (gameId === 'huroof') return <HexArt />;
  // A shorter crop than the hero's, so the page does not show the same
  // picture twice at the same size.
  return <BoardArt rows={3} />;
}
