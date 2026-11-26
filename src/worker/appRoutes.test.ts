import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isAppRoute, isPublicPage } from './appRoutes';
import { PUBLIC_PAGES } from '../platform/seo/pages';

const SRC = fileURLToPath(new URL('..', import.meta.url));

describe('the Worker’s list of app routes', () => {
  it('knows every page and screen of the app', () => {
    const urls = [
      '/', '/games', '/about', '/contact', '/terms', '/privacy', '/cookies', '/signin', '/signup', '/forgot-password', '/reset-password', '/account', '/admin',
      '/checkout', '/checkout/return',
      '/qa', '/qa/setup', '/qa/play', '/qa/question', '/qa/reveal', '/qa/result', '/qa/replay/abc-123',
      '/seen-jeem', '/seen-jeem/replay/abc', '/seen-jeem/setup',
      '/huroof', '/huroof/setup', '/huroof/play', '/huroof/result',
      '/huroof/host/ABC123/TOKENXYZ', '/huroof/join/ABC123',
      '/mafia', '/mafia/setup', '/mafia/play', '/mafia/join/ABC123',
    ];
    expect(urls.filter((u) => !isAppRoute(u))).toEqual([]);
  });

  it('forgives one trailing slash, as the router does', () => {
    expect(isAppRoute('/qa/play/')).toBe(true);
    expect(isAppRoute('/games/')).toBe(true);
  });

  it('says «not found» for everything else', () => {
    const urls = [
      '/nonexistent', '/llms.txt', '/wp-admin', '/qa/nope', '/qa/replay', '/qa/replay/a/b',
      '/huroof/join', '/huroof/host/ABC', '/mafia/join', '/games/extra', '/checkout/return/x',
    ];
    expect(urls.filter((u) => isAppRoute(u))).toEqual([]);
  });

  it('lists every public page as an app route, and only those as public', () => {
    for (const p of PUBLIC_PAGES) {
      expect(isAppRoute(p.path)).toBe(true);
      expect(isPublicPage(p.path)).toBe(true);
    }
    expect(isPublicPage('/qa/play')).toBe(false);
    expect(isPublicPage('/signin')).toBe(false);
  });

  // A route added to the app but not to the Worker would answer 404.
  it('covers every absolute path written in the route files', () => {
    const files = [
      'App.tsx',
      join('games', 'seen-jeem', 'routes.tsx'),
      join('games', 'huroof', 'routes.tsx'),
      join('games', 'mafia', 'routes.tsx'),
    ];
    const missing: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(SRC, f), 'utf8');
      for (const m of text.matchAll(/["'`](\/[a-z][a-z0-9/:-]*)["'`]/g)) {
        const path = m[1]!.replace(/:[a-zA-Z]+/g, 'x');
        if (!isAppRoute(path)) missing.push(`${f}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
