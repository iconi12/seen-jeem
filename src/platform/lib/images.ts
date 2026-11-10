/**
 * Where the question and category pictures are loaded from.
 *
 * The database stores GitHub links (raw.githubusercontent.com/iconi12/
 * quest-media/…). On ftnah.com they are loaded through the site instead —
 * ftnah.com/media/… (src/worker/media.ts) — so the repository can be private:
 * nobody can browse every question and answer picture at once, and the admin
 * panel keeps storing the same links as before.
 *
 * Category pictures are also resized for the card by Cloudflare's Image
 * Transformations (`smallImage`): the same look, roughly a tenth of the bytes,
 * so the background download before the picker finishes in seconds.
 *
 * Only on ftnah.com itself, where the Worker and /cdn-cgi/image/ exist. On a
 * local dev server, a preview, or at build time the stored link is used as is.
 * If a resized picture ever fails, CategoryImage falls back to `originalImage`.
 */

const GITHUB_MEDIA = 'https://raw.githubusercontent.com/iconi12/quest-media/';
const RESIZE = '/cdn-cgi/image/';
/** Wide enough for the biggest card (a TV, a 2400px page) at 2x. */
const WIDTH = 640;

function onCloudflare(): boolean {
  try {
    return window.location.hostname === 'ftnah.com';
  } catch {
    return false;
  }
}

/** A stored picture link, as the browser should ask for it. */
export function mediaUrl<T extends string | null | undefined>(url: T): T {
  if (!url || !url.startsWith(GITHUB_MEDIA) || !onCloudflare()) return url;
  return `/media/${url.slice(GITHUB_MEDIA.length)}` as T;
}

/** A category picture, resized for its card. */
export function smallImage(url: string | null | undefined): string | null | undefined {
  if (!url || !url.startsWith(GITHUB_MEDIA) || !onCloudflare()) return url;
  // The source is the site's own /media path: a private repository cannot be
  // fetched by the resizer directly, and the same zone needs no allow-list.
  return `${RESIZE}width=${WIDTH},fit=scale-down,format=auto${mediaUrl(url)}`;
}

/** The picture without resizing, for when the resized one fails. */
export function originalImage(url: string): string {
  if (!url.startsWith(RESIZE)) return mediaUrl(url);
  const rest = url.slice(RESIZE.length);
  const source = rest.slice(rest.indexOf('/') + 1);
  return /^https?:\/\//.test(source) ? mediaUrl(source) : `/${source}`;
}
