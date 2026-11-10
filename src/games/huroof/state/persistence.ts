import { clear, load, save } from '@platform/lib/storage';
import { BOARD_SIZE, cleanTimers, type HuroofState, type Timers } from '../types';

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
  type Saved = Omit<HuroofState, 'bellOpen' | 'bellStage' | 'timers'> &
    Partial<Pick<HuroofState, 'bellOpen' | 'bellStage' | 'timers'>>;
  const state = envelope.state as Saved;
  // Same reasoning for the fields that came with «ابدأ الوقت» and the room's
  // own times: a game saved before them carries on as it was — bell open,
  // the default times.
  return {
    ...state,
    bellFor: state.bellFor ?? null,
    bellOpen: state.bellOpen ?? true,
    bellStage: state.bellStage ?? (state.bellFor ? 'start' : 'free'),
    timers: cleanTimers(state.timers),
  };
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
  /**
   * The one phone holding the host link (its `hostDeviceId`), or null while
   * nobody has opened it. Kept with the room so a reload of the main screen
   * does not hand the seat to whoever asks next. Freed by «تغيير جوال المقدّم».
   */
  hostId?: string | null;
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
  return {
    ...room,
    gameId: typeof room.gameId === 'string' ? room.gameId : null,
    hostId: typeof room.hostId === 'string' ? room.hostId : null,
  };
}

export function hasSavedGame(): boolean {
  const state = loadGame();
  return !!state && !state.winner;
}

/* ── The room's times ────────────────────────────────────
   The last times a room chose on the setup screen, offered
   again next game so nobody has to re-type them.           */

const TIMERS_KEY = 'timers';

export function loadTimers(): Timers {
  return cleanTimers(load<Partial<Timers>>(GAME_ID, TIMERS_KEY));
}

export function saveTimers(timers: Timers): void {
  save<Timers>(GAME_ID, TIMERS_KEY, timers);
}

/* ── This phone, as the host ─────────────────────────────
   The host link works on one phone at a time. Each phone
   that opens it is known by this id — kept in localStorage,
   not sessionStorage, so the host closing the tab and
   opening the link again is still the same host.          */

const HOST_DEVICE_KEY = 'hostDevice';

export function hostDeviceId(): string {
  const kept = load<string>(GAME_ID, HOST_DEVICE_KEY);
  if (typeof kept === 'string' && kept.length >= 8) return kept;
  let minted: string;
  try {
    minted = crypto.randomUUID();
  } catch {
    minted = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  }
  save<string>(GAME_ID, HOST_DEVICE_KEY, minted);
  return minted;
}
