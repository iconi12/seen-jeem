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

export const EXTRA_TIME_SECONDS = 15;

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
  questionId: string;
  level: Level;
  value: PointValue;
  text: string;
  answer: string;
  used: boolean;
  awardedTo: TeamIndex | null;
  /** True when the player has seen this question before (bank ran dry). */
  isRepeat?: boolean;
}

export type TimerSeconds = 0 | 30 | 60 | 90;

export interface Settings {
  timerSeconds: TimerSeconds;
  stealEnabled: boolean;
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
  secondsLeft: number;
  /** Whether the "double" lifeline is active on the current question. */
  doubleActive: boolean;
  /** Per-category points, [teamA, teamB]. */
  categoryPoints: Record<string, [number, number]>;
  toast: string;
  floating: FloatingPoints | null;
}
