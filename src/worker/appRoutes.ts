import { PUBLIC_PAGES } from '../platform/seo/pages';

/**
 * Every address the app answers, for the Worker (src/worker/index.ts).
 *
 * Cloudflare serves real files first — the built pages (dist/games.html …),
 * scripts, pictures, fonts, robots.txt, the Apple Pay file — and only asks the
 * Worker about everything else. An address on this list gets the app as
 * before; anything else gets a real «not found» (404), where it used to get
 * the home page with a 200 — which told search engines that every typo and
 * every made-up address was a copy of the home page.
 *
 * When a route is added to App.tsx or a game's routes.tsx, add it here too.
 * appRoutes.test.ts checks every absolute `path="/…"` in those files against
 * this list; nested relative paths (setup, play … under /qa) are listed by hand.
 */
const APP_ROUTES: readonly RegExp[] = [
  /^\/$/,
  /^\/(games|about|contact|terms|privacy|cookies|signin|signup|forgot-password|reset-password|account|admin|checkout)$/,
  /^\/checkout\/return$/,
  /^\/qa(\/(setup|play|question|reveal|result))?$/,
  /^\/qa\/replay\/[^/]+$/,
  // The old name, forwarded to /qa by the app — any tail.
  /^\/seen-jeem(\/.*)?$/,
  /^\/huroof(\/(setup|play|result))?$/,
  /^\/huroof\/host\/[^/]+\/[^/]+$/,
  /^\/huroof\/join\/[^/]+$/,
  /^\/mafia(\/(setup|play))?$/,
  /^\/mafia\/join\/[^/]+$/,
];

/** One trailing slash is forgiven, as the app's router forgives it. */
function normalise(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

export function isAppRoute(pathname: string): boolean {
  const path = normalise(pathname);
  return APP_ROUTES.some((re) => re.test(path));
}

/** The pages search engines should list; every other app route is noindex. */
export function isPublicPage(pathname: string): boolean {
  const path = normalise(pathname);
  return PUBLIC_PAGES.some((p) => p.path === path);
}
