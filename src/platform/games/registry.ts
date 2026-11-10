/**
 * The platform game registry.
 *
 * The hub and the games picker render straight from this list. Adding a game
 * means adding one entry here plus a folder under `src/games/<id>/` — the
 * shell, the design tokens and the picker do not change.
 *
 * `status: 'soon'` is still supported for placeholder tiles, but none are
 * shown today: a game is added when it is ready, not announced early.
 */

import { ROUTE as SEEN_JEEM_ROUTE } from '@games/seen-jeem/route';

export type GameStatus = 'live' | 'soon';

export interface GameEntry {
  id: string;
  nameAr: string;
  descriptionAr: string;
  /** Three short lines for the picker card. */
  factsAr: readonly string[];
  status: GameStatus;
  /** Route base. Every game owns its own URL namespace. */
  route: string;
  /**
   * Announced but not open yet. The card still shows — that is the point —
   * with a «قريبا» badge and no way in. Set per game in the admin panel;
   * the database enforces it, so this only decides what is drawn.
   */
  comingSoon?: boolean;
  /**
   * Free for everyone signed in — no balance needed, nothing spent. Set per
   * game in the admin panel («مجانًا»); the database enforces it, this only
   * decides whether the card wears the green ribbon.
   */
  isFree?: boolean;
}

export const GAMES: readonly GameEntry[] = [
  {
    id: 'seen-jeem',
    nameAr: 'السوال و جوابة',
    descriptionAr: 'ستّ فئات من اختياركم، وفريقان يتسابقان على 36 سؤالاً.',
    factsAr: [
      'ستّ فئات على ثلاثة مستويات',
      'ثلاث وسائل مساعدة لكل فريق',
      'الأعلى نقاطاً يفوز',
    ],
    status: 'live',
    route: SEEN_JEEM_ROUTE,
  },
  {
    id: 'huroof',
    nameAr: 'حروف',
    descriptionAr: 'لوحة فيها 25 حرفاً، وجوابكم لازم يبدأ بحرف الخلية.',
    factsAr: [
      'خمس وعشرون خلية، لكل حرف واحدة',
      'فريق يوصل أعلى بأسفل، والثاني يمين بيسار',
      'لا تعادل — لا بد من فائز',
    ],
    status: 'live',
    route: '/huroof',
  },
  {
    id: 'mafia',
    nameAr: 'مافيا',
    descriptionAr: 'كل واحد يعرف دوره من جواله، والشاشة هي الراوي. اكشفوا المافيا قبل لا تخلص المدينة.',
    factsAr: [
      'مافيا، طبيب، محقق، ومواطنين',
      'الاختيار والتصويت كله من الجوال',
      'من 4 إلى 20 لاعب',
    ],
    status: 'live',
    route: '/mafia',
  },
];

export const LIVE_GAMES = GAMES.filter((g) => g.status === 'live');
