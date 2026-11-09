import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import { gameReducer, initialState, type Action } from './gameReducer';
import { loadGame, saveGame } from './persistence';
import { preloadImages } from '@platform/lib/preload';
import type { GameState } from '../types';

interface GameContextValue {
  state: GameState;
  dispatch: Dispatch<Action>;
  /**
   * Holds the question clock still while something covers the screen —
   * the report popup — so filing a report costs the team no time. Kept
   * out of the game state on purpose: a reload must never come back with
   * the clock frozen.
   */
  holdClock: (held: boolean) => void;
}

const GameContext = createContext<GameContextValue | null>(null);

function init(): GameState {
  return loadGame() ?? initialState();
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(gameReducer, undefined, init);
  const [clockHeld, holdClock] = useState(false);

  // Mirror to localStorage on every change so a refresh resumes the match.
  useEffect(() => {
    saveGame(state);
  }, [state]);

  // The clock: runs for as long as a question is open. Whether a tick
  // counts up, counts down, or is held still behind the red card is the
  // reducer's business, not this interval's.
  useEffect(() => {
    if (state.phase !== 'question' || clockHeld) return;
    const id = window.setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => window.clearInterval(id);
  }, [state.phase, clockHeld]);

  // Take the red card down on its own, so a host who is looking at the
  // room rather than the screen does not leave the game frozen on it. The
  // stealing team's fifteen seconds start when it goes.
  useEffect(() => {
    if (state.timerStage !== 'handover') return;
    const id = window.setTimeout(() => dispatch({ type: 'startSteal' }), 2800);
    return () => window.clearTimeout(id);
  }, [state.timerStage]);

  // Every picture in this game, fetched the moment the board exists — a
  // new game or one resumed after a reload — so a question never opens
  // with its picture still arriving. Cheapest questions first, as those
  // tend to be opened first; the answer's picture right after its
  // question's. Videos are not fetched ahead (too heavy); their poster
  // frames are.
  const pictures = useMemo(
    () =>
      [...state.cells]
        .sort((a, b) => a.value - b.value)
        .flatMap((c) => [
          c.categoryImageUrl,
          c.imageUrl,
          c.answerImageUrl,
          c.videoPosterUrl,
          c.answerVideoPosterUrl,
        ])
        .filter((u): u is string => !!u),
    [state.cells],
  );
  // Joined into one string so the effect runs when the set of pictures
  // changes, not on every tick that rebuilds the cells array.
  const picturesKey = [...new Set(pictures)].join('\n');
  useEffect(() => {
    if (picturesKey) preloadImages(picturesKey.split('\n'), 'high');
  }, [picturesKey]);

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

  const value = useMemo(() => ({ state, dispatch, holdClock }), [state]);

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
  return ctx;
}
