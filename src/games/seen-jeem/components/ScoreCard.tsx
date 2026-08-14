import { ar } from '@platform/lib/arabic';
import type { FloatingPoints, LifelineKey, Team, TeamIndex } from '../types';
import { LIFELINE_LABELS } from '../types';
import './game.css';

const KEYS: readonly LifelineKey[] = ['double', 'twoAnswers', 'extraTime'];

export function ScoreCard({
  team,
  index,
  active,
  floating,
  showLifelines,
}: {
  team: Team;
  index: TeamIndex;
  active: boolean;
  floating: FloatingPoints | null;
  showLifelines: boolean;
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
        {showLifelines && (
          <div className="sj-lifelines">
            {KEYS.map((k) => (
              <span
                key={k}
                className={`sj-life${team.lifelines[k] ? ' sj-life--used' : ''}`}
              >
                {LIFELINE_LABELS[k]}
              </span>
            ))}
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
