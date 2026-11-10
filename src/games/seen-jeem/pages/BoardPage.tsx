import { useEffect, useState } from 'react';
import { CategoryImage } from '../components/QuestionImage';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { ScoreCard } from '../components/ScoreCard';
import { toCategoryTiles } from '../lib/layout';
import { useGame } from '../state/GameContext';
import { usedCount } from '../state/gameReducer';
import { CELLS_PER_GAME, type Cell } from '../types';
import '../components/game.css';
import { ROUTE } from '../route';

function CellButton({ cell, onOpen }: { cell: Cell; onOpen: (cell: Cell) => void }) {
  // An answered cell stays clickable so the question and answer can be
  // re-read; it just cannot score again.
  return (
    <button
      type="button"
      className={`sj-cell${cell.used ? ' sj-cell--used' : ''}`}
      aria-label={
        cell.used
          ? `${cell.categoryName} ${cell.value} — أُجيب عنه، اضغط للمراجعة`
          : `${cell.categoryName} ${cell.value}`
      }
      onClick={() => onOpen(cell)}
    >
      {cell.used ? (
        <span className="sj-cell__done" aria-hidden="true">
          ✓
        </span>
      ) : (
        ar(cell.value)
      )}
    </button>
  );
}

export function BoardPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const [confirmEnd, setConfirmEnd] = useState(false);

  const done = usedCount(state);
  const tiles = toCategoryTiles(state.cells);

  // Route guard: no board without a game, and jump to the result when finished.
  useEffect(() => {
    if (state.cells.length === 0) navigate(`${ROUTE}/setup`, { replace: true });
    else if (state.phase === 'finished') navigate(`${ROUTE}/result`, { replace: true });
    else if (state.phase === 'question') navigate(`${ROUTE}/question`, { replace: true });
    else if (state.phase === 'reveal') navigate(`${ROUTE}/reveal`, { replace: true });
  }, [state.cells.length, state.phase, navigate]);

  const activeTeam = state.teams[state.activeTeam];

  const openCell = (cell: Cell) =>
    dispatch(cell.used ? { type: 'reviewCell', key: cell.key } : { type: 'pickCell', key: cell.key });

  return (
    // --board, not plain --screen: this one screen must FIT the viewport
    // rather than merely fill it. Everything on it — the score bar, the
    // progress row, the thirty-six cells — has to be reachable without
    // scrolling, on a phone and on a television alike.
    <div className="sj-screen sj-screen--board">
      <div className="sj-bar">
        <Logo to="/" />
        <span className="sj-bar__divider" />

        <ScoreCard
          team={state.teams[0]}
          index={0}
          active={state.activeTeam === 0}
          floating={state.floating}
          showLifelines={state.settings.lifelinesEnabled}
          doubleArmed={state.doubleActive}
          onAdjust={(delta) => dispatch({ type: 'adjustScore', team: 0, delta })}
          onArmDouble={() => dispatch({ type: 'useLifeline', key: 'double' })}
        />

        <div className="sj-bar__center">
          <div className="sj-turn">
            <span className="sj-turn__dot" aria-hidden="true" />
            <span className="sj-turn__text">دور {activeTeam.name}</span>
          </div>
        </div>

        <ScoreCard
          team={state.teams[1]}
          index={1}
          active={state.activeTeam === 1}
          floating={state.floating}
          showLifelines={state.settings.lifelinesEnabled}
          doubleArmed={state.doubleActive}
          onAdjust={(delta) => dispatch({ type: 'adjustScore', team: 1, delta })}
          onArmDouble={() => dispatch({ type: 'useLifeline', key: 'double' })}
        />

      </div>

      <div className="sj-boardwrap">
        <div className="sj-progress">
          {/* Left to right, or the page's right-to-left flow draws it backwards. */}
          <bdi className="sj-progress__count" dir="ltr">
            {ar(done)} / {ar(CELLS_PER_GAME)}
          </bdi>
          <div
            className="sj-progress__track"
            role="progressbar"
            aria-valuenow={done}
            aria-valuemin={0}
            aria-valuemax={CELLS_PER_GAME}
            aria-label="تقدّم اللعبة"
          >
            <div
              className="sj-progress__bar"
              style={{ width: `${(done / CELLS_PER_GAME) * 100}%` }}
            />
          </div>
          <span className="sj-progress__label">سؤالاً أُجيب عنه</span>
          <span className="sj-progress__spacer" />
          <button type="button" className="sj-endgame" onClick={() => setConfirmEnd(true)}>
            إنهاء اللعبة
          </button>
        </div>

        <div className="sj-board">
          {tiles.map((tile) => (
            <section className="sj-cat" key={tile.categoryId} aria-label={tile.categoryName}>
              <div className="sj-cat__side">
                {tile.start.map((cell) => (
                  <CellButton key={cell.key} cell={cell} onOpen={openCell} />
                ))}
              </div>

              {/* The picture fills the middle of the tile and the name goes
                  away with it: on a television the picture identifies the
                  category faster than the word does, and the word underneath
                  was spending height the cells needed. The name comes back
                  the moment there is no picture — the alt text keeps it for
                  a screen reader either way. */}
              <div className="sj-cat__id">
                <CategoryImage
                  src={tile.categoryImageUrl}
                  className="sj-cat__pic"
                  alt={tile.categoryName}
                  fallback={<h2 className="sj-cat__name">{tile.categoryName}</h2>}
                />
              </div>

              <div className="sj-cat__side">
                {tile.end.map((cell) => (
                  <CellButton key={cell.key} cell={cell} onOpen={openCell} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      {confirmEnd && (
        <Modal
          title="إنهاء اللعبة؟"
          body="سيتم احتساب النتيجة الحالية وإظهار الفريق الفائز."
          confirmLabel="إنهاء"
          onConfirm={() => {
            setConfirmEnd(false);
            dispatch({ type: 'endGame' });
          }}
          onCancel={() => setConfirmEnd(false)}
        />
      )}
    </div>
  );
}
