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
import type { EntitlementRow } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  entitlement: EntitlementRow | null;
  /** True while the initial session is being restored. */
  loading: boolean;
  canPlay: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshEntitlement: () => Promise<void>;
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
  const [entitlement, setEntitlement] = useState<EntitlementRow | null>(null);
  const [loading, setLoading] = useState(true);

  const loadEntitlement = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setEntitlement(null);
      return;
    }
    const { data, error } = await getSupabase()
      .from('entitlements')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      console.warn('entitlement lookup failed', error.message);
      setEntitlement(null);
      return;
    }
    setEntitlement(data);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const supabase = getSupabase();

    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      void loadEntitlement(data.session?.user.id).finally(() => setLoading(false));
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      void loadEntitlement(next?.user.id);
    });

    return () => sub.subscription.unsubscribe();
  }, [loadEntitlement]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(
    async (email: string, password: string, displayName: string) => {
      const { error } = await getSupabase().auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName } },
      });
      if (error) throw error;
    },
    [],
  );

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
    setEntitlement(null);
  }, []);

  const refreshEntitlement = useCallback(
    () => loadEntitlement(session?.user.id),
    [loadEntitlement, session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      entitlement,
      loading,
      canPlay: entitlementAllows(entitlement),
      signIn,
      signUp,
      signOut,
      refreshEntitlement,
    }),
    [session, entitlement, loading, signIn, signUp, signOut, refreshEntitlement],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
