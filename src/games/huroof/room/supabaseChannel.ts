import { getSupabase } from '@platform/lib/supabase';
import { localChannel } from './localChannel';
import { resolveTransport } from './transport';
import type { RoomChannel, RoomMessage, RoomOptions } from './channel';

/**
 * Supabase Realtime Broadcast — one channel per room.
 *
 * `self: true` is off: the main screen already applies its own actions
 * locally, and echoing them back would apply them twice.
 *
 * Messages sent before the socket finishes subscribing would be dropped, so
 * they queue and flush on subscribe. Without that, a host phone that loads
 * fast enough sends its `hello` into the void and sits on a blank screen.
 */
export function openRoomChannel(opts: RoomOptions): RoomChannel {
  if (resolveTransport() === 'local') return localChannel(opts);

  const channel = getSupabase().channel(`huroof:${opts.roomCode}`, {
    config: { broadcast: { self: false } },
  });

  let ready = false;
  const queue: RoomMessage[] = [];

  channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
    opts.onMessage(payload as RoomMessage);
  });

  channel.subscribe((status) => {
    if (status !== 'SUBSCRIBED') return;
    ready = true;
    for (const m of queue.splice(0)) {
      void channel.send({ type: 'broadcast', event: 'msg', payload: m });
    }
  });

  return {
    send(message) {
      if (!ready) {
        queue.push(message);
        return;
      }
      void channel.send({ type: 'broadcast', event: 'msg', payload: message });
    },
    close() {
      void getSupabase().removeChannel(channel);
    },
  };
}
