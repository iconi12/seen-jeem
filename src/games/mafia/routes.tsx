import { Route } from 'react-router-dom';
import { HostPage } from './pages/HostPage';
import { JoinPage } from './pages/JoinPage';

/**
 * مافيا owns /mafia/*.
 *
 * Nothing here is behind the login guard. The main screen asks for an
 * account when «وزّع الأدوار» is pressed; the phones never need one.
 *
 * Listed on the games page once its game_config row exists
 * (supabase/mafia-apply.sql).
 */
export const mafiaRoutes = (
  <>
    <Route path="/mafia/join/:code" element={<JoinPage />} />
    {/* /mafia/setup is where the games page and the home page send
        «ابدأوا»; /mafia is kept so an old link still works. */}
    {/* Public, like every game's setup: the room opens and players can
        join before anyone signs in. «وزّع الأدوار» is where an account is
        asked for. */}
    {['/mafia', '/mafia/setup'].map((path) => (
      <Route key={path} path={path} element={<HostPage />} />
    ))}
  </>
);
