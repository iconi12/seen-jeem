/**
 * Data baked into the page at build time.
 *
 * scripts/prerender.mjs fetches the game catalog and the packages while it
 * builds, draws the public pages with them, and writes the same rows into
 * each page as <script id="ftnah-seed" type="application/json">. The browser
 * then starts from those rows instead of an empty skeleton or the built-in
 * fallback, so the page it draws matches the one that was already on screen.
 *
 * The live fetch still runs on every visit and replaces these; the seed is
 * only what shows until it lands.
 */

export interface Seed {
  catalog?: unknown[];
  packages?: unknown[];
}

let seed: Seed | null = null;

/** Used by the build, where there is no document to read the seed from. */
export function setSeed(next: Seed): void {
  seed = next;
}

export function readSeed(): Seed {
  if (seed) return seed;
  try {
    const text = document.getElementById('ftnah-seed')?.textContent;
    seed = text ? (JSON.parse(text) as Seed) : {};
  } catch {
    seed = {};
  }
  return seed;
}
