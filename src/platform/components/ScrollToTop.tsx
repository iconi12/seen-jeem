import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Every new page opens at its top. A single-page app keeps the window's
 * scroll position across route changes, so following a link from halfway
 * down one page used to land halfway down the next.
 *
 * Only for moving forward (a link, a button, a redirect). Back and forward
 * are left to the browser, so going back returns to where you were.
 * Changes to the query string alone — the admin panel's tabs — are not a
 * new page and do not jump.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();

  useLayoutEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0);
  }, [pathname, type]);

  return null;
}
