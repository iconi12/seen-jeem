import { isSupabaseConfigured } from '@platform/lib/supabase';

/**
 * Which transport a room should use.
 *
 * Supabase Realtime is the answer for a real room spread across phones. But
 * `?transport=local` forces the BroadcastChannel implementation, which is worth
 * having for two reasons: it lets the whole three-screen flow be demonstrated
 * and tested on one machine with no project configured, and it separates "my
 * Supabase settings are wrong" from "the room code is wrong".
 *
 * The choice has to be sticky. Setup navigates to the board with
 * `navigate('/huroof/play')`, which drops the query string — so reading
 * `location.search` on every call would silently switch the main screen back to
 * Supabase one route later, leaving it talking on a different transport from
 * the phones that already scanned its QR codes. Remembering it for the tab
 * fixes that, and survives a refresh of the main screen too.
 */
export type Transport = 'supabase' | 'local';

export const LOCAL_FLAG = 'transport=local';

const STICKY_KEY = 'huroof:transport';

function remembered(): Transport | null {
  try {
    const v = window.sessionStorage.getItem(STICKY_KEY);
    return v === 'local' || v === 'supabase' ? v : null;
  } catch {
    return null;
  }
}

function remember(t: Transport): void {
  try {
    window.sessionStorage.setItem(STICKY_KEY, t);
  } catch {
    /* private mode — falling back to per-call resolution is fine */
  }
}

export function resolveTransport(): Transport {
  if (typeof window === 'undefined') return 'local';

  if (window.location.search.includes(LOCAL_FLAG)) {
    remember('local');
    return 'local';
  }

  const sticky = remembered();
  if (sticky) return sticky;

  const t: Transport = isSupabaseConfigured ? 'supabase' : 'local';
  remember(t);
  return t;
}

/** Adds the transport flag to a room link when it is not the default. */
export function withTransport(url: string): string {
  if (resolveTransport() !== 'local' || !isSupabaseConfigured) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${LOCAL_FLAG}`;
}

/** Test seam. */
export function resetTransport(): void {
  try {
    window.sessionStorage.removeItem(STICKY_KEY);
  } catch {
    /* ignore */
  }
}
