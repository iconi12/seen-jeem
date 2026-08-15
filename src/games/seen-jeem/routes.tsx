import { Navigate, Outlet, Route } from 'react-router-dom';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { GameProvider } from './state/GameContext';
import { SetupPage } from './pages/SetupPage';
import { BoardPage } from './pages/BoardPage';
import { QuestionPage } from './pages/QuestionPage';
import { RevealPage } from './pages/RevealPage';
import { ResultPage } from './pages/ResultPage';
import { ReplayPage } from './pages/ReplayPage';

/**
 * Seen Jeem owns the /seen-jeem/* namespace. Nothing in this module is
 * mounted at a top-level route.
 */
function GameLayout() {
  return (
    <RequireAuth>
      <GameProvider>
        <Outlet />
      </GameProvider>
    </RequireAuth>
  );
}

export const seenJeemRoutes = (
  <Route path="/seen-jeem" element={<GameLayout />}>
    <Route index element={<Navigate to="setup" replace />} />
    <Route path="setup" element={<SetupPage />} />
    <Route path="play" element={<BoardPage />} />
    <Route path="question" element={<QuestionPage />} />
    <Route path="reveal" element={<RevealPage />} />
    <Route path="result" element={<ResultPage />} />
    <Route path="replay/:gameId" element={<ReplayPage />} />
  </Route>
);
