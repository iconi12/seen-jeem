import { ar } from '@platform/lib/arabic';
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
import {
  CATEGORIES_PER_GAME,
  DEFAULT_TEAM_NAMES,
  EXTRA_TIME_SECONDS,
  LIFELINE_LABELS,
  STEAL_SECONDS,
  TIMER_UNLIMITED,
} from '../types';

/**
 * Sixty by default. The request was for the timer to come back, and a
 * default of «بلا وقت» would have brought it back switched off — but it is
 * one control on the setup screen away either way.
 */
export const DEFAULT_TIMER_SECONDS: TimerSeconds = 60;

/** True when the game is counting down rather than counting up. */
export function isTimed(settings: Settings): boolean {
  return settings.timerSeconds !== TIMER_UNLIMITED;
}

/** The clock as it should be the moment a question opens. */
function clockStart(settings: Settings): Pick<GameState, 'remaining' | 'timerStage'> {
  return isTimed(settings)
    ? { remaining: settings.timerSeconds, timerStage: 'main' }
    : { remaining: 0, timerStage: 'idle' };
}

/** No clock at all — on the board, or once the question is answered. */
const CLOCK_IDLE: Pick<GameState, 'remaining' | 'timerStage'> = {
  remaining: 0,
  timerStage: 'idle',
};

export function otherTeam(team: TeamIndex): TeamIndex {
  return team === 0 ? 1 : 0;
}

/**
 * Whose clock is running.
 *
 * During a steal it is the OTHER team on the hook, so it is their «وقت
 * إضافي» and their «جاوب جوابين» that get spent — charging the first team
 * for a lifeline the second team pressed would be a plain bug.
 */
export function clockTeam(state: GameState): TeamIndex {
  return state.timerStage === 'handover' || state.timerStage === 'steal'
    ? otherTeam(state.activeTeam)
    : state.activeTeam;
}

/**
 * Teams no longer pick an emoji or colour — setup asks for names only —
 * so these are fixed defaults rather than a palette to choose from.
 */
const TEAM_DEFAULTS = [
  { emoji: '🦅', color: '#3F51B5' },
  { emoji: '🦉', color: '#6D83E8' },
] as const;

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
    // Blank by default: setup shows the names as placeholders, and
    // startFrom() substitutes the defaults for whatever is left empty.
    teams: [
      freshTeam('', TEAM_DEFAULTS[0].emoji, TEAM_DEFAULTS[0].color),
      freshTeam('', TEAM_DEFAULTS[1].emoji, TEAM_DEFAULTS[1].color),
    ],
    activeTeam: 0,
    selectedCategoryIds: [],
    settings: { lifelinesEnabled: true, timerSeconds: DEFAULT_TIMER_SECONDS },
    cells: [],
    currentCellKey: null,
    elapsed: 0,
    ...CLOCK_IDLE,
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
  | { type: 'setSetting'; key: 'lifelinesEnabled'; value: boolean }
  | { type: 'setTimer'; seconds: TimerSeconds }
  /** Takes the red card down and starts the other team's fifteen seconds. */
  | { type: 'startSteal' }
  | { type: 'startGame'; cells: Cell[]; gameId: string | null }
  | { type: 'pickCell'; key: string }
  /** Reopen an answered question read-only. Awards nothing. */
  | { type: 'reviewCell'; key: string }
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
    teams: state.teams.map((t, i) => ({
      ...t,
      name: t.name.trim() || DEFAULT_TEAM_NAMES[i] || `الفريق ${i + 1}`,
      score: 0,
      shown: 0,
      lifelines: { double: false, twoAnswers: false, extraTime: false },
    })) as [Team, Team],
    activeTeam: 0,
    currentCellKey: null,
    elapsed: 0,
    ...CLOCK_IDLE,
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

    case 'setSetting':
      return { ...state, settings: { ...state.settings, [action.key]: action.value } };

    case 'setTimer':
      return { ...state, settings: { ...state.settings, timerSeconds: action.seconds } };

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
        elapsed: 0,
        ...clockStart(state.settings),
        // doubleActive is deliberately preserved: دبل is declared on the
        // board before the question is opened, so resetting it here would
        // discard the choice the moment it is acted on.
      };
    }

    case 'reviewCell': {
      const cell = state.cells.find((c) => c.key === action.key);
      if (!cell || !cell.used) return state;
      // Straight to the answer, and never as the "current" question a
      // later award could pay out on.
      return { ...state, phase: 'reveal', currentCellKey: cell.key, ...CLOCK_IDLE };
    }

    case 'useLifeline': {
      if (!state.settings.lifelinesEnabled) return state;
      // Not `activeTeam`: during a steal the OTHER team is the one on the
      // clock, so it is their lifeline being spent.
      const holder = clockTeam(state);
      const team = state.teams[holder];
      if (team.lifelines[action.key]) return state;

      // Adding fifteen seconds to a clock that is not running does nothing
      // — so it must not cost the team the lifeline either.
      if (
        action.key === 'extraTime' &&
        isTimed(state.settings) &&
        state.timerStage !== 'main' &&
        state.timerStage !== 'steal'
      ) {
        return state;
      }

      const teams = mapTeam(state.teams, holder, (t) => ({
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
          // Added to what is LEFT, not to what the game was set to: press it
          // with 32 seconds showing and the clock reads 47. With no timer
          // there is nothing to extend, and the lifeline is only a note that
          // the host gave them longer.
          return isTimed(state.settings)
            ? {
                ...base,
                remaining: state.remaining + EXTRA_TIME_SECONDS,
                toast: `${LIFELINE_LABELS.extraTime} — +${ar(EXTRA_TIME_SECONDS)} ثانية`,
              }
            : { ...base, toast: `${LIFELINE_LABELS.extraTime} — وقت إضافي للفريق` };
      }
      return base;
    }

    case 'startSteal':
      return state.timerStage === 'handover' ? { ...state, timerStage: 'steal' } : state;

    case 'tick': {
      if (state.phase !== 'question') return state;
      const elapsed = state.elapsed + 1;
      // `idle` has no limit to count against, `handover` is deliberately
      // frozen behind the red card, and `over` has already run out.
      if (state.timerStage !== 'main' && state.timerStage !== 'steal') {
        return { ...state, elapsed };
      }

      const remaining = state.remaining - 1;
      if (remaining > 0) return { ...state, elapsed, remaining };

      if (state.timerStage === 'main') {
        // The question goes to the other team. The fifteen seconds are put
        // on the clock now but do not start running until the red card is
        // taken down — see `startSteal`.
        return { ...state, elapsed, remaining: STEAL_SECONDS, timerStage: 'handover' };
      }
      return { ...state, elapsed, remaining: 0, timerStage: 'over' };
    }

    case 'reveal':
      // The clock stops the moment the answer is on screen.
      return state.phase === 'question'
        ? { ...state, phase: 'reveal', ...CLOCK_IDLE }
        : state;

    case 'backToBoard':
      // doubleActive survives: backing out of a question does not spend
      // the lifeline, so it stays armed for the next pick.
      return { ...state, phase: 'board', currentCellKey: null, ...CLOCK_IDLE };

    case 'award': {
      const cell = currentCell(state);
      // An already-answered cell is open for review only; awarding again
      // would pay the points twice.
      if (!cell || cell.used) return state;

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
        ...CLOCK_IDLE,
        activeTeam: otherTeam(state.activeTeam),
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
      return { ...state, phase: 'finished', currentCellKey: null, ...CLOCK_IDLE };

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
