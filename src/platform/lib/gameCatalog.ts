import { useEffect, useState } from 'react';
import { getSupabase } from './supabase';
import { ar } from './arabic';
import { readSeed } from './seed';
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
  /** Missing on a database that has not had free-games-apply.sql yet. */
  is_free?: boolean | null;
}

function toEntries(rows: readonly Row[]): GameEntry[] {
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
        isFree: r.is_free ?? false,
      };
    })
    .filter((g): g is GameEntry => g !== null);
}

async function fetchRows(): Promise<Row[]> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc('list_game_catalog');
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

export async function listGameCatalog(): Promise<GameEntry[]> {
  return toEntries(await fetchRows());
}

/* ── Showing it without the cards jumping ───────────────────
   The pages used to draw the registry's order first and swap to the
   database's order a moment later, so a reordered game visibly jumped
   places. Now the last catalog seen is remembered, and drawn straight
   away; on a first visit nothing is drawn until the real order arrives. */

const CACHE_KEY = 'sj:catalog';

function cached(): GameEntry[] | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (raw) return toEntries(JSON.parse(raw) as Row[]);
  } catch {
    /* private mode, or no window at build time: try the seed */
  }
  // A first visit has nothing remembered; the rows baked into the page at
  // build time are the next best thing to the real order.
  const seeded = readSeed().catalog;
  return seeded?.length ? toEntries(seeded as Row[]) : null;
}

/** The catalog, or null while a first-ever visit is still loading it. */
export function useGameCatalog(): readonly GameEntry[] | null {
  const [games, setGames] = useState<readonly GameEntry[] | null>(cached);

  useEffect(() => {
    let live = true;
    void fetchRows()
      .then((rows) => {
        try {
          window.localStorage.setItem(CACHE_KEY, JSON.stringify(rows));
        } catch {
          /* private mode: no cache, still correct */
        }
        if (live) setGames(toEntries(rows));
      })
      .catch((err: unknown) => {
        console.warn('list_game_catalog failed; showing built-in copy', err);
        if (live) setGames((g) => g ?? LIVE_GAMES);
      });
    return () => {
      live = false;
    };
  }, []);

  return games;
}
