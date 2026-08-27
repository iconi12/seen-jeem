/**
 * The room's wire format and transport seam.
 *
 * Three devices share one room: the main screen (which owns the game state and
 * is the only writer), the host's phone (which sends commands), and any number
 * of player phones (which buzz).
 *
 * Two implementations sit behind `RoomChannel`:
 *   • `supabaseChannel` — Supabase Realtime Broadcast, for real rooms.
 *   • `localChannel`    — BroadcastChannel, same browser only. Used when
 *                         Supabase is not configured, and it is what makes the
 *                         two-screen flow testable without a network.
 *
 * Keeping them behind one interface is the point: every screen is written once
 * and neither knows which transport it got.
 */

import type { HuroofState, Team } from '../types';

/** Everything the main screen publishes. Deliberately carries no question. */
export interface RoomSnapshot {
  state: HuroofState;
  /** Name of whoever buzzed first on the open hexagon, if anyone has. */
  buzzedName: string | null;
}

export type RoomMessage =
  /** Main screen → everyone. Sent on every change and on demand. */
  | { kind: 'state'; snapshot: RoomSnapshot }
  /** Anyone → main screen. "I just joined, send me the state." */
  | { kind: 'hello' }
  /** Host phone → main screen. The token is checked before these are obeyed. */
  | { kind: 'award'; token: string; team: Team | null }
  | { kind: 'clearBuzz'; token: string }
  /** Player phone → main screen. `at` is the phone's own corrected clock. */
  | { kind: 'buzz'; name: string; at: number };

export interface RoomChannel {
  send(message: RoomMessage): void;
  close(): void;
}

/**
 * What the transport is doing, for a screen to say out loud.
 *
 * This exists because the failure it describes is silent otherwise. If
 * Realtime is not enabled on the Supabase project — the single most common
 * reason a room never connects — the socket simply never reaches
 * SUBSCRIBED. Messages queue, nothing arrives, and the phone sits on a
 * blank screen with no error anywhere, looking like the game is broken
 * rather than like a setting is off.
 */
export type RoomStatus = 'connecting' | 'live' | 'error';

export interface RoomOptions {
  roomCode: string;
  onMessage: (message: RoomMessage) => void;
  /** Called whenever the transport's state changes. Optional. */
  onStatus?: (status: RoomStatus) => void;
}

/**
 * Short, unambiguous room code — no 0/O or 1/I to mistype.
 *
 * The database checks incoming codes and tokens against exactly this
 * alphabet, so it is not only a readability choice; changing it here means
 * changing the regexes in `huroof_start`.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(random: () => number = Math.random, length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return out;
}

/**
 * The host link is a capability: whoever opens it is the only person in the
 * room who can see an answer, because `huroof_host_cell` will not hand one
 * over without it. That makes it a real secret, not just a control gate — so
 * unlike the room code it is drawn from the platform's CSPRNG rather than
 * Math.random, whose output a determined player could in principle predict
 * from codes they have already seen.
 *
 * 22 characters of a 32-symbol alphabet is 110 bits.
 *
 * Falls back to Math.random only where crypto is unavailable, which in
 * practice means an old test runner rather than a browser.
 */
export function makeHostToken(random?: () => number): string {
  if (!random && typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(22);
    crypto.getRandomValues(bytes);
    // Rejection-free and unbiased: 256 is a multiple of the 32-symbol
    // alphabet, so a plain modulo is uniform here.
    return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  }
  return makeRoomCode(random ?? Math.random, 22);
}
