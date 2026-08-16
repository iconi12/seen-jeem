import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useRoomGuest } from '../room/useRoom';
import { buildBank } from '../lib/bank';
import '../components/game.css';

/**
 * The host's phone.
 *
 * This is the only screen in the room that ever shows a question or an answer.
 * It mirrors the main screen's state over the room channel and sends back a
 * single decision: who got it.
 */
export function HostPage() {
  const { code = '', token = '' } = useParams();
  const { snapshot, send } = useRoomGuest(code || null);
  const [cursor, setCursor] = useState(0);
  const [revealed, setRevealed] = useState(false);

  // The bank is local for now; it moves behind an authenticated fetch when
  // questions come from the database.
  const [bank] = useState(() => buildBank());

  const state = snapshot?.state ?? null;
  const cell = state && state.active !== null ? (state.cells[state.active] ?? null) : null;

  // Every new hexagon starts on its first question with the answer hidden.
  useEffect(() => {
    setCursor(0);
    setRevealed(false);
  }, [state?.active]);

  if (!state) {
    return (
      <div className="hf-host">
        <p className="hf-host__idle">
          جاري الاتصال باللوحة…
          <br />
          تأكّدوا أن الشاشة الرئيسية مفتوحة.
        </p>
      </div>
    );
  }

  if (state.phase === 'done') {
    return (
      <div className="hf-host">
        <p className="hf-host__idle">
          انتهت المباراة — فاز {state.names[state.winner ?? 'A']}.
        </p>
      </div>
    );
  }

  if (!cell) {
    return (
      <div className="hf-host">
        <p className="hf-host__idle">
          دور {state.names[state.turn]}.
          <br />
          اضغطوا سداسية على الشاشة الرئيسية وسيظهر السؤال هنا.
        </p>
      </div>
    );
  }

  const questions = cell.questionIds
    .map((id) => bank.byId.get(id))
    .filter((q): q is NonNullable<typeof q> => !!q);
  const current = questions[cursor % Math.max(questions.length, 1)] ?? null;

  return (
    <div className="hf-host">
      <div className="hf-host__head">
        <span className="hf-host__letter">{cell.letter}</span>
        <span className="hf-host__turn">
          الإجابة تبدأ بحرف {cell.letter}
          {snapshot?.buzzedName ? ` — ضغط ${snapshot.buzzedName}` : ''}
        </span>
      </div>

      {current ? (
        <>
          <p className="hf-host__q">{current.textAr}</p>
          {revealed ? (
            <p className="hf-host__a">{current.answerAr}</p>
          ) : (
            <button
              type="button"
              className="hf-award hf-award--a"
              style={{ background: 'var(--btn)' }}
              onClick={() => setRevealed(true)}
            >
              أظهر الإجابة
            </button>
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
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="hf-host__q">لا يوجد سؤال لهذا الحرف.</p>
      )}

      <span className="hf-host__spacer" />

      <div className="hf-q__actions">
        <button
          type="button"
          className="hf-award hf-award--a"
          onClick={() => send({ kind: 'award', token, team: 'A' })}
        >
          {state.names.A}
        </button>
        <button
          type="button"
          className="hf-award hf-award--b"
          onClick={() => send({ kind: 'award', token, team: 'B' })}
        >
          {state.names.B}
        </button>
        <button
          type="button"
          className="hf-host__pick"
          onClick={() => send({ kind: 'award', token, team: null })}
        >
          لا أحد
        </button>
      </div>

      {snapshot?.buzzedName && (
        <button
          type="button"
          className="hf-host__pick"
          onClick={() => send({ kind: 'clearBuzz', token })}
        >
          إعادة الجرس
        </button>
      )}
    </div>
  );
}
