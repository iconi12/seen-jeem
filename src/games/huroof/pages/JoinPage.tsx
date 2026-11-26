import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Button, TextField } from '@platform/components';
import { useRoomGuest } from '../room/useRoom';
import { RoomStatusBar } from '../components/RoomStatusBar';
import { resolveTransport } from '../room/transport';
import type { RoomMessage } from '../room/channel';
import { getPlayerId, isUsableName } from '../lib/players';
import { hexPoints } from '../lib/hex';
import { useBell, useBellOn } from '../lib/useBell';
import { DEFAULT_TEAM_NAMES, TEAMS, type Team } from '../types';
import '../components/game.css';

/**
 * A player's phone: a name, a side, then one big buzzer.
 *
 * Players never authenticate and never touch the database — the room channel
 * is all they get.
 *
 * THE SIDE IS NEW, and it is not a cosmetic. The bell is no longer open to
 * everybody all the time: the team that chose the letter gets the first
 * fifteen seconds alone. A ring can only be judged against the ringer's
 * team, and before this the app never asked — the host decided who a right
 * answer belonged to, which is a judgement you cannot make fifteen seconds
 * before the answer exists.
 *
 * Joining is a REQUEST, not a local flag: the name and the side go to the
 * main screen, which is the only device that knows who else is here, and
 * the phone waits to be let in.
 */

/** How long to wait for the room to answer before offering to try again. */
const JOIN_TIMEOUT_MS = 5000;

const NAME_KEY = 'sj:huroof:playerName';
const TEAM_KEY = 'sj:huroof:playerTeam';

/**
 * The seat this phone took in a room: its id, name and side.
 *
 * Kept in localStorage per room code, so a reload — or the phone dropping
 * the tab while someone checks WhatsApp — puts the player straight back in
 * the same seat. The side is LOCKED by this: before, a reload showed the
 * form again and a player could quietly swap teams mid-game. A new room
 * code is a new game and starts from an empty form.
 */
interface Seat {
  id: string;
  name: string;
  team: Team;
}

const seatKey = (code: string) => `sj:huroof:seat:${code.toUpperCase()}`;

/**
 * Where the seat lives. On a real room (Supabase) it is localStorage, so it
 * outlives the tab. On the LOCAL transport — one browser, every player a
 * tab, which is how the room is tested — it is sessionStorage, or every tab
 * would sit down in the first tab's seat.
 */
function seatStore(): Storage {
  return resolveTransport() === 'local' ? sessionStorage : localStorage;
}

function readSeat(code: string): Seat | null {
  if (!code) return null;
  try {
    const raw = seatStore().getItem(seatKey(code));
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Seat>;
    if (typeof s.id === 'string' && typeof s.name === 'string' && (s.team === 'A' || s.team === 'B')) {
      return { id: s.id, name: s.name, team: s.team };
    }
  } catch {
    /* private mode, or a mangled value — start fresh */
  }
  return null;
}

function writeSeat(code: string, seat: Seat) {
  try {
    seatStore().setItem(seatKey(code), JSON.stringify(seat));
  } catch {
    /* private mode; the seat just will not survive a reload */
  }
}

function clearSeat(code: string) {
  try {
    seatStore().removeItem(seatKey(code));
  } catch {
    /* nothing to clear */
  }
}

function rememberedTeam(): Team {
  try {
    const v = sessionStorage.getItem(TEAM_KEY);
    if (v === 'A' || v === 'B') return v;
  } catch {
    /* private mode */
  }
  return 'A';
}

