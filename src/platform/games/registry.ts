/**
 * The platform game registry.
 *
 * The hub renders straight from this list. Adding game #2 means adding one
 * entry here plus a folder under `src/games/<id>/` — the hub, the shell and
 * the design tokens do not change.
 */

export type GameStatus = 'live' | 'soon';

export interface GameEntry {
  id: string;
  nameAr: string;
  /** Single-letter mark shown in the game's logo tile. */
  markAr: string;
  descriptionAr: string;
  status: GameStatus;
  /** Route base. Every game owns its own URL namespace. */
  route: string;
}

export const GAMES: readonly GameEntry[] = [
  {
    id: 'seen-jeem',
    nameAr: 'سين جيم',
    markAr: 'س',
    descriptionAr: 'ستّ فئات، ٣٦ سؤالاً، ووسائل مساعدة تقلب النتيجة في اللحظة الأخيرة.',
    status: 'live',
    route: '/seen-jeem',
  },
  {
    id: 'placeholder-1',
    nameAr: 'قريباً',
    markAr: '؟',
    descriptionAr: '',
    status: 'soon',
    route: '',
  },
  {
    id: 'placeholder-2',
    nameAr: 'قريباً',
    markAr: '؟',
    descriptionAr: '',
    status: 'soon',
    route: '',
  },
];

export const LIVE_GAMES = GAMES.filter((g) => g.status === 'live');
