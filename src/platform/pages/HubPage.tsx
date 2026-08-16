import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { BRAND_NAME, BRAND_TAGLINE, PACKAGES } from '../brand';
import { LIVE_GAMES } from '../games/registry';
import { hasSavedGame } from '@games/seen-jeem/state/persistence';
import { GameArt, HeroArt } from './HeroArt';
import './HubPage.css';

// Platform-level on purpose. What is true of سين جيم only — six categories,
// thirty-six questions — now lives in the registry and is said once, on that
// game's card, instead of being repeated as if it described the whole product.
const STEPS = [
  { n: '١', title: 'اختاروا اللعبة', body: 'لعبتان اليوم، وكل واحدة بطريقتها.' },
  { n: '٢', title: 'قسّموا الفريقين', body: 'اكتبوا اسم كل فريق وابدأوا — لا إعدادات معقّدة.' },
  { n: '٣', title: 'ابدأوا التنافس', body: 'شاشة واحدة أمام الجميع، والباقي بينكم.' },
] as const;

const FEATURES = [
  { title: 'لعبتان في مكان واحد', body: 'سين جيم وحروف، ورصيدكم يشتغل على الاثنتين.' },
  { title: 'أسئلة لا تتكرّر', body: 'نتذكّر ما لعبتموه، فلا يعود السؤال نفسه في مباراة جديدة.' },
  { title: 'جوالكم جزء من اللعبة', body: 'في حروف يمسح مقدّم الأسئلة رمزاً، فتظهر الأسئلة عنده وحده.' },
  { title: 'بلا ضغط وقت', body: 'الساعة تحسب ولا تحاسب — خذوا راحتكم في التفكير والنقاش.' },
  { title: 'بلا تحميل تطبيق', body: 'افتحوا الصفحة على أي شاشة وابدأوا — تلفاز أو لابتوب أو جوال.' },
  { title: 'مبارياتكم محفوظة', body: 'كل مباراة تبقى في حسابكم، وتقدرون تعيدونها متى ما حبيتم.' },
] as const;

export function HubPage() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const resumable = hasSavedGame();
  const game = LIVE_GAMES[0];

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
        {/* ── Hero ── */}
        <section className="hero">
          <div className="hero__text">
            <span className="hero__eyebrow">ألعاب جماعية</span>
            <h1 className="hero__title">{BRAND_TAGLINE}</h1>
            <p className="hero__sub">
              فريقان يتنافسان على شاشة واحدة. اختاروا لعبتكم، وزّعوا الأدوار، ودعوا
              الأسئلة تحسم من يفوز. مناسبة للجمعات والدواوين وأي سهرة تحتاج شيئاً يجمع
              الجميع.
            </p>
            <div className="hero__actions">
              <Button size="lg" onClick={() => navigate(startPath)}>
                ابدأ اللعب
              </Button>
              {resumable && session && (
                <Button
                  variant="ghost"
                  size="lg"
                  onClick={() => navigate(`${game?.route ?? '/seen-jeem'}/play`)}
                >
                  استكمال اللعبة السابقة
                </Button>
              )}
              {!session && (
                <Button variant="ghost" size="lg" onClick={() => navigate('/signin')}>
                  لدي حساب
                </Button>
              )}
            </div>
            <p className="hero__note">لا حاجة لتحميل تطبيق — افتحوا الصفحة وابدأوا.</p>
          </div>
          <HeroArt />
        </section>

        {/* ── The games ── */}
        <section className="section" aria-labelledby="games">
          <h2 className="section__title" id="games">
            الألعاب
          </h2>
          <p className="section__sub">
            كل لعبة بقواعدها، ونفس الرصيد يفتحهما.
          </p>
          {/* Straight from the registry, so a third game is one entry there
              and nothing at all on this page. */}
          <div className="hubgames">
            {LIVE_GAMES.map((g) => (
              <article className={`hubgame hubgame--${g.id}`} key={g.id}>
                <div className="hubgame__art">
                  <GameArt gameId={g.id} />
                </div>
                <span className="hubgame__mark" aria-hidden="true">
                  {g.markAr}
                </span>
                <h3 className="hubgame__name">{g.nameAr}</h3>
                <p className="hubgame__desc">{g.descriptionAr}</p>
                <ul className="hubgame__facts">
                  {g.factsAr.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <Button
                  variant="secondary"
                  block
                  onClick={() => navigate(session ? `${g.route}/setup` : '/signup')}
                >
                  العبوا {g.nameAr}
                </Button>
              </article>
            ))}
          </div>
        </section>

        {/* ── How it works ── */}
        <section className="section" aria-labelledby="how">
          <h2 className="section__title" id="how">
            كيف تلعبون
          </h2>
          <div className="steps">
            {STEPS.map((s) => (
              <article className="step" key={s.n}>
                <span className="step__num">{s.n}</span>
                <h3 className="step__title">{s.title}</h3>
                <p className="step__body">{s.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── Features ── */}
        <section className="section section--tint" aria-labelledby="features">
          <h2 className="section__title" id="features">
            ما الذي يميّز {BRAND_NAME}
          </h2>
          <div className="features">
            {FEATURES.map((f) => (
              <article className="feature" key={f.title}>
                <h3 className="feature__title">{f.title}</h3>
                <p className="feature__body">{f.body}</p>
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
            ادفعوا مقابل الألعاب التي تلعبونها فقط. لا اشتراك شهري ولا تجديد تلقائي.
          </p>
          <div className="packages">
            {PACKAGES.map((p) => (
              <article
                className={`package${p.badge ? ' package--featured' : ''}`}
                key={p.id}
              >
                {p.badge && <span className="package__badge">{p.badge}</span>}
                <p className="package__games">
                  {ar(p.games)} {p.games === 1 ? 'لعبة' : p.games === 2 ? 'لعبتان' : 'ألعاب'}
                </p>
                <p className="package__price">
                  {ar(p.price)} <span className="package__currency">{p.currency}</span>
                </p>
                <ul className="package__perks">
                  {p.perks.map((perk) => (
                    <li key={perk}>{perk}</li>
                  ))}
                </ul>
                <Button
                  variant={p.badge ? 'primary' : 'secondary'}
                  block
                  onClick={() => navigate(session ? '/account' : '/signup')}
                >
                  اختر الباقة
                </Button>
              </article>
            ))}
          </div>
          <p className="packages__note">
            الأسعار شاملة الضريبة. تُضاف الألعاب إلى حسابك فور إتمام الدفع.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
