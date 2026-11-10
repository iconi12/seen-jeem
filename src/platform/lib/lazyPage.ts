import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * A page that is downloaded when it is first needed, not with the site.
 *
 * Everybody used to download the whole app on their first visit — the admin
 * panel, checkout and every game screen included — before the home page could
 * draw. Now the public pages come in the first file and the rest in their own
 * files.
 *
 * Two things keep that invisible:
 *   - warmPages() fetches the game screens and checkout in the background
 *     once the page has settled (see App), so pressing «ابدأ» does not wait
 *     on a download. Pages marked `warm: false` (the admin panel) are only
 *     fetched when somebody opens them.
 *   - After a deploy, a tab opened before it asks for files that no longer
 *     exist. Instead of a broken screen it reloads once and gets the new
 *     ones; games keep their state through a reload already.
 */

type Loader<P> = () => Promise<ComponentType<P>>;

const warmers: Loader<never>[] = [];
const RELOADED = 'ftnah:chunk-reload';

function withReload<P>(load: Loader<P>): Loader<P> {
  return () =>
    load().then(
      (page) => {
        try {
          window.sessionStorage.removeItem(RELOADED);
        } catch {
          /* private mode */
        }
        return page;
      },
      (err: unknown) => {
        let tried = true;
        try {
          tried = window.sessionStorage.getItem(RELOADED) === '1';
          if (!tried) window.sessionStorage.setItem(RELOADED, '1');
        } catch {
          /* private mode: no loop guard, so do not reload */
        }
        if (!tried) {
          window.location.reload();
          // Keep the old screen up while the reload happens.
          return new Promise<never>(() => {});
        }
        throw err;
      },
    );
}

export function lazyPage<P extends object>(
  load: Loader<P>,
  { warm = true }: { warm?: boolean } = {},
): LazyExoticComponent<ComponentType<P>> {
  const safe = withReload(load);
  if (warm) warmers.push(load as Loader<never>);
  return lazy(() => safe().then((page) => ({ default: page })));
}

/** Fetches the warm pages in the background. Safe to call more than once. */
export function warmPages(): void {
  for (const load of warmers) void load().catch(() => {});
}
