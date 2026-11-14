import { useEffect, useRef } from 'react';
import { QuestionVideo } from '../components/QuestionVideo';
import { QuestionImage } from '../components/QuestionImage';
import { MarginBadge } from '../components/MarginBadge';
import { ReportButton } from '../components/ReportButton';
import { useNavigate } from 'react-router-dom';
import { Button, Pill } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { markQuestionSeen } from '../data/api';
import { useGame } from '../state/GameContext';
import { currentCell } from '../state/gameReducer';
import type { TeamIndex } from '../types';
import '../components/game.css';
import { ROUTE } from '../route';

export function RevealPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const cell = currentCell(state);
  const recorded = useRef<Set<string>>(new Set());

  // Re-opening an answered question is a review: show it, score nothing.
  const isReview = !!cell?.used;

  // Recorded on reveal, not on board build: abandoning a game must not
  // burn 36 questions out of the player's bank. A review re-opens a
  // question already recorded, so it is skipped.
  useEffect(() => {
    if (!cell || isReview || recorded.current.has(cell.questionId)) return;
    recorded.current.add(cell.questionId);
    markQuestionSeen(cell.questionId, state.gameId);
  }, [cell, isReview, state.gameId]);

  useEffect(() => {
    if (!cell) navigate(`${ROUTE}/play`, { replace: true });
    else if (state.phase === 'finished') navigate(`${ROUTE}/result`, { replace: true });
    else if (state.phase === 'board') navigate(`${ROUTE}/play`, { replace: true });
  }, [cell, state.phase, navigate]);

  if (!cell) return null;

  const value = state.doubleActive ? cell.value * 2 : cell.value;

  function award(team: TeamIndex | null) {
    dispatch({ type: 'award', team });
  }

  return (
    <div className="sj-screen sj-screen--fit sj-enter">
      <div className="sj-reveal">
        <div className="sj-reveal__head">
          <Pill>
            <bdi>{cell.categoryName}</bdi>
            <span className="ppill__sep" aria-hidden="true" />
            <bdi>{ar(value)}</bdi>
          </Pill>
          {/* Still in view while the host judges a near-miss. */}
          <MarginBadge margin={cell.answerMargin} compact />
          {isReview && <span className="sj-review">مراجعة — بدون نقاط</span>}
          <p className="sj-reveal__q">{cell.text}</p>
          {/* The question's own picture stays up while the answer is read —
              without it "من هذا؟" becomes unanswerable the moment the
              screen changes. */}
          <QuestionImage src={cell.imageUrl} kind="question" />
          {/* Still there to replay, but not playing by itself: the answer
              clip below is the one that should be heard now. */}
          <QuestionVideo
            src={cell.videoUrl}
            poster={cell.videoPosterUrl}
            kind="question"
            autoPlay={false}
          />
        </div>

        <div className="sj-reveal__mid">
          {/* With a picture or a clip the card takes the room that is left
              and its media shrinks to fit it — see «fit» in game.css. */}
          <div
            className={`sj-answer${
              cell.answerImageUrl || cell.answerVideoUrl ? ' sj-answer--media' : ''
            }`}
          >
            <div className="sj-answer__accent" />
            <div className="sj-answer__body">
              <p className="sj-answer__label">الإجابة الصحيحة</p>
              <p className="sj-answer__text">{cell.answer}</p>
              <QuestionImage src={cell.answerImageUrl} kind="answer" />
              <QuestionVideo
                src={cell.answerVideoUrl}
                poster={cell.answerVideoPosterUrl}
                kind="answer"
              />
            </div>
          </div>
        </div>

        {!isReview && (
          <>
            <p className="sj-reveal__prompt">من يستحقّ النقاط؟</p>
            <div className="sj-awards">
              <button type="button" className="sj-award" onClick={() => award(0)}>
                {state.teams[0].name}
              </button>
              <button
                type="button"
                className="sj-award sj-award--none"
                onClick={() => award(null)}
              >
                لا أحد
              </button>
              <button type="button" className="sj-award" onClick={() => award(1)}>
                {state.teams[1].name}
              </button>
            </div>
          </>
        )}

        <Button
          variant={isReview ? 'primary' : 'ghost'}
          size={isReview ? 'lg' : 'sm'}
          className="sj-backlink"
          onClick={() => dispatch({ type: 'backToBoard' })}
        >
          رجوع للوحة
        </Button>

        {/* A wrong answer is usually noticed here, once it is on screen. */}
        <ReportButton
          key={cell.questionId}
          questionId={cell.questionId}
          gameId={state.gameId}
          hasMedia={
            !!(cell.imageUrl || cell.videoUrl || cell.answerImageUrl || cell.answerVideoUrl)
          }
        />
      </div>
    </div>
  );
}
