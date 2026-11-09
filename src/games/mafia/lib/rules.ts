import { SKIP, type PlayerRec, type Role, type Settings, type Winner } from '../types';

/** 1 mafia for 4–6 players, 2 for 7–10, 3 for 11 and up. */
export function autoMafiaCount(players: number): number {
  if (players >= 11) return 3;
  if (players >= 7) return 2;
  return 1;
}

/** Mafia must start as a minority, or the game is over before it begins. */
export function maxMafia(players: number): number {
  return Math.max(1, Math.floor((players - 1) / 2));
}

export function mafiaCountFor(players: number, settings: Settings): number {
  const wanted = settings.mafiaCount ?? autoMafiaCount(players);
  return Math.min(Math.max(1, Math.round(wanted)), maxMafia(players));
}

/** Fisher–Yates over a copy. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = a[i] as T;
    a[i] = a[j] as T;
    a[j] = t;
  }
  return a;
}

/**
 * Hands out the roles: the mafia, one doctor, one detective, and everyone
 * else a citizen.
 */
export function dealRoles(
  ids: readonly string[],
  settings: Settings,
  random: () => number,
): Record<string, Role> {
  const order = shuffle(ids, random);
  const m = mafiaCountFor(ids.length, settings);
  const out: Record<string, Role> = {};
  order.forEach((id, i) => {
    out[id] =
      i < m ? 'mafia' : i === m ? 'doctor' : i === m + 1 ? 'detective' : 'citizen';
  });
  return out;
}

export function winnerOf(players: readonly PlayerRec[]): Winner | null {
  const alive = players.filter((p) => p.alive);
  const mafia = alive.filter((p) => p.role === 'mafia').length;
  if (mafia === 0) return 'town';
  if (mafia >= alive.length - mafia) return 'mafia';
  return null;
}

/**
 * The mafia's target, once every living mafia player has picked the same
 * person. null while they disagree or someone has not picked.
 */
export function agreedTarget(
  players: readonly PlayerRec[],
  picks: Record<string, string>,
): string | null {
  const mafia = players.filter((p) => p.alive && p.role === 'mafia');
  const lead = mafia[0];
  if (!lead) return null;
  const first = picks[lead.id];
  if (!first) return null;
  return mafia.every((p) => picks[p.id] === first) ? first : null;
}

/**
 * Counts the votes. The most-voted player leaves, unless the top is shared
 * or the skips are at least as many — then nobody does.
 */
export function tallyVotes(votes: Record<string, string>): {
  out: string | null;
  tally: Record<string, number>;
} {
  const tally: Record<string, number> = {};
  for (const target of Object.values(votes)) tally[target] = (tally[target] ?? 0) + 1;

  const skips = tally[SKIP] ?? 0;
  let best: string | null = null;
  let bestN = 0;
  let shared = false;
  for (const [id, n] of Object.entries(tally)) {
    if (id === SKIP) continue;
    if (n > bestN) {
      best = id;
      bestN = n;
      shared = false;
    } else if (n === bestN) {
      shared = true;
    }
  }
  const out = best && !shared && bestN > skips ? best : null;
  return { out, tally };
}
