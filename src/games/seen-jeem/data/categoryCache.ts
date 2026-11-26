import { preloadImages } from '@platform/lib/preload';
import { listCategories, listCategoryBriefs, type CategoryBrief, type CategoryOption } from './api';

/**
 * The category picker's data, fetched ahead of time.
 *
 * The site loads it quietly when anyone arrives (see SiteWarmup), so
 * opening /qa/setup shows the categories and their pictures at once
 * instead of a spinner and pictures popping in. The setup screen still
 * asks again in the background and swaps in the fresh copy, so the
 * «unseen» counts are never more than a moment out of date.
 *
 * Kept per account: the counts depend on who is asking, so a copy fetched
 * signed out is not shown to someone who has since signed in.
 */

export interface PickerData {
  categories: CategoryOption[];
  briefs: Map<string, CategoryBrief>;
}

let entry: { who: string; promise: Promise<PickerData>; data: PickerData | null } | null = null;

/**
 * The free game has its own picker — only the categories that carry
 * samples — so it is kept as a different copy from the full one.
 */
const keyOf = (who: string, free: boolean) => (free ? who + '|free' : who);

function fetchPicker(free: boolean): Promise<PickerData> {
  return Promise.all([listCategories(free), listCategoryBriefs()]).then(([categories, briefs]) => ({
    categories,
    briefs,
  }));
}

/** The picker's data for this account: the copy in hand, or a fresh fetch. */
export function getPickerData(who: string, fresh = false, free = false): Promise<PickerData> {
  const key = keyOf(who, free);
  if (!fresh && entry && entry.who === key) return entry.promise;
  const mine: NonNullable<typeof entry> = { who: key, promise: fetchPicker(free), data: null };
  entry = mine;
  mine.promise.then(
    (data) => {
      mine.data = data;
      // Every category's picture, so the picker never draws an empty card.
      preloadImages(
        data.categories.map((c) => c.imageUrl),
        'low',
      );
    },
    () => {
      // A failure is not kept: the next ask tries again.
      if (entry === mine) entry = null;
    },
  );
  return mine.promise;
}

/** What is already in hand for this account, without waiting. */
export function peekPickerData(who: string, free = false): PickerData | null {
  return entry && entry.who === keyOf(who, free) ? entry.data : null;
}
