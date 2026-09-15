/**
 * The host's question list, a page at a time.
 *
 * «التالي» used to append its ten to the list already on screen, so a host
 * who pressed it twice was scrolling thirty questions on a phone looking for
 * the one they had half-read. A page replaces the view instead, and «السابق»
 * goes back — the same ten are still there, they are just not all at once.
 *
 * The arithmetic lives here, away from React, because the awkward cases are
 * arithmetic: an empty list, a page that is exactly full, and the page a
 * «التالي» press should land on when the ten it needs have not been fetched
 * yet.
 */

/** How many questions a host sees at once. Matches what the server deals. */
export const HOST_PAGE_SIZE = 10;

/**
 * How many pages `total` questions make.
 *
 * An empty list is ONE page, not zero: the screen still exists and still has
 * to say something, and a page count of zero makes «صفحة ١ من ٠».
 */
export function pageCount(total: number, size: number = HOST_PAGE_SIZE): number {
  if (size <= 0) return 1;
  return Math.max(1, Math.ceil(total / size));
}

/** The questions on one page. Out-of-range pages give nothing, not a throw. */
export function pageSlice<T>(
  items: readonly T[],
  page: number,
  size: number = HOST_PAGE_SIZE,
): T[] {
  if (size <= 0 || page < 0) return [];
  return items.slice(page * size, page * size + size);
}

/** Keep a page number inside the list it belongs to. */
export function clampPage(page: number, total: number, size: number = HOST_PAGE_SIZE): number {
  return Math.min(Math.max(0, page), pageCount(total, size) - 1);
}

/**
 * Does moving to `page` need more questions from the server?
 *
 * True only when that page does not exist yet. A host flicking back and
 * forth between pages they have already seen must never cost a request —
 * and, more to the point, must never mark another ten questions as shown.
 */
export function needsFetch(
  total: number,
  page: number,
  size: number = HOST_PAGE_SIZE,
): boolean {
  return page * size >= total;
}
