import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { AccountNav } from '../components/AccountNav';
import { MyOrders } from '../components/MyOrders';
import { Footer, TopBar } from '../components/Shell';
import { LIST_PREVIEW, ShowMore, formatDate } from '../components/ShowMore';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { listGames, type GameSummary } from '../lib/history';
import { gamesSummary, type GamesSummary } from '../lib/checkout';
import { AccountPhone } from './AccountPhone';
import { AccountDelete } from './AccountDelete';
import './AccountPage.css';
import '../auth/AuthPage.css';

/**
 * حسابي.
 *
 *   • A profile card: who you are, what kind of account, and the buttons.
 *   • Three numbers: games left (with the way to get more, or to play),
 *     games bought, matches played.
 *   • Matches and orders side by side, three of each — «عرض المزيد» for
 *     the rest. Every payment attempt is an order, so the full list used
 *     to run the page long.
 */

const GAME_AR: Record<string, string> = {
  'seen-jeem': 'السوال و جوابة',
  huroof: 'حروف',
  mafia: 'مافيا',
};

const STATUS_AR: Record<GameSummary['status'], string> = {
  active: 'لم تكتمل',
  finished: 'مكتملة',
  abandoned: 'أُنهيت مبكراً',
};

export function AccountPage() {
  const { user, entitlement, displayName, profile, signOut } = useAuth();
  const navigate = useNavigate();

  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<GamesSummary | null>(null);
  const [allGames, setAllGames] = useState(false);

  // Server-derived, so the numbers cannot quietly disagree with the orders
  // they summarise. The entitlement in the auth context is the same
  // balance, but it is only refreshed when the session is.
  useEffect(() => {
    void gamesSummary()
      .then(setSummary)
      .catch(() => {
        /* the tiles fall back to the entitlement below */
      });
  }, []);

  const load = useCallback(async () => {
    setError('');
    setGames(null);
    try {
      setGames(await listGames(30));
    } catch {
      setError('تعذّر تحميل المباريات. حاول مجدداً.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const available = summary?.balance ?? entitlement?.games_remaining ?? 0;
  // Friends and family: every game free, nothing to count down.
  const unlimited = !!profile?.is_free_player;
  const shownGames = games ? (allGames ? games : games.slice(0, LIST_PREVIEW)) : [];

  return (
    <div className="acct">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="acct__main">
        {/* ── Who you are ── */}
        <section className="acct-profile">
          <span className="acct-profile__avatar" aria-hidden="true">
            {displayName.trim().charAt(0).toUpperCase()}
          </span>
          <div className="acct-profile__who">
            <h1 className="acct-profile__name">
              <bdi>{displayName}</bdi>
            </h1>
            <p className="acct-profile__email">
              <bdi dir="ltr">{user?.email}</bdi>
            </p>
            {(profile?.is_admin || unlimited) && (
              <div className="acct-profile__badges">
                {profile?.is_admin && <span className="acct-badge">مدير الموقع</span>}
                {unlimited && <span className="acct-badge acct-badge--free">حساب مجاني</span>}
              </div>
            )}
          </div>
          <div className="acct-profile__actions">
            {profile?.is_admin && (
              <Button variant="secondary" size="sm" onClick={() => navigate('/admin')}>
                لوحة التحكّم
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void signOut().then(() => navigate('/'))}
            >
              تسجيل الخروج
            </Button>
          </div>
        </section>

        <AccountPhone />

        {/* ── The numbers ── */}
        <div className="acct-stats">
          <div className="acct-stat acct-stat--main">
            <span className="acct-stat__label">الألعاب المتاحة</span>
            <span
              className={`acct-stat__value${!unlimited && available === 0 ? ' is-empty' : ''}`}
            >
              {unlimited ? '∞' : ar(available)}
            </span>
            <span className="acct-stat__note">
              {unlimited
                ? 'حسابك مجاني — العب كل الألعاب بلا حدود.'
                : available === 0
                  ? 'ما عندك ألعاب. اشتر باقة وابدأ.'
                  : 'كل لعبة تبدأها تُخصم من هنا.'}
            </span>
            {!unlimited && available === 0 ? (
              <Link className="pbtn pbtn--primary pbtn--sm acct-stat__cta" to="/#packages">
                اشتر باقة
              </Link>
            ) : (
              <Link className="pbtn pbtn--primary pbtn--sm acct-stat__cta" to="/games">
                ابدأ لعبة
              </Link>
            )}
          </div>

          {/* Bought, not remaining: someone checking whether a purchase
              landed is asking this one. */}
          <div className="acct-stat">
            <span className="acct-stat__label">ألعاب اشتريتها</span>
            <span className="acct-stat__value">{ar(summary?.bought ?? 0)}</span>
            {summary != null && summary.bought === 0 && (
              <span className="acct-stat__note">ما اشتريت باقة لين الحين.</span>
            )}
          </div>

          <div className="acct-stat">
            <span className="acct-stat__label">عدد المباريات</span>
            <span className="acct-stat__value">{ar(summary?.played ?? games?.length ?? 0)}</span>
          </div>
        </div>

        {/* ── Matches and orders ── */}
        <div className="acct-lists">
          <section className="acct-panel acct-panel--games">
            <div className="acct-panel__head">
              <h2 className="acct-panel__title">مبارياتي</h2>
              {/* The picker, not one game: jumping straight into a game
                  could walk someone past a «قريباً» card. */}
              <Button variant="secondary" size="sm" onClick={() => navigate('/games')}>
                لعبة جديدة
              </Button>
            </div>

            {error && <ErrorState message={error} onRetry={() => void load()} />}
            {!error && !games && <Spinner label="جارٍ تحميل المباريات…" />}

            {games && games.length === 0 && (
              <p className="acct-empty">
                ما لعبت أي مباراة للحين. ابدأ أول مباراة وبتطلع هنا، وتقدر تعيدها متى ما بغيت.
              </p>
            )}

            {games && games.length > 0 && (
              <>
                <ul className="acct-games">
                  {shownGames.map((game) => (
                    <GameRow
                      key={game.id}
                      game={game}
                      onReplay={() => navigate(`/${game.gameSlug}/replay/${game.id}`)}
                    />
                  ))}
                </ul>
                <ShowMore
                  total={games.length}
                  open={allGames}
                  onToggle={() => setAllGames((v) => !v)}
                />
              </>
            )}
          </section>

          <MyOrders />
        </div>
        {/* Last on the page, and quiet: it is not something to press by accident. */}
        <AccountDelete />
      </main>

      <Footer />
    </div>
  );
}

function GameRow({ game, onReplay }: { game: GameSummary; onReplay: () => void }) {
  const scored = game.gameSlug === 'seen-jeem';
  const draw = game.teamAScore === game.teamBScore;
  const aWon = game.teamAScore > game.teamBScore;
  return (
    <li className="acct-game">
      <div className="acct-game__top">
        <span className="acct-game__name">{GAME_AR[game.gameSlug] ?? game.gameSlug}</span>
        <span className={`acct-game__status is-${game.status}`}>{STATUS_AR[game.status]}</span>
        <span className="acct-game__date">{formatDate(game.createdAt)}</span>
      </div>

      {/* حروف keeps no points — it is won on the board — so its row names
          the teams rather than showing a 0–0 draw. */}
      <div className="acct-game__score">
        <span className={`acct-game__team${scored && aWon && !draw ? ' is-winner' : ''}`}>
          <bdi>{game.teamAName}</bdi>
        </span>
        {scored ? (
          <span className="acct-game__nums">
            {ar(game.teamAScore)}
            <span className="acct-game__dash">–</span>
            {ar(game.teamBScore)}
          </span>
        ) : (
          <span className="acct-game__dash">ضد</span>
        )}
        <span className={`acct-game__team${scored && !aWon && !draw ? ' is-winner' : ''}`}>
          <bdi>{game.teamBName}</bdi>
        </span>
      </div>

      {game.categoryNames.length > 0 && (
        <div className="acct-game__cats">
          {game.categoryNames.map((name) => (
            <span className="acct-game__cat" key={name}>
              {name}
            </span>
          ))}
        </div>
      )}

      <div className="acct-game__action">
        {game.isReplayable ? (
          <Button variant="ghost" size="sm" onClick={onReplay}>
            أعد اللعب
          </Button>
        ) : (
          <span className="acct-game__na">غير متاحة للإعادة</span>
        )}
      </div>
    </li>
  );
}
