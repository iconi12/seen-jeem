import { describe, expect, it } from 'vitest';
import {
  STEP_SECONDS,
  hostReducer,
  initialHostState,
  joinCheck,
  privateView,
  publicView,
  type HostAction,
} from './hostReducer';
import { autoMafiaCount, dealRoles, mafiaCountFor, maxMafia, tallyVotes, winnerOf } from '../lib/rules';
import { DEFAULT_SETTINGS, SKIP, type HostState, type Role } from '../types';

const run = (s: HostState, ...actions: HostAction[]) => actions.reduce(hostReducer, s);
const ticks = (s: HostState, n: number) =>
  Array.from({ length: n }).reduce<HostState>((acc) => hostReducer(acc, { type: 'tick' }), s);

/** Ticks until the phase changes (or gives up). */
function untilPhaseChanges(s: HostState): HostState {
  const from = s.phase;
  for (let i = 0; i < 200 && s.phase === from; i++) s = hostReducer(s, { type: 'tick' });
  return s;
}

const ROLES: Record<string, Role> = {
  m: 'mafia',
  d: 'doctor',
  x: 'detective',
  c1: 'citizen',
  c2: 'citizen',
};

/** Five players in, roles dealt, all ready, night started. */
function started(roles = ROLES): HostState {
  let s = initialHostState('ABCDEF');
  for (const id of Object.keys(roles)) {
    s = hostReducer(s, { type: 'join', id, name: `p-${id}`, pub: null });
  }
  s = hostReducer(s, { type: 'deal', roles });
  for (const id of Object.keys(roles)) {
    s = hostReducer(s, { type: 'act', from: id, action: { t: 'ready' } });
  }
  return hostReducer(s, { type: 'start' });
}

describe('rules', () => {
  it('picks the mafia count from the player count', () => {
    expect(autoMafiaCount(4)).toBe(1);
    expect(autoMafiaCount(6)).toBe(1);
    expect(autoMafiaCount(7)).toBe(2);
    expect(autoMafiaCount(10)).toBe(2);
    expect(autoMafiaCount(11)).toBe(3);
  });

  it('never lets the mafia start as half the room', () => {
    expect(maxMafia(4)).toBe(1);
    expect(maxMafia(7)).toBe(3);
    expect(mafiaCountFor(5, { ...DEFAULT_SETTINGS, mafiaCount: 4 })).toBe(2);
  });

  it('deals one doctor, one detective, the mafia, and citizens', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const roles = Object.values(dealRoles(ids, DEFAULT_SETTINGS, Math.random));
    expect(roles.filter((r) => r === 'mafia')).toHaveLength(2);
    expect(roles.filter((r) => r === 'doctor')).toHaveLength(1);
    expect(roles.filter((r) => r === 'detective')).toHaveLength(1);
    expect(roles.filter((r) => r === 'citizen')).toHaveLength(3);
  });

  it('counts votes: a clear top leaves, a tie or enough skips keeps everyone', () => {
    expect(tallyVotes({ a: 'x', b: 'x', c: 'y' }).out).toBe('x');
    expect(tallyVotes({ a: 'x', b: 'y' }).out).toBeNull();
    expect(tallyVotes({ a: 'x', b: SKIP }).out).toBeNull();
    expect(tallyVotes({ a: SKIP, b: SKIP }).out).toBeNull();
    expect(tallyVotes({}).out).toBeNull();
  });

  it('town wins with no mafia left; mafia wins at parity', () => {
    const p = (role: Role, alive = true) => ({
      id: Math.random().toString(),
      name: '',
      pub: null,
      role,
      alive,
      ready: true,
    });
    expect(winnerOf([p('mafia', false), p('citizen')])).toBe('town');
    expect(winnerOf([p('mafia'), p('citizen')])).toBe('mafia');
    expect(winnerOf([p('mafia'), p('citizen'), p('doctor')])).toBeNull();
  });
});

