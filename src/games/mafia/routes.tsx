import { Route } from 'react-router-dom';
import { lazyPage } from '@platform/lib/lazyPage';
import { IntroPage } from './pages/IntroPage';

// The game's page comes with the site; the room screens are their own
// download (see platform/lib/lazyPage.ts).
const HostPage = lazyPage(() => import('./pages/HostPage').then((m) => m.HostPage));
const JoinPage = lazyPage(() => import('./pages/JoinPage').then((m) => m.JoinPage));

/**
 * مافيا owns /mafia/*.
 *
 * Nothing here is behind the login guard. The main screen asks for an
 * account when «وزّع الأدوار» is pressed; the phones never need one.
 *
 *   /mafia/setup — where «ابدأوا» on the games page and the home page
 *                  lands: the game's public page (what it is, the roles,
 *                  how it goes). «افتحوا غرفة» there clears the saved game
 *                  and opens /mafia/play — a fresh room, as before.
 *   /mafia/play  — the main screen. Resumes the saved game if there is
 *                  one, so a reload (or coming back from sign-in) keeps
 *                  the room and its players. «استكمال اللعبة السابقة»
 *                  points here.
 *   /mafia       — kept for old links; same as /mafia/play.
 */
export const mafiaRoutes = (
  <>
    <Route path="/mafia/join/:code" element={<JoinPage />} />
    <Route path="/mafia/setup" element={<IntroPage />} />
    {['/mafia', '/mafia/play'].map((path) => (
      <Route key={path} path={path} element={<HostPage />} />
    ))}
  </>
);
