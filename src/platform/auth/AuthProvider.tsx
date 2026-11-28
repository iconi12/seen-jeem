import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import type { EntitlementRow, ProfileRow } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  /** Name to show in the UI. Falls back to the email local part, never the raw email. */
  displayName: string;
  entitlement: EntitlementRow | null;
  /** True while the initial session is being restored. */
  loading: boolean;
  canPlay: boolean;
  /**
   * The free sample game a new account starts with, per game: true while it
   * is unused AND the account has nothing else to play with. The database
   * decides (free_games_available); the setup screens only follow it.
   */
  freeGames: FreeGames;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    /** Optional mobile number (not verified) and the agreement to be messaged on it. */
    contact?: { phone: string; marketing: boolean },
  ) => Promise<void>;
  signOut: () => Promise<void>;
  /** «نسيت كلمة المرور»: emails a link to /reset-password (via Resend, set up in Supabase). */
  requestPasswordReset: (email: string) => Promise<void>;
  /** Sets a new password for the signed-in account — after following that link. */
  setNewPassword: (password: string) => Promise<void>;
  refreshEntitlement: () => Promise<void>;
  /**
   * «حذف الحساب»: deletes the signed-in account for good (the database
   * keeps paid orders, unlinked) and signs this browser out.
   */
  deleteAccount: () => Promise<void>;
}

export interface FreeGames {
  qa: boolean;
  huroof: boolean;
}

const NO_FREE_GAMES: FreeGames = { qa: false, huroof: false };

/** Never throws: a database without the function simply offers none. */
async function loadFreeGames(): Promise<FreeGames> {
  try {
    const client = getSupabase() as unknown as {
      rpc: (name: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    };
    const { data, error } = await client.rpc('free_games_available');
    if (error || !Array.isArray(data)) return NO_FREE_GAMES;
    return { qa: data.includes('seen-jeem'), huroof: data.includes('huroof') };
  } catch {
    return NO_FREE_GAMES;
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Mirrors public.can_play() so the UI can gate before hitting the RPC. */
function entitlementAllows(e: EntitlementRow | null): boolean {
  if (!e) return false;
  if (e.status === 'active' && (!e.current_period_end || new Date(e.current_period_end) > new Date())) {
    return true;
  }
  if ((e.games_remaining ?? 0) > 0) return true;
  return e.plan === 'free';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [freeGames, setFreeGames] = useState<FreeGames>(NO_FREE_GAMES);

  /**
   * The profile row is the source of truth for the display name. Reading it
   * from user_metadata instead would miss names set after signup, and shows
   * the raw email whenever the metadata is absent.
   */
  const loadAccount = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setEntitlement(null);
      setProfile(null);
      setFreeGames(NO_FREE_GAMES);
      return;
    }
    const supabase = getSupabase();
    const [ent, prof, free] = await Promise.all([
      supabase.from('entitlements').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      loadFreeGames(),
    ]);
    if (ent.error) console.warn('entitlement lookup failed', ent.error.message);
    if (prof.error) console.warn('profile lookup failed', prof.error.message);
    setEntitlement(ent.data ?? null);
    setProfile(prof.data ?? null);
    setFreeGames(free);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const supabase = getSupabase();

    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      void loadAccount(data.session?.user.id).finally(() => setLoading(false));
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      void loadAccount(next?.user.id);
    });

    return () => sub.subscription.unsubscribe();
  }, [loadAccount]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      contact?: { phone: string; marketing: boolean },
    ) => {
      const { error } = await getSupabase().auth.signUp({
        email,
        password,
        options: {
          // handle_new_user() reads these into the profile row.
          data: {
            display_name: displayName,
            ...(contact?.phone
              ? { phone: contact.phone, phone_marketing: contact.marketing }
              : {}),
          },
        },
      });
      if (error) throw error;
    },
    [],
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      // Must be in Supabase → Authentication → URL Configuration → Redirect URLs.
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  }, []);

  const setNewPassword = useCallback(async (password: string) => {
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
    setEntitlement(null);
    setProfile(null);
    setFreeGames(NO_FREE_GAMES);
  }, []);

  const deleteAccount = useCallback(async () => {
    const supabase = getSupabase();
    const client = supabase as unknown as {
      rpc: (name: string) => PromiseLike<{ error: { message: string } | null }>;
    };
    const { error } = await client.rpc('delete_my_account');
    if (error) throw new Error(error.message);
    // The account no longer exists, so there is nothing on the server to
    // sign out of: only this browser's copy of the session is dropped.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setSession(null);
    setEntitlement(null);
    setProfile(null);
    setFreeGames(NO_FREE_GAMES);
  }, []);

  const refreshEntitlement = useCallback(
    () => loadAccount(session?.user.id),
    [loadAccount, session],
  );

  /**
   * Re-read the balance when the tab comes back to the front.
   *
   * The balance is loaded once at sign-in, and it changes for reasons this
   * tab never sees: a payment webhook granting games, a purchase finished
   * on a phone, a match started in another window. Without this the number
   * beside the name is simply whatever it was when the page was opened,
   * and the only way to correct it is a reload — which is exactly what it
   * was doing.
   *
   * The explicit call sites (a purchase settling, a match starting) still
   * matter; this catches everything else.
   */
  useEffect(() => {
    if (!session) return;
    function onVisible() {
      if (document.visibilityState === 'visible') void refreshEntitlement();
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [session, refreshEntitlement]);

  /**
   * «This account is on the site» — for the admin panel's active-users
   * numbers. Once when a signed-in page opens, then every four minutes
   * while the tab is actually on screen (a tab left in the background is
   * not somebody using the site). Says nothing about what is being done.
   * Never throws: a database without the function just counts nobody.
   */
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const client = getSupabase() as unknown as {
          rpc: (name: string) => PromiseLike<unknown>;
        };
        void Promise.resolve(client.rpc('touch_activity')).catch(() => {});
      } catch {
        /* not counted */
      }
    };
    ping();
    const timer = window.setInterval(ping, 4 * 60 * 1000);
    document.addEventListener('visibilitychange', ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
    };
  }, [userId]);

  // Never fall through to the raw email: use the part before the @ instead.
  const displayName =
    profile?.display_name?.trim() ||
    (session?.user.user_metadata?.display_name as string | undefined)?.trim() ||
    session?.user.email?.split('@')[0] ||
    'حسابي';

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      displayName,
      entitlement,
      loading,
      canPlay: !!profile?.is_free_player || entitlementAllows(entitlement),
      freeGames,
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      setNewPassword,
      refreshEntitlement,
      deleteAccount,
    }),
    [
      session, profile, displayName, entitlement, loading, freeGames,
      signIn, signUp, signOut, requestPasswordReset, setNewPassword, refreshEntitlement,
      deleteAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
