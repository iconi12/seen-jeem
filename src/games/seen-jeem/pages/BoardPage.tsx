import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@platform/components';
import { Logo } from '@platform/components/Shell';
import { ar } from '@platform/lib/arabic';
import { getCategory } from '../data/categories';
import { ScoreCard } from '../components/ScoreCard';
import { useGame } from '../state/GameContext';
import { usedCount } from '../state/gameReducer';
import { CELLS_PER_GAME, type TeamIndex } from '../types';
import '../components/game.css';

export function BoardPage() {
  const { state, dispatch } = useGame();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const done = usedCount(state);
  const columns = state.selectedCategoryIds;

  // Route guard: no board without a game, and jump to the result when finished.
  useEffect(() => {
    if (state.cells.length === 0) navigate('/seen-jeem/setup', { replace: true });
    else if (state.phase === 'finished') navigate('/seen-jeem/result', { replace: true });
    else if (state.phase === 'question') navigate('/seen-jeem/question', { replace: true });
    else if (state.phase === 'reveal') navigate('/seen-jeem/reveal', { replace: true });
  }, [state.cells.length, state.phase, navigate]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const activeTeam = state.teams[state.activeTeam];

  return (
    <div className="sj-screen">
      <div className="sj-bar">
        <Logo to="/" />
        <span className="sj-bar__divider" />

        <ScoreCard
          team={state.teams[0]}
          index={0}
          active={state.activeTeam === 0}
          floating={state.floating}
          showLifelines={state.settings.lifelinesEnabled}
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
        />

        <div className="sj-menu" ref={menuRef}>
          <button
            type="button"
            className="picon-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="خيارات اللعبة"
            onClick={() => setMenuOpen((v) => !v)}
          >
            ⋯
          </button>
          {menuOpen && (
            <div className="sj-menu__list" role="menu">
              {([0, 1] as TeamIndex[]).map((i) => (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  className="sj-menu__item"
                  onClick={() => dispatch({ type: 'adjustScore', team: i, delta: -100 })}
                >
                  −١٠٠ لـ{state.teams[i].name}
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                className="sj-menu__item sj-menu__item--danger"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmEnd(true);
                }}
              >
                إنهاء اللعبة
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="sj-boardwrap">
        <div className="sj-progress">
          <span className="sj-progress__count">
            {ar(done)} / {ar(CELLS_PER_GAME)}
          </span>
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
        </div>

        <div className="sj-board">
          {columns.map((id) => (
            <div className="sj-colhead" key={id}>
              {getCategory(id)?.name ?? id}
            </div>
          ))}

          {state.cells.map((cell) => (
            <button
              type="button"
              key={cell.key}
              className={`sj-cell${cell.used ? ' sj-cell--used' : ''}`}
              disabled={cell.used}
              aria-label={`${cell.categoryName} ${cell.value}${cell.used ? ' — أُجيب عنه' : ''}`}
              onClick={() => dispatch({ type: 'pickCell', key: cell.key })}
            >
              {ar(cell.value)}
              {cell.used && (
                <span className="sj-cell__check" aria-hidden="true">
                  ✓
                </span>
              )}
            </button>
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
