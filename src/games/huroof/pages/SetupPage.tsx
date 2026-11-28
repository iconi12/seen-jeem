import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { GameAbout } from '@platform/components/GameAbout';
import { ar } from '@platform/lib/arabic';
import { QrPanel } from '../components/QrPanel';
import { useGame } from '../state/GameContext';
import { buildBank, buildBoard, cellsFromLetters, NotEnoughLettersError } from '../lib/bank';
import { HuroofError, startGame } from '../lib/api';
import { makeHostToken, makeRoomCode } from '../room/channel';
import type { RoomMessage, RoomSnapshot } from '../room/channel';
import { useRoomHost } from '../room/useRoom';
import { EMPTY } from '../state/gameReducer';
import { admit, teamCounts, type Player } from '../lib/players';
import { verifyHostCommand } from '../room/hostAuth';
import { withTransport } from '../room/transport';
import { isSupabaseConfigured } from '@platform/lib/supabase';
import { useAuth } from '@platform/auth/AuthProvider';
import { signInFirst, stashDraft, takeDraft } from '@platform/auth/signInFirst';
import { HEX_COUNT } from '../lib/letters';
import { DEFAULT_TEAM_NAMES, TIMER_MAX_SECONDS, cleanTimers, type Cell, type Team, type Timers } from '../types';
import { loadTimers, saveTimers } from '../state/persistence';
import '../components/game.css';

/**
 * Naming the teams and handing out the two QR codes.
 *
 * The codes are minted here, in the browser, and only *then* handed to
 * `huroof_start`. That ordering is the point: the codes have to be on screen
 * while people are still typing, but no game — no board, no row in `games`,
 * no credit — should exist until somebody presses ابدأوا. A phone that scans
 * early simply waits.
 */
