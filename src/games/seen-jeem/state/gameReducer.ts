import { emptyCategoryPoints } from '../lib/board';
import type {
  Cell,
  GameState,
  LifelineKey,
  Settings,
  Team,
  TeamIndex,
  TimerSeconds,
} from '../types';
import { CATEGORIES_PER_GAME, EXTRA_TIME_SECONDS, LIFELINE_LABELS } from '../types';

export const TEAM_COLORS = ['#4B0082', '#6D83E8', '#1FA97A', '#E0A21B', '#D64550', '#35005C'] as const;
export const TEAM_EMOJIS = ['🦅', '🦉', '🐆', '🦁', '🐺', '🐬'] as const;

function freshTeam(name: string, emoji: string, color: string): Team {
  return {
    name,
    emoji,
    color,
    score: 0,
    shown: 0,
    lifelines: { double: false, twoAnswers: false, extraTime: false },
  };
}

export function initialState(): GameState {
  return {
    phase: 'setup',
    gameId: null,
    teams: [
      freshTeam('فريق الصقور', '🦅', '#4B0082'),
      freshTeam('فريق النسور', '🦉', '#6D83E8'),
    ],
    activeTeam: 0,
    selectedCategoryIds: [],
    settings: { timerSeconds: 30, stealEnabled: true, lifelinesEnabled: true },
    cells: [],
    currentCellKey: null,
    secondsLeft: 30,
    doubleActive: false,
    categoryPoints: {},
    toast: '',
    floating: null,
  };
}

export type Action =
  | { type: 'setTeamName'; team: TeamIndex; name: string }
  | { type: 'setTeamEmoji'; team: TeamIndex; emoji: string }
  | { type: 'setTeamColor'; team: TeamIndex; color: string }
  | { type: 'toggleCategory'; id: string }
  | { type: 'setCategories'; ids: string[] }
  | { type: 'setTimer'; seconds: TimerSeconds }
  | { type: 'setSetting'; key: keyof Omit<Settings, 'timerSeconds'>; value: boolean }
  | { type: 'startGame'; cells: Cell[]; gameId: string | null }
  | { type: 'pickCell'; key: string }
  | { type: 'useLifeline'; key: LifelineKey }
  | { type: 'tick' }
  | { type: 'reveal' }
  | { type: 'backToBoard' }
  | { type: 'award'; team: TeamIndex | null }
  | { type: 'adjustScore'; team: TeamIndex; delta: number }
  | { type: 'animateScores' }
  | { type: 'clearToast' }
  | { type: 'clearFloating' }
  | { type: 'endGame' }
  | { type: 'playAgain'; cells: Cell[]; gameId: string | null }
  | { type: 'reset' }
  | { type: 'hydrate'; state: GameState };

function mapTeam(
  teams: [Team, Team],
  index: TeamIndex,
  fn: (t: Team) => Team,
): [Team, Team] {
  return teams.map((t, i) => (i === index ? fn(t) : t)) as [Team, Team];
}

/**
 * Cells are built server-side by the build_board() RPC and handed in, so
 * the reducer stays pure and synchronous (and therefore testable).
 */
function startFrom(state: GameState, cells: Cell[], gameId: string | null): GameState {
  return {
    ...state,
    phase: 'board',
    gameId,
    cells,
    categoryPoints: emptyCategoryPoints(state.selectedCategoryIds),
    teams: state.teams.map((t) => ({
      ...t,
      score: 0,
      shown: 0,
      lifelines: { double: false, twoAnswers: false, extraTime: false },
    })) as [Team, Team],
    activeTeam: 0,
    currentCellKey: null,
    secondsLeft: state.settings.timerSeconds || 0,
    doubleActive: false,
    floating: null,
    toast: '',
  };
}

export function currentCell(state: GameState): Cell | null {
  if (!state.currentCellKey) return null;
  return state.cells.find((c) => c.key === state.currentCellKey) ?? null;
}

