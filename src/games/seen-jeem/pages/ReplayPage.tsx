import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import { ApiError, ERROR_MESSAGES_AR, replayGame } from '../data/api';
import { useGame } from '../state/GameContext';
import { ROUTE } from '../route';

/**
 * Entry point for "play this game again".
 *
 * The account page only navigates here with a game id; loading the old
 * board and seeding game state happens inside the game module, so the
 * platform layer never has to know how a Seen Jeem match is assembled.
 */
export function ReplayPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { dispatch } = useGame();
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!gameId || started.current) return;
    started.current = true;

    void (async () => {
      try {
        const { cells, gameId: newId } = await replayGame(gameId);
        dispatch({ type: 'startGame', cells, gameId: newId });
        navigate(`${ROUTE}/play`, { replace: true });
      } catch (err) {
        setError(
          err instanceof ApiError ? ERROR_MESSAGES_AR[err.code] : ERROR_MESSAGES_AR.unknown,
        );
      }
    })();
  }, [gameId, dispatch, navigate]);

  if (error) {
    return <ErrorState message={error} onRetry={() => navigate('/account')} />;
  }
  return <Spinner label="جارٍ تجهيز المباراة…" />;
}
