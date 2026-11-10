import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { HOME, SITE_URL, findPublicPage } from '../seo/pages';

/**
 * Keeps the tab title, description and canonical link right as somebody
 * moves around without a reload.
 *
 * The built HTML of each public page already carries its own tags (see
 * scripts/prerender.mjs); this only matters after the first page. A page
 * that is not public — a game room, the basket — gets the home title and no
 * canonical link, because it should not claim to be any listed page.
 */
export function RouteMeta() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = findPublicPage(pathname);
    document.title = (page ?? HOME).title;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', (page ?? HOME).description);

    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!page) {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = SITE_URL + page.path;
  }, [pathname]);

  return null;
}
