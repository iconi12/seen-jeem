import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useRoomGuest } from '../room/useRoom';
import { signHostCommand } from '../room/hostAuth';
import type { Team } from '../types';
import { RoomStatusBar } from '../components/RoomStatusBar';
import { useHostQuestions } from '../room/useHostQuestions';
import { useBell, useBellOn } from '../lib/useBell';
import { hostDeviceId } from '../state/persistence';
import { ar } from '@platform/lib/arabic';
import '../components/game.css';

/**
 * The host's phone.
 *
 * This is the only screen in the room that ever shows a question or an
 * answer, and now the only device that can even ask for one: the questions
 * arrive from `huroof_host_cell`, which refuses anyone without the token in
 * this page's URL. The main screen mirrors the game state; it never carries
 * a word of text.
 */
export function HostPage() {
  const { code = '', token = '' } = useParams();
  const { snapshot, send, status: roomStatus } = useRoomGuest(code || null);
  const [cursor, setCursor] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const state = snapshot?.state ?? null;

  /* ── One phone per host link ──────────────────────────────
     The main screen keeps the seat for the first phone that claims it.
     This phone claims it while it is free, works normally while it holds
     it, and otherwise says someone else is the host. A main screen from
     before this has no `hostId` at all, which reads as free: this phone
     keeps claiming, the old screen ignores it, and everything works. */
  const [myId] = useState(() => hostDeviceId());
  const seatHolder = snapshot?.hostId ?? null;
  const seatTaken = seatHolder !== null && seatHolder !== myId;

  /* Taken automatically only on a link nobody has held yet — the first
     phone to open it. A seat that was held and is now empty was freed on
     purpose («تغيير جوال المقدّم» on the main screen): then no phone grabs
     it by itself, not even the one that just had it, and every phone with
     the link offers a button instead. */
  const [sawHolder, setSawHolder] = useState(false);
  useEffect(() => {
    if (seatHolder !== null) setSawHolder(true);
  }, [seatHolder]);
  const seatFreed = seatHolder === null && sawHolder;
  /* A command to the main screen: signed with the token, which itself never
     goes on the channel — every phone in the room can hear that channel. */
  const command = useCallback(
    (body: { kind: 'claimHost' | 'startBell' | 'clearBuzz' } | { kind: 'award'; team: Team | null }) => {
      const full = { ...body, id: myId };
      void signHostCommand(token, code, full).then((proof) => send({ ...full, ...proof }));
    },
    [token, code, myId, send],
  );
  const claim = () => command({ kind: 'claimHost' });

  const connected = snapshot !== null;
  useEffect(() => {
    if (!connected || seatHolder !== null || sawHolder) return;
    command({ kind: 'claimHost' });
    // Again every few seconds until it lands — the first one can be lost.
    const t = window.setInterval(() => command({ kind: 'claimHost' }), 3000);
    return () => window.clearInterval(t);
  }, [connected, seatHolder, sawHolder, command]);

  const hex = state && state.phase === 'open' && !seatTaken && !seatFreed ? state.active : null;
  const cell = hex === null ? null : (state?.cells[hex] ?? null);

  const {
    questions, loading, error, markSeen,
    page, pageCount, next, prev, canPrev, canNext,
    moreLoading, notice, dismissNotice,
  } = useHostQuestions(token, hex, cell);

  // Every branch of this screen goes through here so the connection banner
  // is on all of them. A room that cannot connect looks exactly like a room
  // nobody has joined — a phone waiting on a blank screen — and the branch
  // that renders while waiting is precisely the one that needs to say so.
  const buzzed = snapshot?.buzzedName ?? null;

  // The host hears it too: they are the one who has to decide whose ring it
  // was, and on a phone in a hand the sound arrives before the screen does.
  const bell = useBell();
  useBellOn(snapshot?.buzzedId ?? null);

  const wrap = (body: ReactNode) => (
    <>
      <RoomStatusBar status={roomStatus} />
      {body}

      {bell.blocked && (
        <button type="button" className="hf-sound" onClick={bell.prime}>
          🔔 فعّلوا صوت الجرس
        </button>
      )}

      {/* «التالي» / «السابق» — a PAGE of ten, not ten more on the end.
          Fixed to the bottom right, because they are used mid-round on a
          phone that has been scrolled somewhere. Only there when a hexagon
          is open: there is no page to turn for a letter nobody has picked.

          «السابق» appears only once there is a page to go back to, so the
          common case — the first ten — is still one button. */}
      {hex !== null && (
        <div className="hf-pager">
          {/* «التالي» FIRST, and that ordering is the whole point.
              The row is RTL, so the first child sits at the right-hand
              corner — under the thumb. With «السابق» first, it took that
              corner the moment it appeared and «التالي» slid inward: the
              host pressed التالي, and the spot they had just pressed was
              now السابق. Press twice quickly and you go forward, then
              straight back.
              «التالي» is the anchor; «السابق» grows inward beside it. */}
          <button
            type="button"
            className="hf-more hf-more--next"
            disabled={moreLoading || !canNext}
            onClick={next}
          >
            {moreLoading ? '…' : 'التالي'}
          </button>
          {canPrev && (
            <button
              type="button"
              className="hf-more hf-more--prev"
              disabled={moreLoading}
              onClick={prev}
            >
              السابق
            </button>
          )}
        </div>
      )}

      {/* A background failure the host would otherwise never learn about:
          a reveal that was not recorded, or a «التالي» that came back
          empty. Above the two round buttons, dismissible, and it never
          interrupts anything. */}
      {notice && (
        <button type="button" className="hf-notice" onClick={dismissNotice}>
          {notice}
          <span className="hf-notice__x" aria-hidden="true">✕</span>
        </button>
      )}

      {/* «ابدأ الوقت» — once per letter, until pressed, as a bubble that
          stays put while the host scrolls through the questions. Picking a
          letter no longer starts anybody's clock: the bell stays closed
          while the host reads, and opens when this is pressed, for the team
          that took the last letter. Never on the first letter of the game,
          which opens to both by itself. Bottom left, where «إعادة الجرس»
          sits — the two never show together (no ring while closed), and
          «التالي» keeps the right-hand corner. */}
      {hex !== null && state?.bellOpen === false && (
        <button
          type="button"
          className="hf-startbell"
          onClick={() => command({ kind: 'startBell' })}
        >
          <span className="hf-startbell__main">ابدأ الوقت</span>
          <span className="hf-startbell__sub">
            {state.timers.head <= 0 ? (
              'للفريقين'
            ) : (
              <bdi>{state.names[state.turn]}</bdi>
            )}
          </span>
        </button>
      )}

      {/* Fixed and round, so it is in the same place whatever the phone is
          scrolled to. It is the one control the host reaches for under
          pressure — while a player is arguing that they pressed first — and
          hunting for it at the bottom of a scrolled page is exactly the
          wrong moment to be scrolling.
          It sits on the LEFT because «التالي» has the right-hand corner and
          two round buttons under the same thumb is how the wrong one gets
          pressed. */}
      {buzzed && (
        <button
          type="button"
          className="hf-rebell"
          onClick={() => command({ kind: 'clearBuzz' })}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" aria-hidden="true">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.7 21a2 2 0 0 1-3.4 0" />
            <path d="M3 3l18 18" />
          </svg>
          <span>إعادة الجرس</span>
        </button>
      )}
    </>
  );

  // Every new hexagon — and every page — starts on its first question with
  // the answer hidden. The cursor indexes the PAGE, so leaving it where it
  // was would land on a different question after a page turn.
  useEffect(() => {
    setCursor(0);
    setRevealed(false);
  }, [hex, page]);

  const current = questions[cursor] ?? null;

  // The moment the answer is spoken is the moment the question is spent —
  // not when the hexagon opens, so flicking through candidates costs nothing.
  function reveal() {
    setRevealed(true);
    if (current) markSeen(current.id);
  }

  // The seat was freed from the main screen: whoever presses first takes it.
  if (seatFreed) {
    return (
      <>
        <RoomStatusBar status={roomStatus} />
        <div className="hf-host">
          <p className="hf-host__idle">
            جوال المقدّم تغيّر.
            <br />
            <span className="hf-host__idlesub">إذا هذا الجوال هو المقدّم الحين، اضغط تحت.</span>
          </p>
          <button type="button" className="hf-award hf-award--a" onClick={claim}>
            خلّ هذا الجوال هو المقدّم
          </button>
        </div>
      </>
    );
  }

  // Someone else's phone holds the host link.
  if (seatTaken) {
    return (
      <>
        <RoomStatusBar status={roomStatus} />
        <div className="hf-host">
          <p className="hf-host__idle">
            فيه مقدّم داخل من جوال ثاني.
            <br />
            <span className="hf-host__idlesub">
              إذا تبي تصير المقدّم من هذا الجوال، اضغطوا «تغيير جوال المقدّم» على الشاشة
              الرئيسية.
            </span>
          </p>
        </div>
      </>
    );
  }

  if (!state) {
    // Says «جاهز» rather than «جاري الاتصال…» because by the time anyone
    // is looking at this screen they have already scanned a code off the
    // board — so the board IS open, and telling them to check it was noise
    // on the one screen where they are waiting to act. A connection that
    // genuinely fails is not hidden by this: RoomStatusBar puts a red bar
    // across the top and names the setting to check.
    return wrap(
      <div className="hf-host">
        <p className="hf-host__idle">
          جاهز
          <br />
          اختر حرف
        </p>
      </div>
    );
  }

  if (state.phase === 'done') {
    return wrap(
      <div className="hf-host">
        <p className="hf-host__idle">
          انتهت المباراة — فاز {state.names[state.winner ?? 'A']}.
        </p>
      </div>
    );
  }

  if (!cell) {
    return wrap(
      <div className="hf-host">
        <p className="hf-host__idle">
          {/* Nobody has a turn until the first letter is won. */}
          {state.claimed > 0 && (
            <>
              دور {state.names[state.turn]}.
              <br />
            </>
          )}
          اضغطوا خلية على الشاشة الرئيسية وسيظهر السؤال هنا.
        </p>
      </div>
    );
  }

  return wrap(
    <div className={`hf-host${buzzed ? ' hf-host--buzzed' : ''}`}>
      <div className="hf-host__head">
        <span className="hf-host__letter">{cell.letter}</span>
        <span className="hf-host__turn">الإجابة تبدأ بحرف {cell.letter}</span>
      </div>

      {/* Its own line, not a suffix on the letter line. Who pressed first
          decides who answers, and it was reading as a footnote. */}
      {buzzed && (
        <p className="hf-host__buzzed">
          <span className="hf-host__buzzedlabel">أسرع جرس</span>
          <bdi>{buzzed}</bdi>
        </p>
      )}

      {loading && <p className="hf-host__q">جاري جلب الأسئلة…</p>}
      {error && <p className="hf-setup__error">{error}</p>}

      {!loading && !error && current && (
        <>
          <p className="hf-host__q">{current.textAr}</p>
          {revealed ? (
            <p className="hf-host__a">{current.answerAr}</p>
          ) : (
            <button
              type="button"
              className="hf-award hf-award--a"
              style={{ background: 'var(--btn)' }}
              onClick={reveal}
            >
              أظهر الإجابة
            </button>
          )}

          {pageCount > 1 && (
            <p className="hf-host__page">
              صفحة {ar(page + 1)} من {ar(pageCount)}
            </p>
          )}

          <ul className="hf-host__list">
            {questions.map((q, i) => (
              <li key={q.id}>
                <button
                  type="button"
                  className="hf-host__pick"
                  aria-pressed={i === cursor}
                  onClick={() => {
                    setCursor(i);
                    setRevealed(false);
                  }}
                >
                  {q.textAr}
                  {/* The bank is finite. Saying which ones have come round
                      again lets the host skip rather than repeat. */}
                  {q.isRepeat && ' ↻'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!loading && !error && !current && (
        <p className="hf-host__q">لا يوجد سؤال لهذا الحرف.</p>
      )}

      <span className="hf-host__spacer" />

      <div className="hf-q__actions">
        <button
          type="button"
          className="hf-award hf-award--a"
          onClick={() => command({ kind: 'award', team: 'A' })}
        >
          {state.names.A}
        </button>
        <button
          type="button"
          className="hf-award hf-award--b"
          onClick={() => command({ kind: 'award', team: 'B' })}
        >
          {state.names.B}
        </button>
        <button
          type="button"
          className="hf-host__pick"
          onClick={() => command({ kind: 'award', team: null })}
        >
          لا أحد
        </button>
      </div>

    </div>
  );
}
