import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Price, SaleTag } from '../components/Price';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { BRAND_BLURB, BRAND_TAGLINE, PACKAGES, type Package } from '../brand';
import { listPackages } from '../lib/packages';
import { listGameCatalog } from '../lib/gameCatalog';
import { useCart } from '../cart/CartContext';
import type { GameEntry } from '../games/registry';
import { LIVE_GAMES } from '../games/registry';
import { hasSavedGame } from '@games/seen-jeem/state/persistence';
import { ROUTE as SEEN_JEEM_ROUTE } from '@games/seen-jeem/route';
import { LIFELINE_LABELS } from '@games/seen-jeem/types';
import { GameArt, HeroArt } from './HeroArt';
import './HubPage.css';

/**
 * The three lifelines, in the order a team meets them on the board.
 *
 * They live in سين جيم, not on the platform, and the copy says so rather
 * than implying every game has them — حروف has none.
 */
const HELPS = [
  {
    key: LIFELINE_LABELS.double,
    body: 'خذوا ضعف نقاط السؤال إذا جاوبتم صح.',
  },
  {
    key: LIFELINE_LABELS.twoAnswers,
    body: 'محاولتان في نفس السؤال بدل وحدة.',
  },
  {
    key: LIFELINE_LABELS.extraTime,
    body: 'الجواب على طرف لسانكم؟ زيدوا وقت.',
  },
] as const;

