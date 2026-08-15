/**
 * Match history.
 *
 * This lives in the platform layer, not inside a game module, because
 * `public.games` is a platform-level table — a second game will record
 * its matches in the same place and appear in the same account history.
 */

import { getSupabase } from './supabase';

export interface GameSummary {
  id: string;
  gameSlug: string;
  createdAt: string;
  finishedAt: string | null;
  status: 'active' | 'finished' | 'abandoned';
  teamAName: string;
  teamBName: string;
  teamAScore: number;
  teamBScore: number;
  categoryNames: string[];
  isReplayable: boolean;
}

interface GameRow {
  id: string;
  created_at: string;
  finished_at: string | null;
  status: 'active' | 'finished' | 'abandoned';
  team_a_name: string;
  team_b_name: string;
  team_a_score: number;
  team_b_score: number;
  category_names: string[] | null;
  is_replayable: boolean;
}

export async function listGames(limit = 30): Promise<GameSummary[]> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params?: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };

  const { data, error } = await client.rpc('list_games', { p_limit: limit });
  if (error) throw new Error(error.message);

  return (data as GameRow[]).map((r) => ({
    id: r.id,
    // Only one game exists today; when a second lands, `games` gains a
    // game_id column and this reads from it instead of being hardcoded.
    gameSlug: 'seen-jeem',
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    status: r.status,
    teamAName: r.team_a_name,
    teamBName: r.team_b_name,
    teamAScore: r.team_a_score,
    teamBScore: r.team_b_score,
    categoryNames: r.category_names ?? [],
    isReplayable: r.is_replayable,
  }));
}
