import { isUsableName, normaliseName } from '@games/huroof/lib/players';
import { agreedTarget, tallyVotes, winnerOf } from '../lib/rules';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  SKIP,
  type HostState,
  type JoinRefusal,
  type Phase,
  type PlayerAction,
  type PrivateView,
  type PublicView,
  type Role,
  type Settings,
} from '../types';

/**
 * The narrator's state machine. Pure: the main screen's hook feeds it the
 * room's messages and a tick every second, and publishes what comes out.
 *
 * A night runs:
 *   nightFall → mafia → mafiaSleep → doctor → doctorSleep
 *             → detective → detectiveSleep → dawn → morning
 * then the day:
 *   discussion → vote → voteResult → (next night, or over)
 *
 * A role whose player is dead is still called, for a few seconds, so the
 * room cannot tell the doctor or the detective has gone.
 */

/** How long the narrator's own lines stay up before moving on. */
export const STEP_SECONDS = {
  nightFall: 5,
  sleep: 3,
  dawn: 4,
  morning: 8,
  voteResult: 8,
  /** A role nobody alive holds — called anyway, for this long. */
  deadRole: 6,
  /** After a pick, before the role goes back to sleep. */
  afterPick: 2,
  /** The detective reads the answer, then presses «تمام» (or this runs out). */
  detectiveRead: 8,
  /** Everyone has voted: a moment to change a vote before it closes. */
  allVoted: 3,
} as const;

export const NAME_MAX = 20;

export type HostAction =
  | { type: 'join'; id: string; name: string; pub: JsonWebKey | null }
  | { type: 'remove'; id: string }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'deal'; roles: Record<string, Role> }
  | { type: 'backToLobby' }
  | { type: 'start' }
  | { type: 'act'; from: string; action: PlayerAction }
  | { type: 'tick' }
  | { type: 'next' }
  | { type: 'newGame' };

export function initialHostState(code: string, settings: Settings = DEFAULT_SETTINGS): HostState {
  return {
    code,
    phase: 'lobby',
    settings,
    players: [],
    round: 1,
    left: 0,
    mafiaPicks: {},
    doctorPick: null,
    doctorSelfUsed: 0,
    detectivePick: null,
    detectiveLog: [],
    lastKilled: null,
    lastSaved: null,
    skipDiscussion: [],
    votes: {},
    voteOut: null,
    winner: null,
  };
}

