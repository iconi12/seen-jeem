import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@platform/auth/AuthProvider';
import { signInFirst } from '@platform/auth/signInFirst';
import { Button } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Qr } from '@games/huroof/components/QrPanel';
import { RoomStatusBar } from '@games/huroof/components/RoomStatusBar';
import { withTransport } from '@games/huroof/room/transport';
import { useMafiaHost } from '../state/useMafiaHost';
import { nightOutcome, publicView } from '../state/hostReducer';
import { autoMafiaCount, mafiaCountFor, maxMafia } from '../lib/rules';
import { lineFor } from '../lib/lines';
import { resolveLine } from '../lib/assets';
import { isNameLine, nameClip, type NameLine } from '../lib/voice';
import { MIN_PLAYERS, NIGHT_PHASES, ROLE_AR, type HostState } from '../types';
import '../mafia.css';

/**
 * The main screen — the narrator.
 *
 * It never shows a role while the game is on. At night it shows only the
 * narrator's line, so a glance at the television gives nothing away.
 */
export function HostPage() {
  const host = useMafiaHost();
  const { state } = host;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const joinUrl = withTransport(`${origin}/mafia/join/${state.code}`);

  const night = NIGHT_PHASES.includes(state.phase);
  const view = publicView(state, null);
  const line = lineFor(state.phase, {
    killed: view.lastKilledName,
    saved: view.lastSavedName,
    out: view.voteOut?.name ?? null,
    winner: state.winner,
  });

  // The admin panel's text and recording win over the built-in line.
  const said = line ? resolveLine(host.assets, line.id) : null;
  const lineText = said ? said.text.replace('{name}', line?.name ?? '') : '';

  // A line with a player's name in it is said in the narrator's voice, made
  // for that name (lib/voice.ts). While it is on its way the line waits;
  // if none comes, the line's own recording plays, or the text stands alone.
  //
  // Muted («طفّ الصوت»): nothing is played and nothing is asked for — the
  // room has somebody reading the lines out themselves.
  const [muted, setMuted] = useMuted();
  const named = !muted && line && line.name && isNameLine(line.id) ? line : null;
  const clip = useNameClip(named ? (named.id as NameLine) : null, named?.name ?? '');
  const recorded = said?.audio ?? null;
  const src = muted
    ? null
    : !named
      ? recorded
      : clip === undefined
        ? undefined
        : (clip ?? recorded);
  useNarration(line?.id ?? null, lineText, src, muted, host.holdClock);

  // The night's picks are final once the doctor is asleep, a few steps
  // before the morning says who died. Asking for the name now means the
  // voice is ready when the morning comes.
  const ahead = ['doctorSleep', 'detective', 'detectiveSleep', 'dawn'].includes(state.phase)
    ? nightOutcome(state)
    : null;
  const aheadLine: NameLine | null = ahead?.killed
    ? 'morningKilled'
    : ahead?.saved
      ? 'morningSaved'
      : null;
  const aheadId = ahead?.killed ?? ahead?.saved ?? null;
  const aheadName = aheadId ? (state.players.find((p) => p.id === aheadId)?.name ?? '') : '';
  useEffect(() => {
    if (!muted && aheadLine && aheadName) void nameClip(aheadLine, aheadName);
  }, [muted, aheadLine, aheadName]);

  return (
    <div className={`mf-screen${night ? ' is-night' : ''}`}>
      <RoomStatusBar status={host.status} />
      <header className="mf-top">
        <Link to="/games" className="mf-top__back">
          ‹ جميع ألعابنا
        </Link>
        <span className="mf-top__title">مافيا</span>
        <span className="mf-top__end">
          <MuteToggle muted={muted} onChange={setMuted} />
          <span className="mf-top__code" dir="ltr">
            {state.code}
          </span>
        </span>
      </header>

      <main className="mf-main">
        {state.phase === 'lobby' && <Lobby host={host} joinUrl={joinUrl} />}
        {state.phase === 'roles' && <Roles host={host} />}
        {state.phase !== 'lobby' && state.phase !== 'roles' && (
          <Stage host={host} line={lineText} />
        )}
      </main>
    </div>
  );
}

type Host = ReturnType<typeof useMafiaHost>;

/* ── Waiting for players ─────────────────── */

