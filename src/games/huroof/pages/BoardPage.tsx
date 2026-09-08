import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { HexBoard } from '../components/HexBoard';
import { QrPanel } from '../components/QrPanel';
import { useGame } from '../state/GameContext';
import { useRoomHost } from '../room/useRoom';
import { RoomStatusBar } from '../components/RoomStatusBar';
import type { RoomMessage } from '../room/channel';
import { withTransport } from '../room/transport';
import { BOARD_SIZE } from '../types';
import '../components/game.css';

/**
 * The main screen — the one everybody can see.
 *
 * It shows the board and nothing else that matters: no question, no answer,
 * no list of candidates. Tapping a hexagon only highlights it; the questions
 * live on the host's phone. That separation is the whole reason the game works
 * in a living room, so it is worth stating plainly here.
 */
export function BoardPage() {
  const { state, dispatch, room } = useGame();
  const navigate = useNavigate();
  const [buzzedName, setBuzzedName] = useState<string | null>(null);

  useEffect(() => {
    if (!state.cells.length) navigate('/huroof/setup', { replace: true });
    else if (state.phase === 'done') navigate('/huroof/result');
  }, [state.cells.length, state.phase, navigate]);

  // A fresh hexagon starts a fresh race.
  useEffect(() => {
    setBuzzedName(null);
  }, [state.active]);

  const onCommand = useCallback(
    (m: RoomMessage) => {
      switch (m.kind) {
        case 'award':
          if (m.token !== room?.hostToken) return;
          dispatch({ type: 'award', team: m.team });
          return;
        case 'clearBuzz':
          if (m.token !== room?.hostToken) return;
          setBuzzedName(null);
          return;
        case 'buzz':
          // First one in wins. Only the winner is ever shown — a ranked list
          // invites arguing about places that never mattered.
          setBuzzedName((current) => current ?? m.name);
          return;
        default:
      }
    },
    [dispatch, room?.hostToken],
  );

  const snapshot = useMemo(() => ({ state, buzzedName }), [state, buzzedName]);
  const roomStatus = useRoomHost(room?.code ?? null, snapshot, onCommand);

  if (!state.cells.length) return null;

  const remaining = BOARD_SIZE * BOARD_SIZE - state.claimed;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <div className="hf">
      {/* The main screen needs it too: the host's phone and the players'
          phones are all talking to THIS device, so a connection that never
          comes up is this screen's problem to report. */}
      <RoomStatusBar status={roomStatus} />
      <header className="hf__bar">
        <Logo to="/" />
        <span className="hf__spacer" />
        <span className="hf-q__hint">بقي {ar(remaining)} خلية</span>
        <Button variant="ghost" size="sm" onClick={() => navigate('/games')}>
          خروج
        </Button>
      </header>

      {/* Over the board, not in the column above it. In the column it was a
          line of text among other lines and the room had to hunt for it;
          this is the one moment in a round where everybody needs to know
          the same thing at the same instant. */}
      {buzzedName && (
        <div className="hf-buzz" role="status" aria-live="assertive">
          <span className="hf-buzz__label">أسرع جرس</span>
          <span className="hf-buzz__name">{buzzedName}</span>
        </div>
      )}

      <main className="hf__main">
        <HexBoard
          cells={state.cells}
          active={state.active}
          onPick={(index) => dispatch({ type: 'pick', index })}
        />

        {/* Latecomers can still join, so the player code stays up all game. */}
        {room && state.claimed === 0 && (
          <QrPanel
            tone="player"
            title="للانضمام"
            note="امسحوا الرمز ليصير الجرس في أيديكم."
            value={withTransport(`${origin}/huroof/join/${room.code}`)}
          />
        )}
      </main>
    </div>
  );
}
