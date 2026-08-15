import { ar } from '@platform/lib/arabic';
import type { FloatingPoints, LifelineKey, Team, TeamIndex } from '../types';
import { LIFELINE_LABELS, SCORE_STEP } from '../types';
import './game.css';

const KEYS: readonly LifelineKey[] = ['double', 'twoAnswers', 'extraTime'];

export function ScoreCard({
  team,
  index,
  active,
  floating,
  showLifelines,
  onAdjust,
  onArmDouble,
  doubleArmed = false,
}: {
  team: Team;
  index: TeamIndex;
  active: boolean;
  floating: FloatingPoints | null;
  showLifelines: boolean;
  /** Manual score correction, ±SCORE_STEP. */
  onAdjust?: (delta: number) => void;
  /**
   * Arms دبل for the next question. Only offered to the team whose turn it
   * is, and only from the board — it has to be declared before the question
   * is opened, not after seeing it.
   */
  onArmDouble?: () => void;
  doubleArmed?: boolean;
}) {
  const isFloating = floating?.team === index;

  return (
    <div className="sj-scoreslot">
      <div className={`sj-score${active ? ' sj-score--active' : ''}`}>
        <div className="sj-score__row">
          <span className="sj-score__name">
            <span aria-hidden="true">{team.emoji} </span>
            {team.name}
          </span>
          <span className="sj-score__value" aria-label={`نقاط ${team.name}`}>
            {ar(team.shown)}
          </span>
        </div>

        {onAdjust && (
          <div className="sj-adjust" role="group" aria-label={`تعديل نقاط ${team.name}`}>
            <button
              type="button"
              className="sj-adjust__btn"
              aria-label={`إنقاص ${SCORE_STEP} من ${team.name}`}
              onClick={() => onAdjust(-SCORE_STEP)}
            >
              −
            </button>
            <span className="sj-adjust__step" aria-hidden="true">
              {ar(SCORE_STEP)}
            </span>
            <button
              type="button"
              className="sj-adjust__btn"
              aria-label={`إضافة ${SCORE_STEP} إلى ${team.name}`}
              onClick={() => onAdjust(SCORE_STEP)}
            >
              +
            </button>
          </div>
        )}

        {showLifelines && (
          <div className="sj-lifelines">
            {KEYS.map((k) => {
              const used = team.lifelines[k];
              const armable = k === 'double' && active && !used && !!onArmDouble;
              const armed = k === 'double' && doubleArmed && active;

              if (armable) {
                return (
                  <button
                    key={k}
                    type="button"
                    className={`sj-life sj-life--armable${armed ? ' sj-life--armed' : ''}`}
                    onClick={onArmDouble}
                    title="فعّلها قبل فتح السؤال"
                  >
                    {LIFELINE_LABELS[k]}
                  </button>
                );
              }

              return (
                <span
                  key={k}
                  className={`sj-life${used ? ' sj-life--used' : ''}${armed ? ' sj-life--armed' : ''}`}
                >
                  {LIFELINE_LABELS[k]}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {isFloating && (
        <span className="sj-float" aria-hidden="true">
          {ar(floating.text)}
        </span>
      )}
    </div>
  );
}
