import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { HexBoard } from '../components/HexBoard';
import { useGame } from '../state/GameContext';
import { clearGame } from '../state/persistence';
import '../components/game.css';

export function ResultPage() {
  const { state } = useGame();
  const navigate = useNavigate();

  useEffect(() => {
    if (!state.winner) navigate('/huroof/setup', { replace: true });
  }, [state.winner, navigate]);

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
              the same glyph as the Arabic-Indic zero ٠, so "٦ · سداسية" would
              read as ٦٠. <bdi> keeps the number its own run either way. */}
          <p className="hf-q__hint">
            <bdi>{ar(state.claimed)}</bdi> سداسية مأخوذة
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
