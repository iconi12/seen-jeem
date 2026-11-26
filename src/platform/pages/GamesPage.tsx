import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { LIVE_GAMES, type GameEntry } from '../games/registry';
import { hasSavedGame as hasSeenJeemGame } from '@games/seen-jeem/state/persistence';
import { hasSavedGame as hasHuroofGame } from '@games/huroof/state/persistence';
import { hasSavedMafiaGame } from '@games/mafia/state/hostStore';
import { useGameCatalog } from '../lib/gameCatalog';
import { CheckIcon } from '../components/icons';
import { FreeRibbon } from '../components/FreeRibbon';
import { GameVisual } from './GameVisual';
import './GamesPage.css';

/**
 * The picker between games.
 *
 * Driven entirely by the registry, so game #3 is one entry there and a line
 * in RESUMABLE below — this page does not grow a branch per game.
 */
const RESUMABLE: Record<string, () => boolean> = {
  'seen-jeem': hasSeenJeemGame,
  huroof: hasHuroofGame,
  mafia: hasSavedMafiaGame,
};

function GameCard({ game }: { game: GameEntry }) {
  const navigate = useNavigate();
  const soon = game.comingSoon === true;
  // A game that cannot be entered cannot be resumed either — an old
  // half-finished match must not become a way past the badge.
  const resumable = !soon && (RESUMABLE[game.id]?.() ?? false);

  return (
    <article className={`gcard gcard--${game.id}${soon ? ' gcard--soon' : ''}`}>
      {game.isFree && !soon && <FreeRibbon />}
      {/* The word sits ON the card, not beside the name: the card behind it
          is greyed and blurred, so a small inline badge would be blurred
          along with everything else and unreadable. This layer is the only
          thing left sharp. */}
      {soon && (
        <div className="gcard__veil">
          <span className="gcard__veiltext">قريباً</span>
        </div>
      )}

      {/* Everything the blur applies to. It is a wrapper rather than the
          card itself so the veil above stays legible — a filter on the
          card would blur its own overlay too. */}
      <div className="gcard__inner">
        <GameVisual gameId={game.id} />
        <h2 className="gcard__name">{game.nameAr}</h2>
        <p className="gcard__desc">{game.descriptionAr}</p>
        <ul className="gcard__facts">
          {game.factsAr.map((f) => (
            <li key={f}>
              <CheckIcon className="gcard__check" />
              {f}
            </li>
          ))}
        </ul>
        <div className="gcard__actions">
          {soon ? (
            // `disabled` as well as the blur and the veil: pointer-events
            // stop a click, but only `disabled` takes the button out of the
            // tab order, so it cannot be reached and pressed with a
            // keyboard either. The refusal that actually counts is still
            // the database trigger.
            <Button block disabled>
              قريباً
            </Button>
          ) : (
            <>
              {/* A link that looks like the button, not a button that
                  navigates: same look and the same place, but search
                  engines can follow a link to the game's page. */}
              <Link className="pbtn pbtn--primary pbtn--md pbtn--block" to={`${game.route}/setup`}>
                {resumable ? 'لعبة جديدة' : 'ابدأوا'}
              </Link>
              {resumable && (
                <Button variant="ghost" block onClick={() => navigate(`${game.route}/play`)}>
                  استكمال اللعبة السابقة
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export function GamesPage() {
  const { entitlement, session, profile, freeGames } = useAuth();
  const hasFree = freeGames.qa || freeGames.huroof;
  const games = entitlement?.games_remaining ?? 0;

  // `catalog`, not `games` — that name is already the player's remaining
  // credit on this screen. Null only on a first-ever visit while it loads:
  // the grid holds its space with blank cards rather than drawing the
  // built-in order and then jumping to the real one.
  const catalog = useGameCatalog();

  return (
    <div className="games">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="games__main">
        <h1 className="games__title">الألعاب</h1>
        <p className="games__sub">
          {!session
            ? 'اختاروا اللعبة وجهّزوها — تسجيل الدخول يكون لما تبدأون.'
            : profile?.is_free_player
              ? 'اختاروا اللعبة. حسابكم مجاني — العبوا كل الألعاب بلا حدود.'
              : games === 0 && hasFree
                ? 'اختاروا اللعبة. لعبتكم الأولى مجانية بأسئلة تجريبية — جرّبوها.'
                : `اختاروا اللعبة. كل لعبة تُحتسب من رصيدكم — عندكم الآن ${ar(games)}.`}
        </p>

        <div className="games__grid">
          {catalog
            ? catalog.map((g) => <GameCard game={g} key={g.id} />)
            : LIVE_GAMES.map((g) => <div className="gcard gcard--ghost" key={g.id} />)}
        </div>
      </main>

      <Footer />
    </div>
  );
}
