/**
 * مافيا — shared types.
 *
 * Three kinds of screen share one room:
 *   • the main screen — the narrator. It owns the game and is the only
 *     device that knows everybody's role.
 *   • each player's phone — sees its own role and makes its own choices.
 *
 * What the main screen publishes to the whole room (`PublicView`) never
 * carries a role until the game is over. Each phone's role and choices
 * travel in a `PrivateView`, encrypted for that one phone.
 */

export type Role = 'mafia' | 'doctor' | 'detective' | 'citizen';

export const ROLE_AR: Record<Role, string> = {
  mafia: 'مافيا',
  doctor: 'طبيب',
  detective: 'محقق',
  citizen: 'مواطن',
};

export const ROLE_BLURB: Record<Role, string> = {
  mafia: 'كل ليلة تختار مع فريقك واحد تقتلونه. لا تخلّي أحد يعرف إنك مافيا.',
  doctor: 'كل ليلة تختار واحد تنقذه. إذا اختارته المافيا، ما يموت.',
  detective: 'كل ليلة تختار واحد وتعرف إذا هو مافيا أو لا.',
  citizen: 'ما عندك قدرة في الليل. ركّز في النقاش واكشف المافيا بالتصويت.',
};

export interface Settings {
  /** Discussion time, in seconds. Any whole number the group wants. */
  discussionSeconds: number;
  /** null = picked from the player count. */
  mafiaCount: number | null;
  /** How many times in a game the doctor may protect themselves. 0–100. */
  doctorSelfSaves: number;
}

export const DEFAULT_SETTINGS: Settings = {
  discussionSeconds: 60,
  mafiaCount: null,
  doctorSelfSaves: 1,
};

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;

export type Phase =
  | 'lobby'
  | 'roles'
  | 'nightFall'
  | 'mafia'
  | 'mafiaSleep'
  | 'doctor'
  | 'doctorSleep'
  | 'detective'
  | 'detectiveSleep'
  | 'dawn'
  | 'morning'
  | 'discussion'
  | 'vote'
  | 'voteResult'
  | 'over';

export const NIGHT_PHASES: readonly Phase[] = [
  'nightFall',
  'mafia',
  'mafiaSleep',
  'doctor',
  'doctorSleep',
  'detective',
  'detectiveSleep',
];

export type Winner = 'town' | 'mafia';

/** «Skip» on the vote. */
export const SKIP = 'skip';

export interface PlayerRec {
  id: string;
  name: string;
  /** The phone's public key (JWK), or null where Web Crypto is missing. */
  pub: JsonWebKey | null;
  role: Role | null;
  alive: boolean;
  ready: boolean;
}

export interface DetectiveResult {
  round: number;
  targetId: string;
  isMafia: boolean;
}

export interface HostState {
  code: string;
  phase: Phase;
  settings: Settings;
  players: PlayerRec[];
  round: number;
  /** Seconds left in a timed phase; 0 when the phase does not count down. */
  left: number;
  /** mafia id → target id */
  mafiaPicks: Record<string, string>;
  doctorPick: string | null;
  doctorSelfUsed: number;
  detectivePick: string | null;
  detectiveLog: DetectiveResult[];
  /** The night just resolved: who died, if anyone. */
  lastKilled: string | null;
  /** Who the mafia went for and the doctor saved, if that happened. */
  lastSaved: string | null;
  /** Living players who pressed «تخطَّ النقاش» on their phone. */
  skipDiscussion: string[];
  /** voter id → target id or SKIP */
  votes: Record<string, string>;
  voteOut: { out: string | null; tally: Record<string, number> } | null;
  winner: Winner | null;
}

/* ── What travels over the room ─────────────────────────── */

export interface PublicPlayer {
  id: string;
  name: string;
  alive: boolean;
  ready: boolean;
  voted: boolean;
  /** Pressed «تخطَّ النقاش» on their phone. */
  skipped: boolean;
}

export interface PublicView {
  code: string;
  hostPub: JsonWebKey | null;
  phase: Phase;
  round: number;
  left: number;
  discussionSeconds: number;
  players: PublicPlayer[];
  lastKilledName: string | null;
  lastSavedName: string | null;
  voteOut: { name: string | null; tally: { name: string; count: number }[]; skips: number } | null;
  winner: Winner | null;
  /** Everyone's role — only once the game is over. */
  reveal: { name: string; role: Role; alive: boolean }[] | null;
}

export interface Option {
  id: string;
  name: string;
}

export type TaskKind = 'mafia' | 'doctor' | 'detective' | 'vote';

export interface PrivateView {
  /** Included so every phase change re-sends every phone's view alike. */
  phase: Phase;
  role: Role | null;
  alive: boolean;
  ready: boolean;
  /** This phone pressed «تخطَّ النقاش». */
  skipped: boolean;
  /** Fellow mafia, for a mafia player. */
  teammates: string[];
  task: {
    kind: TaskKind;
    options: Option[];
    allowSkip: boolean;
    picked: string | null;
    /** Mafia only: what each teammate has picked so far. */
    teamPicks?: { name: string; target: string }[];
  } | null;
  /** Detective only: every check so far, newest first. */
  detectiveLog?: { name: string; isMafia: boolean }[];
  /** Doctor only. */
  doctorSelfLeft?: number;
  /** This player's role card picture, if one was uploaded. */
  cardImage?: string | null;
  /** The back of the cards, if one was uploaded. */
  cardBack?: string | null;
}

/** Phone → main screen, inside an encrypted box. */
export type PlayerAction =
  | { t: 'ready' }
  | { t: 'pick'; target: string }
  | { t: 'done' }
  /** «تخطَّ النقاش» — pressed again, it is taken back. */
  | { t: 'skip' }
  | { t: 'vote'; target: string };

export type Box = { iv: string; data: string } | { plain: unknown };

export type JoinRefusal = 'taken' | 'started' | 'full' | 'badName' | 'removed';

export type RoomMsg =
  | { k: 'pub'; view: PublicView }
  /** A phone asking for the state; with an id, its own view is re-sent. */
  | { k: 'hello'; id?: string }
  | { k: 'join'; id: string; name: string; pub: JsonWebKey | null }
  | { k: 'joinResult'; id: string; ok: boolean; reason?: JoinRefusal }
  | { k: 'priv'; to: string; box: Box }
  | { k: 'act'; from: string; box: Box };
