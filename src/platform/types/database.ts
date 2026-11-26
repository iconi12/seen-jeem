/**
 * Hand-written mirror of supabase/migrations. Only the parts the client
 * actually touches are typed.
 *
 * Regenerate instead with:
 *   npx supabase gen types typescript --project-id <ref> > src/platform/types/database.ts
 */

export interface CategoryRow {
  id: string;
  slug: string;
  name_ar: string;
  letter_ar: string;
  section_id: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface ListCategoriesRow {
  id: string;
  slug: string;
  name_ar: string;
  letter_ar: string;
  /** Optional https URL shown on the picker card. */
  image_url: string | null;
  section_id: string | null;
  section_title: string | null;
  sort_order: number;
  total_count: number;
  unseen_count: number;
  is_playable: boolean;
  /**
   * False only for an admin looking at a section the players cannot see.
   * Absent on a database that has not had the migration yet.
   */
  section_published?: boolean;
}

export interface BuildBoardRow {
  question_id: string;
  category_id: string;
  category_slug: string;
  category_name_ar: string;
  /** Optional https URL shown above the category's name on the board. */
  category_image_url: string | null;
  level: 1 | 2 | 3;
  points: 100 | 300 | 500;
  text_ar: string;
  answer_ar: string;
  /** Optional https URL shown with the question. */
  image_url: string | null;
  /** Optional https URL shown with the revealed answer. */
  answer_image_url: string | null;
  /**
   * سين جيم video questions. Optional everywhere: حروف never sets them, and
   * a board dealt before the columns existed simply has none.
   */
  video_url?: string | null;
  video_poster_url?: string | null;
  answer_video_url?: string | null;
  answer_video_poster_url?: string | null;
  /** How far off a number answer may be. Null or absent = exact. */
  answer_margin?: number | string | null;
  column_index: number;
  row_index: number;
  is_repeat: boolean;
}

export interface EntitlementRow {
  user_id: string;
  plan: string;
  status: string;
  current_period_end: string | null;
  games_remaining: number | null;
}

export interface ProfileRow {
  id: string;
  display_name: string | null;
  locale: string;
  is_admin: boolean;
  /**
   * Plays without limit or charge (friends and family). Set from the SQL
   * editor only. Missing before free-players-apply.sql.
   */
  is_free_player?: boolean;
  /**
   * Mobile number, +9665XXXXXXXX. Optional and NOT verified. Missing
   * before profile-phone-apply.sql.
   */
  phone?: string | null;
  /** Agreed to offers and reminders on that number. */
  phone_marketing_ok?: boolean;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: Partial<ProfileRow> & { id: string };
        Update: Partial<ProfileRow>;
      };
      categories: {
        Row: CategoryRow;
        Insert: never;
        Update: never;
      };
      entitlements: {
        Row: EntitlementRow;
        Insert: never;
        Update: never;
      };
    };
    Views: Record<string, never>;
    Functions: {
      list_categories: {
        Args: Record<string, never>;
        Returns: ListCategoriesRow[];
      };
      build_board: {
        Args: { p_category_ids: string[] };
        Returns: BuildBoardRow[];
      };
      create_game: {
        Args: {
          p_category_ids: string[];
          p_team_a?: string;
          p_team_b?: string;
          p_settings?: Record<string, unknown>;
        };
        Returns: { game_id: string; cells: BuildBoardRow[] };
      };
      replay_game: {
        Args: { p_game_id: string };
        Returns: { game_id: string; cells: BuildBoardRow[] };
      };
      list_games: {
        Args: { p_limit?: number };
        Returns: unknown[];
      };
      mark_question_seen: {
        Args: { p_question_id: string; p_game_id?: string | null };
        Returns: void;
      };
      finish_game: {
        Args: {
          p_game_id: string;
          p_score_a: number;
          p_score_b: number;
          p_status?: string;
        };
        Returns: void;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