export function SetupPage() {
  const { dispatch, setRoom } = useGame();
  const navigate = useNavigate();
  const { refreshEntitlement, session, freeGames } = useAuth();
  // The free first game: dealt from each letter's sample questions.
  const free = freeGames.huroof;
  // Back from signing in: the same room (so phones that already scanned
  // stay in it — they rejoin by themselves) and the same team names.
  const [draft] = useState(() =>
    takeDraft<{
      codes: { code: string; host: string };
      names: { A: string; B: string };
      timers?: Timers;
    }>('huroof'),
  );
  const [names, setNames] = useState(draft?.names ?? { A: '', B: '' });
  // As typed — a box being edited can be empty for a moment. Cleaned
  // (whole seconds, 0–120) when it loses focus and when the game starts.
  // Starts from the room's last choice, so it does not have to be re-typed.
  const [timerInput, setTimerInput] = useState<Record<keyof Timers, string>>(() => {
    const t = draft?.timers ? cleanTimers(draft.timers) : loadTimers();
    return { head: String(t.head), answer: String(t.answer), other: String(t.other) };
  });
  const setTimer = (key: keyof Timers, value: string) =>
    setTimerInput((t) => ({ ...t, [key]: value }));
  const tidyTimers = () => {
    const t = cleanTimers(timerInput);
    setTimerInput({ head: String(t.head), answer: String(t.answer), other: String(t.other) });
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Minted once, on arrival — not once both teams are named.
  //
  // Naming was never a requirement: a blank name falls back to الأخضر /
  // البرتقالي in `start()` and again in the reducer. Gating the codes on it
  // only meant the phones had to wait while somebody typed, when scanning is
  // the slow part of setting up a room and typing is the fast one. A phone
  // that scans before ابدأوا simply waits, which it already did.
  //
  // Minted once rather than per render so the QR images stay still while
  // people are pointing cameras at them; `mint` bumps them again only if the
  // database says the code is already taken.
  const [codes, setCodes] = useState<{ code: string; host: string } | null>(
    draft?.codes ?? null,
  );
  /**
   * The phone holding the host link, if one has opened it already. Handed
   * to the main screen with the room on ابدأوا, so the host who scanned
   * early stays the host. A fresh code is a fresh link: nobody holds it.
   */
  const [hostId, setHostId] = useState<string | null>(null);
  const hostIdRef = useRef<string | null>(null);
  const holdHost = (id: string | null) => {
    hostIdRef.current = id;
    setHostId(id);
  };
  const codesRef = useRef(codes);
  codesRef.current = codes;

  const mint = useCallback(() => {
    hostIdRef.current = null;
    setHostId(null);
    setCodes({ code: makeRoomCode(), host: makeHostToken() });
  }, []);
  useEffect(() => {
    setCodes((c) => c ?? { code: makeRoomCode(), host: makeHostToken() });
  }, []);

  // Where the *questions* come from, which is a different question from how
  // the three screens talk to each other. `?transport=local` only moves the
  // room onto BroadcastChannel; it must not quietly swap a real bank for the
  // demo one, or a bug in the database path would hide behind the flag.
  const useDatabase = isSupabaseConfigured;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  /* ── The lobby ─────────────────────────────────────────────
     The player QR is on THIS screen, which is the whole point of it being
     here: people scan while somebody is still typing team names. But the
     only device that answers a join used to be the board, and the board
     does not exist until ابدأوا. So an early scanner sent their name into
     an empty room and, after five seconds, was told the screen was not
     open — while staring at the screen that was showing them the code.

     It answers here now. The roster does not have to survive the handover
     to the board: a phone that finds itself missing from the roster sends
     its join again, which also covers the main screen being reloaded
     mid-game. */
  const [lobby, setLobby] = useState<Player[]>([]);
  const lobbyRef = useRef<Player[]>([]);

  const teamA = names.A.trim() || DEFAULT_TEAM_NAMES.A;
  const teamB = names.B.trim() || DEFAULT_TEAM_NAMES.B;

  // A snapshot with no board in it. `phase: 'board'` and no cells is
  // exactly what a phone reads as "nothing is open yet", which is the
  // truth, and the names are live so the team buttons on a phone say what
  // is being typed here.
  const lobbySnapshot: RoomSnapshot = useMemo(
    () => ({
      state: { ...EMPTY, names: { A: teamA, B: teamB } },
      buzzedName: null,
      buzzedId: null,
      players: lobby,
      bellFor: null,
      countdown: null,
      hostId,
    }),
    [lobby, teamA, teamB, hostId],
  );

  const onCommand = useCallback(async (m: RoomMessage, reply: (out: RoomMessage) => void) => {
    if (m.kind === 'claimHost') {
      // First phone wins; the others see from the snapshot that it is taken.
      // The phone proves it holds the host link with a signature — the
      // token itself never travels on the channel.
      const c = codesRef.current;
      if (!c || !(await verifyHostCommand(c.host, c.code, m, m))) return;
      if (codesRef.current === c && hostIdRef.current === null) holdHost(m.id);
      return;
    }
    if (m.kind !== 'join') return;
    const seat = admit(lobbyRef.current, m);
    if (seat.kind === 'ignore') return;
    if (seat.kind === 'taken') {
      reply({ kind: 'joinResult', id: seat.id, ok: false, reason: 'taken' });
      return;
    }
    if (seat.players !== lobbyRef.current) {
      lobbyRef.current = seat.players;
      setLobby(lobbyRef.current);
    }
    reply({ kind: 'joinResult', id: seat.id, ok: true });
  }, []);

  useRoomHost(codes?.code ?? null, lobbySnapshot, onCommand);

  const counts = teamCounts(lobby);

  async function start() {
    if (!codes || busy) return;
    if (!session && useDatabase) {
      stashDraft('huroof', { codes, names, timers: cleanTimers(timerInput) });
      signInFirst(navigate, '/huroof/setup');
      return;
    }
    setBusy(true);
    setError(null);

    try {
      let cells: Cell[];
      let gameId: string | null = null;
      let ids = codes;

      if (!useDatabase) {
        // No project configured at all: the board is built from the demo
        // bank and the questions travel with the cells.
        cells = buildBoard(buildBank());
      } else {
        let started;
        try {
          started = await startGame({
            code: ids.code,
            hostToken: ids.host,
            teamA,
            teamB,
            free,
          });
        } catch (e) {
          // One code in a billion collides with a room that is still live.
          // Mint another and try once more; the QR codes redraw, and anyone
          // who scanned the old one lands on the waiting screen.
          if (!(e instanceof HuroofError) || !e.codeTaken) throw e;
          ids = { code: makeRoomCode(), host: makeHostToken() };
          setCodes(ids);
          started = await startGame({
            code: ids.code,
            hostToken: ids.host,
            teamA,
            teamB,
            free,
          });
        }
        cells = cellsFromLetters(started.letters);
      // A game has just been spent. The counter beside the name is the
      // one place a player watches their balance, and leaving it on the
      // old number means it only ever corrects itself on a reload.
        void refreshEntitlement();
        gameId = started.gameId;
      }

      // The coin flip lives here, not in the reducer, so the reducer stays
      // deterministic and testable.
      const first: Team = Math.random() < 0.5 ? 'A' : 'B';
      const timers = cleanTimers(timerInput);
      saveTimers(timers);
      // A retried code (taken on the server) is a new host link, so the phone
      // that held the old one has to open the new one.
      setRoom({
        code: ids.code,
        hostToken: ids.host,
        gameId,
        hostId: ids === codes ? hostIdRef.current : null,
      });
      dispatch({ type: 'start', cells, names: { A: teamA, B: teamB }, first, timers });
      navigate('/huroof/play');
    } catch (e) {
      setError(
        e instanceof HuroofError
          ? e.arabic
          : e instanceof NotEnoughLettersError
            ? `${e.message}.`
            : 'تعذّر بناء اللوحة.',
      );
      setBusy(false);
    }
  }

  return (
    <div className="hf">
      <header className="hf__bar">
        <Logo to="/" />
        <span className="hf__spacer" />
        <Button variant="ghost" size="sm" onClick={() => navigate('/games')}>
          الألعاب
        </Button>
      </header>

      <main className="hf__main">
        <div className="hf-setup">
          <h1 className="hf-setup__title">حروف</h1>
          <p className="hf-setup__sub">
            امسحوا الرمزين من الآن: واحد لمقدّم الأسئلة، وواحد للّاعبين. أسماء
            الفريقين اختيارية — اكتبوها إن حبيتم قبل ما تبدأوا.
          </p>

          {free && (
            <p className="hf-setup__free" role="note">
              <strong>لعبتكم الأولى مجانية.</strong> فيها خمسة أسئلة تجريبية لكل حرف. كل
              الأسئلة تنفتح مع أي باقة.
            </p>
          )}

          <Card pad="lg">
            <div className="hf-setup__teams">
              {/* TextField renders a label and an input as siblings, so each
                  needs its own box or the grid lays out four cells, not two. */}
              <div>
                <TextField
                  label="اسم الفريق الأخضر"
                  placeholder={DEFAULT_TEAM_NAMES.A}
                  value={names.A}
                  onChange={(e) => setNames((n) => ({ ...n, A: e.target.value }))}
                />
              </div>
              <div>
                <TextField
                  label="اسم الفريق البرتقالي"
                  placeholder={DEFAULT_TEAM_NAMES.B}
                  value={names.B}
                  onChange={(e) => setNames((n) => ({ ...n, B: e.target.value }))}
                />
              </div>
            </div>
          </Card>

          {/* The room's own times. 0 switches that clock off. */}
          <Card pad="lg">
            <h2 className="hf-timers__title">إعدادات الوقت</h2>
            <div className="hf-timers">
              <TimerField
                label="وقت الفريق صاحب الدور"
                hint="بعد «ابدأ الوقت»، كم ثانية يكون الجرس للفريق اللي أخذ آخر خلية لحاله."
                value={timerInput.head}
                onChange={(v) => setTimer('head', v)}
                onBlur={tidyTimers}
              />
              <TimerField
                label="وقت الإجابة"
                hint="بعد ما أحد يضغط الجرس، كم ثانية عنده يجاوب."
                value={timerInput.answer}
                onChange={(v) => setTimer('answer', v)}
                onBlur={tidyTimers}
              />
              <TimerField
                label="وقت الفريق الثاني"
                hint="إذا غلط الفريق الأول أو خلص وقته، كم ثانية يصير الجرس للفريق الثاني لحاله. بعدها يفتح للفريقين."
                value={timerInput.other}
                onChange={(v) => setTimer('other', v)}
                onBlur={tidyTimers}
              />
            </div>
            <p className="hf-timers__note">بالثواني، من 0 إلى {TIMER_MAX_SECONDS}. صفر يعني بدون وقت.</p>
          </Card>

          {codes && (
            <div className="hf-qrs">
              <QrPanel
                tone="host"
                title="لمقدّم الأسئلة"
                note="امسحه بجوالك — الأسئلة والإجابات تظهر عندك وحدك."
                value={withTransport(`${origin}/huroof/host/${codes.code}/${codes.host}`)}
              />
              <QrPanel
                tone="player"
                title="للّاعبين"
                note="يمسحه كل لاعب ليصير جرسه في يده."
                value={withTransport(`${origin}/huroof/join/${codes.code}`)}
              />
            </div>
          )}

          {/* The host link works on one phone. Shown once a phone holds it,
              with the way to hand it to another. */}
          {codes && hostId && (
            <p className="hf-lobby">
              جوال المقدّم متّصل ✓{' '}
              <Button variant="ghost" size="sm" onClick={() => holdHost(null)}>
                تغيير جوال المقدّم
              </Button>
            </p>
          )}

          {codes && lobby.length > 0 && (
            <p className="hf-lobby">
              {/* No «·» between the numbers: beside an Arabic-Indic digit the
                  middle dot is the same glyph as ٠, so «النمور ١ · الصقور ٢»
                  reads as «١٠». There is a test for exactly this. */}
              انضمّ {ar(lobby.length)} — {teamA}: {ar(counts.A)}، {teamB}: {ar(counts.B)}
            </p>
          )}

          {error && (
            <p className="hf-setup__error">
              {error}
              {/* A fresh code costs nothing and clears the commonest wedge. */}
              <br />
              <Button variant="ghost" size="sm" onClick={mint}>
                رمز جديد
              </Button>
            </p>
          )}

          <Button size="lg" block disabled={!codes || busy} onClick={start}>
            {busy
              ? 'جاري التجهيز…'
              : !session && useDatabase
                ? 'سجّل دخولك وابدأوا'
                : free
                  ? 'ابدأوا لعبتكم المجانية'
                  : 'ابدأوا'}
          </Button>

          <p className="hf-setup__sub">
            اللوحة {ar(HEX_COUNT)} حرفاً تُسحب من الأبجدية كاملة، والأسئلة تصل إلى جوال
            مقدّم الأسئلة وحده.
          </p>
        </div>

        <GameAbout
          need={[
            'شاشة وحدة تعرض لوحة الحروف، تلفزيون أو لابتوب.',
            'جوال لمقدّم الأسئلة: يمسح الرمز الأول، وتوصله الأسئلة والأجوبة وحده.',
            'جوال لكل لاعب يصير جرسه: يمسح الرمز الثاني وينضم لفريقه. بدون تحميل تطبيق.',
            'حساب في فطنة للي يبدأ اللعبة.',
          ]}
          steps={[
            `اللوحة فيها ${ar(HEX_COUNT)} حرفاً، لكل حرف خلية.`,
            'تنختار خلية، ومقدّم الأسئلة يختار سؤال جوابه يبدأ بحرفها ويضغط «ابدأ الوقت». أول حرف ما يحتاج: الجرس فيه مفتوح للفريقين من البداية.',
            'الجرس يكون أول شي للفريق اللي أخذ آخر خلية. اللي يضغط يجاوب، وإذا جاوب صح صارت الخلية لفريقه، وفريقه يختار الخلية الجاية.',
            'إذا غلط أو خلص وقته، يصير الجرس للفريق الثاني لحاله، وبعدها ينفتح للفريقين. والحرف يبقى لين أحد ياخذه.',
            'فريق يحاول يوصل أعلى اللوحة بأسفلها، والثاني يمينها بيسارها. أول فريق يوصل يفوز، وما فيه تعادل.',
          ]}
        />
      </main>
    </div>
  );
}

/** One of the three times: what it is, and a box for the seconds. */
function TimerField({
  label,
  hint,
  value,
  onChange,
  onBlur,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const id = useId();
  return (
    <div className="hf-timer">
      <div className="hf-timer__text">
        <label className="hf-timer__label" htmlFor={id}>
          {label}
        </label>
        <p className="hf-timer__hint">{hint}</p>
      </div>
      <div className="hf-timer__box">
        <input
          id={id}
          className="pfield hf-timer__input"
          type="number"
          inputMode="numeric"
          min={0}
          max={TIMER_MAX_SECONDS}
          step={1}
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
        <span className="hf-timer__unit">ثانية</span>
      </div>
    </div>
  );
}
