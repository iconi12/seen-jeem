/**
 * /media/* — the question and category pictures, from the quest-media
 * repository on GitHub, without the repository having to be public.
 *
 * The pictures used to load straight from raw.githubusercontent.com, which
 * only works while the repository is public — and a public repository lets
 * anyone browse every question and answer picture at once. Now the site asks
 * for ftnah.com/media/<ref>/<path>; this fetches the same file from GitHub
 * with a read-only token (the Worker secret GITHUB_TOKEN) and keeps a copy
 * in Cloudflare's cache, so GitHub is asked rarely. Without the secret it
 * fetches without one, which works for as long as the repository is public.
 *
 * Pictures only (by extension): the repository may hold other files, and
 * this must not become a way to read them.
 */

const RAW = 'https://raw.githubusercontent.com/iconi12/quest-media/';
/**
 * GitHub's file API: the documented way to read a private repository with a
 * fine-grained, read-only token. (The raw.githubusercontent.com address above
 * only answers without a token, i.e. while the repository is public.)
 */
const API = 'https://api.github.com/repos/iconi12/quest-media/contents/';

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

export interface MediaSource {
  /** The file's public address on GitHub (works only while the repo is public). */
  upstream: string;
  /** The same file through GitHub's file API (works with the token). */
  api: string;
  contentType: string;
  /**
   * A commit hash never changes what it points at, so its copy can be kept
   * for a year. A branch («main») can: an hour, so a replaced picture shows.
   */
  immutable: boolean;
}

/** What `/media/<ref>/<path>` stands for, or null if it is not a picture we serve. */
export function mediaSource(pathname: string): MediaSource | null {
  if (!pathname.startsWith('/media/')) return null;
  const rest = pathname.slice('/media/'.length);
  const m = /^([A-Za-z0-9._-]+)\/(.+)$/.exec(rest);
  if (!m) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    return null;
  }
  if (decoded.split('/').some((part) => part === '..' || part === '.' || part === '')) return null;
  const ext = decoded.slice(decoded.lastIndexOf('.') + 1).toLowerCase();
  const contentType = TYPES[ext];
  if (!contentType) return null;
  const ref = m[1]!;
  return {
    upstream: RAW + rest,
    api: `${API}${m[2]}?ref=${encodeURIComponent(ref)}`,
    contentType,
    immutable: /^[0-9a-f]{40}$/.test(ref),
  };
}

interface MediaEnv {
  GITHUB_TOKEN?: string;
}
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const notFound = () =>
  new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function handleMedia(request: Request, env: MediaEnv, ctx: Ctx): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }
  const url = new URL(request.url);
  const source = mediaSource(url.pathname);
  if (!source) return notFound();

  // One cached copy per picture, whatever query string is on the request.
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(url.origin + url.pathname);
  const hit = await cache.match(key);
  if (hit) return hit;

  // With the token: GitHub's file API (needs a User-Agent, or GitHub
  // refuses). Without it: the public address, for as long as the repo is
  // public.
  const token = env.GITHUB_TOKEN?.trim();
  const upstream = token
    ? await fetch(source.api, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github.raw+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'ftnah-media',
        },
      })
    : await fetch(source.upstream);
  if (!upstream.ok) {
    // What went wrong, for whoever is looking — never the token itself:
    // whether one is set, and what GitHub answered.
    const why = {
      'Cache-Control': 'no-store',
      'X-Media-Token': token ? 'set' : 'missing',
      'X-Media-Upstream': String(upstream.status),
    };
    return upstream.status === 404
      ? new Response('Not found', { status: 404, headers: why })
      : new Response('Upstream error', { status: 502, headers: why });
  }

  const res = new Response(upstream.body, {
    headers: {
      'Content-Type': source.contentType,
      'Cache-Control': source.immutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
