import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Toast } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Stopwatch } from '../components/Stopwatch';
import { useGame } from '../state/GameContext';
import { currentCell } from '../state/gameReducer';
import { LIFELINE_LABELS, type LifelineKey } from '../types';
import '../components/game.css';

/**
 * دبل is missing on purpose: it has to be declared on the board before the
 * question is opened, so offering it here would let a team see the question
 * first and then double it.
 */
const IN_QUESTION_LIFELINES: readonly LifelineKey[] = ['twoAnswers', 'extraTime'];

export function QuestionPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const cell = currentCell(state);

  useEffect(() => {
    if (!cell) navigate('/seen-jeem/play', { replace: true });
    else if (state.phase === 'reveal') navigate('/seen-jeem/reveal', { replace: true });
    else if (state.phase === 'board') navigate('/seen-jeem/play', { replace: true });
  }, [cell, state.phase, navigate]);

  if (!cell) return null;

  const team = state.teams[state.activeTeam];
  const value = state.doubleActive ? cell.value * 2 : cell.value;

  return (
    <div className="sj-screen sj-screen--tint sj-enter">
      <div className="sj-question">
        {/* Clock first so a question with an image keeps the image directly
            under its text, rather than pushed off-screen by the clock. */}
        <Stopwatch elapsed={state.elapsed} />

        <div className="sj-question__pill">
          <Pill solid glow={state.doubleActive}>
            <bdi>{cell.categoryName}</bdi>
            <span className="ppill__sep" aria-hidden="true">
              ·
            </span>
            <bdi>{ar(value)}</bdi>
            {state.doubleActive && (
              <>
                <span className="ppill__sep" aria-hidden="true">
                  ·
                </span>
                <bdi>
                  دبل <span dir="ltr">×٢</span>
                </bdi>
              </>
            )}
          </Pill>
        </div>

        <div className="sj-question__mid">
          <div className="sj-question__body">
            <h1 className="sj-question__text">{cell.text}</h1>
            {/* Media slot: images sit here, directly beneath the question. */}
          </div>
        </div>

        <p className="sj-question__turn">دور {team.name}</p>

        {state.settings.lifelinesEnabled && (
          <div className="sj-question__lifelines" role="group" aria-label="وسائل المساعدة">
            {IN_QUESTION_LIFELINES.map((k) => (
              <button
                key={k}
                type="button"
                className="sj-biglife"
                disabled={team.lifelines[k]}
                onClick={() => dispatch({ type: 'useLifeline', key: k })}
              >
                {LIFELINE_LABELS[k]}
              </button>
            ))}
          </div>
        )}

        <div className="sj-actions">
          <Button size="lg" onClick={() => dispatch({ type: 'reveal' })}>
            عرض الإجابة
          </Button>
          <Button variant="ghost" size="lg" onClick={() => dispatch({ type: 'backToBoard' })}>
            رجوع للوحة
          </Button>
        </div>
      </div>

      {state.toast && <Toast message={state.toast} />}
    </div>
  );
}
