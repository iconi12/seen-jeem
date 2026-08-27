import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { LIVE_GAMES, type GameEntry } from '../games/registry';
import { hasSavedGame as hasSeenJeemGame } from '@games/seen-jeem/state/persistence';
import { hasSavedGame as hasHuroofGame } from '@games/huroof/state/persistence';
import { listGameCatalog } from '../lib/gameCatalog';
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
};

function GameCard({ game }: { game: GameEntry }) {
  const navigate = useNavigate();
  const resumable = RESUMABLE[game.id]?.() ?? false;

  return (
    <article className={`gcard gcard--${game.id}`}>
      <h2 className="gcard__name">{game.nameAr}</h2>
      <p className="gcard__desc">{game.descriptionAr}</p>
      <ul className="gcard__facts">
        {game.factsAr.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <div className="gcard__actions">
        <Button block onClick={() => navigate(`${game.route}/setup`)}>
          {resumable ? 'لعبة جديدة' : 'ابدأوا'}
        </Button>
        {resumable && (
          <Button variant="ghost" block onClick={() => navigate(`${game.route}/play`)}>
            استكمال اللعبة السابقة
          </Button>
        )}
      </div>
    </article>
  );
}

export function GamesPage() {
  const { entitlement } = useAuth();
  const games = entitlement?.games_remaining ?? 0;

  // `catalog`, not `games` — that name is already the player's remaining
  // credit on this screen. Starts from the registry so the grid never
  // flashes empty, and a failed fetch simply leaves the built-in copy.
  const [catalog, setCatalog] = useState<readonly GameEntry[]>(LIVE_GAMES);
  useEffect(() => {
    let live = true;
    void listGameCatalog()
      .then((rows) => {
        if (live) setCatalog(rows);
      })
      .catch((err: unknown) => {
        console.warn('list_game_catalog failed; showing built-in copy', err);
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="games">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="games__main">
        <h1 className="games__title">الألعاب</h1>
        <p className="games__sub">
          اختاروا اللعبة. كل لعبة تُحتسب من رصيدكم — عندكم الآن {ar(games)}.
        </p>

        <div className="games__grid">
          {catalog.map((g) => (
            <GameCard game={g} key={g.id} />
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
}
