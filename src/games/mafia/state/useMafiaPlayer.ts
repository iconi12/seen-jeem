import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveTransport } from '@games/huroof/room/transport';
import type { RoomStatus } from '@games/huroof/room/channel';
import { openMafiaChannel, type MafiaChannel } from '../room/channel';
import { newKeyPair, open, seal, sharedKey, type KeyPairJwk } from '../lib/crypto';
import type {
  Box,
  JoinRefusal,
  PlayerAction,
  PrivateView,
  PublicView,
  RoomMsg,
} from '../types';

/**
 * A player's phone in a مافيا room.
 *
 * The seat — an id, the name, and this phone's key pair — is kept per room
 * code, so a reload (or the tab being dropped while someone checks
 * WhatsApp) puts the player straight back in with the same role. On the
 * local transport (every player a tab in one browser) it is kept per tab
 * instead, or every tab would sit in the first tab's seat.
 */

interface Seat {
  id: string;
  name: string | null;
  keys: KeyPairJwk | null;
  /**
   * The main screen's public key as this phone FIRST saw it in this room.
   *
   * The room channel is open to every phone in it, so a «pub» message can
   * be forged. Without this, a player could broadcast their own key, and
   * the next thing this phone sealed — a mafia pick, a vote — was sealed to
   * them instead of to the screen. Once a key is pinned, a view carrying a
   * different one is not from the screen this phone joined and is dropped.
   */
  hostPub?: string;
}

const seatKey = (code: string) => `sj:mafia:seat:${code.toUpperCase()}`;
const store = (): Storage =>
  resolveTransport() === 'local' ? window.sessionStorage : window.localStorage;

function loadSeat(code: string): Seat | null {
  try {
    const raw = store().getItem(seatKey(code));
    return raw ? (JSON.parse(raw) as Seat) : null;
  } catch {
    return null;
  }
}
function saveSeat(code: string, seat: Seat) {
  try {
    store().setItem(seatKey(code), JSON.stringify(seat));
  } catch {
    /* ignore */
  }
}

const newId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

const JOIN_TIMEOUT_MS = 6000;

export type JoinState =
  | { kind: 'form' }
  | { kind: 'joining' }
  | { kind: 'in' }
  | { kind: 'refused'; reason: JoinRefusal | 'timeout' };

export function useMafiaPlayer(code: string) {
  const [seat, setSeat] = useState<Seat | null>(() => loadSeat(code));
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [pub, setPub] = useState<PublicView | null>(null);
  const [priv, setPriv] = useState<PrivateView | null>(null);
  const [join, setJoin] = useState<JoinState>(() =>
    loadSeat(code)?.name ? { kind: 'joining' } : { kind: 'form' },
  );

  const seatRef = useRef(seat);
  seatRef.current = seat;
  const channelRef = useRef<MafiaChannel | null>(null);
  const keyRef = useRef<Promise<CryptoKey | null> | null>(null);
  const hostPubJson = useRef<string>('');
  /** The newest private box, kept until the key to open it is ready. */
  const pendingBox = useRef<Box | null>(null);
  const joinTimer = useRef(0);

  // A seat (id + keys) exists from the first visit, before a name is chosen.
  useEffect(() => {
    if (seat) return;
    void newKeyPair().then((keys) => {
      const s = { id: newId(), name: null, keys };
      saveSeat(code, s);
      setSeat(s);
    });
  }, [seat, code]);

  const openBox = useCallback(async (box: Box) => {
    const key = keyRef.current ? await keyRef.current : null;
    const view = await open<PrivateView>(key, box);
    if (view) {
      pendingBox.current = null;
      setPriv(view);
    } else {
      pendingBox.current = box;
    }
  }, []);

  const sendJoin = useCallback((name: string) => {
    const s = seatRef.current;
    if (!s) return;
    channelRef.current?.send({ k: 'join', id: s.id, name, pub: s.keys?.pub ?? null });
    window.clearTimeout(joinTimer.current);
    joinTimer.current = window.setTimeout(() => {
      setJoin((j) => (j.kind === 'joining' ? { kind: 'refused', reason: 'timeout' } : j));
    }, JOIN_TIMEOUT_MS);
  }, []);

  const ready = !!seat;
  useEffect(() => {
    if (!ready) return;
    let retry = 0;
    const ch = openMafiaChannel(
      code,
      (m: RoomMsg) => {
        const me = seatRef.current;
        if (!me) return;
        if (m.k === 'pub') {
          const hp = JSON.stringify(m.view.hostPub);
          if (m.view.hostPub) {
            if (me.hostPub && me.hostPub !== hp) return; // not our screen
            if (!me.hostPub) {
              const pinned = { ...me, hostPub: hp };
              seatRef.current = pinned;
              saveSeat(code, pinned);
              setSeat(pinned);
            }
          }
          if (hp !== hostPubJson.current) {
            hostPubJson.current = hp;
            keyRef.current =
              m.view.hostPub && me.keys
                ? sharedKey(me.keys.priv, m.view.hostPub)
                : Promise.resolve(null);
            if (pendingBox.current) void openBox(pendingBox.current);
          }
          // The room answered: stop asking.
          window.clearInterval(retry);
          setPub(m.view);
          return;
        }
        if (m.k === 'priv' && m.to === me.id) {
          if (!keyRef.current) {
            pendingBox.current = m.box;
            return;
          }
          void openBox(m.box);
          return;
        }
        if (m.k === 'joinResult' && m.id === me.id) {
          window.clearTimeout(joinTimer.current);
          if (m.ok) {
            setJoin({ kind: 'in' });
          } else {
            setJoin({ kind: 'refused', reason: m.reason ?? 'taken' });
            setPriv(null);
            if (m.reason === 'removed' || m.reason === 'started') {
              const s = { ...me, name: null };
              saveSeat(code, s);
              setSeat(s);
            }
          }
        }
      },
      setStatus,
    );
    channelRef.current = ch;

    const me = seatRef.current;
    ch.send({ k: 'hello', id: me?.id });
    if (me?.name) sendJoin(me.name);

    // Keep asking until the main screen answers.
    retry = window.setInterval(() => ch.send({ k: 'hello', id: seatRef.current?.id }), 2000);
    const stop = window.setTimeout(() => window.clearInterval(retry), 20000);
    return () => {
      window.clearInterval(retry);
      window.clearTimeout(stop);
      window.clearTimeout(joinTimer.current);
      ch.close();
      channelRef.current = null;
    };
  }, [code, ready, openBox, sendJoin]);

  const enter = useCallback(
    (name: string) => {
      const s = seatRef.current;
      if (!s) return;
      const next = { ...s, name: name.trim() };
      saveSeat(code, next);
      setSeat(next);
      seatRef.current = next;
      setJoin({ kind: 'joining' });
      sendJoin(next.name);
    },
    [code, sendJoin],
  );

  const act = useCallback(async (action: PlayerAction) => {
    const s = seatRef.current;
    if (!s) return;
    const key = keyRef.current ? await keyRef.current : null;
    const box = await seal(key, action);
    channelRef.current?.send({ k: 'act', from: s.id, box });
  }, []);

  return {
    status,
    pub,
    priv,
    join,
    name: seat?.name ?? null,
    enter,
    act,
    backToForm: () => setJoin({ kind: 'form' }),
  };
}
