import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { AccountNav } from '@platform/components/AccountNav';
import { Footer, TopBar } from '@platform/components/Shell';
import { FreeRibbon } from '@platform/components/FreeRibbon';
import { CheckIcon } from '@platform/components/icons';
import { GameVisual } from '@platform/pages/GameVisual';
import { useGameCatalog } from '@platform/lib/gameCatalog';
import { LIVE_GAMES } from '@platform/games/registry';
import { ar } from '@platform/lib/arabic';
import { clearHost, hasSavedMafiaGame } from '../state/hostStore';
import { MAX_PLAYERS, MIN_PLAYERS, ROLE_AR, ROLE_BLURB, type Role } from '../types';
import './IntroPage.css';

/**
 * /mafia/setup — what مافيا is, before a room is opened.
 *
 * This address used to open a fresh room straight away. That left the game
 * with no page a search engine could list (the room itself is private and
 * changes every time), so it is now the game's public page: what you need,
 * the roles, how a round goes. «افتحوا غرفة» does exactly what the old
 * redirect did — clears any saved game and opens /mafia/play — so nothing
 * about the game itself changed.
 *
 * The name, description, facts, «مجانًا» and «قريباً» come from the admin
 * panel through the catalog, like every other game card.
 */

const ROLES: readonly Role[] = ['mafia', 'doctor', 'detective', 'citizen'];

export function IntroPage() {
  const navigate = useNavigate();
  // «?transport=local» (the one-browser test mode) has to reach the room.
  const { search } = useLocation();
  const catalog = useGameCatalog();
  const game = (catalog ?? LIVE_GAMES).find((g) => g.id === 'mafia');
  const soon = game?.comingSoon === true;
  const resumable = !soon && hasSavedMafiaGame();

  const openRoom = () => {
    clearHost();
    navigate(`/mafia/play${search}`);
  };

  const actions = soon ? (
    <Button size="lg" disabled>
      قريباً
    </Button>
  ) : (
    <>
      <Button size="lg" onClick={openRoom}>
        {resumable ? 'افتحوا غرفة جديدة' : 'افتحوا غرفة'}
      </Button>
      {resumable && (
        <Button size="lg" variant="ghost" onClick={() => navigate(`/mafia/play${search}`)}>
          استكمال اللعبة السابقة
        </Button>
      )}
    </>
  );

  return (
    <div className="mfi">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="mfi__main">
        <section className="mfi__hero">
          <div className="mfi__text">
            <p className="mfi__crumb">
              <Link to="/games">الألعاب</Link>
            </p>
            <h1 className="mfi__title">لعبة {game?.nameAr ?? 'مافيا'}</h1>
            <p className="mfi__lead">
              {game?.descriptionAr ??
                'كل واحد يعرف دوره من جواله، والشاشة هي الراوي. اكشفوا المافيا قبل لا تخلص المدينة.'}
            </p>
            {game && (
              <ul className="mfi__facts">
                {game.factsAr.map((f) => (
                  <li key={f}>
                    <CheckIcon className="mfi__check" />
                    {f}
                  </li>
                ))}
              </ul>
            )}
            <div className="mfi__actions">{actions}</div>
          </div>
          <div className="mfi__art">
            {game?.isFree && !soon && <FreeRibbon />}
            <GameVisual gameId="mafia" />
          </div>
        </section>

        <section className="mfi__section" aria-labelledby="mfi-need">
          <h2 className="mfi__h2" id="mfi-need">
            وش تحتاجون؟
          </h2>
          <ul className="mfi__list">
            <li>شاشة وحدة يشوفها الكل، تلفزيون أو لابتوب، وهي اللي تروي اللعبة.</li>
            <li>جوال لكل لاعب، بدون تحميل تطبيق: يمسح الكود ويكتب اسمه.</li>
            <li>
              من {ar(MIN_PLAYERS)} إلى {ar(MAX_PLAYERS)} لاعب.
            </li>
            <li>اللي يفتح الغرفة يحتاج حساب في فطنة، واللاعبين ما يحتاجون.</li>
          </ul>
        </section>

        <section className="mfi__section" aria-labelledby="mfi-roles">
          <h2 className="mfi__h2" id="mfi-roles">
            الأدوار
          </h2>
          <div className="mfi__roles">
            {ROLES.map((role) => (
              <article key={role} className={`mfi__role mfi__role--${role}`}>
                <h3 className="mfi__h3">{ROLE_AR[role]}</h3>
                <p>{ROLE_BLURB[role]}</p>
              </article>
            ))}
          </div>
          <p className="mfi__note">
            عدد المافيا يتحدد حسب عددكم: واحد إذا كنتم من 4 إلى 6، اثنين من 7 إلى 10، وثلاثة إذا
            كنتم 11 وفوق. وتقدرون تغيّرونه من «قوانين القعدة» قبل ما تبدأون.
          </p>
        </section>

        <section className="mfi__section" aria-labelledby="mfi-how">
          <h2 className="mfi__h2" id="mfi-how">
            كيف تنلعب؟
          </h2>
          <ol className="mfi__steps">
            <li>افتحوا غرفة على الشاشة، وكل لاعب يمسح الكود بجواله ويكتب اسمه.</li>
            <li>الشاشة توزّع الأدوار بالسر، وكل واحد يشوف دوره على جواله بس.</li>
            <li>
              يجي الليل: المافيا تتفق على ضحية، والطبيب يختار واحد ينقذه، والمحقق يسأل عن واحد إذا
              هو مافيا أو لا.
            </li>
            <li>
              يطلع الصبح: الشاشة تعلن وش صار، تتناقشون، وبعدها كل واحد يصوّت من جواله. اللي ياخذ
              أكثر الأصوات يطلع، وإذا تعادلوا ما يطلع أحد.
            </li>
            <li>تفوز المدينة إذا طلعت المافيا كلها، وتفوز المافيا إذا صار عددها يساوي عدد الباقين.</li>
          </ol>
        </section>

        <section className="mfi__cta">
          <h2 className="mfi__h2">جاهزين؟</h2>
          <div className="mfi__actions mfi__actions--center">{actions}</div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
