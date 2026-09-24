import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { AccountNav } from '../components/AccountNav';
import { MyOrders } from '../components/MyOrders';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { listGames, type GameSummary } from '../lib/history';
import { gamesSummary, type GamesSummary } from '../lib/checkout';
import './AccountPage.css';

const GAME_AR: Record<string, string> = {
  'seen-jeem': 'السؤال وجوابه',
  huroof: 'حروف',
};

const STATUS_AR: Record<GameSummary['status'], string> = {
  active: 'لم تكتمل',
  finished: 'مكتملة',
  abandoned: 'أُنهيت مبكراً',
};

/** e.g. ١٥ أغسطس ٢٠٢٦ */
function formatDate(iso: string): string {
  const d = new Date(iso);
  const months = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];
  return `${ar(d.getDate())} ${months[d.getMonth()]} ${ar(d.getFullYear())}`;
}

export function AccountPage() {
  const { user, entitlement, displayName, profile, signOut } = useAuth();
  const navigate = useNavigate();

  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<GamesSummary | null>(null);

  // Server-derived, so the card cannot quietly disagree with the orders it
  // is summarising. The entitlement in the auth context is the same
  // balance, but it is only refreshed when the session is.
  useEffect(() => {
    void gamesSummary()
      .then(setSummary)
      .catch(() => {
        /* the cards fall back to the entitlement below */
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

  // The server's figure when it arrives, the session's until then — the
  // two are the same number, but the session's is only as fresh as the
  // last time it was loaded, which is stale right after a purchase.
  const available = summary?.balance ?? entitlement?.games_remaining ?? 0;

  return (
    <div className="account">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="account__main">
        <header className="account__head">
          <div>
            <h1 className="account__title">حسابي</h1>
            <p className="account__email" dir="ltr">
              {user?.email}
            </p>
          </div>
          <div className="account__headactions">
            {profile?.is_admin && (
              <Button variant="secondary" onClick={() => navigate('/admin')}>
                لوحة التحكّم
              </Button>
            )}
            <Button variant="ghost" onClick={() => void signOut().then(() => navigate('/'))}>
              تسجيل الخروج
            </Button>
          </div>
        </header>

        <div className="account__stats">
          <Card pad="sm">
            <p className="stat__label">الألعاب المتاحة</p>
            <p className={`stat__value${available === 0 ? ' stat__value--empty' : ''}`}>
              {ar(available)}
            </p>
            {available === 0 && (
              <p className="stat__note">ما عندك ألعاب. اشتر باقة وابدأ.</p>
            )}
          </Card>

          {/* Bought, not remaining. The two are different questions and a
              customer checking whether their purchase landed is asking
              this one — the balance has already been spent against. */}
          <Card pad="sm">
            <p className="stat__label">ألعاب اشتريتها</p>
            <p className="stat__value">{ar(summary?.bought ?? 0)}</p>
            {summary != null && summary.bought === 0 && (
              <p className="stat__note">ما اشتريت باقة لين الحين.</p>
            )}
          </Card>

          <Card pad="sm">
            <p className="stat__label">الاسم</p>
            <p className="stat__text">{displayName}</p>
          </Card>

          <Card pad="sm">
            <p className="stat__label">عدد المباريات</p>
            <p className="stat__value">{ar(summary?.played ?? games?.length ?? 0)}</p>
          </Card>
        </div>

        {/* Above the match history: an unpaid order is a thing to finish,
            and a finished match is a thing to look back at. */}
        <MyOrders />

        <section className="account__section">
          <div className="account__sectionhead">
            <h2 className="account__subtitle">مبارياتي السابقة</h2>
            {/* The picker, not سين جيم directly. This button used to jump
                straight into one game, which would walk somebody past a
                «قريباً» card into a setup screen that cannot start. */}
            <Button variant="secondary" size="sm" onClick={() => navigate('/games')}>
              لعبة جديدة
            </Button>
          </div>

          {error && <ErrorState message={error} onRetry={() => void load()} />}
          {!error && !games && <Spinner label="جارٍ تحميل المباريات…" />}

          {games && games.length === 0 && (
            <Card>
              <p className="account__empty">
                لم تلعب أي مباراة بعد. ابدأ مباراتك الأولى وستظهر هنا لتعيدها متى شئت.
              </p>
            </Card>
          )}

          {games && games.length > 0 && (
            <ul className="gamelist">
              {games.map((game) => {
                const draw = game.teamAScore === game.teamBScore;
                const aWon = game.teamAScore > game.teamBScore;
                return (
                  <li className="gamerow" key={game.id}>
                    <div className="gamerow__main">
                      <div className="gamerow__top">
                        <span className={`gamerow__status gamerow__status--${game.status}`}>
                          {STATUS_AR[game.status]}
                        </span>
                        <span className="gamerow__date">{formatDate(game.createdAt)}</span>
                        <span className="gamerow__game">{GAME_AR[game.gameSlug] ?? game.gameSlug}</span>
                      </div>

                      {/* حروف keeps no points — it is won on the board — so
                          its row names the teams and not a 0–0 draw. */}
                      {game.gameSlug === 'seen-jeem' ? (
                        <div className="gamerow__score">
                          <span className={`gamerow__team${aWon && !draw ? ' is-winner' : ''}`}>
                            {game.teamAName}
                          </span>
                          <span className="gamerow__nums">
                            {ar(game.teamAScore)}
                            <span className="gamerow__dash">–</span>
                            {ar(game.teamBScore)}
                          </span>
                          <span className={`gamerow__team${!aWon && !draw ? ' is-winner' : ''}`}>
                            {game.teamBName}
                          </span>
                        </div>
                      ) : (
                        <div className="gamerow__score">
                          <span className="gamerow__team">{game.teamAName}</span>
                          <span className="gamerow__dash">ضد</span>
                          <span className="gamerow__team">{game.teamBName}</span>
                        </div>
                      )}

                      <div className="gamerow__cats">
                        {game.categoryNames.map((name) => (
                          <span className="gamerow__cat" key={name}>
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="gamerow__action">
                      {game.isReplayable ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/${game.gameSlug}/replay/${game.id}`)}
                        >
                          أعد اللعب
                        </Button>
                      ) : (
                        <span className="gamerow__unavailable">غير متاحة للإعادة</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
