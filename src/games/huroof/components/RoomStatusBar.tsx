import type { RoomStatus } from '../room/channel';
import './RoomStatusBar.css';

/**
 * Says whether the room is actually connected.
 *
 * Without this, a room that never connects looks exactly like a room where
 * nobody has joined yet: a phone waiting on a blank screen. The commonest
 * cause is Realtime being switched off on the Supabase project, which is a
 * one-click setting — but only if somebody knows that is the problem.
 *
 * Nothing is drawn while the connection is healthy. A permanent "connected"
 * badge would be noise on a screen people are meant to be playing on.
 */
export function RoomStatusBar({ status }: { status: RoomStatus }) {
  if (status === 'live') return null;

  return (
    <div className={`roomstatus roomstatus--${status}`} role="status">
      {status === 'connecting' ? (
        <span>جارٍ الاتصال بالغرفة…</span>
      ) : (
        <span>
          ما قدرنا نتصل بالغرفة. لو تكرّرت، تأكد إن خاصية Realtime مفعّلة في
          مشروع Supabase.
        </span>
      )}
    </div>
  );
}
