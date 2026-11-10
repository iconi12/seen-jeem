/**
 * Category pictures, at the size they are shown.
 *
 * The pictures live on GitHub (quest-media) at full size: 0.35 to 1.3 MB each,
 * 6 to 15 MB for the whole picker, which SiteWarmup downloads in the
 * background for every visitor so the picker opens with them already there.
 * Cloudflare's Image Transformations hand back the same picture resized to
 * the card and in a modern format (WebP/AVIF) — the same look, roughly a
 * tenth of the bytes — so the background download finishes in seconds.
 *
 * Nothing about where the pictures are kept changes: the admin panel still
 * stores the GitHub link, and only the address the browser asks for differs.
 *
 * Only on ftnah.com itself, where Cloudflare answers /cdn-cgi/image/. On a
 * local dev server, a preview, or at build time the original link is used.
 * If a resized picture ever fails, CategoryImage falls back to the original.
 */

const PREFIX = '/cdn-cgi/image/';
const RESIZABLE = /^https:\/\/raw\.githubusercontent\.com\//;
/** Wide enough for the biggest card (a TV, a 2400px page) at 2x. */
const WIDTH = 640;

function onCloudflare(): boolean {
  try {
    return window.location.hostname === 'ftnah.com';
  } catch {
    return false;
  }
}

export function smallImage(url: string | null | undefined): string | null | undefined {
  if (!url || !RESIZABLE.test(url) || !onCloudflare()) return url;
  return `${PREFIX}width=${WIDTH},fit=scale-down,format=auto/${url}`;
}

/** The link as stored, for when the resized one fails. */
export function originalImage(url: string): string {
  if (!url.startsWith(PREFIX)) return url;
  const rest = url.slice(PREFIX.length);
  return rest.slice(rest.indexOf('/') + 1);
}
