import { isAppRoute, isPublicPage } from './appRoutes';

/**
 * The site's Worker: decides between «the app» and «not found».
 *
 * Cloudflare answers requests for real files on its own (wrangler.jsonc,
 * `assets`), so this runs only for addresses that are not a file:
 *   - an app route (a game room, the basket, /signin …) → the app shell, as
 *     before, marked noindex unless it is one of the public pages;
 *   - anything else → the app shell with status 404, so the app can say
 *     «الصفحة مو موجودة» while search engines see a real «not found».
 *
 * No game, payment or account logic here — only which page and which status.
 */

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (isAppRoute(url.pathname)) {
      const res = await env.ASSETS.fetch(request);
      if (isPublicPage(url.pathname)) return res;
      const out = new Response(res.body, res);
      out.headers.set('X-Robots-Tag', 'noindex');
      return out;
    }

    // The home page's file is the app shell; on any address but «/» it
    // empties itself before drawing (see FALLBACK_GUARD in scripts/prerender.mjs)
    // and the app's catch-all route draws the not-found page.
    const shell = await env.ASSETS.fetch(new Request(new URL('/', url), request));
    const out = new Response(shell.body, { status: 404, headers: shell.headers });
    out.headers.set('X-Robots-Tag', 'noindex');
    // The shell is cached as the home page; a 404 must not be.
    out.headers.set('Cache-Control', 'no-store');
    return out;
  },
};
