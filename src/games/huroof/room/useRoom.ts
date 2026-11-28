import { useEffect, useMemo, useRef, useState } from 'react';
import { openRoomChannel } from './supabaseChannel';
import type { RoomChannel, RoomMessage, RoomSnapshot, RoomStatus } from './channel';

/**
 * The main screen's side of the room: publish every change, answer `hello`,
 * and hand incoming commands to the caller.
 */
export function useRoomHost(
  roomCode: string | null,
  snapshot: RoomSnapshot,
  /**
   * `reply` sends on the same channel. It exists because some commands need
   * an answer to the one phone that asked — a join has to come back «ok» or
   * «that name is taken», and the caller has no other handle on the channel.
   */
  onCommand: (
    message: RoomMessage,
    reply: (message: RoomMessage) => void,
  ) => void | Promise<void>,
) {
  const channelRef = useRef<RoomChannel | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');

  // The callback and the snapshot change on nearly every render; holding them
  // in refs keeps the channel from being torn down and rebuilt each time.
  const commandRef = useRef(onCommand);
  commandRef.current = onCommand;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    if (!roomCode) return;
    const channel = openRoomChannel({
      roomCode,
      onStatus: setStatus,
      onMessage: (m) => {
        // The channel is open to every phone in the room: anything can
        // arrive on it, including something that is not a message at all.
        if (typeof m !== 'object' || m === null) return;
        if (m.kind === 'hello') {
          channel.send({ kind: 'state', snapshot: snapshotRef.current });
          return;
        }
        if (m.kind === 'state') return; // only the main screen publishes state
        if (m.kind === 'joinResult') return; // this screen sends those, not reads them
        // A command that throws (a malformed one) must not take the room
        // down with it.
        try {
          void Promise.resolve(commandRef.current(m, (out) => channel.send(out))).catch(() => {});
        } catch {
          /* ignored */
        }
      },
    });
    channelRef.current = channel;
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [roomCode]);

  useEffect(() => {
    channelRef.current?.send({ kind: 'state', snapshot });
  }, [snapshot]);

  return status;
}

/**
 * A joined device's side: mirror whatever the main screen publishes, and send
 * commands back. Returns null until the first snapshot lands.
 */
export function useRoomGuest(
  roomCode: string | null,
  /**
   * Everything that is NOT a state snapshot, handed straight through.
   *
   * A phone waiting to be let into the room needs to hear `joinResult`, and
   * that is not state — it is addressed to one device and is gone once read.
   * Held in a ref below so passing an inline function does not rebuild the
   * channel on every render.
   */
  onMessage?: (message: RoomMessage) => void,
) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const channelRef = useRef<RoomChannel | null>(null);
  const messageRef = useRef(onMessage);
  messageRef.current = onMessage;

  useEffect(() => {
    if (!roomCode) return;

    // Declared before the channel so `onMessage` can stop the retry the
    // moment the first snapshot lands.
    let retry = 0;
    let stop = 0;

    const channel = openRoomChannel({
      roomCode,
      onStatus: setStatus,
      onMessage: (m) => {
        if (typeof m !== 'object' || m === null) return;
        if (m.kind !== 'state') {
          messageRef.current?.(m);
          return;
        }
        // The handshake is over. Every extra `hello` made the main screen
        // publish its whole snapshot again, and each of those republishes
        // was a fresh object on this side — which is what drove the host
        // phone to refetch its questions ten times in fifteen seconds.
        window.clearInterval(retry);
        window.clearTimeout(stop);
        retry = 0;
        setSnapshot(m.snapshot);
      },
    });
    channelRef.current = channel;
    channel.send({ kind: 'hello' });

    // The main screen may not be listening yet. Ask again for a few seconds
    // rather than showing a permanently blank phone.
    retry = window.setInterval(() => channel.send({ kind: 'hello' }), 1500);
    stop = window.setTimeout(() => window.clearInterval(retry), 15000);

    return () => {
      window.clearInterval(retry);
      window.clearTimeout(stop);
      channel.close();
      channelRef.current = null;
    };
  }, [roomCode]);

  const send = useMemo(
    () => (message: RoomMessage) => channelRef.current?.send(message),
    [],
  );

  return { snapshot, send, status };
}
