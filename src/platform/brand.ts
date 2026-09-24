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

export const PACKAGES: readonly Package[] = [
  {
    id: 'single',
    games: 1,
    price: 10,
    currency: CURRENCY,
    perks: ['تصلح لأي لعبة', 'السؤال وجوابه أو حروف', 'بلا اشتراك ولا تجديد'],
  },
  {
    id: 'double',
    games: 2,
    price: 15,
    currency: CURRENCY,
    badge: 'الأكثر طلباً',
    perks: ['كل ما في الباقة الأولى', 'أسئلة جديدة في كل مباراة', 'وفّر ٥ ريالات'],
  },
  {
    id: 'five',
    games: 5,
    price: 40,
    currency: CURRENCY,
    perks: ['كل ما في الباقات السابقة', 'تكفي لعدة جلسات', 'وفّر ١٠ ريالات'],
  },
];
