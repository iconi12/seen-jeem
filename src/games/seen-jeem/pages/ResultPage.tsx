import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Confetti } from '../components/Confetti';
import { getCategory } from '../data/categories';
import { useGame } from '../state/GameContext';
import { winnerOf } from '../state/gameReducer';
import { clearGame } from '../state/persistence';
import '../components/game.css';

export function ResultPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const winner = winnerOf(state);

  useEffect(() => {
    if (state.cells.length === 0) navigate('/seen-jeem/setup', { replace: true });
  }, [state.cells.length, navigate]);

  // A finished match should not be resumed on the next visit.
  useEffect(() => {
    if (state.phase === 'finished') clearGame();
  }, [state.phase]);

  function share() {
    const [a, b] = state.teams;
    const text = `سين جيم — ${a.name}: ${ar(a.score)} · ${b.name}: ${ar(b.score)}`;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  }

  return (
    <div className="sj-screen">
      <div className="sj-result">
        <Confetti />

        <p className="sj-result__eyebrow">الفائز</p>
        <h1 className="sj-result__winner">{winner ? winner.name : 'تعادل'}</h1>

        <div className="sj-result__scores">
          {state.teams.map((team) => (
            <div className="sj-finalcard" key={team.name}>
              <div className="sj-finalcard__name">{team.name}</div>
              <div className="sj-finalcard__value">{ar(team.score)}</div>
            </div>
          ))}
        </div>

        <table className="sj-breakdown">
          <thead>
            <tr>
              <th scope="col">الفئة</th>
              <th scope="col">{state.teams[0].name}</th>
              <th scope="col">{state.teams[1].name}</th>
            </tr>
          </thead>
          <tbody>
            {state.selectedCategoryIds.map((id) => {
              const points = state.categoryPoints[id] ?? [0, 0];
              return (
                <tr key={id}>
                  <td>{getCategory(id)?.name ?? id}</td>
                  <td>{ar(points[0] ?? 0)}</td>
                  <td>{ar(points[1] ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="sj-result__spacer" />

        <div className="sj-actions">
          <Button
            size="lg"
            onClick={() => {
              dispatch({ type: 'playAgain' });
              navigate('/seen-jeem/play');
            }}
          >
            العب مرة أخرى
          </Button>
          <Button variant="ghost" size="lg" onClick={() => navigate('/seen-jeem/setup')}>
            لعبة جديدة
          </Button>
          <Button variant="ghost" size="lg" onClick={share}>
            مشاركة النتيجة
          </Button>
        </div>
      </div>
    </div>
  );
}
