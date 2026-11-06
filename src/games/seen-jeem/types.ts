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
  /** Optional clip shown with the question, and its still frame. */
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  /** Optional clip shown with the revealed answer. */
  answerVideoUrl?: string | null;
  answerVideoPosterUrl?: string | null;
  /**
   * How far off a number answer may be and still count («± 2»), shown
   * under the category name. Absent on most questions: exact is required.
   */
  answerMargin?: number | null;
  used: boolean;
  awardedTo: TeamIndex | null;
  /** True when the player has seen this question before (bank ran dry). */
  isRepeat?: boolean;
}

/**
 * How long a team has on a question. `0` means no limit — the clock counts
 * up from 00:00 the way it did when there was no timer at all.
 */
export type TimerSeconds = 0 | 30 | 60;

export const TIMER_UNLIMITED = 0;

/** The order they appear in setup. */
export const TIMER_CHOICES: readonly { value: TimerSeconds; label: string }[] = [
  { value: 30, label: '30 ثانية' },
  { value: 60, label: '60 ثانية' },
  { value: TIMER_UNLIMITED, label: 'بلا وقت' },
];

/** The window the other team gets once the first team's clock runs out. */
export const STEAL_SECONDS = 15;

/** What «وقت إضافي» adds to whichever clock is running. */
export const EXTRA_TIME_SECONDS = 15;

/**
 * Stealing is always enabled and is therefore not a setting: it was never
 * read by the reducer, only stored, so keeping a toggle for it meant
 * offering players a switch that changed nothing.
 */
export interface Settings {
  lifelinesEnabled: boolean;
  timerSeconds: TimerSeconds;
}

/**
 * Where the question clock is.
 *
 * - `idle`     no clock: either no question is open, or the game is set to
 *              «بلا وقت» and the stopwatch is counting up instead.
 * - `main`     the team whose turn it is, counting down.
 * - `handover` the clock hit zero. The red card is up and NOTHING is
 *              counting — the other team's fifteen seconds must not start
 *              while they are still reading why they got the question.
 * - `steal`    the other team's fifteen seconds.
 * - `over`     both ran out. Nobody answered in time.
 */
export type TimerStage = 'idle' | 'main' | 'handover' | 'steal' | 'over';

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
  /**
   * Seconds the current question has been open. Counts up from 0 whatever
   * the timer is set to — it is what the «بلا وقت» stopwatch shows, and it
   * keeps running behind a countdown so the two never have to agree.
   */
  elapsed: number;
  /** Seconds left on the running clock. Zero unless `timerStage` is live. */
  remaining: number;
  timerStage: TimerStage;
  /** Whether the "double" lifeline is active on the current question. */
  doubleActive: boolean;
  /** Per-category points, [teamA, teamB]. */
  categoryPoints: Record<string, [number, number]>;
  toast: string;
  floating: FloatingPoints | null;
}
