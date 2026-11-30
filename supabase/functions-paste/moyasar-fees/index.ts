// PASTE-READY — Supabase Dashboard → Edge Functions → Deploy a new function.
//
// Identical logic to supabase/functions/moyasar-fees/index.ts, with the shared
// CORS module inlined so it is a single self-contained file.
//
// Function name: moyasar-fees
// Verify JWT: **OFF**. The function checks the Authorization header itself
// and asks the database whether that account is an admin. Platform
// verification rejects the CORS preflight — which carries no Authorization
// header — before this code ever runs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ── inlined from _shared/cors.ts ──────────────────────────
   The dashboard editor deploys ONE file, so a relative import of a
   shared module has nothing to resolve against. This is that module,
   pasted in. Keep it in step with supabase/functions/_shared/cors.ts. */
function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  return {
    // No Origin header (a server-to-server call, curl) needs no permission
    // from a browser, so `*` is both harmless and useful for debugging.
    'Access-Control-Allow-Origin': origin ?? '*',
    // Without this, a cache that saw one origin's response would serve it
    // to the next — and the wrong allow-origin is a blocked request.
    Vary: 'Origin',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonFor(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsFor(req), 'Content-Type': 'application/json' },
  });
}

/**
 * The preflight. Answered before anything else in every function — a
 * preflight that falls through to a body-parsing branch fails, and a
 * failed preflight blocks the real request.
 */
function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsFor(req) });
}
/* ── end of inlined module ─────────────────────────────── */


/**
 * Asks Moyasar what it kept from paid orders whose fee is not on record
 * yet, and writes it beside each one — so التقارير can show «الصافي», what
 * is left of the income after the payment company's cut.
 *
 * New payments get their fee the moment they are confirmed (moyasar-verify
 * and moyasar-webhook). This is for the rest: orders paid before fees were
 * kept, and any whose fee Moyasar had not worked out yet at that moment.
 * The «جيب الرسوم من ميسر» button in التقارير calls it.
 *
 * Admin only: the caller's own session is asked `is_admin()` before the
 * secret key or the service role is touched. It reads from Moyasar and
 * writes one figure per order; it cannot mark anything paid.
 *
 * At most 40 orders a call, newest first, so one call stays well inside
 * the time a function is given. The answer says how many are left.
 *
 * NOT TESTED against Moyasar — see ../README.md.
 */

const MOYASAR_INVOICES = 'https://api.moyasar.com/v1/invoices';
const MOYASAR_PAYMENTS = 'https://api.moyasar.com/v1/payments';
const BATCH = 40;

// deno-lint-ignore no-explicit-any
type Json = any;

async function moyasarGet(url: string, secret: string): Promise<Json | null> {
  const res = await fetch(url, { headers: { Authorization: `Basic ${btoa(`${secret}:`)}` } });
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

/**
 * The paid payment behind an order. `payment_ref` is the payment itself
 * when there is one; an order settled through a hosted invoice may only
 * have the invoice, whose `payments` list holds it.
 */
async function paymentFor(
  order: { payment_ref: string | null; provider_ref: string | null },
  secret: string,
): Promise<Json | null> {
  const refs = [order.payment_ref, order.provider_ref].filter(
    (r, i, all): r is string => typeof r === 'string' && r !== '' && all.indexOf(r) === i,
  );
  for (const ref of refs) {
    const payment = await moyasarGet(`${MOYASAR_PAYMENTS}/${encodeURIComponent(ref)}`, secret);
    if (payment && typeof payment.amount !== 'undefined' && !Array.isArray(payment.payments)) {
      return payment;
    }
    const invoice = await moyasarGet(`${MOYASAR_INVOICES}/${encodeURIComponent(ref)}`, secret);
    const paid = Array.isArray(invoice?.payments)
      ? invoice.payments.find((p: { status?: string }) => p?.status === 'paid')
      : null;
    if (paid) return paid;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonFor(req, { error: 'method_not_allowed' }, 405);

  const secret = Deno.env.get('MOYASAR_SECRET_KEY');
  if (!secret) return jsonFor(req, { error: 'moyasar_secret_missing' }, 500);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return jsonFor(req, { error: 'not_authenticated' }, 401);

  // As the caller: is this an admin? Asked of the database, with their own
  // session — nothing the browser says about itself is believed.
  const asUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: isAdmin, error: adminErr } = await asUser.rpc('is_admin');
  if (adminErr || isAdmin !== true) return jsonFor(req, { error: 'admin_required' }, 403);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const missing = () =>
    admin
      .from('orders')
      .select('id, total, payment_ref, provider_ref', { count: 'exact' })
      .eq('status', 'paid')
      .eq('provider', 'moyasar')
      .gt('total', 0)
      .is('provider_fee', null);

  const { data: orders, error } = await missing()
    .order('paid_at', { ascending: false })
    .limit(BATCH);
  if (error) {
    console.error('orders lookup failed', error);
    // The column is not there until payment-fees-apply.sql has been run.
    return jsonFor(req, { error: 'fees_not_installed' }, 500);
  }

  let updated = 0;
  let unknown = 0;
  for (const order of orders ?? []) {
    const payment = await paymentFor(order, secret);
    const fee = Number(payment?.fee);
    // The payment has to be this order's money: same amount, in riyals.
    const sameMoney =
      payment &&
      Number(payment.amount) === Math.round(Number(order.total) * 100) &&
      String(payment.currency ?? '').toUpperCase() === 'SAR';
    if (!sameMoney || !Number.isFinite(fee) || fee <= 0) {
      unknown += 1;
      continue;
    }
    const { data: ok, error: rpcErr } = await admin.rpc('set_order_fee', {
      p_order_id: order.id,
      p_fee: fee / 100,
      p_method: typeof payment?.source?.type === 'string' ? payment.source.type : null,
      p_scheme: typeof payment?.source?.company === 'string' ? payment.source.company : null,
    });
    if (rpcErr || ok !== true) {
      if (rpcErr) console.error('set_order_fee failed', rpcErr);
      unknown += 1;
    } else {
      updated += 1;
    }
  }

  const { count } = await missing().limit(1);

  return jsonFor(req, {
    checked: (orders ?? []).length,
    updated,
    // Looked up and still not known: Moyasar gave no fee for them.
    unknown,
    left: count ?? 0,
  });
});