const samePub = (a: JsonWebKey | null, b: JsonWebKey | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Why a join would be refused, or null to let it in. */
export function joinCheck(
  state: HostState,
  id: string,
  name: string,
  pub: JsonWebKey | null,
): JoinRefusal | null {
  const existing = state.players.find((p) => p.id === id);
  // A reload: the same phone, with the key it kept.
  if (existing) return samePub(existing.pub, pub) ? null : 'taken';
  if (state.phase !== 'lobby') return 'started';
  if (!isUsableName(name) || name.trim().length > NAME_MAX) return 'badName';
  const wanted = normaliseName(name);
  if (state.players.some((p) => normaliseName(p.name) === wanted)) return 'taken';
  if (state.players.length >= MAX_PLAYERS) return 'full';
  return null;
}

const holder = (s: HostState, role: Role) =>
  s.players.find((p) => p.role === role) ?? null;
const isAlive = (s: HostState, id: string) => s.players.some((p) => p.id === id && p.alive);

/** Sets a phase up: its clock, and a clean slate for its choices. */
function enter(s: HostState, phase: Phase): HostState {
  switch (phase) {
    case 'nightFall':
      return {
        ...s,
        phase,
        left: STEP_SECONDS.nightFall,
        lastKilled: null,
        lastSaved: null,
        voteOut: null,
      };
    case 'mafia':
      return { ...s, phase, left: 0, mafiaPicks: {} };
    case 'doctor':
      return {
        ...s,
        phase,
        doctorPick: null,
        left: holder(s, 'doctor')?.alive ? 0 : STEP_SECONDS.deadRole,
      };
    case 'detective':
      return {
        ...s,
        phase,
        detectivePick: null,
        left: holder(s, 'detective')?.alive ? 0 : STEP_SECONDS.deadRole,
      };
    case 'mafiaSleep':
    case 'doctorSleep':
    case 'detectiveSleep':
      return { ...s, phase, left: STEP_SECONDS.sleep };
    case 'dawn':
      return { ...s, phase, left: STEP_SECONDS.dawn };
    case 'morning': {
      const { killed, saved } = nightOutcome(s);
      const doctor = holder(s, 'doctor');
      const selfSave = !!doctor && doctor.alive && s.doctorPick === doctor.id;
      return {
        ...s,
        phase,
        left: STEP_SECONDS.morning,
        lastKilled: killed,
        lastSaved: saved,
        doctorSelfUsed: s.doctorSelfUsed + (selfSave ? 1 : 0),
        players: s.players.map((p) => (p.id === killed ? { ...p, alive: false } : p)),
      };
    }
    case 'discussion':
      return {
        ...s,
        phase,
        left: Math.max(1, s.settings.discussionSeconds),
        skipDiscussion: [],
      };
    case 'vote':
      return { ...s, phase, left: 0, votes: {} };
    case 'voteResult': {
      const { out, tally } = tallyVotes(s.votes);
      return {
        ...s,
        phase,
        left: STEP_SECONDS.voteResult,
        voteOut: { out, tally },
        players: s.players.map((p) => (p.id === out ? { ...p, alive: false } : p)),
      };
    }
    case 'over':
      return { ...s, phase, left: 0, winner: winnerOf(s.players) };
    default:
      return { ...s, phase, left: 0 };
  }
}

/** The step after this one. */
/**
 * What the night comes to, from the picks as they stand: who died, or who
 * was attacked and saved. The morning applies it; the narrator reads it a
 * few steps earlier — the picks are final once the doctor is asleep — to
 * have the victim's name ready in the voice by the time it is needed.
 */
export function nightOutcome(s: HostState): { killed: string | null; saved: string | null } {
  const target = agreedTarget(s.players, s.mafiaPicks);
  return {
    killed: target && target !== s.doctorPick ? target : null,
    // The mafia and the doctor picked the same person: they were attacked
    // and saved, and the morning says so.
    saved: target && target === s.doctorPick ? target : null,
  };
}

function advance(s: HostState): HostState {
  switch (s.phase) {
    case 'nightFall':
      return enter(s, 'mafia');
    case 'mafia':
      return enter(s, 'mafiaSleep');
    case 'mafiaSleep':
      return enter(s, 'doctor');
    case 'doctor':
      return enter(s, 'doctorSleep');
    case 'doctorSleep':
      return enter(s, 'detective');
    case 'detective':
      return enter(s, 'detectiveSleep');
    case 'detectiveSleep':
      return enter(s, 'dawn');
    case 'dawn':
      return enter(s, 'morning');
    case 'morning':
      return winnerOf(s.players) ? enter(s, 'over') : enter(s, 'discussion');
    case 'discussion':
      return enter(s, 'vote');
    case 'vote':
      return enter(s, 'voteResult');
    case 'voteResult':
      return winnerOf(s.players)
        ? enter(s, 'over')
        : enter({ ...s, round: s.round + 1 }, 'nightFall');
    default:
      return s;
  }
}

function act(s: HostState, from: string, a: PlayerAction): HostState {
  const me = s.players.find((p) => p.id === from);
  if (!me) return s;

  if (a.t === 'ready') {
    if (s.phase !== 'roles') return s;
    return { ...s, players: s.players.map((p) => (p.id === from ? { ...p, ready: true } : p)) };
  }

  if (!me.alive) return s;

  if (a.t === 'pick') {
    const t = s.players.find((p) => p.id === a.target);
    if (!t || !t.alive) return s;

    if (s.phase === 'mafia' && me.role === 'mafia') {
      if (t.role === 'mafia') return s;
      const mafiaPicks = { ...s.mafiaPicks, [from]: a.target };
      const agreed = agreedTarget(s.players, mafiaPicks);
      return { ...s, mafiaPicks, left: agreed ? STEP_SECONDS.afterPick : 0 };
    }

    if (s.phase === 'doctor' && me.role === 'doctor') {
      if (t.id === me.id && s.doctorSelfUsed >= s.settings.doctorSelfSaves) return s;
      return { ...s, doctorPick: a.target, left: STEP_SECONDS.afterPick };
    }

    if (s.phase === 'detective' && me.role === 'detective') {
      // One check a night.
      if (s.detectivePick || t.id === me.id) return s;
      return {
        ...s,
        detectivePick: a.target,
        detectiveLog: [
          ...s.detectiveLog,
          { round: s.round, targetId: t.id, isMafia: t.role === 'mafia' },
        ],
        left: STEP_SECONDS.detectiveRead,
      };
    }
    return s;
  }

  if (a.t === 'done') {
    if (s.phase === 'detective' && me.role === 'detective' && s.detectivePick) return advance(s);
    return s;
  }

  if (a.t === 'skip') {
    if (s.phase !== 'discussion') return s;
    const had = (s.skipDiscussion ?? []).includes(from);
    const skipDiscussion = had
      ? s.skipDiscussion.filter((id) => id !== from)
      : [...(s.skipDiscussion ?? []), from];
    // Everyone still in the game wants to move on: the timer goes.
    const everyone = s.players.filter((p) => p.alive).every((p) => skipDiscussion.includes(p.id));
    return everyone ? enter({ ...s, skipDiscussion }, 'vote') : { ...s, skipDiscussion };
  }

  if (a.t === 'vote') {
    if (s.phase !== 'vote') return s;
    if (a.target !== SKIP && (a.target === from || !isAlive(s, a.target))) return s;
    const votes = { ...s.votes, [from]: a.target };
    const everyone = s.players.filter((p) => p.alive).every((p) => votes[p.id]);
    return { ...s, votes, left: everyone ? STEP_SECONDS.allVoted : 0 };
  }

  return s;
}

export function hostReducer(s: HostState, a: HostAction): HostState {
  switch (a.type) {
    case 'join': {
      if (joinCheck(s, a.id, a.name, a.pub)) return s;
      if (s.players.some((p) => p.id === a.id)) return s;
      return {
        ...s,
        players: [
          ...s.players,
          { id: a.id, name: a.name.trim(), pub: a.pub, role: null, alive: true, ready: false },
        ],
      };
    }
    case 'remove':
      if (s.phase !== 'lobby') return s;
      return { ...s, players: s.players.filter((p) => p.id !== a.id) };
    case 'settings':
      return { ...s, settings: { ...s.settings, ...a.patch } };
    case 'deal':
      if (s.phase !== 'lobby' || s.players.length < MIN_PLAYERS) return s;
      return {
        ...s,
        phase: 'roles',
        players: s.players.map((p) => ({
          ...p,
          role: a.roles[p.id] ?? 'citizen',
          alive: true,
          ready: false,
        })),
      };
    case 'backToLobby':
      if (s.phase !== 'roles') return s;
      return {
        ...s,
        phase: 'lobby',
        players: s.players.map((p) => ({ ...p, role: null, ready: false })),
      };
    case 'start':
      if (s.phase !== 'roles' || !s.players.every((p) => p.ready)) return s;
      return enter({ ...s, round: 1, doctorSelfUsed: 0, detectiveLog: [] }, 'nightFall');
    case 'act':
      return act(s, a.from, a.action);
    case 'tick':
      if (s.left <= 0) return s;
      return s.left === 1 ? advance({ ...s, left: 0 }) : { ...s, left: s.left - 1 };
    case 'next':
      if (s.phase === 'lobby' || s.phase === 'roles' || s.phase === 'over') return s;
      return advance(s);
    case 'newGame':
      return {
        ...initialHostState(s.code, s.settings),
        players: s.players.map((p) => ({ ...p, role: null, alive: true, ready: false })),
      };
    default:
      return s;
  }
}

/* ── Views ──────────────────────────────────────────────── */

const nameOf = (s: HostState, id: string | null) =>
  (id && s.players.find((p) => p.id === id)?.name) || '';

export function publicView(s: HostState, hostPub: JsonWebKey | null): PublicView {
  return {
    code: s.code,
    hostPub,
    phase: s.phase,
    round: s.round,
    left: s.left,
    discussionSeconds: s.settings.discussionSeconds,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      ready: p.ready,
      voted: s.phase === 'vote' && !!s.votes[p.id],
      skipped: s.phase === 'discussion' && (s.skipDiscussion ?? []).includes(p.id),
    })),
    lastKilledName: s.phase === 'morning' ? nameOf(s, s.lastKilled) || null : null,
    lastSavedName: s.phase === 'morning' ? nameOf(s, s.lastSaved ?? null) || null : null,
    voteOut:
      s.phase === 'voteResult' && s.voteOut
        ? {
            name: nameOf(s, s.voteOut.out) || null,
            skips: s.voteOut.tally[SKIP] ?? 0,
            tally: Object.entries(s.voteOut.tally)
              .filter(([id]) => id !== SKIP)
              .map(([id, count]) => ({ name: nameOf(s, id), count }))
              .sort((a, b) => b.count - a.count),
          }
        : null,
    winner: s.phase === 'over' ? s.winner : null,
    reveal:
      s.phase === 'over'
        ? s.players.map((p) => ({ name: p.name, role: p.role ?? 'citizen', alive: p.alive }))
        : null,
  };
}

