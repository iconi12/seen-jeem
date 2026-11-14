import { useEffect } from 'react';
import { QuestionVideo } from '../components/QuestionVideo';
import { QuestionImage } from '../components/QuestionImage';
import { MarginBadge } from '../components/MarginBadge';
import { ReportButton } from '../components/ReportButton';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Toast } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Countdown, Stopwatch } from '../components/Stopwatch';
import { useGame } from '../state/GameContext';
import { clockTeam, currentCell, isTimed, otherTeam } from '../state/gameReducer';
import { LIFELINE_LABELS, STEAL_SECONDS, type LifelineKey } from '../types';
import '../components/game.css';
import { ROUTE } from '../route';

/**
 * دبل is missing on purpose: it has to be declared on the board before the
 * question is opened, so offering it here would let a team see the question
 * first and then double it.
 */
const IN_QUESTION_LIFELINES: readonly LifelineKey[] = ['twoAnswers', 'extraTime'];

export function QuestionPage() {
  const { state, dispatch, holdClock } = useGame();
  const navigate = useNavigate();
  const cell = currentCell(state);

  useEffect(() => {
    if (!cell) navigate(`${ROUTE}/play`, { replace: true });
    else if (state.phase === 'reveal') navigate(`${ROUTE}/reveal`, { replace: true });
    else if (state.phase === 'board') navigate(`${ROUTE}/play`, { replace: true });
  }, [cell, state.phase, navigate]);

  if (!cell) return null;

  // Whose question it is right now — the team whose turn it is, or the
  // other team once the first team's clock has run out.
  const onTheClock = clockTeam(state);
  const team = state.teams[onTheClock];
  const ranOut = state.teams[otherTeam(onTheClock)];
  const timed = isTimed(state.settings);
  const stealing = state.timerStage === 'steal';
  const timeOver = state.timerStage === 'over';
  const value = state.doubleActive ? cell.value * 2 : cell.value;

  return (
    <div className="sj-screen sj-screen--tint sj-screen--fit sj-enter">
      <div className="sj-question">
        {/* Clock first so a question with an image keeps the image directly
            under its text, rather than pushed off-screen by the clock. */}
        {timed ? (
          <Countdown remaining={state.remaining} stage={state.timerStage} />
        ) : (
          <Stopwatch elapsed={state.elapsed} />
        )}

        {stealing && (
          <p className="sj-steal" role="status">
            سؤال مسروق — دور <bdi>{team.name}</bdi>
          </p>
        )}
        {timeOver && (
          <p className="sj-timeout" role="status">
            انتهى الوقت — ما جاوب أحد
          </p>
        )}

        <div className="sj-question__pill">
          <Pill solid glow={state.doubleActive}>
            <bdi>{cell.categoryName}</bdi>
            <span className="ppill__sep" aria-hidden="true" />
            <bdi>{ar(value)}</bdi>
            {state.doubleActive && (
              <>
                <span className="ppill__sep" aria-hidden="true" />
                <bdi>
                  دبل <span dir="ltr">×2</span>
                </bdi>
              </>
            )}
          </Pill>
        </div>

        {/* Under the category, above the question: read before answering. */}
        <MarginBadge margin={cell.answerMargin} />

        <div className="sj-question__mid">
          {/* With a picture or a clip the text gives it room — see «fit»
              in game.css. */}
          <div
            className={`sj-question__body${
              cell.imageUrl || cell.videoUrl ? ' sj-question__body--media' : ''
            }`}
          >
            <h1 className="sj-question__text">{cell.text}</h1>
            <QuestionImage src={cell.imageUrl} kind="question" />
            <QuestionVideo
              src={cell.videoUrl}
              poster={cell.videoPosterUrl}
              kind="question"
            />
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
                // Out of time is out of time: adding fifteen seconds to a
                // stopped clock would do nothing but burn the lifeline.
                disabled={team.lifelines[k] || (k === 'extraTime' && timed && timeOver)}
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

        <ReportButton
          key={cell.questionId}
          questionId={cell.questionId}
          gameId={state.gameId}
          hasMedia={!!(cell.imageUrl || cell.videoUrl)}
          onOpenChange={holdClock}
        />
      </div>

      {/* The red card.
          It covers the screen on purpose — the point is that everyone in
          the room stops and looks — but it holds the fifteen seconds still
          while it is up, so the stealing team is not reading this notice
          out of the time they were given to answer. */}
      {state.timerStage === 'handover' && (
        <div
          className="sj-timeup"
          role="alertdialog"
          aria-label="انتهى الوقت"
          onClick={() => dispatch({ type: 'startSteal' })}
        >
          <div className="sj-timeup__card" onClick={(e) => e.stopPropagation()}>
            <p className="sj-timeup__label">
              انتهى وقت <bdi>{ranOut.name}</bdi>
            </p>
            <h2 className="sj-timeup__title">راح السؤال لـ</h2>
            <p className="sj-timeup__team">
              <bdi>{team.name}</bdi>
            </p>
            <p className="sj-timeup__sub">
              عندهم {ar(STEAL_SECONDS)} ثانية
            </p>
            <Button size="lg" onClick={() => dispatch({ type: 'startSteal' })}>
              يلا
            </Button>
          </div>
        </div>
      )}

      {state.toast && <Toast message={state.toast} />}
    </div>
  );
}
