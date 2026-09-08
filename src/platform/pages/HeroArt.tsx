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

/* ── السؤال وجوابه ───────────────────────────────────────── */

const VALUES = ['١٠٠', '٣٠٠', '٥٠٠'] as const;

/**
 * The right side is rendered first, which in RTL puts it on the right.
 * ٣٠٠ there and ٥٠٠ on the left are answered.
 */
const ANSWERED: ReadonlySet<string> = new Set(['0-1', '1-2']);

function Side({ side }: { side: 0 | 1 }) {
  return (
    <div className="sjm__side">
      {VALUES.map((value, level) =>
        ANSWERED.has(`${side}-${level}`) ? (
          // Grey with a tick — `.sj-cell--used`, exactly. سين جيم never
          // colours a cell by team; the score card does that.
          <i className="sjm__cell is-used" key={value}>
            <span className="sjm__done">✓</span>
          </i>
        ) : (
          <i className="sjm__cell" key={value}>
            {value}
          </i>
        ),
      )}
    </div>
  );
}

/**
 * ONE category tile, drawn the way the board actually draws it.
 *
 * The picture this replaced was a three-column list of point values under a
 * row of category headers — a different game. It read as one linear ladder
 * and hid the thing that makes this board what it is: a category with its
 * name in the middle and three questions down EACH side, one side per team.
 *
 * One tile rather than the whole board, because the picture has a single
 * job — say what a category looks like — and six tiles said it six times at
 * a sixth of the size each.
 */
export function BoardArt() {
  return (
    <div className="sjm" aria-hidden="true">
      {/* side / name / side — the tile's three grid columns, in that
          order, exactly as `.sj-cat` lays them out. */}
      <div className="sjm__tile">
        <Side side={0} />
        <span className="sjm__name">فطنة</span>
        <Side side={1} />
      </div>
    </div>
  );
}

/* ── حروف ────────────────────────────────────────────────── */

// The board shows 25 of the 28 letters, so the artwork deals 25 too. A fixed
// stride rather than the alphabet in order: 28 and 9 are coprime, so the
// first 25 steps are all distinct and the result looks dealt, not sorted.
const DEALT = Array.from(
  { length: HEX_COUNT },
  (_, i) => PLAYABLE_LETTERS[(i * 9) % PLAYABLE_LETTERS.length]!,
);

/**
 * Four letters are placed by hand so the claimed cells can be ف ط for
 * الأخضر and ن ه for البرتقالي — and ف is not in the dealt 25 at all, so
 * without this it could not be claimed.
 *
 * The board is five rows of five, each row running right to left:
 * indexes 5..9 are the second row and 10..14 the third, 15..19 the fourth.
 */
const PLACED: Record<number, string> = { 7: 'ف', 12: 'ط', 15: 'ن', 16: 'ه' };

/**
 * الأخضر joins TOP to BOTTOM and البرتقالي joins RIGHT to LEFT — the board
 * paints those edges. So the claims run the same way: ف above ط is one step
 * down, ن beside ه is one step across. A picture that illustrates a game
 * and contradicts its rules in the same breath is worse than no picture.
 *
 * Deliberately not a win: three of the five each team needs. A finished
 * board on a landing page gives away the ending of a game nobody has
 * played yet.
 */
const CLAIMED: Record<number, Team> = { 7: 'A', 12: 'A', 15: 'B', 16: 'B' };

const ART_LETTERS = (() => {
  const out: (string | null)[] = Array.from({ length: HEX_COUNT }, () => null);
  const used = new Set(Object.values(PLACED));
  for (const [i, letter] of Object.entries(PLACED)) out[Number(i)] = letter;

  // Keep every other letter where the deal put it; only the slots whose
  // letter has just been used elsewhere need refilling.
  const gaps: number[] = [];
  for (let i = 0; i < HEX_COUNT; i++) {
    if (out[i]) continue;
    const dealt = DEALT[i]!;
    if (used.has(dealt)) gaps.push(i);
    else {
      out[i] = dealt;
      used.add(dealt);
    }
  }
  const spare = PLAYABLE_LETTERS.filter((l) => !used.has(l));
  for (const i of gaps) out[i] = spare.shift() ?? DEALT[i]!;
  return out as string[];
})();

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

/* ── The hero: the two boards as cards on a table ────────── */

/**
 * حروف in front and to the left, السؤال وجوابه behind it and up to the
 * right, each leaning the other way.
 *
 * In RTL the first child of the row lands on the RIGHT, so السؤال وجوابه is
 * first and حروف is pulled back over it by a negative margin. A negative
 * margin rather than a transform: a transform leaves the row reserving the
 * full width of both cards, and the pair ends up off-centre under a centred
 * headline.
 */
export function HeroArt() {
  return (
    <div className="screens">
      <figure className="screen screen--sj">
        <div className="screen__glass">
          <BoardArt />
        </div>
      </figure>
      <figure className="screen screen--hf">
        <div className="screen__glass">
          <HexArt />
        </div>
      </figure>
    </div>
  );
}

/* ── The picker used by the games section ─────────────────── */

export function GameArt({ gameId }: { gameId: string }) {
  if (gameId === 'huroof') return <HexArt />;
  return <BoardArt />;
}
