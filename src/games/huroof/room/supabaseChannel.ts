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
 *
 * Every status is reported, not only SUBSCRIBED. Ignoring the rest turned
 * "Realtime is switched off on this project" — which is the usual cause —
 * into a phone that queues forever and shows nothing at all.
 */
/**
 * Channels still leaving, by topic.
 *
 * supabase-js hands back an EXISTING channel when asked for a topic it
 * already holds — including one that is halfway through closing. The setup
 * screen closes the room's channel and the board opens the same topic a
 * moment later; without waiting, the board got the dying channel, its
 * subscribe did nothing, and the main screen sat on «connecting» until it
 * was reloaded. So a new channel for a topic waits until the old one has
 * actually gone.
 */
const leaving = new Map<string, Promise<unknown>>();

export function openRoomChannel(opts: RoomOptions): RoomChannel {
  if (resolveTransport() === 'local') return localChannel(opts);

  const topic = `huroof:${opts.roomCode}`;
  let channel: ReturnType<ReturnType<typeof getSupabase>['channel']> | null = null;
  let closed = false;
  let ready = false;
  const queue: RoomMessage[] = [];

  opts.onStatus?.('connecting');

  const start = () => {
    if (closed) return;
    const ch = getSupabase().channel(topic, {
      config: { broadcast: { self: false } },
    });
    channel = ch;

    ch.on('broadcast', { event: 'msg' }, ({ payload }) => {
      opts.onMessage(payload as RoomMessage);
    });

    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        ready = true;
        opts.onStatus?.('live');
        for (const m of queue.splice(0)) {
          void ch.send({ type: 'broadcast', event: 'msg', payload: m });
        }
        return;
      }
      // CHANNEL_ERROR, TIMED_OUT, CLOSED. supabase-js retries on its own, so
      // this is not the end of the room — but it has to be visible, because
      // the alternative is a screen that waits silently and forever.
      ready = false;
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('room channel', status);
        opts.onStatus?.('error');
      } else if (!closed) {
        opts.onStatus?.('connecting');
      }
    });
  };

  const previous = leaving.get(topic);
  if (previous) void previous.finally(start);
  else start();

  return {
    send(message) {
      if (!ready || !channel) {
        queue.push(message);
        return;
      }
      void channel.send({ type: 'broadcast', event: 'msg', payload: message });
    },
    close() {
      closed = true;
      ready = false;
      const ch = channel;
      if (!ch) return;
      const gone: Promise<unknown> = getSupabase()
        .removeChannel(ch)
        .catch(() => undefined)
        .finally(() => {
          if (leaving.get(topic) === gone) leaving.delete(topic);
        });
      leaving.set(topic, gone);
    },
  };
}
