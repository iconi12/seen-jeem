import type { Team } from '../types';

/**
 * Who is in the room, and how two names are told apart.
 *
 * Players never authenticate, so a name is the only thing anybody types.
 * That made it the identity as well, and identity by free text is what broke
 * the buzzer: two people called «سعود» were one person as far as the room was
 * concerned, so when either pressed, BOTH phones lit up with «أنت الأسرع».
 *
 * Two separate fixes live here, and they are separate on purpose:
 *
 *   • `normaliseName` decides whether a name is ALREADY TAKEN, so the room
 *     can refuse the second «سعود» at the door. That is the part a player
 *     sees and the part that keeps the scoreboard readable.
 *
 *   • `PlayerId` is what the buzz actually carries. Even with unique names
 *     enforced, matching on text is fragile — a rename, a stray space, a
 *     phone that reconnects — and the id makes «did I win?» exact.
 */

/**
 * Two names collide when they are the same name typed differently.
 *
 * Deliberately conservative. It folds the things that are plainly the same
 * word — surrounding and doubled spaces, Latin case, Arabic tatweel and the
 * harakat nobody types consistently — and stops there. It does NOT fold أ/ا/إ
 * or ة/ه: «سما» and «أسما» are different names, and a room that told someone
 * their name was taken when a different person was in it would be a worse
 * bug than the one this fixes.
 */
export function normaliseName(name: string): string {
  return (
    name
      .normalize('NFKC')
      // Harakat and the superscript alef: decoration on the same letters.
      .replace(/[ً-ْٰ]/g, '')
      // Tatweel — the stretching dash — is never part of a name.
      .replace(/ـ/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLocaleLowerCase('ar')
  );
}

/** Whether a typed name is usable at all, before anyone checks collisions. */
export function isUsableName(name: string): boolean {
  return normaliseName(name).length > 0;
}

export interface Player {
  /** Stable per phone, minted once and kept across a reload. */
  id: string;
  /** Exactly as typed — this is what goes on screen. */
  name: string;
  /**
   * Which team this phone plays for.
   *
   * The room needs it because the bell is not always open to everybody: the
   * team that chose the letter gets the first fifteen seconds alone, and a
   * ring can only be judged against the ringer's team. Before this the app
   * never asked — the host decided who a right answer belonged to — and with
   * an exclusive bell there is nothing to decide it from.
   */
  team: Team;
}

/**
 * Whether `name` is already someone else's.
 *
 * `selfId` is what makes a reload work: the phone rejoins with the id it
 * kept, and must not be told its own name is taken.
 */
export function nameTaken(
  players: readonly Player[],
  name: string,
  selfId: string,
): boolean {
  const wanted = normaliseName(name);
  return players.some((p) => p.id !== selfId && normaliseName(p.name) === wanted);
}

/**
 * The roster after a join. Rejoining under the same id replaces that entry
 * rather than adding a second one, so a player who refreshes does not appear
 * twice on the main screen.
 */
export function withPlayer(players: readonly Player[], player: Player): Player[] {
  const rest = players.filter((p) => p.id !== player.id);
  return [...rest, player];
}

/** The longest name a phone may join with (the form allows the same). */
export const NAME_MAX = 20;
/** More phones than any living room holds; past it the door is shut. */
export const ROSTER_MAX = 60;

export type Admission =
  /** Not a join this room can read at all: say nothing. */
  | { kind: 'ignore' }
  | { kind: 'taken'; id: string }
  | { kind: 'ok'; id: string; players: Player[] };

/**
 * What the main screen does with a `join`.
 *
 * The message comes off a channel anybody in the room can write to, so
 * nothing in it is trusted: the id, name and team are checked for shape and
 * size, the room has a ceiling, and — the part that matters most — a seat
 * that is already taken is KEPT AS IT IS. Before this, a second `join`
 * carrying somebody else's id renamed them or moved them to the other
 * team, and their own buzzes were then refused as «not your team».
 * A phone that reloads still gets «ok»: it asks for the seat it already has.
 */
export function admit(players: Player[], m: unknown): Admission {
  if (typeof m !== 'object' || m === null) return { kind: 'ignore' };
  const j = m as { id?: unknown; name?: unknown; team?: unknown };
  if (typeof j.id !== 'string' || j.id === '' || j.id.length > 80) return { kind: 'ignore' };
  if (typeof j.name !== 'string') return { kind: 'ignore' };
  if (j.team !== 'A' && j.team !== 'B') return { kind: 'ignore' };
  const name = j.name.replace(/s+/g, ' ').trim();
  if (!isUsableName(name) || name.length > NAME_MAX) return { kind: 'ignore' };

  if (players.some((p) => p.id === j.id)) return { kind: 'ok', id: j.id, players };
  if (nameTaken(players, name, j.id)) return { kind: 'taken', id: j.id };
  if (players.length >= ROSTER_MAX) return { kind: 'ignore' };
  return { kind: 'ok', id: j.id, players: [...players, { id: j.id, name, team: j.team }] };
}

/** The team a given phone is on, or null if it never joined. */
export function teamOf(players: readonly Player[], id: string): Team | null {
  return players.find((p) => p.id === id)?.team ?? null;
}

/**
 * Whether `id` may ring right now.
 *
 * `bellFor === null` is the open bell — anybody in the room. Otherwise only
 * that team, and only if this phone actually joined: a device that never
 * picked a team has no side and cannot ring.
 */
export function mayRing(
  players: readonly Player[],
  id: string,
  bellFor: Team | null,
): boolean {
  const team = teamOf(players, id);
  if (team === null) return false;
  return bellFor === null || bellFor === team;
}

/** How many have signed up for each side — the setup screen shows this. */
export function teamCounts(players: readonly Player[]): Record<Team, number> {
  return {
    A: players.filter((p) => p.team === 'A').length,
    B: players.filter((p) => p.team === 'B').length,
  };
}

const ID_KEY = 'sj:huroof:playerId';

/**
 * This phone's id for this room.
 *
 * Kept in `sessionStorage` rather than memory so a reload — a dropped
 * connection, a phone that locked, a fat-fingered pull-to-refresh — comes
 * back as the same player instead of being told its own name is taken. Kept
 * in SESSION storage rather than local so two tabs on one phone are two
 * players, which is how the room is tested.
 */
export function getPlayerId(): string {
  try {
    const found = sessionStorage.getItem(ID_KEY);
    if (found) return found;
  } catch {
    // Private mode, or storage disabled. A per-load id still works for a
    // player who does not reload, which is better than refusing to play.
  }
  const minted = mintId();
  try {
    sessionStorage.setItem(ID_KEY, minted);
  } catch {
    /* as above */
  }
  return minted;
}

function mintId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `p-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}