export function HubPage() {
  const navigate = useNavigate();
  const { add } = useCart();

  // Prices come from the database so an admin can change one without a
  // deploy. They start as the build-time list rather than as null: a
  // pricing section that flashes empty, or renders a spinner where the
  // numbers should be, is worse than one that shows last-known prices for
  // a moment. A failed fetch simply leaves them in place.
  // Same pattern as the prices: start from the built-in list so the section
  // never flashes empty, replace it when the database answers, and leave it
  // alone if it does not.
  const [games, setGames] = useState<readonly GameEntry[]>(LIVE_GAMES);
  useEffect(() => {
    let live = true;
    void listGameCatalog()
      .then((rows) => {
        if (live) setGames(rows);
      })
      .catch((err: unknown) => {
        console.warn('list_game_catalog failed; showing built-in copy', err);
      });
    return () => {
      live = false;
    };
  }, []);

  const [packages, setPackages] = useState<readonly Package[]>(PACKAGES);
  useEffect(() => {
    let live = true;
    void listPackages()
      .then((rows) => {
        if (live) setPackages(rows);
      })
      .catch((err: unknown) => {
        console.warn('list_packages failed; showing built-in prices', err);
      });
    return () => {
      live = false;
    };
  }, []);

  const { session } = useAuth();
  const resumable = hasSavedGame();

  // Play now opens the picker rather than one game. Playing requires an
  // account, so an unauthenticated visitor goes to sign up rather than being
  // bounced off the guard a click later.
  const startPath = session ? '/games' : '/signup';

  return (
    <div className="hub">
      <TopBar
        lead={
          <Link className="ptopbar__play" to={startPath}>
            العب
          </Link>
        }
      >
        <AccountNav />
      </TopBar>

      <main>
        {/* ── Hero ──
            One centred column, and the two boards under it as cards on a
            table. The boards ARE the hero: the one thing a visitor has to
            leave with is which games exist here, and a picture in a side
            column is the part of a hero people skip. */}
        <section className="hero hero--stage">
          <div className="stage">
            <h1 className="hero__title">{BRAND_TAGLINE}</h1>
            <p className="hero__sub">{BRAND_BLURB}</p>
            <div className="hero__actions">
              {/* Signing up, not playing: nothing on this page can be
                  played without an account, and «ابدأ اللعب» promised
                  otherwise. */}
              <Button size="lg" onClick={() => navigate(startPath)}>
                {session ? 'ابدأ اللعب' : 'إنشاء حساب'}
              </Button>
              {resumable && session && (
                <Button
                  variant="ghost"
                  size="lg"
                  onClick={() => navigate(`${SEEN_JEEM_ROUTE}/play`)}
                >
                  كمّلوا اللعبة السابقة
                </Button>
              )}
              {!session && (
                <Button variant="ghost" size="lg" onClick={() => navigate('/signin')}>
                  عندي حساب
                </Button>
              )}
            </div>
            <HeroArt />
          </div>
        </section>

        {/* ── The games ── */}
        <section className="section" aria-labelledby="games">
          <h2 className="section__title" id="games">
            الألعاب
          </h2>
          <p className="section__sub">
            لعبتان، كل وحدة بطريقتها — ورصيدكم يشتغل على الثنتين.
          </p>
          {/* Straight from the registry, so a third game is one entry there
              and nothing at all on this page. */}
          <div className="hubgames">
            {games.map((g) => {
              // The landing page announces the games, so a game that is not
              // open yet has to say so here too — otherwise somebody signs
              // up for one they cannot play.
              const soon = g.comingSoon === true;
              return (
                <article
                  className={`hubgame hubgame--${g.id}${soon ? ' hubgame--soon' : ''}`}
                  key={g.id}
                >
                  {/* A SIBLING of the blurred wrapper, not a child of it: a
                      filter on the card itself would blur its own overlay,
                      and the one thing that has to stay sharp is the word. */}
                  {soon && (
                    <div className="hubgame__veil">
                      <span className="hubgame__veiltext">قريباً</span>
                    </div>
                  )}
                  <div className="hubgame__inner">
                    <div className="hubgame__art">
                      <GameArt gameId={g.id} />
                    </div>
                    <h3 className="hubgame__name">{g.nameAr}</h3>
                    <p className="hubgame__desc">{g.descriptionAr}</p>
                    <ul className="hubgame__facts">
                      {g.factsAr.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                    {soon ? (
                      // `disabled` as well as the wrapper's `pointer-events:
                      // none`, because only `disabled` takes the button out
                      // of the tab order — otherwise a keyboard reaches it.
                      <Button variant="secondary" block disabled>
                        قريباً
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        block
                        onClick={() => navigate(session ? `${g.route}/setup` : '/signup')}
                      >
                        العبوا {g.nameAr}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* ── The lifelines ── */}
        <section className="section section--tint" aria-labelledby="helps">
          <h2 className="section__title" id="helps">
            وسائل المساعدة
          </h2>
          <p className="section__sub">
            في السؤال وجوابه، كل فريق عنده ثلاث — وكل وحدة تنصرف مرة واحدة في المباراة.
          </p>
          <div className="helps">
            {HELPS.map((h) => (
              <article className="help" key={h.key}>
                <h3 className="help__name">{h.key}</h3>
                <p className="help__body">{h.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── Packages ── */}
        <section className="section" aria-labelledby="packages">
          <h2 className="section__title" id="packages">
            الباقات
          </h2>
          <p className="section__sub">
            تدفعون على اللي تلعبونه بس. ما فيه اشتراك شهري ولا تجديد تلقائي.
          </p>
          <div className="packages">
            {packages.map((p) => (
              <article
                className={`package${p.badge ? ' package--featured' : ''}`}
                key={p.id}
              >
                {p.badge && <span className="package__badge">{p.badge}</span>}
                <p className="package__games">
                  {ar(p.games)} {p.games === 1 ? 'لعبة' : p.games === 2 ? 'لعبتان' : 'ألعاب'}
                </p>
                {/* Tucked under the games line rather than over the price:
                    it qualifies what this package IS, and sitting on its own
                    row above a 44px number made it read as a banner across
                    the card. */}
                <SaleTag percent={p.salePercent} />
                <p className="package__price">
                  <Price
                    price={p.price}
                    basePrice={p.basePrice}
                    currency={p.currency}
                  />
                </p>
                <ul className="package__perks">
                  {p.perks.map((perk) => (
                    <li key={perk}>{perk}</li>
                  ))}
                </ul>
                {/* Into the basket, not straight to a sign-up wall: a
                    visitor can fill a basket and see the total before they
                    are asked for an account. */}
                <Button
                  variant={p.badge ? 'primary' : 'secondary'}
                  block
                  onClick={() => {
                    add(p.id);
                    navigate('/checkout');
                  }}
                >
                  أضِفها للسلة
                </Button>
              </article>
            ))}
          </div>
          <p className="packages__note">
            الأسعار شاملة الضريبة، والألعاب تنضاف لحسابكم أول ما يتم الدفع.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
