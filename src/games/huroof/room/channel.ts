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
import type { Player } from '../lib/players';

/** Everything the main screen publishes. Deliberately carries no question. */
export interface RoomSnapshot {
  state: HuroofState;
  /** Name of whoever buzzed first on the open hexagon, if anyone has. */
  buzzedName: string | null;
  /**
   * Who has buzzed first, by id.
   *
   * The name is for showing; THIS is for deciding. A phone works out "did I
   * win?" by comparing ids, because comparing names made two players called
   * «سعود» into one person: either one pressing lit up both phones.
   */
  buzzedId: string | null;
  /**
   * Everyone who has joined this room, and which side each is on.
   *
   * The main screen is the only writer, so it is the only place that can
   * know whether a name is free. Before this existed there was no roster at
   * all — a phone set `joined` on itself and the room never heard about it.
   */
  players: Player[];

  /**
   * Whose bell it is right now; `null` means everybody's.
   *
   * Mirrored out of the game state so a phone can grey its own buzzer out
   * without having to reason about turns. The main screen still refuses a
   * ring it should not have received — a disabled button is a courtesy,
   * not a rule.
   */
  bellFor: Team | null;

  /**
   * The countdown the main screen is showing, in whole seconds.
   *
   * SECONDS, not a deadline. A deadline would have to be read against each
   * device's own clock, and phones in a living room are not in sync — a
   * host phone two seconds fast would show a different number from the
   * television. The main screen owns the clock and publishes the number it
   * is displaying, so every screen says the same thing or says nothing.
   */
  countdown: { kind: 'exclusive' | 'answer'; left: number } | null;
  /**
   * Which phone holds the host link (its device id), or null if none yet.
   * The host link works on one phone at a time: the first to claim it, until
   * «تغيير جوال المقدّم» on the main screen frees it. Every other phone that
   * opens the link sees this is not them and says so.
   */
  hostId: string | null;
}

export type RoomMessage =
  /** Main screen → everyone. Sent on every change and on demand. */
  | { kind: 'state'; snapshot: RoomSnapshot }
  /** Anyone → main screen. "I just joined, send me the state." */
  | { kind: 'hello' }
  /**
   * Host phone → main screen. Each carries a SIGNATURE made with the host
   * token (see hostAuth.ts), never the token itself: this channel is heard
   * by every phone in the room, and the token is what unlocks the answers.
   */
  | { kind: 'award'; team: Team | null; id: string; n: number; sig: string }
  | { kind: 'clearBuzz'; id: string; n: number; sig: string }
  /** «ابدأ الوقت»: the host has a question ready — open the bell. */
  | { kind: 'startBell'; id: string; n: number; sig: string }
  /** Host phone → main screen: "this phone is the host" (first one wins). */
  | { kind: 'claimHost'; id: string; n: number; sig: string }
  /**
   * Player phone → main screen. "This is me, is this name free?"
   *
   * Sent again on a reload with the same id, which is why the answer has to
   * ignore the asker's own entry.
   */
  | { kind: 'join'; id: string; name: string; team: Team }
  /** Main screen → the one phone that asked. Broadcast; the id addresses it. */
  | { kind: 'joinResult'; id: string; ok: boolean; reason?: 'taken' }
  /**
   * Player phone → main screen. A ring the room did not accept.
   *
   * Sent back to the one phone so it can say WHY rather than looking
   * broken: pressing a bell that belongs to the other team has to feel
   * like a locked door, not a dead button.
   */
  | { kind: 'buzzRejected'; id: string; reason: 'notYourTeam' | 'taken' | 'closed' }
  /** Player phone → main screen. `at` is the phone's own corrected clock. */
  | { kind: 'buzz'; id: string; name: string; at: number };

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
