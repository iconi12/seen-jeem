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
import { mayRing, nameTaken, withPlayer, type Player } from '../lib/players';
import { useBell, useBellOn, useTickOn } from '../lib/useBell';
import { withTransport } from '../room/transport';
import { BELL_ANSWER_MS, BELL_EXCLUSIVE_MS, BOARD_SIZE } from '../types';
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
  const { state, dispatch, room } = useGame();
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
     They never run at once. A ring cancels the head start — the team used
     it — so the answer clock simply replaces it. */

  // The head start, for the team that chose this letter.
  useEffect(() => {
    if (state.phase !== 'open' || state.bellFor === null) return;
    setDeadline({ kind: 'exclusive', at: Date.now() + BELL_EXCLUSIVE_MS });
    setNow(Date.now());
    // `state.active` is in here so a NEW hexagon restarts it; `bellFor` so
    // it stops the moment the bell opens. It cannot restart itself after a
    // ring, because every way a ring ends also opens the bell.
  }, [state.phase, state.active, state.bellFor]);

  // The answer clock. Without it a room that forgets to award is stuck with
  // a bell that reads as taken and nobody able to ring.
  useEffect(() => {
    if (!buzzed) return;
    setDeadline({ kind: 'answer', at: Date.now() + BELL_ANSWER_MS });
    setNow(Date.now());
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
      if (d.kind === 'exclusive' && state.bellFor === null) return null;
      return d;
    });
  }, [buzzed, state.bellFor]);

  // Four ticks a second: the number on screen is whole seconds, and at one
  // tick a second it visibly lags the moment it should change.
  useEffect(() => {
    if (!deadline) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [deadline]);

  const secondsLeft =
    deadline === null ? null : Math.max(0, Math.ceil((deadline.at - now) / 1000));

  // Expiry. Both endings open the bell to the room: fifteen seconds of
  // silence and a ring that went nowhere cost the same thing.
  useEffect(() => {
    if (deadline === null || now < deadline.at) return;
    setDeadline(null);
    if (deadline.kind === 'answer') setBuzzed(null);
    dispatch({ type: 'openBell' });
  }, [deadline, now, dispatch]);

  const onCommand = useCallback(
    (m: RoomMessage, reply: (out: RoomMessage) => void) => {
      switch (m.kind) {
        case 'award':
          if (m.token !== room?.hostToken) return;
          // «لا أحد» no longer closes the hexagon — the reducer keeps it in
          // play and opens the bell — but the ring that was standing has to
          // go either way, or the next team cannot press.
          setBuzzed(null);
          dispatch({ type: 'award', team: m.team });
          return;
        case 'clearBuzz':
          if (m.token !== room?.hostToken) return;
          // «إعادة الجرس» is how a host says "wrong answer" — that is how
          // the room actually uses it — so it spends the head start too.
          // Clearing the ring and leaving the bell locked to the team that
          // just got it wrong would hand them a second private go.
          setBuzzed(null);
          dispatch({ type: 'openBell' });
          return;
        case 'join': {
          // A phone that reloads sends `join` again with the id it kept, so
          // the check has to ignore the asker's own entry — otherwise a
          // player is locked out of the room by themselves.
          if (nameTaken(playersRef.current, m.name, m.id)) {
            reply({ kind: 'joinResult', id: m.id, ok: false, reason: 'taken' });
            return;
          }
          playersRef.current = withPlayer(playersRef.current, {
            id: m.id,
            name: m.name.trim(),
            team: m.team,
          });
          setPlayers(playersRef.current);
          reply({ kind: 'joinResult', id: m.id, ok: true });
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
          // First one in wins. Only the winner is ever shown — a ranked list
          // invites arguing about places that never mattered.
          if (buzzedRef.current) {
            reply({ kind: 'buzzRejected', id: m.id, reason: 'taken' });
            return;
          }
          buzzedRef.current = { id: m.id, name: m.name };
          setBuzzed(buzzedRef.current);
          return;
        }
        default:
      }
    },
    [dispatch, room?.hostToken],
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
    }),
    [state, buzzed, players, deadline, secondsLeft],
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
      {state.phase === 'open' && state.bellFor === null && !buzzed && (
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
    </div>
  );
}
