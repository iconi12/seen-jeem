import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AccountNav } from '../components/AccountNav';
import { Price, SaleTag } from '../components/Price';
import { Footer, TopBar } from '../components/Shell';
import { CheckIcon, ClockIcon, CopyIcon, DoubleIcon } from '../components/icons';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { BRAND_BLURB, PACKAGES, type Package } from '../brand';
import { listPackages } from '../lib/packages';
import { listGameCatalog } from '../lib/gameCatalog';
import { useCart } from '../cart/CartContext';
import type { GameEntry } from '../games/registry';
import { LIVE_GAMES } from '../games/registry';
import { hasSavedGame } from '@games/seen-jeem/state/persistence';
import { ROUTE as SEEN_JEEM_ROUTE } from '@games/seen-jeem/route';
import { LIFELINE_LABELS } from '@games/seen-jeem/types';
import { GameVisual } from './GameVisual';
import logo from '../assets/logo.png';
import logoLight from '../assets/logo-light.png';
import './HubPage.css';

/**
 * The three lifelines, in the order a team meets them on the board.
 *
 * They belong to سؤال و جواب, not to the platform, and the copy says so —
 * حروف has none.
 */
const HELPS = [
  { key: LIFELINE_LABELS.double, Icon: DoubleIcon, body: 'خذوا ضعف نقاط السؤال إذا جاوبتم صح.' },
  { key: LIFELINE_LABELS.twoAnswers, Icon: CopyIcon, body: 'محاولتان في نفس السؤال بدل وحدة.' },
  { key: LIFELINE_LABELS.extraTime, Icon: ClockIcon, body: 'الجواب على طرف لسانكم؟ زيدوا وقت.' },
] as const;

function SectionTitle({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div className="lsec__head">
      <h2 className="lsec__title" id={`${id}-title`}>
        {title}
      </h2>
      <p className="lsec__sub">{sub}</p>
    </div>
  );
}

function gamesLabel(n: number) {
  return n === 1 ? 'لعبة' : n === 2 ? 'لعبتان' : 'ألعاب';
}

