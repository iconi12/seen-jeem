import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { Footer, SoundIcon, TopBar } from '../components/Shell';
import { GAMES } from '../games/registry';
import { hasSavedGame } from '@games/seen-jeem/state/persistence';
import './HubPage.css';

const STEPS = ['اختر ٦ فئات', 'جاوب على ٣٦ سؤال', 'الفريق الأعلى نقاطاً يفوز'] as const;

function LockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" strokeWidth="2" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

export function HubPage() {
  const navigate = useNavigate();
  const resumable = hasSavedGame();

  return (
    <div className="hub">
      <TopBar>
        <Link className="ptopbar__link" to="/seen-jeem">
          كيف نلعب
        </Link>
        <button className="ptopbar__link" type="button">
          تواصل
        </button>
        <button className="picon-btn" type="button" aria-label="الصوت">
          <SoundIcon />
        </button>
      </TopBar>

      <main className="hub__main">
        <section className="hub__hero">
          <h1 className="hub__title">ألعاب جماعية تُلعب على شاشة واحدة</h1>
          <p className="hub__sub">
            فريقان، جهاز واحد، ولا حسابات ولا تحميل. افتح الصفحة، اختر لعبتكم، وابدأوا.
          </p>
        </section>

        <section className="hub__grid" aria-label="الألعاب">
          {GAMES.map((game) =>
            game.status === 'live' ? (
              <article className="gamecard" key={game.id}>
                <div className="gamecard__body">
                  <div className="gamecard__head">
                    <span className="gamecard__mark" aria-hidden="true">
                      {game.markAr}
                    </span>
                    <h2 className="gamecard__name">{game.nameAr}</h2>
                  </div>
                  <p className="gamecard__desc">{game.descriptionAr}</p>
                  <div className="gamecard__actions">
                    <Button onClick={() => navigate(`${game.route}/setup`)}>ابدأ اللعب</Button>
                    {resumable && (
                      <Button variant="ghost" onClick={() => navigate(`${game.route}/play`)}>
                        استكمال اللعبة السابقة
                      </Button>
                    )}
                  </div>
                </div>
                <div className="gamecard__art" aria-hidden="true">
                  <span /><span /><span />
                  <span /><span /><span />
                  <span /><span /><span />
                </div>
              </article>
            ) : (
              <article className="gamecard gamecard--soon" key={game.id} aria-label="لعبة قادمة">
                <span className="gamecard__lock">
                  <LockIcon />
                </span>
                <span className="gamecard__soon">قريباً</span>
              </article>
            ),
          )}
        </section>

        <section className="hub__steps" aria-label="كيف نلعب">
          {STEPS.map((step, i) => (
            <div className="hub__step" key={step}>
              <span className="hub__stepnum" aria-hidden="true">
                {['١', '٢', '٣'][i]}
              </span>
              <span className="hub__steptext">{step}</span>
            </div>
          ))}
        </section>
      </main>

      <Footer />
    </div>
  );
}
