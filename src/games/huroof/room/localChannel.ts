import type { RoomChannel, RoomMessage, RoomOptions } from './channel';

/**
 * Same-browser transport, over BroadcastChannel.
 *
 * Real rooms need Supabase; this exists because it makes the whole three-screen
 * flow runnable and testable with nothing but a browser — open the main screen
 * in one tab and the host phone in another and it behaves exactly like the real
 * thing, minus the network.
 *
 * It is chosen automatically when Supabase is not configured, so a checkout
 * with no .env is still a working demo.
 */
export function localChannel({ roomCode, onMessage, onStatus }: RoomOptions): RoomChannel {
  const name = `huroof:${roomCode}`;

  if (typeof BroadcastChannel === 'undefined') {
    // Nothing will ever arrive here, so say so rather than looking live.
    onStatus?.('error');
    return { send: () => {}, close: () => {} };
  }

  const bc = new BroadcastChannel(name);
  // No handshake to wait for: it is live the moment it exists.
  onStatus?.('live');
  bc.onmessage = (e: MessageEvent<RoomMessage>) => onMessage(e.data);

  return {
    send(message) {
      bc.postMessage(message);
    },
    close() {
      bc.close();
    },
  };
}
