import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../auth/AuthProvider';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';

/**
 * The basket.
 *
 * It holds package IDS and quantities — never prices. The server prices it
 * on every quote and again when the order is placed, so there is nothing
 * here worth tampering with: editing this in devtools changes what you are
 * buying, not what it costs.
 *
 * Kept in localStorage so a basket survives a refresh, and read back
 * defensively: it is user-writable storage that may hold anything, and a
 * malformed entry must not take the whole app down on load.
 */

export interface CartLine {
  packageId: string;
  quantity: number;
}

const KEY = 'fitna:cart:v1';
const MAX_QTY = 99;

function read(): CartLine[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is CartLine =>
          typeof x === 'object' &&
          x !== null &&
          typeof (x as CartLine).packageId === 'string' &&
          Number.isFinite((x as CartLine).quantity),
      )
      .map((x) => ({
        packageId: x.packageId,
        quantity: Math.max(1, Math.min(MAX_QTY, Math.floor(x.quantity))),
      }));
  } catch {
    return [];
  }
}

interface CartApi {
  lines: CartLine[];
  /** Total items, which is what the badge counts. */
  count: number;
  add: (packageId: string, quantity?: number) => void;
  setQuantity: (packageId: string, quantity: number) => void;
  remove: (packageId: string) => void;
  clear: () => void;
}

const Ctx = createContext<CartApi | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(() =>
    typeof window === 'undefined' ? [] : read(),
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(lines));
    } catch {
      /* private mode — the basket just does not survive a refresh */
    }
  }, [lines]);

  /**
   * A signed-in account's basket is also kept on the server (sync_basket),
   * from the first thing added — that is how the admin panel can count
   * baskets before «ادفع» is pressed. Sent a moment after the basket stops
   * changing, and once on sign-in so a basket filled while signed out is
   * counted from then. Ids and quantities only; the server prices it.
   * Never throws: a database without the function simply keeps nothing.
   */
  const { session } = useAuth();
  const userId = session?.user.id;
  // An EMPTY basket is only reported when this browser emptied it. Opening
  // the site on a second device, whose own basket is empty, must not wipe
  // the one being filled on the first.
  const hadItems = useRef(false);
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    if (lines.length > 0) hadItems.current = true;
    else if (!hadItems.current) return;
    const timer = window.setTimeout(() => {
      try {
        const client = getSupabase() as unknown as {
          rpc: (name: string, args: Record<string, unknown>) => PromiseLike<unknown>;
        };
        void Promise.resolve(
          client.rpc('sync_basket', {
            p_items: lines.map((l) => ({ package_id: l.packageId, quantity: l.quantity })),
          }),
        ).catch(() => {});
      } catch {
        /* not kept */
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [lines, userId]);

  const add = useCallback((packageId: string, quantity = 1) => {
    setLines((prev) => {
      const at = prev.findIndex((l) => l.packageId === packageId);
      // Adding the same package again bumps the quantity rather than
      // adding a second line — two lines of the same thing is a basket
      // nobody can read.
      if (at === -1) return [...prev, { packageId, quantity: Math.min(MAX_QTY, quantity) }];
      return prev.map((l, i) =>
        i === at ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + quantity) } : l,
      );
    });
  }, []);

  const setQuantity = useCallback((packageId: string, quantity: number) => {
    setLines((prev) =>
      quantity < 1
        ? prev.filter((l) => l.packageId !== packageId)
        : prev.map((l) =>
            l.packageId === packageId
              ? { ...l, quantity: Math.min(MAX_QTY, Math.floor(quantity)) }
              : l,
          ),
    );
  }, []);

  const remove = useCallback((packageId: string) => {
    setLines((prev) => prev.filter((l) => l.packageId !== packageId));
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const value = useMemo<CartApi>(
    () => ({
      lines,
      count: lines.reduce((n, l) => n + l.quantity, 0),
      add,
      setQuantity,
      remove,
      clear,
    }),
    [lines, add, setQuantity, remove, clear],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart outside CartProvider');
  return v;
}