describe('the lobby', () => {
  it('refuses a taken name, a late joiner, and lets a reload back in', () => {
    let s = initialHostState('ABCDEF');
    s = hostReducer(s, { type: 'join', id: '1', name: 'سعود', pub: null });
    expect(joinCheck(s, '2', ' سعود ', null)).toBe('taken');
    expect(joinCheck(s, '1', 'سعود', null)).toBeNull();
    expect(joinCheck(s, '1', 'سعود', { kty: 'EC' })).toBe('taken');
    s = { ...s, phase: 'roles' };
    expect(joinCheck(s, '3', 'فهد', null)).toBe('started');
  });

  it('needs four players to deal, and everyone ready to start', () => {
    let s = initialHostState('ABCDEF');
    for (const id of ['a', 'b', 'c']) s = hostReducer(s, { type: 'join', id, name: id, pub: null });
    s = hostReducer(s, { type: 'deal', roles: {} });
    expect(s.phase).toBe('lobby');

    s = hostReducer(s, { type: 'join', id: 'd', name: 'd', pub: null });
    s = hostReducer(s, {
      type: 'deal',
      roles: { a: 'mafia', b: 'doctor', c: 'detective', d: 'citizen' },
    });
    expect(s.phase).toBe('roles');
    expect(hostReducer(s, { type: 'start' }).phase).toBe('roles');

    for (const id of ['a', 'b', 'c', 'd']) {
      s = hostReducer(s, { type: 'act', from: id, action: { t: 'ready' } });
    }
    expect(hostReducer(s, { type: 'start' }).phase).toBe('nightFall');
  });
});

describe('a night', () => {
  it('kills the mafia target when the doctor saves someone else', () => {
    let s = untilPhaseChanges(started()); // → mafia
    expect(s.phase).toBe('mafia');
    s = run(s, { type: 'act', from: 'm', action: { t: 'pick', target: 'c1' } });
    s = untilPhaseChanges(s); // → mafiaSleep
    s = untilPhaseChanges(s); // → doctor
    expect(s.phase).toBe('doctor');
    s = run(s, { type: 'act', from: 'd', action: { t: 'pick', target: 'c2' } });
    s = untilPhaseChanges(untilPhaseChanges(s)); // → detective
    s = run(s, { type: 'act', from: 'x', action: { t: 'pick', target: 'm' } });
    expect(s.detectiveLog.at(-1)?.isMafia).toBe(true);
    s = run(s, { type: 'act', from: 'x', action: { t: 'done' } }); // → detectiveSleep
    s = untilPhaseChanges(untilPhaseChanges(s)); // → morning
    expect(s.phase).toBe('morning');
    expect(s.lastKilled).toBe('c1');
    expect(s.players.find((p) => p.id === 'c1')?.alive).toBe(false);
    expect(publicView(s, null).lastKilledName).toBe('p-c1');
  });

  it('nobody dies when the doctor guesses right', () => {
    let s = untilPhaseChanges(started());
    s = run(s, { type: 'act', from: 'm', action: { t: 'pick', target: 'c1' } });
    s = untilPhaseChanges(untilPhaseChanges(s));
    s = run(s, { type: 'act', from: 'd', action: { t: 'pick', target: 'c1' } });
    while (s.phase !== 'morning') s = hostReducer(s, { type: 'next' });
    expect(s.lastKilled).toBeNull();
    // …and the morning says they were attacked and saved.
    expect(s.lastSaved).toBe('c1');
    expect(publicView(s, null).lastSavedName).toBe('p-c1');
    expect(s.players.find((p) => p.id === 'c1')?.alive).toBe(true);
  });

  it('the mafia cannot pick one of their own', () => {
    const s = untilPhaseChanges(started());
    const after = run(s, { type: 'act', from: 'm', action: { t: 'pick', target: 'm' } });
    expect(after.mafiaPicks.m).toBeUndefined();
  });

  it('two mafia must agree on one target', () => {
    let s = untilPhaseChanges(
      started({ m1: 'mafia', m2: 'mafia', d: 'doctor', x: 'detective', c1: 'citizen', c2: 'citizen', c3: 'citizen' }),
    );
    s = run(s, { type: 'act', from: 'm1', action: { t: 'pick', target: 'c1' } });
    s = run(s, { type: 'act', from: 'm2', action: { t: 'pick', target: 'c2' } });
    expect(ticks(s, 10).phase).toBe('mafia');
    expect(privateView(s, 'm1')?.task?.teamPicks).toEqual([{ name: 'p-m2', target: 'p-c2' }]);
    s = run(s, { type: 'act', from: 'm2', action: { t: 'pick', target: 'c1' } });
    expect(ticks(s, STEP_SECONDS.afterPick).phase).toBe('mafiaSleep');
  });

  it('limits the doctor saving themselves to the setting', () => {
    let s = started();
    s = { ...s, settings: { ...s.settings, doctorSelfSaves: 0 } };
    while (s.phase !== 'doctor') s = hostReducer(s, { type: 'next' });
    expect(privateView(s, 'd')?.task?.options.some((o) => o.id === 'd')).toBe(false);
    expect(run(s, { type: 'act', from: 'd', action: { t: 'pick', target: 'd' } }).doctorPick).toBeNull();
  });

  it('still calls a dead role, then moves on by itself', () => {
    let s = started();
    s = { ...s, players: s.players.map((p) => (p.id === 'd' ? { ...p, alive: false } : p)) };
    while (s.phase !== 'doctor') s = hostReducer(s, { type: 'next' });
    expect(s.left).toBe(STEP_SECONDS.deadRole);
    expect(ticks(s, STEP_SECONDS.deadRole).phase).toBe('doctorSleep');
  });

  it('hides the roles from the room until the game is over', () => {
    const s = started();
    const view = publicView(s, null);
    expect(JSON.stringify(view)).not.toContain('mafia');
    expect(view.reveal).toBeNull();
  });

  it('only the role being called gets something to pick', () => {
    const s = untilPhaseChanges(started());
    expect(privateView(s, 'm')?.task?.kind).toBe('mafia');
    expect(privateView(s, 'd')?.task).toBeNull();
    expect(privateView(s, 'c1')?.task).toBeNull();
  });
});

