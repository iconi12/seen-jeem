import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { HexBoard } from '../components/HexBoard';
import { QrPanel } from '../components/QrPanel';
import { useGame } from '../state/GameContext';
import { useRoomHost } from '../room/useRoom';
import { RoomStatusBar } from '../components/RoomStatusBar';
import type { RoomMessage } from '../room/channel';
import { admit, mayRing, teamOf, type Player } from '../lib/players';
import {
  lastAccepted,
  rememberAccepted,
  verifyHostCommand,
  type HostCommandBody,
  type HostProof,
} from '../room/hostAuth';
import { useBell, useBellOn, useTickOn } from '../lib/useBell';
import { withTransport } from '../room/transport';
import { BOARD_SIZE } from '../types';
import '../components/game.css';

/**
 * The main screen — the one everybody can see.
 *
 * It shows the board and nothing else that matters: no question, no answer,
 * no list of candidates. Tapping a hexagon only highlights it; the questions
 * live on the host's phone. That separation is the whole reason the game works
 * in a living room, so it is worth stating plainly here.
 */
export function BoardPage() {
  const { state, dispatch, room, setRoom } = useGame();
  const navigate = useNavigate();
  /**
   * Who buzzed first — id AND name. The name is what goes on screen; the id
   * is what the phones compare themselves against. Keeping only the name
   * meant two players called «سعود» were the same person to the room, so
   * either one pressing lit up both of their phones.
   */
  const [buzzed, setBuzzed] = useState<{ id: string; name: string } | null>(null);
  // Who rang first, readable the instant a ring arrives. Deciding «first»
  // inside a setBuzzed updater was unreliable: React may run that updater
  // later, and the real winner was then told «أحد سبقك».
  const buzzedRef = useRef(buzzed);
  useEffect(() => {
    buzzedRef.current = buzzed;
  }, [buzzed]);

  /**
   * The room's roster, and the reason this screen holds it: it is the only
   * writer in the room, so it is the only device that can say whether a name
   * is free. Before this, joining was a phone deciding about itself and the
   * room never hearing about it at all.
   */
  const [players, setPlayers] = useState<Player[]>([]);
  // A mirror kept in step SYNCHRONOUSLY. Two phones can send `join` in the
  // same tick, and a decision read out of React state would be made against
  // the roster as it was before the first of them — so both would be told
  // the name was free.
  const playersRef = useRef<Player[]>([]);

  /**
   * The one phone holding the host link. The first phone to claim it gets
   * it; every command is then accepted only from that phone, so a second
   * person who scans the host code can neither run the round nor see that
   * they could. Kept with the room (reload-proof) and freed only by
   * «تغيير جوال المقدّم» below.
   */
  const [hostId, setHostIdState] = useState<string | null>(room?.hostId ?? null);
  const hostIdRef = useRef(hostId);
  // The highest host-command counter accepted so far (see hostAuth.ts).
  const lastHostN = useRef(room ? lastAccepted(room.code) : 0);
  const roomRef = useRef(room);
  roomRef.current = room;
  const setHostId = useCallback(
    (next: string | null) => {
      hostIdRef.current = next;
      setHostIdState(next);
      const r = roomRef.current;
      if (r) setRoom({ ...r, hostId: next });
    },
    [setRoom],
  );

  // Same reason, for the game state: `onCommand` is handed to the channel
  // once and a ring has to be judged against the bell as it is NOW, not as
  // it was when the callback was built.
  const stateRef = useRef(state);
  stateRef.current = state;

  /**
   * The clock this screen owns.
   *
   * Both countdowns live here and nowhere else, because this is the device
   * everybody is looking at and the only one whose clock the room agrees
   * on. The phones are told the number, not the deadline — see the note on
   * `countdown` in channel.ts.
   */
  const [deadline, setDeadline] =
    useState<{ kind: 'exclusive' | 'answer'; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!state.cells.length) navigate('/huroof/setup', { replace: true });
    else if (state.phase === 'done') navigate('/huroof/result');
  }, [state.cells.length, state.phase, navigate]);

  // A fresh hexagon starts a fresh race.
  useEffect(() => {
    setBuzzed(null);
  }, [state.active]);

  /* ── The two countdowns ───────────────────────────────────
     They never run at once. A ring cancels the team's window — they used
     it — so the answer clock simply replaces it. The lengths are the
     room's own, chosen on the setup screen (state.timers, 0 = off). */

  // A team's window: the head start after «ابدأ الوقت», or the other
  // team's turn after a miss. Nothing counts while the bell is closed.
  useEffect(() => {
    if (state.phase !== 'open' || !state.bellOpen || state.bellFor === null) return;
    const seconds = state.bellStage === 'other' ? state.timers.other : state.timers.head;
    if (seconds <= 0) return;
    setDeadline({ kind: 'exclusive', at: Date.now() + seconds * 1000 });
    setNow(Date.now());
    // `state.active` is in here so a NEW hexagon restarts it; `bellFor` so
    // the other team's turn starts its own clock, and so it stops the
    // moment the bell opens to both.
  }, [state.phase, state.active, state.bellOpen, state.bellFor, state.bellStage, state.timers]);

  // The answer clock. Without it a room that forgets to award is stuck with
  // a bell that reads as taken and nobody able to ring. At 0 the room chose
  // no limit: the ring stands until the host decides, and the team's
  // window stops (they rang).
  useEffect(() => {
    if (!buzzed) return;
    if (state.timers.answer <= 0) {
      setDeadline(null);
      return;
    }
    setDeadline({ kind: 'answer', at: Date.now() + state.timers.answer * 1000 });
    setNow(Date.now());
    // Only a new ring starts it; the times do not change mid-game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buzzed]);

  // Nothing is counting while no hexagon is open.
  useEffect(() => {
    if (state.phase !== 'open') setDeadline(null);
  }, [state.phase]);

  /**
   * A clock outlives its reason, so take it away when the reason goes.
   *
   * The case that caught this: «إعادة الجرس» clears the ring and opens the
   * bell, both correct — and the ten-second answer clock carried on
   * counting down on the wall with nothing left to count. A countdown that
   * is not counting anything is worse than no countdown, because the room
   * reads it as a deadline they are still under.
   *
   * Declared after the two setters so it can only ever remove a clock that
   * has become stale, never the one just started.
   */
  useEffect(() => {
    setDeadline((d) => {
      if (!d) return d;
      if (d.kind === 'answer' && !buzzed) return null;
      if (d.kind === 'exclusive' && (state.bellFor === null || !state.bellOpen)) return null;
      return d;
    });
  }, [buzzed, state.bellFor, state.bellOpen]);

  // Four ticks a second: the number on screen is whole seconds, and at one
  // tick a second it visibly lags the moment it should change.
  useEffect(() => {
    if (!deadline) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [deadline]);

  const secondsLeft =
    deadline === null ? null : Math.max(0, Math.ceil((deadline.at - now) / 1000));

  // Expiry. Both endings are a miss: a window that ran out with no ring and
  // a ring that went unanswered cost the same thing. The reducer decides
  // where the bell goes next (the other team, or both).
  useEffect(() => {
    if (deadline === null || now < deadline.at) return;
    setDeadline(null);
    if (deadline.kind === 'answer') {
      const ringer = buzzedRef.current;
      setBuzzed(null);
      dispatch({ type: 'miss', team: ringer ? teamOf(playersRef.current, ringer.id) : null });
    } else {
      dispatch({ type: 'miss', team: stateRef.current.bellFor });
    }
  }, [deadline, now, dispatch]);

  /**
   * Whether a command really comes from the host phone: the secret token
   * AND the phone holding the seat. A command from the token holder while
   * the seat is empty claims it — the same as `claimHost`.
   */
  const fromHost = useCallback(
    async (m: HostCommandBody & Partial<HostProof>): Promise<boolean> => {
      const code = room?.code;
      if (!code || !(await verifyHostCommand(room?.hostToken, code, m, m))) return false;
      // A recording played back: its counter is not above the last one
      // this screen accepted.
      const n = m.n as number;
      if (n <= lastHostN.current) return false;
      lastHostN.current = n;
      rememberAccepted(code, n);
      if (hostIdRef.current === null) setHostId(m.id);
      return hostIdRef.current === m.id;
    },
    [room?.code, room?.hostToken, setHostId],
  );

  const onCommand = useCallback(
    async (m: RoomMessage, reply: (out: RoomMessage) => void) => {
      switch (m.kind) {
        case 'claimHost':
          // First phone wins — `fromHost` seats it when the seat is empty.
          // Anyone else learns from the snapshot that the seat is not
          // theirs — no reply needed.
          await fromHost(m);
          return;
        case 'award':
          if (!(await fromHost(m))) return;
          // «لا أحد» no longer closes the hexagon — the reducer keeps it in
          // play and opens the bell — but the ring that was standing has to
          // go either way, or the next team cannot press.
          setBuzzed(null);
          dispatch({ type: 'award', team: m.team });
          return;
        case 'clearBuzz': {
          if (!(await fromHost(m))) return;
          // «إعادة الجرس» is how a host says "wrong answer" — that is how
          // the room actually uses it — so it is a miss for the ringer's
          // team: the bell moves on (to the other team, or to both).
          // Leaving it with the team that just got it wrong would hand them
          // a second private go.
          const ringer = buzzedRef.current;
          setBuzzed(null);
          dispatch({ type: 'miss', team: ringer ? teamOf(playersRef.current, ringer.id) : null });
          return;
        }
        case 'startBell':
          if (!(await fromHost(m))) return;
          dispatch({ type: 'startBell' });
          return;
        case 'join': {
          // A phone that reloads sends `join` again with the id it kept, so
          // the check has to ignore the asker's own entry — otherwise a
          // player is locked out of the room by themselves.
          const seat = admit(playersRef.current, m);
          if (seat.kind === 'ignore') return;
          if (seat.kind === 'taken') {
            reply({ kind: 'joinResult', id: seat.id, ok: false, reason: 'taken' });
            return;
          }
          if (seat.players !== playersRef.current) {
            playersRef.current = seat.players;
            setPlayers(playersRef.current);
          }
          reply({ kind: 'joinResult', id: seat.id, ok: true });
          return;
        }
        case 'buzz': {
          // The rule lives HERE, not on the phone. A greyed-out buzzer is a
          // courtesy; anyone can reload a page with a patched script, and
          // the screen everybody is looking at is the only place a ring can
          // actually be refused.
          if (!mayRing(playersRef.current, m.id, stateRef.current.bellFor)) {
            reply({ kind: 'buzzRejected', id: m.id, reason: 'notYourTeam' });
            return;
          }
          // No open letter, no bell: a press landing just after an award
          // must not ring over a bare board.
          if (stateRef.current.phase !== 'open') {
            reply({ kind: 'buzzRejected', id: m.id, reason: 'taken' });
            return;
          }
          // Letter picked, but the host has not pressed «ابدأ الوقت» yet.
          if (!stateRef.current.bellOpen) {
            reply({ kind: 'buzzRejected', id: m.id, reason: 'closed' });
            return;
          }
          // First one in wins. Only the winner is ever shown — a ranked list
          // invites arguing about places that never mattered.
          if (buzzedRef.current) {
            reply({ kind: 'buzzRejected', id: m.id, reason: 'taken' });
            return;
          }
          // The name on the screen is the one this player JOINED with, not
          // whatever the message claims.
          buzzedRef.current = {
            id: m.id,
            name: playersRef.current.find((p) => p.id === m.id)?.name ?? '',
          };
          setBuzzed(buzzedRef.current);
          return;
        }
        default:
      }
    },
    [dispatch, fromHost],
  );

  /* ── The bell ─────────────────────────────────────────────
     Keyed on WHO buzzed, so it rings once on the edge into a ring and not
     again while that ring stands — the snapshot republishes several times a
     second and ringing on the state would chime until the host awarded. */
  const bell = useBell();
  useBellOn(buzzed?.id ?? null);

  /* The last five seconds of whichever clock is running, ticking up in
     pitch. Here and nowhere else: this is the screen the room is looking
     at, and six phones counting slightly out of step with each other is
     worse than one screen counting alone. */
  useTickOn(secondsLeft);

  const snapshot = useMemo(
    () => ({
      state,
      buzzedName: buzzed?.name ?? null,
      buzzedId: buzzed?.id ?? null,
      players,
      bellFor: state.bellFor,
      countdown:
        deadline && secondsLeft !== null ? { kind: deadline.kind, left: secondsLeft } : null,
      hostId,
    }),
    [state, buzzed, players, deadline, secondsLeft, hostId],
  );
  const roomStatus = useRoomHost(room?.code ?? null, snapshot, onCommand);

  if (!state.cells.length) return null;

  const remaining = BOARD_SIZE * BOARD_SIZE - state.claimed;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <div className="hf">
      {/* The main screen needs it too: the host's phone and the players'
          phones are all talking to THIS device, so a connection that never
          comes up is this screen's problem to report. */}
      <RoomStatusBar status={roomStatus} />
      <header className="hf__bar">
        <Logo to="/" />
        <span className="hf__spacer" />
        <span className="hf-q__hint">بقي {ar(remaining)} خلية</span>
        {/* Frees the host link for another phone — the host's died, or
            they want to switch. The next phone to open the link takes it. */}
        {hostId && (
          <Button variant="ghost" size="sm" onClick={() => setHostId(null)}>
            تغيير جوال المقدّم
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => navigate('/games')}>
          خروج
        </Button>
      </header>

      {/* Over the board, not in the column above it. In the column it was a
          line of text among other lines and the room had to hunt for it;
          this is the one moment in a round where everybody needs to know
          the same thing at the same instant. */}
      {/* Sound needs permission on this page and the room may not have
          given it — nobody has to touch a television. Only shown while it
          is actually blocked, and gone the moment anything is tapped. */}
      {bell.blocked && (
        <button type="button" className="hf-sound" onClick={bell.prime}>
          🔔 فعّلوا صوت الجرس
        </button>
      )}

      {/* The clock, on the screen the whole room is looking at.
          Deliberately NOT on the phones as a number of its own: a phone
          two seconds out would contradict the television, and the one
          thing a countdown has to be is the same for everybody. */}
      {state.phase === 'open' && secondsLeft !== null && deadline && (
        <div
          className={`hf-clock hf-clock--${deadline.kind}${
            secondsLeft <= 5 ? ' hf-clock--last' : ''
          }`}
          role="timer"
          aria-live="off"
        >
          <span className="hf-clock__label">
            {deadline.kind === 'exclusive'
              ? `الجرس: ${state.names[state.bellFor ?? state.turn]}`
              : 'للإجابة'}
          </span>
          <span className="hf-clock__num">{ar(secondsLeft)}</span>
        </div>
      )}

      {/* Whose bell it is, once the head start is over. Without this the
          room cannot tell "open to everybody" from "nobody has rung yet". */}
      {state.phase === 'open' && !state.bellOpen && (
        <p className="hf-openbell hf-openbell--wait">بانتظار المقدّم يبدأ الوقت</p>
      )}
      {state.phase === 'open' && state.bellOpen && state.bellFor === null && !buzzed && (
        <p className="hf-openbell">الجرس مفتوح للفريقين</p>
      )}

      {buzzed && (
        <div className="hf-buzz" role="status" aria-live="assertive">
          <span className="hf-buzz__label">أسرع جرس</span>
          <span className="hf-buzz__name">{buzzed.name}</span>
        </div>
      )}

      <main className="hf__main">
        <HexBoard
          cells={state.cells}
          active={state.active}
          onPick={(index) => dispatch({ type: 'pick', index })}
        />

        {/* Latecomers can still join, so the player code stays up all game. */}
        {room && state.claimed === 0 && (
          <QrPanel
            tone="player"
            title="للانضمام"
            note="امسحوا الرمز ليصير الجرس في أيديكم."
            value={withTransport(`${origin}/huroof/join/${room.code}`)}
          />
        )}
      </main>

      {/* The host code, back on screen whenever nobody holds the host link:
          after «تغيير جوال المقدّم», or a game started before any host phone
          scanned. The address is no longer printed anywhere, so this is how
          the new phone gets in — it takes the seat the moment it opens the
          link, and this goes away. */}
      {room && hostId === null && state.phase !== 'done' && (
        <div className="hf-hostqr" role="dialog" aria-label="رمز مقدّم الأسئلة">
          <QrPanel
            tone="host"
            title="لمقدّم الأسئلة"
            note="امسحه بجوال المقدّم — الأسئلة والإجابات تظهر عنده وحده."
            value={withTransport(`${origin}/huroof/host/${room.code}/${room.hostToken}`)}
          />
        </div>
      )}
    </div>
  );
}
