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

export interface RoomOptions {
  roomCode: string;
  onMessage: (message: RoomMessage) => void;
}

/** Short, unambiguous room code — no 0/O or 1/I to mistype. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(random: () => number = Math.random, length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return out;
}

/**
 * The host link is a capability: whoever opens it controls the game. It is
 * therefore much longer than the room code and never shown as text.
 *
 * Note what it does *not* yet protect. The question bank currently ships
 * inside the JavaScript bundle, so a determined player can read answers from
 * the bundle no matter what this token says — the same caveat the schema has
 * carried since day one. The token becomes a real boundary once questions come
 * from the database and only the host's request can fetch them (spec §7).
 * Until then it gates control, not secrecy.
 */
export function makeHostToken(random: () => number = Math.random): string {
  return makeRoomCode(random, 22);
}