export function JoinPage() {
  const { code = '' } = useParams();

  // A seat already taken in THIS room wins over everything: same id, same
  // name, same side.
  const seat = useMemo(() => readSeat(code), [code]);

  // Minted once and kept for the tab, so a reload rejoins as the SAME player
  // rather than being told its own name is taken.
  const id = useMemo(() => seat?.id ?? getPlayerId(), [seat]);

  const [name, setName] = useState(() => {
    if (seat) return seat.name;
    try {
      return sessionStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [team, setTeam] = useState<Team>(() => seat?.team ?? rememberedTeam());
  const [joined, setJoined] = useState(false);
  /** True once this phone holds a seat: no form, no team switching. */
  const [locked, setLocked] = useState(seat !== null);
  /**
   * What this phone is asking to be, once جاهز has been pressed.
   *
   * A request that is KEPT, not a one-shot send. It used to fire once and
   * fail five seconds later if nobody answered — and nobody answers until
   * the main screen reaches the board, which is after ابدأوا, which is
   * after people have scanned. Holding it means pressing جاهز once is
   * enough however early you scanned.
   */
  // A returning player asks straight away, without pressing anything.
  const [wanted, setWanted] = useState<{ name: string; team: Team } | null>(() =>
    seat ? { name: seat.name, team: seat.team } : null,
  );
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const timer = useRef(0);
  const refusedTimer = useRef(0);

  const onMessage = useCallback(
    (m: RoomMessage) => {
      // Broadcast reaches every phone, so each one keeps only what is
      // addressed to it.
      if (m.kind === 'buzzRejected' && m.id === id) {
        setRefused(
          m.reason === 'notYourTeam'
            ? 'الجرس مو لفريقكم الحين — انتظروا.'
            : m.reason === 'closed'
              ? 'الجرس مقفل — انتظروا المقدّم يبدأ الوقت.'
              : 'أحد سبقك.',
        );
        window.clearTimeout(refusedTimer.current);
        refusedTimer.current = window.setTimeout(() => setRefused(null), 2500);
        return;
      }
      if (m.kind !== 'joinResult' || m.id !== id) return;
      window.clearTimeout(timer.current);
      if (m.ok) {
        setJoined(true);
        setError(null);
        const w = wantedRef.current;
        if (w) {
          writeSeat(code, { id, name: w.name, team: w.team });
          setLocked(true);
        }
        return;
      }
      // A refusal is final — stop asking, or the retry below would hammer
      // the room with a name it has already said no to. The seat goes too:
      // the room no longer recognises it, so the form comes back.
      setWanted(null);
      clearSeat(code);
      setLocked(false);
      setError(
        m.reason === 'taken'
          ? 'الاسم هذا مأخوذ في الجلسة. اختر غيره.'
          : 'ما قدرنا ندخلك. جرّب مرة ثانية.',
      );
    },
    [id, code],
  );

  const { snapshot, send, status: roomStatus } = useRoomGuest(code || null, onMessage);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(refusedTimer.current);
    },
    [],
  );

  const state = snapshot?.state ?? null;
  const bellFor = snapshot?.bellFor ?? null;

  /**
   * Is a screen listening at all?
   *
   * `snapshot` is null until something in the room publishes one. That is
   * the honest test for "nobody is home", and it is the difference between
   * «the game has not started» and «something went wrong» — two states that
   * used to print the same sentence.
   */
  const roomIsUp = snapshot !== null;

  // Whether the room currently counts this phone as present. The main
  // screen reloading, or the handover from the setup screen to the board,
  // both empty the roster while the phone still thinks it is in.
  const inRoster = snapshot?.players?.some((p) => p.id === id) ?? false;

  /**
   * Ask, and keep asking, until the room says yes.
   *
   * Every two seconds while a request is outstanding. It re-sends after the
   * setup screen hands over to the board, and after the main screen is
   * reloaded — both of which drop the roster and used to leave a player
   * holding a buzzer the room had forgotten about.
   */
  useEffect(() => {
    if (!wanted) return;
    if (joined && inRoster) return;
    if (!roomIsUp) return;

    const ask = () => send({ kind: 'join', id, name: wanted.name, team: wanted.team });
    ask();
    // Only now does a silence mean something went wrong: there IS a screen
    // listening and it is not answering.
    window.clearTimeout(timer.current);
    // A seated player never gives up and never sees the form again — the
    // retry above keeps knocking until the screen answers.
    if (!locked) {
      timer.current = window.setTimeout(() => {
        setError('الشاشة ما ردّت. جرّبوا مرة ثانية.');
        setWanted(null);
      }, JOIN_TIMEOUT_MS);
    }

    const again = window.setInterval(ask, 2000);
    return () => window.clearInterval(again);
  }, [wanted, joined, inRoster, roomIsUp, id, send, locked]);

  const winner = snapshot?.buzzedName ?? null;
  // By id, not by name: on names, everybody sharing a name shared the win.
  const iWon = snapshot?.buzzedId === id;

  /* The bell rings on the phone that PRESSED, and on no other player's.
     Everybody in the room hearing their own phone would be five bells for
     one ring and would tell nobody anything. The `iWon` gate is why this
     takes the enabled flag rather than just a key: every phone sees the
     same buzz land, and only one of them is the one that rang it. */
  const bell = useBell();
  useBellOn(snapshot?.buzzedId ?? null, iWon);

  // The team names the room is actually using, once it has told us.
  const teamName = (t: Team) => state?.names[t] ?? DEFAULT_TEAM_NAMES[t];

  const open = state?.phase === 'open';
  // Closed between picking a letter and the host's «ابدأ الوقت». A save
  // from before that button has no field, which means open.
  const live = open && state?.bellOpen !== false;
  const mine = bellFor === null || bellFor === team;
  const armed = live && mine && !winner;

  function join() {
    const trimmed = name.trim();
    if (!isUsableName(trimmed)) return;
    try {
      sessionStorage.setItem(NAME_KEY, trimmed);
      sessionStorage.setItem(TEAM_KEY, team);
    } catch {
      /* private mode; the choice just will not survive a reload */
    }
    setError(null);
    // The effect above does the sending, so that one press covers a room
    // that is not listening yet as well as one that is.
    setWanted({ name: trimmed, team });
  }

  // Both branches go through here so the connection banner is on both. The
  // "waiting" branch is exactly the one a dead connection looks like.
  const wrap = (body: ReactNode) => (
    <>
      <RoomStatusBar status={roomStatus} />
      {body}
    </>
  );

  // Back in a seat this phone already holds: say who and which side, and
  // let the retry bring it in. Nothing here to change.
  if (!joined && locked) {
    return wrap(
      <div className="hf-player">
        <h1 className="hf-setup__title">حروف</h1>
        <p className="hf-player__waiting">
          {roomIsUp ? 'جاري الرجوع للعبة…' : 'بانتظار الشاشة الرئيسية…'}
          <br />
          <span className="hf-player__waitsub">
            باسم «{name.trim()}» في {teamName(team)}
          </span>
        </p>
      </div>,
    );
  }

  if (!joined) {
    return wrap(
      <div className="hf-player">
        <h1 className="hf-setup__title">حروف</h1>
        <p className="hf-q__hint">اكتب اسمك واختر فريقك.</p>

        <div style={{ width: 'min(320px, 86vw)' }}>
          <TextField
            label="اسمك"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              // The old complaint is about the old name; keep it on screen
              // while they fix it, not after.
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') join();
            }}
            maxLength={20}
          />
        </div>

        {/* Two big targets rather than a dropdown: this is chosen once, on a
            phone, by somebody standing up. */}
        <div className="hf-teampick" role="radiogroup" aria-label="فريقك">
          {TEAMS.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={team === t}
              className={`hf-teampick__btn hf-teampick__btn--${t}${
                team === t ? ' is-on' : ''
              }`}
              onClick={() => setTeam(t)}
            >
              {teamName(t)}
            </button>
          ))}
        </div>

        {error && <p className="hf-setup__error">{error}</p>}

        {/* Waiting, not failing. This is what an early scan looks like, and
            it is the normal case — the code is on the setup screen so that
            people CAN scan before the game starts. */}
        {wanted && !error && (
          <p className="hf-player__waiting">
            {roomIsUp ? 'جاري الدخول…' : 'بانتظار الشاشة الرئيسية…'}
            <br />
            <span className="hf-player__waitsub">
              {roomIsUp ? 'ثانية وتدخل.' : 'اسمك محجوز — أول ما تبدأ اللعبة تدخل تلقائياً.'}
            </span>
          </p>
        )}

        <Button size="lg" disabled={!isUsableName(name) || !!wanted} onClick={join}>
          {wanted ? 'جاري…' : 'جاهز'}
        </Button>
      </div>,
    );
  }

  // The letter being played, for the corner of the phone: a player looking
  // down at the buzzer should not have to look up to know what was chosen.
  const letter =
    open && state && state.active !== null ? (state.cells[state.active]?.letter ?? null) : null;

  return wrap(
    <div className="hf-player">
      {letter && (
        <svg
          className={`hf-player__letter hf-player__letter--${team}`}
          viewBox="0 0 100 100"
          role="img"
          aria-label={`الحرف ${letter}`}
        >
          <polygon points={hexPoints(50, 50, 48)} />
          <text x={50} y={50} dominantBaseline="central" textAnchor="middle">
            {letter}
          </text>
        </svg>
      )}

      <p className="hf-q__hint">
        {!state
          ? 'جاري الاتصال…'
          : !open
            ? 'انتظروا فتح الخلية'
            : !live
              ? 'انتظروا المقدّم يبدأ الوقت'
              : winner
              ? iWon
                ? 'أنت الأسرع!'
                : `سبقك ${winner}`
              : mine
                ? 'اضغط الآن'
                : `الجرس الآن: ${teamName(bellFor as Team)}`}
      </p>

      <button
        type="button"
        className={`hf-buzzer${open && !winner && (!live || !mine) ? ' hf-buzzer--locked' : ''}`}
        disabled={!armed}
        onClick={() => send({ kind: 'buzz', id, name: name.trim(), at: performance.now() })}
      >
        {name.trim()}
      </button>

      {/* Why the button did nothing. A locked bell has to read as a locked
          door, not as a broken app. */}
      {refused && <p className="hf-player__refused">{refused}</p>}

      {bell.blocked && (
        <button type="button" className="hf-sound hf-sound--inline" onClick={bell.prime}>
          🔔 فعّلوا صوت الجرس
        </button>
      )}

      {state && <p className="hf-q__hint">فريقك: {teamName(team)}</p>}
    </div>,
  );
}
