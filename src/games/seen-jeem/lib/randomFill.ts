/**
 * «اختيار عشوائي»: fills the EMPTY places with random categories and keeps
 * the ones the players already chose.
 *
 * It used to replace the whole selection — three categories picked by hand,
 * one press, and all three were gone. Now three chosen means three added,
 * four chosen means two added, and a full selection is left as it is.
 *
 * A chosen category that is no longer playable is dropped rather than kept:
 * it could not start a game anyway.
 */
export function fillRandom(
  chosen: readonly string[],
  playable: readonly string[],
  count: number,
  random: () => number = Math.random,
): string[] {
  const allowed = new Set(playable);
  const kept = chosen.filter((id) => allowed.has(id)).slice(0, count);
  const taken = new Set(kept);

  const pool = playable.filter((id) => !taken.has(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  return [...kept, ...pool.slice(0, count - kept.length)];
}
