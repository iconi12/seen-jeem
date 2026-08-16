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
import { EMPTY, gameReducer, type Action } from './gameReducer';
import { loadGame, loadRoom, saveGame, saveRoom } from './persistence';
import { buildBank, type Bank } from '../lib/bank';
import type { HuroofState } from '../types';

export interface RoomIds {
  code: string;
  hostToken: string;
}

interface GameContextValue {
  state: HuroofState;
  dispatch: Dispatch<Action>;
  bank: Bank;
  room: RoomIds | null;
  setRoom: (room: RoomIds) => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(gameReducer, undefined, () => loadGame() ?? EMPTY);
  const [room, setRoomState] = useState<RoomIds | null>(() => loadRoom());

  // The bank is derived once. It will come from Supabase in a later phase;
  // keeping it behind the context means the screens do not change when it does.
  const bank = useMemo(() => buildBank(), []);

  useEffect(() => {
    if (state.cells.length) saveGame(state);
  }, [state]);

  const setRoom = useMemo(
    () => (next: RoomIds) => {
      saveRoom(next);
      setRoomState(next);
    },
    [],
  );

  const value = useMemo(
    () => ({ state, dispatch, bank, room, setRoom }),
    [state, bank, room, setRoom],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside a GameProvider');
  return ctx;
}
