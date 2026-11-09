import { useState } from 'react';
import { Navigate, Route, useLocation } from 'react-router-dom';
import { HostPage } from './pages/HostPage';
import { JoinPage } from './pages/JoinPage';
import { clearHost } from './state/hostStore';

/**
 * مافيا owns /mafia/*.
 *
 * Nothing here is behind the login guard. The main screen asks for an
 * account when «وزّع الأدوار» is pressed; the phones never need one.
 *
 *   /mafia/setup — where «ابدأوا» on the games page and the home page
 *                  lands: always a fresh room. It clears the saved game
 *                  and moves on to /mafia/play.
 *   /mafia/play  — the main screen. Resumes the saved game if there is
 *                  one, so a reload (or coming back from sign-in) keeps
 *                  the room and its players. «استكمال اللعبة السابقة»
 *                  points here.
 *   /mafia       — kept for old links; same as /mafia/play.
 */
function FreshRoom() {
  // Cleared before the main screen mounts and reads it.
  useState(() => clearHost());
  // The query string goes along: «?transport=local» (the one-browser test
  // mode) has to reach the main screen, or it opens on a different channel
  // from the phones.
  const { search } = useLocation();
  return <Navigate to={`/mafia/play${search}`} replace />;
}

export const mafiaRoutes = (
  <>
    <Route path="/mafia/join/:code" element={<JoinPage />} />
    <Route path="/mafia/setup" element={<FreshRoom />} />
    {['/mafia', '/mafia/play'].map((path) => (
      <Route key={path} path={path} element={<HostPage />} />
    ))}
  </>
);
