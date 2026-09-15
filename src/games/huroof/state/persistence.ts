import { clear, load, save } from '@platform/lib/storage';
import { BOARD_SIZE, type HuroofState } from '../types';

const GAME_ID = 'huroof';
const KEY = 'state';
const VERSION = 1;

interface Envelope {
  version: number;
  state: HuroofState;
}

/** Shape check, so a stale or hand-edited save cannot crash the board. */
function isValid(state: unknown): state is HuroofState {
  if (!state || typeof state !== 'object') return false;
  const s = state as Partial<HuroofState>;
  return (
    Array.isArray(s.cells) &&
    s.cells.length === BOARD_SIZE * BOARD_SIZE &&
    typeof s.phase === 'string' &&
    (s.turn === 'A' || s.turn === 'B') &&
    !!s.names
  );
}

export function saveGame(state: HuroofState): void {
  if (state.cells.length !== BOARD_SIZE * BOARD_SIZE) return;
  save<Envelope>(GAME_ID, KEY, { version: VERSION, state });
}

export function loadGame(): HuroofState | null {
  const envelope = load<Envelope>(GAME_ID, KEY);
  if (!envelope || envelope.version !== VERSION) return null;
  if (!isValid(envelope.state)) return null;

  // `bellFor` arrived after games were already being saved, and a save from
  // before it has the field missing rather than null. `undefined` is not
  // "open to everybody" — it matches no team, so nobody could ring and the
  // room would be wedged on the hexagon it was in the middle of. An open
  // bell is the safe reading: the worst it costs is one letter where a team
  // did not get its head start.
  const state = envelope.state;
  return { ...state, bellFor: state.bellFor ?? null };
}

export function clearGame(): void {
  clear(GAME_ID, KEY);
}

/* ── Room ids ────────────────────────────────────────────
   Kept beside the game so a refresh of the main screen keeps
   the same room, and the QR codes people already scanned
   carry on working.                                        */

const ROOM_KEY = 'room';

export interface StoredRoom {
  code: string;
  hostToken: string;
  /**
   * The row in `public.games`, once the game has actually started. Null on
   * the local transport, which has no database behind it, and null in the
   * moment between the QR codes appearing and ابدأوا being pressed.
   */
  gameId: string | null;
}

export function saveRoom(room: StoredRoom): void {
  save<StoredRoom>(GAME_ID, ROOM_KEY, room);
}

export function loadRoom(): StoredRoom | null {
  const room = load<StoredRoom>(GAME_ID, ROOM_KEY);
  if (!room || typeof room.code !== 'string' || typeof room.hostToken !== 'string') {
    return null;
  }
  // gameId was added after the first saves existed; an older one is a room
  // with no database game, which is exactly what null means.
  return { ...room, gameId: typeof room.gameId === 'string' ? room.gameId : null };
}

export function hasSavedGame(): boolean {
  const state = loadGame();
  return !!state && !state.winner;
}
