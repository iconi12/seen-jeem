import { getSupabase } from './supabase';
import type { CartLine } from '../cart/CartContext';

/**
 * Checkout, priced by the server.
 *
 * Every function here sends package ids and quantities and gets money back.
 * Nothing in this file ever sends an amount — that is the whole design, and
 * it is asserted in supabase/test/checkout.test.sql.
 */

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params?: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export interface QuoteLine {
  package_id: string;
  games: number;
  /** After the sale — this is what the customer is charged per unit. */
  unit_price: number | string;
  /** Before it. Equal to unit_price when no sale is running. */
  base_unit_price?: number | string;
  quantity: number;
  line_total: number | string;
}

export interface Quote {
  lines: QuoteLine[];
  /** After the sale, before the coupon. */
  subtotal: number;
  /** Before either. */
  base_subtotal: number;
  /** What the sale took off the whole basket. */
  sale_total: number;
  sale_percent: number;
  /** What the COUPON took off, on top of the sale. */
  discount: number;
  total: number;
  games: number;
  currency: string;
  coupon: { id: string; code: string; kind: 'percent' | 'fixed'; value: number } | null;
  /** Named so the screen can say WHY a code did not work. */
  coupon_error: string | null;
}

interface RawQuote
  extends Omit<
    Quote,
    'subtotal' | 'base_subtotal' | 'sale_total' | 'sale_percent' | 'discount' | 'total'
  > {
  subtotal: string | number;
  base_subtotal?: string | number | null;
  sale_total?: string | number | null;
  sale_percent?: string | number | null;
  discount: string | number;
  total: string | number;
}

/** numeric arrives as a string from Postgres so cents survive the wire. */
export async function quote(lines: CartLine[], coupon?: string): Promise<Quote> {
  const raw = await rpc<RawQuote>('checkout_quote', {
    p_items: lines.map((l) => ({ package_id: l.packageId, quantity: l.quantity })),
    p_coupon: coupon?.trim() || null,
  });
  const subtotal = Number(raw.subtotal);
  return {
    ...raw,
    subtotal,
    // Absent rather than zero on an un-migrated server: a base of 0 would
    // render as «كان ٠» above the total.
    base_subtotal: raw.base_subtotal == null ? subtotal : Number(raw.base_subtotal),
    sale_total: Number(raw.sale_total ?? 0) || 0,
    sale_percent: Number(raw.sale_percent ?? 0) || 0,
    discount: Number(raw.discount),
    total: Number(raw.total),
  };
}

export interface PlacedOrder {
  order_id: string;
  total: number;
  currency: string;
  games: number;
  status: string;
}

export async function placeOrder(lines: CartLine[], coupon?: string): Promise<PlacedOrder> {
  const raw = await rpc<
    Omit<PlacedOrder, 'total'> & { total: string | number; coupon_error?: string | null }
  >('create_order', {
    p_items: lines.map((l) => ({ package_id: l.packageId, quantity: l.quantity })),
    p_coupon: coupon?.trim() || null,
  });
  // A code that does not exist, or too many wrong codes, comes back as an
  // answer rather than an error (the database has to keep its count of the
  // wrong guess). No order was made.
  if (raw.coupon_error) throw new Error(raw.coupon_error);
  return { ...raw, total: Number(raw.total) };
}

export interface MyOrder {
  id: string;
  status: string;
  total: number;
  currency: string;
  games_total: number;
  coupon_code: string | null;
  created_at: string;
}

export function myOrders(): Promise<MyOrder[]> {
  return rpc<(Omit<MyOrder, 'total'> & { total: string | number })[] | null>(
    'list_my_orders',
    { p_limit: 20 },
  ).then((r) => (r ?? []).map((o) => ({ ...o, total: Number(o.total) })));
}

/**
 * One order, by id — for the screen the customer lands on when they come
 * back from Moyasar.
 *
 * It goes through `list_my_orders` rather than a table read so the answer
 * is scoped to the signed-in customer by the same function the account
 * page uses. Somebody else's order id returns nothing rather than a row.
 */
export async function orderStatus(id: string): Promise<MyOrder | null> {
  const rows = await myOrders();
  return rows.find((o) => o.id === id) ?? null;
}

/** Arabic for every refusal the server can name. */
export const COUPON_ERRORS_AR: Record<string, string> = {
  unknown_coupon: 'الكود هذا ما هو موجود.',
  coupon_inactive: 'الكود موقوف حالياً.',
  coupon_not_started: 'الكود ما بدأ بعد.',
  coupon_expired: 'الكود منتهي.',
  coupon_used_up: 'الكود خلص عدد استخداماته.',
  coupon_too_many_tries: 'جرّبت أكواد كثيرة غلط. انتظر عشر دقايق وجرّب مرة ثانية.',
  coupon_min_total: 'الكود يحتاج مشتريات أكثر.',
  // Named rather than folded into «ما ينفع»: the customer can act on this
  // one — the code is fine, it just does not cover what is in the basket.
  coupon_not_for_these_packages: 'الكود ما ينطبق على الباقات اللي في سلتك.',
  nothing_to_pay: 'ما قدرنا نكمّل الطلب — المبلغ صفر بدون كود. تواصل معنا.',
  basket_empty: 'السلة فاضية.',
  package_unavailable: 'وحدة من الباقات ما عادت متاحة — احذفها وجرّب.',
  not_authenticated: 'سجّل دخولك أول.',
};

export function couponMessage(code: string | null | undefined): string {
  if (!code) return 'ما قدرنا نطبّق الكود.';
  return COUPON_ERRORS_AR[code] ?? 'ما قدرنا نطبّق الكود.';
}

export interface GamesSummary {
  /** Games available to play right now. */
  balance: number;
  /** Games bought altogether, across every paid order. */
  bought: number;
  /** Matches started. */
  played: number;
}

/**
 * The three figures the account page shows.
 *
 * `bought` is derived from paid orders rather than stored anywhere, so it
 * cannot drift from the orders it summarises; `balance` is the one number
 * that IS stored, on entitlements, because it is the one that changes for
 * reasons other than a purchase.
 */
export function gamesSummary(): Promise<GamesSummary> {
  return rpc<GamesSummary>('my_games_summary');
}