export function privateView(s: HostState, id: string): PrivateView | null {
  const me = s.players.find((p) => p.id === id);
  if (!me) return null;

  const alive = s.players.filter((p) => p.alive);
  const others = alive.filter((p) => p.id !== id);
  const opt = (p: { id: string; name: string }) => ({ id: p.id, name: p.name });

  const view: PrivateView = {
    phase: s.phase,
    role: me.role,
    alive: me.alive,
    ready: me.ready,
    skipped: s.phase === 'discussion' && (s.skipDiscussion ?? []).includes(id),
    teammates:
      me.role === 'mafia'
        ? s.players.filter((p) => p.role === 'mafia' && p.id !== id).map((p) => p.name)
        : [],
    task: null,
  };

  if (me.role === 'detective') {
    view.detectiveLog = [...s.detectiveLog]
      .reverse()
      .map((r) => ({ name: nameOf(s, r.targetId), isMafia: r.isMafia }));
  }
  if (me.role === 'doctor') {
    view.doctorSelfLeft = Math.max(0, s.settings.doctorSelfSaves - s.doctorSelfUsed);
  }

  if (!me.alive) return view;

  if (s.phase === 'mafia' && me.role === 'mafia') {
    view.task = {
      kind: 'mafia',
      options: alive.filter((p) => p.role !== 'mafia').map(opt),
      allowSkip: false,
      picked: s.mafiaPicks[id] ?? null,
      teamPicks: alive
        .filter((p) => p.role === 'mafia' && p.id !== id)
        .map((p) => ({ name: p.name, target: nameOf(s, s.mafiaPicks[p.id] ?? null) })),
    };
  } else if (s.phase === 'doctor' && me.role === 'doctor') {
    const selfOk = (view.doctorSelfLeft ?? 0) > 0;
    view.task = {
      kind: 'doctor',
      options: alive.filter((p) => p.id !== id || selfOk).map(opt),
      allowSkip: false,
      picked: s.doctorPick,
    };
  } else if (s.phase === 'detective' && me.role === 'detective') {
    view.task = {
      kind: 'detective',
      options: others.map(opt),
      allowSkip: false,
      picked: s.detectivePick,
    };
  } else if (s.phase === 'vote') {
    view.task = {
      kind: 'vote',
      options: others.map(opt),
      allowSkip: true,
      picked: s.votes[id] ?? null,
    };
  }

  return view;
}
