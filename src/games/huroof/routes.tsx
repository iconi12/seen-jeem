import { Navigate, Outlet, Route } from 'react-router-dom';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { GameProvider } from './state/GameContext';
import { lazyPage } from '@platform/lib/lazyPage';
import { SetupPage } from './pages/SetupPage';

// The setup screen is a public page and comes with the site; the board and
// the phone screens are their own download (see platform/lib/lazyPage.ts).
const BoardPage = lazyPage(() => import('./pages/BoardPage').then((m) => m.BoardPage));
const ResultPage = lazyPage(() => import('./pages/ResultPage').then((m) => m.ResultPage));
const HostPage = lazyPage(() => import('./pages/HostPage').then((m) => m.HostPage));
const JoinPage = lazyPage(() => import('./pages/JoinPage').then((m) => m.JoinPage));

/**
 * حروف owns the /huroof/* namespace.
 *
 * The phone routes sit *outside* the auth guard and outside the GameProvider:
 * a player scanning the QR has no account and no local game, and requiring one
 * would kill the game at the door. They get the room channel and nothing else.
 */
function GameLayout() {
  return (
    <GameProvider>
      <Outlet />
    </GameProvider>
  );
}

/** Everything after «ابدأوا» needs an account; the setup screen does not. */
function Authed() {
  return (
    <RequireAuth>
      <Outlet />
    </RequireAuth>
  );
}

export const huroofRoutes = (
  <>
    <Route path="/huroof/host/:code/:token" element={<HostPage />} />
    <Route path="/huroof/join/:code" element={<JoinPage />} />
    <Route path="/huroof" element={<GameLayout />}>
      <Route index element={<Navigate to="setup" replace />} />
      <Route path="setup" element={<SetupPage />} />
      <Route element={<Authed />}>
        <Route path="play" element={<BoardPage />} />
        <Route path="result" element={<ResultPage />} />
      </Route>
    </Route>
  </>
);
