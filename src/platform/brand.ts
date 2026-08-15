/**
 * Brand constants — the single place the product name lives.
 *
 * The internal slug stays `seen-jeem` (folder names, the /seen-jeem/*
 * routes, the localStorage namespace). Renaming those touches saved
 * games and every URL, so it is deliberately deferred until the public
 * name is final. Only user-facing text is driven from here.
 */

export const BRAND_NAME = 'فطنة';

export const BRAND_TAGLINE = 'ألعاب جماعية تُلعب على شاشة واحدة';

/** The packages a player can buy, in Saudi riyals. */
export interface Package {
  id: string;
  games: number;
  price: number;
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
    perks: ['٦ فئات من اختياركم', '٣٦ سؤالاً', '٣ وسائل مساعدة لكل فريق'],
  },
  {
    id: 'double',
    games: 2,
    price: 15,
    currency: CURRENCY,
    badge: 'الأكثر طلباً',
    perks: ['كل ما في الباقة الأولى', 'أسئلة جديدة في كل لعبة', 'وفّر ٥ ريالات'],
  },
  {
    id: 'five',
    games: 5,
    price: 40,
    currency: CURRENCY,
    perks: ['كل ما في الباقات السابقة', 'تكفي لعدة جلسات', 'وفّر ١٠ ريالات'],
  },
];
