import { useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Confetti } from '../components/Confetti';
import { finishGame } from '../data/api';
import { useGame } from '../state/GameContext';
import { winnerOf } from '../state/gameReducer';
import { clearGame } from '../state/persistence';
import '../components/game.css';
import { ROUTE } from '../route';

export function ResultPage() {
  const { state } = useGame();
  const navigate = useNavigate();
  const winner = winnerOf(state);

  useEffect(() => {
    if (state.cells.length === 0) navigate(`${ROUTE}/setup`, { replace: true });
  }, [state.cells.length, navigate]);

  // A finished match should not be resumed on the next visit.
  const closed = useRef(false);
  useEffect(() => {
    if (state.phase !== 'finished' || closed.current) return;
    closed.current = true;
    clearGame();
    if (state.gameId) {
      finishGame(state.gameId, state.teams[0].score, state.teams[1].score);
    }
  }, [state.phase, state.gameId, state.teams]);

  /**
   * Category names come from the cells, not from the local seed bank:
   * category ids are database UUIDs, and looking them up by slug fell
   * through to rendering the raw UUID in the summary.
   */
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const cell of state.cells) {
      if (!seen.has(cell.categoryId)) seen.set(cell.categoryId, cell.categoryName);
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [state.cells]);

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
            {categories.map(({ id, name }) => {
              const points = state.categoryPoints[id] ?? [0, 0];
              return (
                <tr key={id}>
                  <td>{name}</td>
                  <td>{ar(points[0] ?? 0)}</td>
                  <td>{ar(points[1] ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="sj-result__spacer" />

        <div className="sj-actions">
          <Button size="lg" onClick={() => navigate(`${ROUTE}/setup`)}>
            لعبة جديدة
          </Button>
        </div>
      </div>
    </div>
  );
}
