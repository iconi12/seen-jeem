import { getSupabase } from './supabase';
import { ar } from './arabic';
import { LIVE_GAMES, type GameEntry } from '../games/registry';

/**
 * The games page, from the database.
 *
 * Only the COPY comes from Postgres — the name, the description, the fact
 * lines, the order, and whether the game is shown. The id and the route stay
 * in the registry, because they point at code: a row naming a game that has
 * no board behind it would be a card that opens nothing.
 *
 * A game in the database that the registry does not know is therefore
 * ignored rather than rendered, and a game the registry knows that the
 * database has not published is dropped. The registry is the fallback for
 * the whole call, so a failed fetch shows the built-in copy instead of an
 * empty page.
 */

interface Row {
  id: string;
  name_ar: string;
  description_ar: string;
  facts_ar: string[] | null;
  sort_order: number;
  coming_soon: boolean | null;
}

export async function listGameCatalog(): Promise<GameEntry[]> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc('list_game_catalog');
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return [...LIVE_GAMES];

  const byId = new Map(LIVE_GAMES.map((g) => [g.id, g]));
  return rows
    .map((r): GameEntry | null => {
      const base = byId.get(r.id);
      if (!base) return null;
      return {
        ...base,
        nameAr: ar(r.name_ar),
        descriptionAr: ar(r.description_ar || base.descriptionAr),
        factsAr: (r.facts_ar?.length ? r.facts_ar : base.factsAr).map(ar),
        comingSoon: r.coming_soon ?? false,
      };
    })
    .filter((g): g is GameEntry => g !== null);
}