function Lobby({ host, joinUrl }: { host: Host; joinUrl: string }) {
  const { state, setSettings } = host;
  const { session } = useAuth();
  const navigate = useNavigate();
  const n = state.players.length;
  const auto = autoMafiaCount(Math.max(n, MIN_PLAYERS));
  const mafia = mafiaCountFor(Math.max(n, MIN_PLAYERS), state.settings);

  return (
    <div className="mf-lobby">
      <section className="mf-card mf-join">
        <h1 className="mf-h1">امسحوا الكود وادخلوا</h1>
        <p className="mf-sub">كل لاعب يمسح بجواله ويكتب اسمه.</p>
        <div className="mf-qr">
          <Qr value={joinUrl} size={230} />
        </div>
      </section>

      <section className="mf-card mf-roster">
        <h2 className="mf-h2">
          اللاعبين <span className="mf-count">{ar(n)}</span>
        </h2>
        {n === 0 ? (
          <p className="mf-muted">ما دخل أحد للحين.</p>
        ) : (
          <ul className="mf-names">
            {state.players.map((p) => (
              <li key={p.id} className="mf-name">
                <bdi>{p.name}</bdi>
                <button
                  type="button"
                  className="mf-name__x"
                  aria-label={`أخرج ${p.name}`}
                  onClick={() => host.remove(p.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mf-settings">
          <h3 className="mf-h3">قوانين القعدة</h3>

          <label className="mf-field">
            <span>وقت النقاش (بالثواني)</span>
            <NumberBox
              value={state.settings.discussionSeconds}
              min={1}
              max={99999}
              onChange={(v) => setSettings({ discussionSeconds: v })}
            />
          </label>

          <label className="mf-field">
            <span>
              عدد المافيا
              <small className="mf-muted"> — تلقائي: {ar(auto)}</small>
            </span>
            <select
              className="mf-input"
              value={state.settings.mafiaCount ?? 'auto'}
              onChange={(e) =>
                setSettings({
                  mafiaCount: e.target.value === 'auto' ? null : Number(e.target.value),
                })
              }
            >
              <option value="auto">تلقائي ({ar(auto)})</option>
              {Array.from({ length: maxMafia(Math.max(n, MIN_PLAYERS)) }, (_, i) => i + 1).map(
                (k) => (
                  <option key={k} value={k}>
                    {ar(k)}
                  </option>
                ),
              )}
            </select>
          </label>

          <label className="mf-field">
            <span>كم مرة يقدر الطبيب ينقذ نفسه</span>
            <NumberBox
              value={state.settings.doctorSelfSaves}
              min={0}
              max={100}
              onChange={(v) => setSettings({ doctorSelfSaves: v })}
            />
          </label>

          <p className="mf-muted mf-mix">
            الأدوار: {ar(mafia)} مافيا، طبيب، محقق
            {n > mafia + 2 ? `، ${ar(n - mafia - 2)} مواطن` : ''}
          </p>
        </div>

        {/* Signing in is asked for here, not on arrival. The room — code,
            players, rules — is kept in this browser, so the players who
            already joined are still here when sign-in brings you back. */}
        <Button
          size="lg"
          block
          disabled={n < MIN_PLAYERS}
          onClick={() => (session ? host.deal() : signInFirst(navigate, '/mafia/play'))}
        >
          {n < MIN_PLAYERS
            ? `يحتاج ${ar(MIN_PLAYERS)} لاعبين على الأقل`
            : session
              ? 'وزّع الأدوار'
              : 'سجّل دخولك ووزّع الأدوار'}
        </Button>
      </section>
    </div>
  );
}

/**
 * A number field the group can type anything into — 50, 140, 2039. The
 * setting only changes on a whole number in range; while the box is being
 * typed into it can be empty.
 */
function NumberBox({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      className="mf-input"
      inputMode="numeric"
      dir="ltr"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
        setText(t);
        const v = Number(t);
        if (t.trim() !== '' && Number.isInteger(v) && v >= min && v <= max) onChange(v);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

/* ── Everyone looks at their role ────────── */

function Roles({ host }: { host: Host }) {
  const { state, dispatch } = host;
  const ready = state.players.filter((p) => p.ready).length;
  const all = ready === state.players.length;
  return (
    <section className="mf-card mf-center">
      <h1 className="mf-h1">كل واحد يشوف دوره على جواله</h1>
      <p className="mf-sub">لا تخلّي أحد يشوف شاشتك. اضغط «جاهز» إذا خلصت.</p>
      <ul className="mf-names mf-names--ready">
        {state.players.map((p) => (
          <li key={p.id} className={`mf-name${p.ready ? ' is-ready' : ''}`}>
            <bdi>{p.name}</bdi>
            <span aria-hidden="true">{p.ready ? '✓' : '…'}</span>
          </li>
        ))}
      </ul>
      <p className="mf-muted">
        جاهز {ar(ready)} من {ar(state.players.length)}
      </p>
      <div className="mf-actions">
        <Button size="lg" disabled={!all} onClick={() => dispatch({ type: 'start' })}>
          {all ? 'ابدأ اللعبة' : 'ننتظر الكل يكون جاهز'}
        </Button>
        <Button variant="ghost" onClick={() => dispatch({ type: 'backToLobby' })}>
          رجوع (لاعب ناقص؟)
        </Button>
      </div>
    </section>
  );
}

/* ── The game itself ─────────────────────── */

function Stage({ host, line }: { host: Host; line: string }) {
  const { state, dispatch } = host;
  const phase = state.phase;
  const night = NIGHT_PHASES.includes(phase);
  const alive = state.players.filter((p) => p.alive);
  const view = publicView(state, null);
  const votesCast = Math.max(1, Object.keys(state.votes).length);

  return (
    <section className="mf-stage">
      <p className="mf-round">
        {phase === 'over'
          ? 'انتهت اللعبة'
          : night || phase === 'dawn'
            ? `الليلة ${ar(state.round)}`
            : `اليوم ${ar(state.round)}`}
      </p>

      {night && <div className="mf-moon" aria-hidden="true" />}

      <h1
        className={`mf-line${phase === 'over' ? ` is-win is-${state.winner}` : ''}`}
        key={line}
      >
        {line}
      </h1>

      {phase === 'discussion' && (
        <>
          <Clock left={state.left} total={state.settings.discussionSeconds} />
          <AliveList state={state} showSkipped />
          {/* Skipped from the phones: once everyone still in the game has
              pressed «تخطَّ النقاش», the vote starts. */}
          <p className="mf-sub">
            يبون يتخطّون النقاش:{' '}
            {ar(alive.filter((p) => (state.skipDiscussion ?? []).includes(p.id)).length)} من{' '}
            {ar(alive.length)}
          </p>
        </>
      )}

      {phase === 'vote' && (
        <>
          <p className="mf-sub">
            صوّت {ar(alive.filter((p) => state.votes[p.id]).length)} من {ar(alive.length)}
          </p>
          <AliveList state={state} showVoted />
          <Button size="lg" variant="secondary" onClick={() => dispatch({ type: 'next' })}>
            أنهِ التصويت
          </Button>
        </>
      )}

      {phase === 'voteResult' && view.voteOut && (
        <div className="mf-tally">
          {view.voteOut.tally.map((t) => (
            <div key={t.name} className="mf-tally__row">
              <bdi>{t.name}</bdi>
              <span className="mf-tally__bar" style={{ inlineSize: `${(t.count / votesCast) * 100}%` }} />
              <span className="mf-tally__n">{ar(t.count)}</span>
            </div>
          ))}
          {view.voteOut.skips > 0 && (
            <div className="mf-tally__row is-skip">
              <span>تخطّي</span>
              <span className="mf-tally__bar" style={{ inlineSize: `${(view.voteOut.skips / votesCast) * 100}%` }} />
              <span className="mf-tally__n">{ar(view.voteOut.skips)}</span>
            </div>
          )}
          {view.voteOut.tally.length === 0 && view.voteOut.skips === 0 && (
            <p className="mf-muted">ما صوّت أحد.</p>
          )}
        </div>
      )}

      {phase === 'over' && view.reveal && (
        <>
          <ul className="mf-reveal">
            {view.reveal.map((r) => (
              <li key={r.name} className={`mf-reveal__item is-${r.role}${r.alive ? '' : ' is-dead'}`}>
                {host.assets.cards[r.role] && (
                  <img className="mf-reveal__card" src={host.assets.cards[r.role]} alt="" />
                )}
                <bdi className="mf-reveal__name">{r.name}</bdi>
                <span className="mf-reveal__role">{ROLE_AR[r.role]}</span>
              </li>
            ))}
          </ul>
          <div className="mf-actions">
            <Button size="lg" onClick={() => dispatch({ type: 'newGame' })}>
              لعبة جديدة بنفس اللاعبين
            </Button>
            <Button variant="ghost" onClick={host.newRoom}>
              غرفة جديدة
            </Button>
          </div>
        </>
      )}

      {(night ||
        phase === 'dawn' ||
        phase === 'morning' ||
        phase === 'discussion' ||
        phase === 'voteResult') && (
        <button type="button" className="mf-skip" onClick={() => dispatch({ type: 'next' })}>
          التالي ›
        </button>
      )}
    </section>
  );
}

function Clock({ left, total }: { left: number; total: number }) {
  const m = Math.floor(left / 60);
  const s = left % 60;
  const pct = total > 0 ? left / total : 0;
  return (
    <div className={`mf-clock${left <= 10 ? ' is-low' : ''}`} role="timer" aria-live="off">
      <span dir="ltr">
        {m}:{String(s).padStart(2, '0')}
      </span>
      <span className="mf-clock__bar" style={{ inlineSize: `${pct * 100}%` }} />
    </div>
  );
}

function AliveList({
  state,
  showVoted = false,
  showSkipped = false,
}: {
  state: HostState;
  showVoted?: boolean;
  showSkipped?: boolean;
}) {
  return (
    <ul className="mf-names mf-names--day">
      {state.players.map((p) => {
        const done =
          (showVoted && !!state.votes[p.id]) ||
          (showSkipped && (state.skipDiscussion ?? []).includes(p.id));
        return (
          <li
            key={p.id}
            className={`mf-name${p.alive ? '' : ' is-dead'}${done ? ' is-ready' : ''}`}
          >
            <bdi>{p.name}</bdi>
            {(showVoted || showSkipped) && p.alive && (
              <span aria-hidden="true">{done ? '✓' : '…'}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ── The narrator's voice ────────────────── */

const MUTE_KEY = 'sj:mafia:mute';

/**
 * Plays the line's recording (admin panel ← مافيا, or the one made for a
 * player's name), holding the narrator's clock until it ends so a long
 * line is not cut off by the next one. A line with no recording is shown
 * and not said.
 *
 * Muted, nothing plays and whatever was playing stops at once; the clock
 * runs on its own timings, for a room where somebody reads the lines out.
 */
function useNarration(
  id: string | null,
  text: string,
  /** `undefined`: the recording is still on its way — wait for it. */
  src: string | null | undefined,
  muted: boolean,
  hold: (held: boolean) => void,
) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const last = useRef<string>('');

  // Muting mid-line: stop the voice and let the clock go.
  useEffect(() => {
    if (!muted) return;
    audio.current?.pause();
    audio.current = null;
    hold(false);
  }, [muted, hold]);

  useEffect(() => {
    const key = `${id}:${text}`;
    if (!id || key === last.current) return;

    audio.current?.pause();
    if (src === undefined) {
      // Not said yet: the clock is held, and this runs again when the
      // recording arrives (or the wait gives up and hands back null).
      hold(true);
      return;
    }
    last.current = key;

    if (src) {
      const a = new Audio(src);
      audio.current = a;
      hold(true);
      const release = () => hold(false);
      a.addEventListener('ended', release);
      a.addEventListener('error', release);
      void a.play().catch(release);
      return;
    }
    hold(false);
  }, [id, text, src, hold]);
}

/** Whether the narrator is muted on this screen, remembered between games. */
function useMuted(): [boolean, (next: boolean) => void] {
  const [muted, setMuted] = useState(() => {
    try {
      return window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const change = (next: boolean) => {
    setMuted(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  return [muted, change];
}

/**
 * The generated recording for a line that carries a name.
 * `undefined` while it is on its way, then its URL, or `null` when there is
 * none to be had. Always settles: lib/voice.ts gives up after a few seconds.
 */
function useNameClip(line: NameLine | null, name: string): string | null | undefined {
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  const key = line && name ? `${line}:${name}` : null;

  useEffect(() => {
    if (!line || !name) return;
    let live = true;
    const mine = `${line}:${name}`;
    void nameClip(line, name).then((url) => {
      if (live) setGot({ key: mine, url });
    });
    return () => {
      live = false;
    };
  }, [line, name]);

  if (!key) return null;
  return got?.key === key ? got.url : undefined;
}

function MuteToggle({ muted, onChange }: { muted: boolean; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      className="mf-tts"
      aria-pressed={muted}
      onClick={() => onChange(!muted)}
    >
      {muted ? '🔇 شغّل الصوت' : '🔊 طفّ الصوت'}
    </button>
  );
}
