import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@platform/auth/AuthProvider';
import { AuthPage } from '@platform/auth/AuthPage';
import { RequireAuth } from '@platform/auth/RequireAuth';
import { HubPage } from '@platform/pages/HubPage';
import { GamesPage } from '@platform/pages/GamesPage';
import { AccountPage } from '@platform/pages/AccountPage';
import { AdminPage } from '@platform/pages/AdminPage';
import { seenJeemRoutes } from '@games/seen-jeem/routes';
import { huroofRoutes } from '@games/huroof/routes';

/**
 * Playing requires an account, so every route except the hub and the auth
 * pages sits behind RequireAuth. The hub stays public so a visitor can see
 * what the site is before signing up.
 */
export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<HubPage />} />
        <Route path="/signin" element={<AuthPage mode="signin" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route
          path="/games"
          element={
            <RequireAuth>
              <GamesPage />
            </RequireAuth>
          }
        />
        <Route
          path="/account"
          element={
            <RequireAuth>
              <AccountPage />
            </RequireAuth>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireAuth>
              <AdminPage />
            </RequireAuth>
          }
        />
        {seenJeemRoutes}
        {huroofRoutes}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}

export { RequireAuth };
