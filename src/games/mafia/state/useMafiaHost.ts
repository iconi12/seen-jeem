import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { makeRoomCode } from '@games/huroof/room/channel';
import type { RoomStatus } from '@games/huroof/room/channel';
import { openMafiaChannel, type MafiaChannel } from '../room/channel';
import { newKeyPair, open, seal, sharedKey, type KeyPairJwk } from '../lib/crypto';
import { dealRoles } from '../lib/rules';
import { EMPTY_ASSETS, loadMafiaAssets, type MafiaAssets } from '../lib/assets';
import {
  hostReducer,
  initialHostState,
  joinCheck,
  privateView,
  publicView,
  type HostAction,
} from './hostReducer';
import type { HostState, PlayerAction, RoomMsg, Settings } from '../types';

/**
 * The main screen's side of a مافيا room.
 *
 * Owns the game (the reducer), publishes the public view to the room on
 * every change, and sends each phone its own view, sealed for that phone.
 * The game and the keys are kept in localStorage, so reloading the main
 * screen mid-game picks up where it was with the same room code.
 */

const STORE_KEY = 'sj:mafia:host';

interface Saved {
  state: HostState;
  keys: KeyPairJwk | null;
}

function load(): Saved | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    return saved?.state?.code ? saved : null;
  } catch {
    return null;
  }
}

function save(s: Saved) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* private mode: the game still runs, it just will not survive a reload */
  }
}

const random = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] ?? 0) / 2 ** 32;
};

export function useMafiaHost() {
  const saved = useMemo(load, []);
  const [state, dispatch] = useReducer(
    hostReducer,
    undefined,
    () => saved?.state ?? initialHostState(makeRoomCode()),
  );
  const [keys, setKeys] = useState<KeyPairJwk | null | undefined>(saved?.keys ?? undefined);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  /** Bumped to make the private sender look at every phone again. */
  const [resend, setResend] = useState(0);
  /** The lines and role cards set in the admin panel. */
  const [assets, setAssets] = useState<MafiaAssets>(EMPTY_ASSETS);
  /** The clock waits while the narrator's recording is still playing. */
  const [held, setHeld] = useState(false);

  useEffect(() => {
    let live = true;
    void loadMafiaAssets().then((a) => live && setAssets(a));
    return () => {
      live = false;
    };
  }, []);

  const stateRef = useRef(state);
  stateRef.current = state;
  const keysRef = useRef(keys);
  keysRef.current = keys;

  const channelRef = useRef<MafiaChannel | null>(null);
  /** Per-phone AES keys, by player id. */
  const playerKeys = useRef(new Map<string, Promise<CryptoKey | null>>());
  /** The last private view sent to each phone, to send only what changed. */
  const lastSent = useRef(new Map<string, string>());

  // The keys: kept from before, or made once.
  useEffect(() => {
    if (keys !== undefined) return;
    void newKeyPair().then(setKeys);
  }, [keys]);

  useEffect(() => {
    if (keys !== undefined) save({ state, keys });
  }, [state, keys]);

  const keyFor = useCallback((id: string): Promise<CryptoKey | null> => {
    const p = stateRef.current.players.find((x) => x.id === id);
    const mine = keysRef.current;
    if (!p?.pub || !mine) return Promise.resolve(null);
    const cacheKey = `${id}:${JSON.stringify(p.pub)}`;
    let k = playerKeys.current.get(cacheKey);
    if (!k) {
      k = sharedKey(mine.priv, p.pub);
      playerKeys.current.set(cacheKey, k);
    }
    return k;
  }, []);

  const hostPub = keys ? keys.pub : null;

  // The room.
  useEffect(() => {
    if (keys === undefined) return; // wait until it is known whether we can seal
    const ch = openMafiaChannel(
      state.code,
      (m: RoomMsg) => {
        if (m.k === 'hello') {
          ch.send({ k: 'pub', view: publicView(stateRef.current, keysRef.current?.pub ?? null) });
          if (m.id) lastSent.current.delete(m.id);
          // Re-run the private sender for this phone.
          setResend((n) => n + 1);
          return;
        }
        if (m.k === 'join') {
          const refusal = joinCheck(stateRef.current, m.id, m.name, m.pub);
          if (refusal) {
            ch.send({ k: 'joinResult', id: m.id, ok: false, reason: refusal });
            return;
          }
          lastSent.current.delete(m.id);
          dispatch({ type: 'join', id: m.id, name: m.name, pub: m.pub });
          ch.send({ k: 'joinResult', id: m.id, ok: true });
          setResend((n) => n + 1);
          return;
        }
        if (m.k === 'act') {
          void keyFor(m.from).then(async (key) => {
            // A phone that sent its key must seal; one with no key sends plain.
            const p = stateRef.current.players.find((x) => x.id === m.from);
            if (!p) return;
            if (p.pub && keysRef.current && !key) return;
            const action = await open<PlayerAction>(p.pub && keysRef.current ? key : null, m.box);
            if (action) dispatch({ type: 'act', from: m.from, action });
          });
        }
      },
      setStatus,
    );
    channelRef.current = ch;
    return () => {
      ch.close();
      channelRef.current = null;
    };
    // The channel lives as long as the room code; handlers read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.code, keys === undefined]);

  // Publish the public view.
  const pubJson = JSON.stringify(publicView(state, hostPub));
  useEffect(() => {
    channelRef.current?.send({ k: 'pub', view: JSON.parse(pubJson) });
  }, [pubJson, status]);

  // Each phone's own view, sealed for it.
  useEffect(() => {
    const ch = channelRef.current;
    if (!ch || status !== 'live') return;
    for (const p of state.players) {
      const base = privateView(state, p.id);
      const view = base && {
        ...base,
        cardImage: base.role ? (assets.cards[base.role] ?? null) : null,
        cardBack: assets.cards.back ?? null,
      };
      const json = JSON.stringify(view);
      if (lastSent.current.get(p.id) === json) continue;
      lastSent.current.set(p.id, json);
      void keyFor(p.id).then(async (key) => {
        const box = await seal(p.pub && keysRef.current ? key : null, view);
        ch.send({ k: 'priv', to: p.id, box });
      });
    }
  }, [state, status, resend, keyFor, assets]);

  // Phones of players taken out of the lobby are told so.
  const remove = useCallback((id: string) => {
    dispatch({ type: 'remove', id });
    lastSent.current.delete(id);
    channelRef.current?.send({ k: 'joinResult', id, ok: false, reason: 'removed' });
  }, []);

  // The clock.
  const counting = state.left > 0 && !held;
  useEffect(() => {
    if (!counting) return;
    const t = window.setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => window.clearInterval(t);
  }, [counting, state.phase]);

  // Never hold for longer than a recording could reasonably be.
  useEffect(() => {
    if (!held) return;
    const t = window.setTimeout(() => setHeld(false), 30000);
    return () => window.clearTimeout(t);
  }, [held]);

  const deal = useCallback(() => {
    const ids = stateRef.current.players.map((p) => p.id);
    dispatch({ type: 'deal', roles: dealRoles(ids, stateRef.current.settings, random) });
  }, []);

  /** A fresh room: new code, nobody in it. */
  const newRoom = useCallback(() => {
    try {
      window.localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
    window.location.reload();
  }, []);

  return {
    state,
    status,
    dispatch: dispatch as (a: HostAction) => void,
    setSettings: (patch: Partial<Settings>) => dispatch({ type: 'settings', patch }),
    deal,
    remove,
    newRoom,
    encrypted: !!keys,
    assets,
    holdClock: setHeld,
  };
}
