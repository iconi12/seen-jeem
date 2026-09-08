import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactNode,
} from 'react';
import { gameReducer, initialState, type Action } from './gameReducer';
import { loadGame, saveGame } from './persistence';
import type { GameState } from '../types';

interface GameContextValue {
  state: GameState;
  dispatch: Dispatch<Action>;
}

const GameContext = createContext<GameContextValue | null>(null);

function init(): GameState {
  return loadGame() ?? initialState();
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(gameReducer, undefined, init);

  // Mirror to localStorage on every change so a refresh resumes the match.
  useEffect(() => {
    saveGame(state);
  }, [state]);

  // The clock: runs for as long as a question is open. Whether a tick
  // counts up, counts down, or is held still behind the red card is the
  // reducer's business, not this interval's.
  useEffect(() => {
    if (state.phase !== 'question') return;
    const id = window.setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => window.clearInterval(id);
  }, [state.phase]);

  // Take the red card down on its own, so a host who is looking at the
  // room rather than the screen does not leave the game frozen on it. The
  // stealing team's fifteen seconds start when it goes.
  useEffect(() => {
    if (state.timerStage !== 'handover') return;
    const id = window.setTimeout(() => dispatch({ type: 'startSteal' }), 2800);
    return () => window.clearTimeout(id);
  }, [state.timerStage]);

  // Score count-up animation.
  useEffect(() => {
    const settled = state.teams.every((t) => t.shown === t.score);
    if (settled) return;
    const id = window.setInterval(() => dispatch({ type: 'animateScores' }), 55);
    return () => window.clearInterval(id);
  }, [state.teams]);

  // Auto-dismiss the toast.
  useEffect(() => {
    if (!state.toast) return;
    const id = window.setTimeout(() => dispatch({ type: 'clearToast' }), 2600);
    return () => window.clearTimeout(id);
  }, [state.toast]);

  // Clear the floating "+300" after its animation.
  useEffect(() => {
    if (!state.floating) return;
    const id = window.setTimeout(() => dispatch({ type: 'clearFloating' }), 1100);
    return () => window.clearTimeout(id);
  }, [state.floating]);

  const value = useMemo(() => ({ state, dispatch }), [state]);

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
  return ctx;
}
