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

export type GameStatus = 'live' | 'soon';

export interface GameEntry {
  id: string;
  nameAr: string;
  /** Single-letter mark shown in the game's logo tile. */
  markAr: string;
  descriptionAr: string;
  /** Three short lines for the picker card. */
  factsAr: readonly string[];
  status: GameStatus;
  /** Route base. Every game owns its own URL namespace. */
  route: string;
}

export const GAMES: readonly GameEntry[] = [
  {
    id: 'seen-jeem',
    nameAr: 'سين جيم',
    markAr: 'س',
    descriptionAr: 'ستّ فئات من اختياركم، وفريقان يتسابقان على ٣٦ سؤالاً.',
    factsAr: [
      'ستّ فئات على ثلاثة مستويات',
      'ثلاث وسائل مساعدة لكل فريق',
      'الأعلى نقاطاً يفوز',
    ],
    status: 'live',
    route: '/seen-jeem',
  },
  {
    id: 'huroof',
    nameAr: 'حروف',
    markAr: 'ح',
    descriptionAr: 'خلية من ٢٥ حرفاً، والإجابة لازم تبدأ بحرف السداسية.',
    factsAr: [
      'خمس وعشرون سداسية، لكل حرف واحدة',
      'الأخضر يوصل أعلى بأسفل، والبرتقالي يمين بيسار',
      'لا تعادل — لا بد من فائز',
    ],
    status: 'live',
    route: '/huroof',
  },
];

export const LIVE_GAMES = GAMES.filter((g) => g.status === 'live');
