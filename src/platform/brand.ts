/**
 * Brand constants — the single place the product name lives.
 *
 * The internal slug stays `seen-jeem` (folder names, the /seen-jeem/*
 * routes, the localStorage namespace). Renaming those touches saved
 * games and every URL, so it is deliberately deferred until the public
 * name is final. Only user-facing text is driven from here.
 */

export const BRAND_NAME = 'فطنة';

/**
 * The headline, and the one line that has to sound like nobody else.
 *
 * It is built on the product's own name — فطنة → الفطنة → أفطنهم — which
 * is the part a competitor cannot copy without renaming themselves. The
 * old line («ألعاب جماعية تُلعب على شاشة واحدة») described the category,
 * not the brand: true of every party quiz on the market, and written in
 * فصحى while the rest of the site talks the way the players do.
 *
 * The practical facts did not disappear, they moved down: the headline
 * sets the tone, the blurb says what happens, and the note answers "what
 * do I need to play?" — in that order, because that is the order somebody
 * landing on the page actually asks them in.
 */
export const BRAND_TAGLINE = 'الفطنة لها ميدان';

/** Under the headline: what the game actually is, in the room's own words. */
export const BRAND_BLURB =
  'أسئلة، معلومات، وسرعة بديهة. جمّعوا اللي حولكم، قسّموا فريقين، وبيّنوا مين أفطنهم.';

/**
 * The packages a player can buy, in Saudi riyals.
 *
 * These are no longer the source of truth — the `packages` table is, so an
 * admin can change a price without a deploy. This list stays as the FALLBACK
 * the landing page draws while the fetch is in flight, and if the fetch
 * fails: a pricing section that renders nothing is worse than one showing
 * the prices that were true at build time.
 */
export interface Package {
  id: string;
  games: number;
  /** What they pay — the sale is already taken off. */
  price: number;
  /**
   * What it was before the sale. Equal to `price` when no sale is running,
   * so the strike-through test is `basePrice > price` and never a flag that
   * can disagree with the numbers beside it.
   */
  basePrice?: number;
  /** 0-100. Shown on the card as «خصم ٢٠٪». */
  salePercent?: number;
  currency: string;
  badge?: string;
  perks: string[];
}

export const CURRENCY = 'ر.س';

/*
 * A copy of the live `packages` rows (ids included, so a package added to
 * the basket from this list is still one checkout knows). Copied from
 * list_packages on 10 Nov 2026. When an admin changes a price, update this
 * too: it is what shows for the moment before the live prices arrive, and
 * a price here that is lower than checkout's is a promise the site breaks.
 * The built pages (scripts/prerender.mjs) use the live prices at build time.
 */
export const PACKAGES: readonly Package[] = [
  { id: '88daae8e-d044-4acf-8cfc-8cfe055ed6bd', games: 1, price: 20, basePrice: 20, currency: CURRENCY, perks: [] },
  { id: '94858aa5-9a8f-4d65-af69-15a0de682521', games: 2, price: 34, basePrice: 34, currency: CURRENCY, perks: [] },
  { id: '87130890-1913-47ac-9a3d-289aba6702c5', games: 4, price: 60, basePrice: 60, currency: CURRENCY, perks: [] },
  { id: '063ae898-853e-453d-b7e8-012f73335363', games: 5, price: 70, basePrice: 70, currency: CURRENCY, perks: [] },
  { id: '814cfab6-9608-4b10-973f-cb6151d84404', games: 7, price: 91, basePrice: 91, currency: CURRENCY, perks: [] },
  { id: 'b395934c-62b7-458e-98b4-0c0a9009487b', games: 10, price: 120, basePrice: 120, currency: CURRENCY, perks: [] },
];
