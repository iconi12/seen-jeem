import type { RoomStatus } from '../room/channel';
import './RoomStatusBar.css';

/**
 * Says whether the room is actually connected.
 *
 * Without this, a room that never connects looks exactly like a room where
 * nobody has joined yet: a phone waiting on a blank screen. The wording is
 * for players, not for whoever runs the site: it says the game is trying
 * to reconnect (the channel retries on its own) and nothing technical. If
 * it never clears, check that Realtime is enabled on the Supabase project.
 *
 * Nothing is drawn while the connection is healthy. A permanent "connected"
 * badge would be noise on a screen people are meant to be playing on.
 */
export function RoomStatusBar({ status }: { status: RoomStatus }) {
  if (status === 'live') return null;

  return (
    <div className={`roomstatus roomstatus--${status}`} role="status">
      {status === 'connecting' ? (
        <span>جارٍ الاتصال باللعبة…</span>
      ) : (
        <span>انقطع الاتصال باللعبة — نحاول نرجّعه الحين، لا تسكّر الصفحة.</span>
      )}
    </div>
  );
}
