import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from './AuthProvider';
import { Spinner, SetupNotice } from '../components/Feedback';

/**
 * Every game route sits behind this. Playing requires an account, so an
 * unauthenticated visitor is sent to /signin and returned afterwards.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (!isSupabaseConfigured) return <SetupNotice />;
  if (loading) return <Spinner label="جارٍ التحقّق من الحساب…" />;
  if (!session) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;

  return <>{children}</>;
}
