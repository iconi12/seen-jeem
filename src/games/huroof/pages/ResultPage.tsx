import { useEffect, useRef } from 'react';
import { retryFinish } from '../lib/finishRetry';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { HexBoard } from '../components/HexBoard';
import { useGame } from '../state/GameContext';
import { clearGame } from '../state/persistence';
import { finishGame } from '../lib/api';
import '../components/game.css';

export function ResultPage() {
  const { state, room } = useGame();
  const navigate = useNavigate();
  const closed = useRef(false);

  useEffect(() => {
    if (!state.winner) navigate('/huroof/setup', { replace: true });
  }, [state.winner, navigate]);

  // Closing the game also expires the room, so a QR code somebody
  // photographed stops working the moment the match ends. Once per game: the
  // ref survives the re-render, and a refresh of a finished game re-runs it
  // harmlessly because huroof_finish is idempotent.
  useEffect(() => {
    const winner = state.winner;
    const gameId = room?.gameId;
    // Read out of state before the async work starts, so the retry below
    // cannot narrow to null between attempts.
    if (!winner || !gameId || closed.current) return;
    closed.current = true;
    const winnerName = state.names[winner];
    // Nothing here is allowed to interrupt the room — the match is over and
    // the board on screen is the record of it. But swallowing the failure
    // outright is not free either: huroof_finish is what EXPIRES THE ROOM,
    // so a lost call leaves a photographed QR code working indefinitely,
    // and leaves the match counted as still in progress on the dashboard.
    void retryFinish(() => finishGame(gameId, winnerName)).then((r) => {
      // Left open rather than marked done, so reopening this screen tries
      // again instead of trusting a call that never succeeded.
      if (!r.ok) closed.current = false;
    });
  }, [state.winner, state.names, room?.gameId]);

  if (!state.winner) return null;

  const side = state.winner === 'A' ? 'a' : 'b';

  return (
    <div className="hf">
      <header className="hf__bar">
        <Logo to="/" />
        <span className="hf__spacer" />
      </header>

      <main className="hf__main">
        <div className="hf-result">
          <p className="hf-result__eyebrow">اكتمل الوصل</p>
          <h1 className={`hf-result__winner hf-result__winner--${side}`}>
            فاز {state.names[state.winner]}
          </h1>
          <p className="hf-q__hint">
            {state.winner === 'A' ? 'من الأعلى إلى الأسفل' : 'من اليمين إلى اليسار'}
          </p>
          {/* On its own line, and with no dot separator: the middle dot · is
              the same glyph as the Arabic-Indic zero ٠, so "٦ · خلية" would
              read as ٦٠. <bdi> keeps the number its own run either way. */}
          <p className="hf-q__hint">
            <bdi>{ar(state.claimed)}</bdi> خلية مأخوذة
          </p>

          <HexBoard cells={state.cells} interactive={false} />

          <div className="hf-q__actions">
            <Button
              size="lg"
              onClick={() => {
                clearGame();
                navigate('/huroof/setup');
              }}
            >
              لعبة جديدة
            </Button>
            <Button variant="secondary" size="lg" onClick={() => navigate('/games')}>
              الألعاب
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
