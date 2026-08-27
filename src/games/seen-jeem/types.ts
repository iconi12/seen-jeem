export const GAME_ID = 'seen-jeem';

/** Difficulty tier. Maps 1→100, 2→300, 3→500. */
export type Level = 1 | 2 | 3;
export type PointValue = 100 | 300 | 500;

export const LEVEL_VALUES: Record<Level, PointValue> = { 1: 100, 2: 300, 3: 500 };

export const CATEGORIES_PER_GAME = 6;
export const QUESTIONS_PER_LEVEL = 2;
export const LEVELS: readonly Level[] = [1, 2, 3];
/** 6 categories × 3 levels × 2 questions. */
export const CELLS_PER_GAME = CATEGORIES_PER_GAME * LEVELS.length * QUESTIONS_PER_LEVEL;

export type TeamIndex = 0 | 1;
export type LifelineKey = 'double' | 'twoAnswers' | 'extraTime';

export const LIFELINE_LABELS: Record<LifelineKey, string> = {
  double: 'دبل',
  twoAnswers: 'جاوب جوابين',
  extraTime: 'وقت إضافي',
};

/** Manual score correction step, used by the +/- controls on the board. */
export const SCORE_STEP = 50;

/**
 * Shown as placeholder text in setup and substituted at game start when a
 * team name is left blank, so a team is never nameless on the board.
 */
export const DEFAULT_TEAM_NAMES = ['الفريق الأول', 'الفريق الثاني'] as const;

export interface Question {
  id: string;
  level: Level;
  value: PointValue;
  text: string;
  answer: string;
}

export interface Category {
  id: string;
  name: string;
  /** Single Arabic letter used as the category's monogram. */
  letter: string;
  sectionId: string;
  questions: readonly Question[];
}

export interface CategorySection {
  id: string;
  title: string;
  categoryIds: readonly string[];
}

export interface Team {
  name: string;
  emoji: string;
  color: string;
  score: number;
  /** Animated display value; trails `score` during the count-up. */
  shown: number;
  lifelines: Record<LifelineKey, boolean>;
}

export interface Cell {
  /** Stable key: `${categoryId}-${index}` */
  key: string;
  categoryId: string;
  categoryName: string;
  /** Optional picture for the category, shown on the board's header. */
  categoryImageUrl?: string | null;
  questionId: string;
  level: Level;
  value: PointValue;
  text: string;
  answer: string;
  /** Optional picture shown with the question; null for most rows. */
  imageUrl?: string | null;
  /** Optional picture shown with the revealed answer. */
  answerImageUrl?: string | null;
  used: boolean;
  awardedTo: TeamIndex | null;
  /** True when the player has seen this question before (bank ran dry). */
  isRepeat?: boolean;
}

/**
 * Stealing is always enabled and is therefore not a setting: it was never
 * read by the reducer, only stored, so keeping a toggle for it meant
 * offering players a switch that changed nothing.
 *
 * There is no timer duration either — the clock counts up from 00:00 with
 * no limit, so there is nothing to configure.
 */
export interface Settings {
  lifelinesEnabled: boolean;
}

export type Phase = 'setup' | 'board' | 'question' | 'reveal' | 'finished';

export interface FloatingPoints {
  team: TeamIndex;
  text: string;
}

export interface GameState {
  phase: Phase;
  /** id of the public.games row backing this match, if one was created. */
  gameId: string | null;
  teams: [Team, Team];
  activeTeam: TeamIndex;
  selectedCategoryIds: string[];
  settings: Settings;
  cells: Cell[];
  /** Key of the cell currently open in the question/reveal view. */
  currentCellKey: string | null;
  /** Seconds the current question has been open. Counts up from 0. */
  elapsed: number;
  /** Whether the "double" lifeline is active on the current question. */
  doubleActive: boolean;
  /** Per-category points, [teamA, teamB]. */
  categoryPoints: Record<string, [number, number]>;
  toast: string;
  floating: FloatingPoints | null;
}
