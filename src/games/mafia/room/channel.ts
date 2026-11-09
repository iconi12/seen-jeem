import { getSupabase } from '@platform/lib/supabase';
import { resolveTransport } from '@games/huroof/room/transport';
import type { RoomStatus } from '@games/huroof/room/channel';
import type { RoomMsg } from '../types';

/**
 * The مافيا room: one broadcast channel per room code, on Supabase
 * Realtime — or BroadcastChannel in the same browser with
 * `?transport=local`, which is how the whole room can be tried with tabs.
 *
 * Same shape as حروف's channel (queue until subscribed, report every
 * status), on its own topic so the two games never hear each other.
 */

export interface MafiaChannel {
  send(m: RoomMsg): void;
  close(): void;
}

export function openMafiaChannel(
  code: string,
  onMessage: (m: RoomMsg) => void,
  onStatus: (s: RoomStatus) => void,
): MafiaChannel {
  const topic = `mafia:${code}`;

  if (resolveTransport() === 'local') {
    if (typeof BroadcastChannel === 'undefined') {
      onStatus('error');
      return { send: () => {}, close: () => {} };
    }
    const bc = new BroadcastChannel(topic);
    onStatus('live');
    bc.onmessage = (e: MessageEvent<RoomMsg>) => onMessage(e.data);
    return { send: (m) => bc.postMessage(m), close: () => bc.close() };
  }

  const ch = getSupabase().channel(topic, { config: { broadcast: { self: false } } });
  let ready = false;
  let closed = false;
  const queue: RoomMsg[] = [];
  onStatus('connecting');

  ch.on('broadcast', { event: 'msg' }, ({ payload }) => onMessage(payload as RoomMsg));
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      ready = true;
      onStatus('live');
      for (const m of queue.splice(0)) {
        void ch.send({ type: 'broadcast', event: 'msg', payload: m });
      }
      return;
    }
    ready = false;
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onStatus('error');
    else if (!closed) onStatus('connecting');
  });

  return {
    send(m) {
      if (!ready) {
        queue.push(m);
        return;
      }
      void ch.send({ type: 'broadcast', event: 'msg', payload: m });
    },
    close() {
      closed = true;
      ready = false;
      void getSupabase().removeChannel(ch).catch(() => undefined);
    },
  };
}
