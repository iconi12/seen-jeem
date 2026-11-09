import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { backgroundAllowed, whenIdle } from '../lib/preload';
import { getPickerData } from '@games/seen-jeem/data/categoryCache';

/**
 * Gets the next screen ready while the visitor is still on this one.
 *
 * Once the page has settled (browser idle), it fetches the سؤال و جواب
 * category picker and its pictures in the background, so /qa/setup opens
 * with everything already there. Skipped mid-game — the game's own
 * pictures come first — and when the visitor's browser asks to save data.
 *
 * Renders nothing.
 */
const IN_GAME = /^\/(qa\/(play|question|reveal|result|replay)|huroof\/(play|host|join)|mafia)/;

export function SiteWarmup() {
  const { session, loading } = useAuth();
  const { pathname } = useLocation();
  const who = session?.user.id ?? 'anon';
  const inGame = IN_GAME.test(pathname);

  useEffect(() => {
    if (loading || inGame || !backgroundAllowed()) return;
    let cancelled = false;
    whenIdle(() => {
      if (!cancelled) void getPickerData(who).catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [who, loading, inGame]);

  return null;
}