describe('the day', () => {
  function toVote(): HostState {
    let s = started();
    while (s.phase !== 'discussion') s = hostReducer(s, { type: 'next' });
    return s;
  }

  it('runs the discussion for the chosen seconds, or until skipped', () => {
    let s = started();
    s = { ...s, settings: { ...s.settings, discussionSeconds: 140 } };
    while (s.phase !== 'discussion') s = hostReducer(s, { type: 'next' });
    expect(s.left).toBe(140);
    expect(ticks(s, 139).phase).toBe('discussion');
    expect(ticks(s, 140).phase).toBe('vote');
    expect(hostReducer(s, { type: 'next' }).phase).toBe('vote');
  });

  it('skips the discussion once every living player presses skip', () => {
    let s = toVote();
    for (const id of ['m', 'd', 'x', 'c1']) {
      s = run(s, { type: 'act', from: id, action: { t: 'skip' } });
    }
    expect(s.phase).toBe('discussion');
    expect(publicView(s, null).players.filter((p) => p.skipped)).toHaveLength(4);
    expect(privateView(s, 'm')?.skipped).toBe(true);
    // Pressing again takes it back.
    s = run(s, { type: 'act', from: 'm', action: { t: 'skip' } });
    expect(privateView(s, 'm')?.skipped).toBe(false);
    s = run(
      s,
      { type: 'act', from: 'm', action: { t: 'skip' } },
      { type: 'act', from: 'c2', action: { t: 'skip' } },
    );
    expect(s.phase).toBe('vote');
  });

  it('a dead player does not count towards skipping', () => {
    let s = toVote();
    s = { ...s, players: s.players.map((p) => (p.id === 'c2' ? { ...p, alive: false } : p)) };
    s = run(s, { type: 'act', from: 'c2', action: { t: 'skip' } });
    expect(s.skipDiscussion).toEqual([]);
    for (const id of ['m', 'd', 'x', 'c1']) {
      s = run(s, { type: 'act', from: id, action: { t: 'skip' } });
    }
    expect(s.phase).toBe('vote');
  });

  it('votes someone out, and the town wins when the mafia goes', () => {
    let s = hostReducer(toVote(), { type: 'next' });
    expect(s.phase).toBe('vote');
    for (const id of ['d', 'x', 'c1', 'c2']) {
      s = run(s, { type: 'act', from: id, action: { t: 'vote', target: 'm' } });
    }
    s = run(s, { type: 'act', from: 'm', action: { t: 'vote', target: SKIP } });
    s = ticks(s, STEP_SECONDS.allVoted);
    expect(s.phase).toBe('voteResult');
    expect(publicView(s, null).voteOut?.name).toBe('p-m');
    s = hostReducer(s, { type: 'next' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('town');
    expect(publicView(s, null).reveal).toHaveLength(5);
  });

  it('a player cannot vote for themselves', () => {
    const s = hostReducer(toVote(), { type: 'next' });
    expect(run(s, { type: 'act', from: 'c1', action: { t: 'vote', target: 'c1' } }).votes.c1).toBeUndefined();
  });

  it('a split vote sends the game into the next night', () => {
    let s = hostReducer(toVote(), { type: 'next' });
    s = run(
      s,
      { type: 'act', from: 'd', action: { t: 'vote', target: 'c1' } },
      { type: 'act', from: 'x', action: { t: 'vote', target: 'c2' } },
      { type: 'next' },
    );
    expect(s.voteOut?.out).toBeNull();
    s = hostReducer(s, { type: 'next' });
    expect(s.phase).toBe('nightFall');
    expect(s.round).toBe(2);
  });

  it('a new game keeps the players and clears the roles', () => {
    const s = hostReducer(started(), { type: 'newGame' });
    expect(s.phase).toBe('lobby');
    expect(s.players).toHaveLength(5);
    expect(s.players.every((p) => p.role === null && p.alive)).toBe(true);
  });
});