export function HubPage() {
  const navigate = useNavigate();
  const { add } = useCart();
  const { session } = useAuth();
  const resumable = hasSavedGame();

  // Copy and prices come from the database so an admin can change them
  // without a deploy. Both start from the built-in lists so the page never
  // flashes empty, and a failed fetch simply leaves those in place.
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

  // Playing needs an account and a balance: a signed-in player goes to the
  // picker, a visitor goes to the packages first.
  const startPlaying = () => {
    if (session) navigate('/games');
    else document.getElementById('packages')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="hub" id="top">
      <TopBar
        lead={
          <nav className="lnav" aria-label="أقسام الصفحة">
            <a href="#games">الألعاب</a>
            <a href="#helps">وسائل المساعدة</a>
            <a href="#packages">الباقات</a>
          </nav>
        }
      >
        <AccountNav />
      </TopBar>

      <main>
        {/* ── Hero ── */}
        <section className="lhero">
          <div className="lhero__grid">
            <div className="lhero__text">
              <h1 className="lhero__title">
                الفطنة لها <span className="lhero__accent">ميدان</span>
              </h1>
              <p className="lhero__sub">{BRAND_BLURB}</p>
              <div className="lhero__actions">
                <button type="button" className="lbtn lbtn--primary" onClick={startPlaying}>
                  ابدأ اللعب
                </button>
                {resumable && session ? (
                  <Link className="lbtn lbtn--outline" to={`${SEEN_JEEM_ROUTE}/play`}>
                    كمّلوا اللعبة السابقة
                  </Link>
                ) : (
                  <a className="lbtn lbtn--outline" href="#games">
                    تعرّف على الألعاب
                  </a>
                )}
              </div>
            </div>

            <div className="lhero__art">
              <div className="lhero__glow" />
              <img
                className="lhero__logo theme-dark-only"
                src={logo}
                alt="شعار فطنة"
                width={472}
                height={558}
              />
              <img
                className="lhero__logo theme-light-only"
                src={logoLight}
                alt="شعار فطنة"
                width={472}
                height={558}
              />
            </div>
          </div>
        </section>

        {/* ── The games ── */}
        <section className="lsec" id="games" aria-labelledby="games-title">
          <SectionTitle
            id="games"
            title="الألعاب"
            sub="لعبتان، كل وحدة بطريقتها — ورصيدكم يشتغل على الثنتين."
          />
          {/* Straight from the registry and the catalog, so a third game is
              one entry there and nothing at all on this page. */}
          <div className="lgames">
            {games.map((g) => {
              // A game that is not open yet has to say so here too —
              // otherwise somebody signs up for one they cannot play.
              const soon = g.comingSoon === true;
              return (
                <article className={`lgame${soon ? ' lgame--soon' : ''}`} key={g.id}>
                  {/* A sibling of the dimmed wrapper, so the word stays sharp. */}
                  {soon && (
                    <div className="lgame__veil">
                      <span className="lgame__veiltext">قريباً</span>
                    </div>
                  )}
                  <div className="lgame__inner">
                    <GameVisual gameId={g.id} />
                    <h3 className="lgame__name">{g.nameAr}</h3>
                    <p className="lgame__desc">{g.descriptionAr}</p>
                    <ul className="lcheck">
                      {g.factsAr.map((f) => (
                        <li key={f}>
                          <CheckIcon className="lcheck__icon" />
                          {f}
                        </li>
                      ))}
                    </ul>
                    {soon ? (
                      <span className="lgame__cta is-off">قريباً</span>
                    ) : (
                      <Link className="lgame__cta" to={session ? `${g.route}/setup` : '/signup'}>
                        العبوا {g.nameAr}
                        <span className="lgame__arrow" aria-hidden="true">
                          ←
                        </span>
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* ── The lifelines ── */}
        <section className="lsec-band" id="helps" aria-labelledby="helps-title">
          <div className="lsec">
            <SectionTitle
              id="helps"
              title="وسائل المساعدة"
              sub="في سؤال و جواب، كل فريق عنده ثلاث — وكل وحدة تنصرف مرة واحدة في المباراة."
            />
            <div className="lhelps">
              {HELPS.map(({ key, Icon, body }) => (
                <article className="lhelp" key={key}>
                  <div className="lhelp__icon">
                    <Icon size={24} />
                  </div>
                  <h3 className="lhelp__name">{key}</h3>
                  <p className="lhelp__body">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── Packages ── */}
        <section className="lsec" id="packages" aria-labelledby="packages-title">
          <SectionTitle
            id="packages"
            title="الباقات"
            sub="تدفعون على اللي تلعبونه بس. ما فيه اشتراك شهري ولا تجديد تلقائي."
          />
          <div className="lplans">
            {packages.map((p) => {
              const featured = Boolean(p.badge);
              return (
                <article className={`lplan${featured ? ' lplan--featured' : ''}`} key={p.id}>
                  {p.badge && <span className="lplan__badge">{p.badge}</span>}
                  <p className="lplan__qty">
                    <b>{ar(p.games)}</b> {gamesLabel(p.games)}
                  </p>
                  <SaleTag percent={p.salePercent} />
                  <p className="lplan__price">
                    <Price price={p.price} basePrice={p.basePrice} currency={p.currency} />
                  </p>
                  <ul className="lcheck lplan__perks">
                    {p.perks.map((perk) => (
                      <li key={perk}>
                        <CheckIcon className="lcheck__icon" />
                        {perk}
                      </li>
                    ))}
                  </ul>
                  {/* Into the basket, not straight to a sign-up wall: a
                      visitor can fill a basket and see the total before they
                      are asked for an account. */}
                  <button
                    type="button"
                    className={`lplan__btn${featured ? ' is-featured' : ''}`}
                    onClick={() => {
                      add(p.id);
                      navigate('/checkout');
                    }}
                  >
                    أضِفها للسلة
                  </button>
                </article>
              );
            })}
          </div>
          <p className="lplans__note">
            الأسعار شاملة الضريبة، والألعاب تنضاف لحسابكم أول ما يتم الدفع.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
