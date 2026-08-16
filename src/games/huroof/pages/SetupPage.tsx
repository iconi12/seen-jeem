import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { QrPanel } from '../components/QrPanel';
import { useGame } from '../state/GameContext';
import { buildBoard, coverage, MissingLettersError } from '../lib/bank';
import { makeHostToken, makeRoomCode } from '../room/channel';
import { withTransport } from '../room/transport';
import { BOARD_LETTERS } from '../lib/letters';
import { DEFAULT_TEAM_NAMES, type Team } from '../types';
import '../components/game.css';

export function SetupPage() {
  const { dispatch, bank, setRoom } = useGame();
  const navigate = useNavigate();
  const [names, setNames] = useState({ A: '', B: '' });
  const [error, setError] = useState<string | null>(null);

  const named = names.A.trim() !== '' && names.B.trim() !== '';

  // The codes are minted once, the moment both teams have a name — so the QR
  // images stay still while people are scanning rather than being regenerated
  // on every keystroke.
  const codes = useMemo(
    () => (named ? { code: makeRoomCode(), host: makeHostToken() } : null),
    [named],
  );

  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const total = Object.values(coverage(bank)).reduce((a, b) => a + b, 0);

  function start() {
    if (!codes) return;
    try {
      const cells = buildBoard(bank);
      // The coin flip lives here, not in the reducer, so the reducer stays
      // deterministic and testable.
      const first: Team = Math.random() < 0.5 ? 'A' : 'B';
      setRoom({ code: codes.code, hostToken: codes.host });
      dispatch({ type: 'start', cells, names, first });
      navigate('/huroof/play');
    } catch (e) {
      setError(
        e instanceof MissingLettersError
          ? `${e.message}. لا يمكن بناء اللوحة قبل تغطية الحروف الخمسة والعشرين كلها.`
          : 'تعذّر بناء اللوحة.',
      );
    }
  }

  return (
    <div className="hf">
      <header className="hf__bar">
        <Logo to="/" />
        <span className="hf__spacer" />
        <Button variant="ghost" size="sm" onClick={() => navigate('/games')}>
          الألعاب
        </Button>
      </header>

      <main className="hf__main">
        <div className="hf-setup">
          <h1 className="hf-setup__title">حروف</h1>
          <p className="hf-setup__sub">
            اكتبوا اسم الفريقين، وبعدها تظهر رموز الدخول: واحد لمقدّم الأسئلة، وواحد
            للّاعبين.
          </p>

          <Card pad="lg">
            <div className="hf-setup__teams">
              {/* TextField renders a label and an input as siblings, so each
                  needs its own box or the grid lays out four cells, not two. */}
              <div>
                <TextField
                  label="اسم الفريق الأخضر"
                  placeholder={DEFAULT_TEAM_NAMES.A}
                  value={names.A}
                  onChange={(e) => setNames((n) => ({ ...n, A: e.target.value }))}
                />
              </div>
              <div>
                <TextField
                  label="اسم الفريق البرتقالي"
                  placeholder={DEFAULT_TEAM_NAMES.B}
                  value={names.B}
                  onChange={(e) => setNames((n) => ({ ...n, B: e.target.value }))}
                />
              </div>
            </div>
          </Card>

          {codes ? (
            <div className="hf-qrs">
              <QrPanel
                tone="host"
                title="لمقدّم الأسئلة"
                note="امسحه بجوالك — الأسئلة والإجابات تظهر عندك وحدك."
                value={withTransport(`${origin}/huroof/host/${codes.code}/${codes.host}`)}
              />
              <QrPanel
                tone="player"
                title="للّاعبين"
                note="يمسحه كل لاعب ليصير جرسه في يده."
                value={withTransport(`${origin}/huroof/join/${codes.code}`)}
              />
            </div>
          ) : (
            <p className="hf-setup__sub">الرموز تظهر بعد تسمية الفريقين.</p>
          )}

          {error && <p className="hf-setup__error">{error}</p>}

          <Button size="lg" block disabled={!named} onClick={start}>
            ابدأوا
          </Button>

          <p className="hf-setup__sub">
            بنك الأسئلة الحالي: {ar(total)} سؤالاً تغطي {ar(BOARD_LETTERS.length)} حرفاً.
          </p>
        </div>
      </main>
    </div>
  );
}