export function gameReducer(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'setTeamName':
      return { ...state, teams: mapTeam(state.teams, action.team, (t) => ({ ...t, name: action.name })) };

    case 'setTeamEmoji':
      return { ...state, teams: mapTeam(state.teams, action.team, (t) => ({ ...t, emoji: action.emoji })) };

    case 'setTeamColor':
      return { ...state, teams: mapTeam(state.teams, action.team, (t) => ({ ...t, color: action.color })) };

    case 'toggleCategory': {
      const selected = state.selectedCategoryIds;
      if (selected.includes(action.id)) {
        return { ...state, selectedCategoryIds: selected.filter((x) => x !== action.id) };
      }
      if (selected.length >= CATEGORIES_PER_GAME) return state;
      return { ...state, selectedCategoryIds: [...selected, action.id] };
    }

    case 'setCategories':
      return { ...state, selectedCategoryIds: action.ids.slice(0, CATEGORIES_PER_GAME) };

    case 'setTimer':
      return {
        ...state,
        settings: { ...state.settings, timerSeconds: action.seconds },
        secondsLeft: action.seconds,
      };

    case 'setSetting':
      return { ...state, settings: { ...state.settings, [action.key]: action.value } };

    case 'startGame':
    case 'playAgain':
      return startFrom(state, action.cells, action.gameId);

    case 'pickCell': {
      const cell = state.cells.find((c) => c.key === action.key);
      if (!cell || cell.used) return state;
      return {
        ...state,
        phase: 'question',
        currentCellKey: cell.key,
        secondsLeft: state.settings.timerSeconds,
        doubleActive: false,
      };
    }

    case 'useLifeline': {
      if (!state.settings.lifelinesEnabled) return state;
      const team = state.teams[state.activeTeam];
      if (team.lifelines[action.key]) return state;

      const teams = mapTeam(state.teams, state.activeTeam, (t) => ({
        ...t,
        lifelines: { ...t.lifelines, [action.key]: true },
      }));

      const base: GameState = { ...state, teams };

      switch (action.key) {
        case 'double':
          return { ...base, doubleActive: true, toast: `${LIFELINE_LABELS.double} — تضاعفت قيمة السؤال` };
        case 'twoAnswers':
          return { ...base, toast: `${LIFELINE_LABELS.twoAnswers} — لكم محاولتان لهذه الإجابة` };
        case 'extraTime':
          return {
            ...base,
            secondsLeft: state.secondsLeft + EXTRA_TIME_SECONDS,
            toast: `${LIFELINE_LABELS.extraTime} — أُضيفت ١٥ ثانية`,
          };
      }
      return base;
    }

    case 'tick': {
      if (state.phase !== 'question' || !state.settings.timerSeconds) return state;
      if (state.secondsLeft <= 0) return state;
      return { ...state, secondsLeft: state.secondsLeft - 1 };
    }

    case 'reveal':
      return state.phase === 'question' ? { ...state, phase: 'reveal' } : state;

    case 'backToBoard':
      return { ...state, phase: 'board', currentCellKey: null, doubleActive: false };

    case 'award': {
      const cell = currentCell(state);
      if (!cell) return state;

      const points = cell.value * (state.doubleActive ? 2 : 1);
      const winner = action.team;

      const cells = state.cells.map((c) =>
        c.key === cell.key ? { ...c, used: true, awardedTo: winner } : c,
      );

      const teams =
        winner === null
          ? state.teams
          : mapTeam(state.teams, winner, (t) => ({ ...t, score: t.score + points }));

      const categoryPoints = { ...state.categoryPoints };
      if (winner !== null) {
        const row: [number, number] = [...(categoryPoints[cell.categoryId] ?? [0, 0])] as [
          number,
          number,
        ];
        row[winner] += points;
        categoryPoints[cell.categoryId] = row;
      }

      const done = cells.every((c) => c.used);

      return {
        ...state,
        cells,
        teams,
        categoryPoints,
        doubleActive: false,
        currentCellKey: null,
        activeTeam: state.activeTeam === 0 ? 1 : 0,
        floating: winner === null ? null : { team: winner, text: `+${points}` },
        phase: done ? 'finished' : 'board',
      };
    }

    case 'adjustScore': {
      const teams = mapTeam(state.teams, action.team, (t) => ({
        ...t,
        score: Math.max(0, t.score + action.delta),
      }));
      return { ...state, teams };
    }

    /** Eases `shown` toward `score`; the UI calls this on an interval. */
    case 'animateScores': {
      const teams = state.teams.map((t) => {
        const diff = t.score - t.shown;
        if (Math.abs(diff) <= 1) return { ...t, shown: t.score };
        return { ...t, shown: Math.round(t.shown + diff * 0.34) };
      }) as [Team, Team];
      return { ...state, teams };
    }

    case 'clearToast':
      return state.toast ? { ...state, toast: '' } : state;

    case 'clearFloating':
      return state.floating ? { ...state, floating: null } : state;

    case 'endGame':
      return { ...state, phase: 'finished', currentCellKey: null };

    case 'reset':
      return initialState();

    case 'hydrate':
      return action.state;

    default:
      return state;
  }
}

/** null on a tie. */
export function winnerOf(state: GameState): Team | null {
  const [a, b] = state.teams;
  if (a.score === b.score) return null;
  return a.score > b.score ? a : b;
}

export function usedCount(state: GameState): number {
  return state.cells.filter((c) => c.used).length;
}
