import { Navigate, Outlet, Route, useLocation } from 'react-router-dom';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { GameProvider } from './state/GameContext';
import { lazyPage } from '@platform/lib/lazyPage';
import { SetupPage } from './pages/SetupPage';
import { LEGACY_ROUTE, ROUTE } from './route';

// The setup screen is a public page and comes with the site; the screens
// after «ابدأ اللعب» are their own download, fetched in the background
// before anyone gets there (see platform/lib/lazyPage.ts).
const BoardPage = lazyPage(() => import('./pages/BoardPage').then((m) => m.BoardPage));
const QuestionPage = lazyPage(() => import('./pages/QuestionPage').then((m) => m.QuestionPage));
const RevealPage = lazyPage(() => import('./pages/RevealPage').then((m) => m.RevealPage));
const ResultPage = lazyPage(() => import('./pages/ResultPage').then((m) => m.ResultPage));
const ReplayPage = lazyPage(() => import('./pages/ReplayPage').then((m) => m.ReplayPage));

/**
 * سين جيم owns the ROUTE/* namespace — /qa today. Nothing in this module is
 * mounted at a top-level route.
 */
/**
 * Forwards /seen-jeem/whatever to /qa/whatever, keeping the tail of the path
 * and any query string. `Navigate` alone cannot do this: it takes a fixed
 * destination, and the tail is only known at render time.
 */
function LegacyRedirect() {
  const { pathname, search, hash } = useLocation();
  const tail = pathname.slice(LEGACY_ROUTE.length);
  return <Navigate to={`${ROUTE}${tail}${search}${hash}`} replace />;
}

function GameLayout() {
  return (
    <GameProvider>
      <Outlet />
    </GameProvider>
  );
}

/** Everything after «ابدأ اللعب» needs an account; the setup screen does not. */
function Authed() {
  return (
    <RequireAuth>
      <Outlet />
    </RequireAuth>
  );
}

export const seenJeemRoutes = (
  <>
    <Route path={ROUTE} element={<GameLayout />}>
      <Route index element={<Navigate to="setup" replace />} />
      <Route path="setup" element={<SetupPage />} />
      <Route element={<Authed />}>
        <Route path="play" element={<BoardPage />} />
        <Route path="question" element={<QuestionPage />} />
        <Route path="reveal" element={<RevealPage />} />
        <Route path="result" element={<ResultPage />} />
        <Route path="replay/:gameId" element={<ReplayPage />} />
      </Route>
    </Route>

    {/* The old namespace, forwarded rather than deleted. Somebody has a
        /seen-jeem/replay/<id> link in a message, or the tab open, or it
        bookmarked — and a 404 would look like their game was lost. The
        wildcard carries the rest of the path across, so replay ids survive. */}
    <Route path={LEGACY_ROUTE} element={<Navigate to={ROUTE} replace />} />
    <Route path={`${LEGACY_ROUTE}/*`} element={<LegacyRedirect />} />
  </>
);
