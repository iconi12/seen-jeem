import './GameVisual.css';

/**
 * The small picture at the top of each game card, on the landing page and
 * the games picker: a 3×3 slice of the quiz board, and the 5×5 letters
 * honeycomb. Decorative only — the card's text says what the game is.
 */

const VALUES = ['100', '300', '500'] as const;

function QuizVisual() {
  return (
    <div className="gv-quiz">
      {[0, 1, 2].flatMap((r) =>
        VALUES.map((v, c) => (
          <i key={`${r}-${c}`} className={`gv-quiz__cell${r === 1 && c === 1 ? ' is-on' : ''}`}>
            {v}
          </i>
        )),
      )}
    </div>
  );
}

const LETTERS = 'ارغيذعوفظبخجطحضنهصلثشكتسق'.split('');

function LettersVisual() {
  const rows = [0, 1, 2, 3, 4].map((r) => LETTERS.slice(r * 5, r * 5 + 5));
  return (
    // LTR so the honeycomb offsets run the same way the real board does.
    <div className="gv-hex" dir="ltr">
      {rows.map((row, r) => (
        <div key={r} className="gv-hex__row">
          {row.map((l, c) => (
            <i key={c} className={`gv-hex__cell${c === 2 ? ' is-on' : ''}`}>
              {l}
            </i>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * مافيا: the four role cards, one turned over, under the sky. The sky
 * follows the site's theme — night with a moon in dark, day with a sun in
 * light (GameVisual.css). Only this picture changes; the game itself keeps
 * its night dark whatever the theme.
 */
const MAFIA_ROLES = ['مواطن', 'محقق', 'مافيا', 'طبيب'] as const;

function MafiaVisual() {
  return (
    <div className="gv-mafia">
      <i className="gv-mafia__orb" />
      <div className="gv-mafia__cards">
        {MAFIA_ROLES.map((r) => (
          <i key={r} className={`gv-mafia__card${r === 'مافيا' ? ' is-on' : ''}`}>
            {r === 'مافيا' ? r : '؟'}
          </i>
        ))}
      </div>
    </div>
  );
}

export function GameVisual({ gameId }: { gameId: string }) {
  return (
    <div className="gv" aria-hidden="true">
      <div className="gv__stage">
        {gameId === 'huroof' ? (
          <LettersVisual />
        ) : gameId === 'mafia' ? (
          <MafiaVisual />
        ) : (
          <QuizVisual />
        )}
      </div>
    </div>
  );
}
