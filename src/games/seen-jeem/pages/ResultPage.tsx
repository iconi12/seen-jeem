import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { Confetti } from '../components/Confetti';
import { ApiError, ERROR_MESSAGES_AR, buildBoard, finishGame, startGame } from '../data/api';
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
  const closed = useRef(false);
  useEffect(() => {
    if (state.phase !== 'finished' || closed.current) return;
    closed.current = true;
    clearGame();
    if (state.gameId) {
      finishGame(state.gameId, state.teams[0].score, state.teams[1].score);
    }
  }, [state.phase, state.gameId, state.teams]);

  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState('');

  // A rematch on the same categories still asks the server for a board, so
  // the questions just played are excluded from it.
  async function playAgain() {
    if (replaying) return;
    setReplaying(true);
    setReplayError('');
    try {
      const [cells, gameId] = await Promise.all([
        buildBoard(state.selectedCategoryIds),
        startGame(
          state.selectedCategoryIds,
          state.teams[0].name,
          state.teams[1].name,
          state.settings,
        ).catch(() => null),
      ]);
      dispatch({ type: 'playAgain', cells, gameId });
      navigate('/seen-jeem/play');
    } catch (err) {
      setReplayError(
        err instanceof ApiError ? ERROR_MESSAGES_AR[err.code] : ERROR_MESSAGES_AR.unknown,
      );
      setReplaying(false);
    }
  }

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

        {replayError && (
          <p className="auth__error" role="alert">
            {replayError}
          </p>
        )}

        <div className="sj-result__spacer" />

        <div className="sj-actions">
          <Button size="lg" disabled={replaying} onClick={() => void playAgain()}>
            {replaying ? 'جارٍ التحضير…' : 'العب مرة أخرى'}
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
