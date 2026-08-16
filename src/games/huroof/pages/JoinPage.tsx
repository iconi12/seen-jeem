import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, TextField } from '@platform/components';
import { useRoomGuest } from '../room/useRoom';
import '../components/game.css';

/**
 * A player's phone: a name, then one big buzzer.
 *
 * Players never authenticate and never touch the database — the room channel
 * is all they get. The app also never asks which team they are on; the host
 * decides who a correct answer belongs to, the same way سين جيم works.
 */
export function JoinPage() {
  const { code = '' } = useParams();
  const { snapshot, send } = useRoomGuest(code || null);
  const [name, setName] = useState('');
  const [joined, setJoined] = useState(false);

  const state = snapshot?.state ?? null;
  const armed = state?.phase === 'open';
  const winner = snapshot?.buzzedName ?? null;
  const iWon = !!winner && winner === name.trim();

  if (!joined) {
    return (
      <div className="hf-player">
        <h1 className="hf-setup__title">حروف</h1>
        <p className="hf-q__hint">اكتب اسمك ليظهر على الشاشة إذا سبقت الجميع.</p>
        <div style={{ width: 'min(320px, 86vw)' }}>
          <TextField
            label="اسمك"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
          />
        </div>
        <Button size="lg" disabled={!name.trim()} onClick={() => setJoined(true)}>
          جاهز
        </Button>
      </div>
    );
  }

  return (
    <div className="hf-player">
      <p className="hf-q__hint">
        {!state
          ? 'جاري الاتصال…'
          : armed
            ? winner
              ? iWon
                ? 'أنت الأسرع!'
                : `سبقك ${winner}`
              : 'اضغط الآن'
            : 'انتظروا فتح السداسية'}
      </p>

      <button
        type="button"
        className="hf-buzzer"
        disabled={!armed || !!winner}
        onClick={() =>
          send({ kind: 'buzz', name: name.trim(), at: performance.now() })
        }
      >
        {name.trim()}
      </button>

      {state && <p className="hf-q__hint">{state.names.A} — {state.names.B}</p>}
    </div>
  );
}
