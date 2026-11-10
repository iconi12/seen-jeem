import { getSupabase } from './supabase';
import { ar } from './arabic';
import { readSeed } from './seed';
import { PACKAGES, type Package } from '../brand';

/**
 * The pricing cards, from the database.
 *
 * Callable signed-out: the landing page shows prices to people who have no
 * account yet, which is the entire point of showing them.
 *
 * `price` arrives as a string — Postgres sends numeric(8,2) as text so the
 * cents cannot be lost to a float — and is parsed here rather than in the
 * component.
 */

interface Row {
  id: string;
  games: number;
  price: string | number;
  base_price?: string | number | null;
  sale_percent?: string | number | null;
  currency: string;
  perks: string[] | null;
  badge: string | null;
}

export async function listPackages(): Promise<Package[]> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc('list_packages');
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Row[];
  // An empty table is not a reason to show an empty pricing section; the
  // caller's fallback is better than a blank.
  if (rows.length === 0) return [...PACKAGES];

  return toPackages(rows);
}

/**
 * What to draw before the live prices arrive: the prices baked into the
 * page at build time (see lib/seed.ts), else the built-in list.
 */
export function initialPackages(): readonly Package[] {
  const seeded = readSeed().packages as Row[] | undefined;
  return seeded?.length ? toPackages(seeded) : PACKAGES;
}

function toPackages(rows: readonly Row[]): Package[] {
  return rows.map((r) => {
    const price = Number(r.price);
    // Missing rather than zero when the server has not been migrated yet:
    // a base of 0 would read as «كان ٠» struck through above every card.
    const base = r.base_price == null ? price : Number(r.base_price);
    return {
      id: r.id,
      games: r.games,
      price,
      basePrice: Number.isFinite(base) ? base : price,
      salePercent: Number(r.sale_percent ?? 0) || 0,
      currency: r.currency,
      perks: (r.perks ?? []).map(ar),
      ...(r.badge ? { badge: ar(r.badge) } : {}),
    };
  });
}
