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
  onCommand: (message: RoomMessage) => void,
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
        if (m.kind === 'hello') {
          channel.send({ kind: 'state', snapshot: snapshotRef.current });
          return;
        }
        if (m.kind === 'state') return; // only the main screen publishes state
        commandRef.current(m);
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
export function useRoomGuest(roomCode: string | null) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const channelRef = useRef<RoomChannel | null>(null);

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
        if (m.kind !== 'state') return;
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
