// PASTE-READY — Supabase Dashboard → Edge Functions → Deploy a new function.
//
// Identical logic to supabase/functions/moyasar-verify/index.ts, with the shared
// CORS module inlined so it is a single self-contained file.
//
// Verify JWT: **OFF**. The function checks the Authorization header itself
// and acts AS that user, so row level security decides what it may touch.
// Platform verification rejects the CORS preflight — which carries no
// Authorization header — before this code ever runs.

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
 * Asks Moyasar whether an order has actually been paid, and settles it if
 * it has.
 *
 * This exists because a webhook that has not been configured yet is a
 * silent failure: the customer pays, comes back, and their games never
 * arrive. The screen they land on calls this, so the purchase completes
 * whether or not the webhook is set up. When the webhook IS set up, both
 * paths call the same idempotent `mark_order_paid` and the second one is
 * a no-op.
 *
 * The check is the same as the webhook's, and for the same reason: the
 * browser is told nothing it can lie about. It sends an order id; this
 * function reads the amount off the order row, reads the status off
 * Moyasar, and grants nothing unless those two agree.
 *
 * NOT TESTED against Moyasar — see ../README.md.
 */

const MOYASAR_INVOICES = 'https://api.moyasar.com/v1/invoices';
const MOYASAR_PAYMENTS = 'https://api.moyasar.com/v1/payments';

interface MoyasarPayment {
  metadata?: { order_id?: unknown } | null;
  invoice_id?: unknown;
}

/**
 * Whether a payment Moyasar returned belongs to this order.
 *
 * A payment made on our own form carries the order id in its metadata.
 * A payment made on Moyasar's HOSTED page (the «Apple Pay & Samsung Pay»
 * window on a computer) does not: the order id is on the INVOICE it paid,
 * and the payment only names that invoice. Checking the payment alone
 * turned away a real, settled Apple Pay payment on 12 Nov 2026.
 *
 * So the invoice is read from Moyasar as well, with the secret key. Only
 * our server can open an invoice, so the order id written on one is ours.
 * The invoice id on the order row counts too, now that moyasar-create
 * writes it with the service role (customers cannot edit orders).
 */
async function belongsToOrder(
  payment: MoyasarPayment,
  order: { id: string; provider_ref: string | null },
  secret: string,
): Promise<boolean> {
  if (payment?.metadata?.order_id === order.id) return true;

  const invoiceId = typeof payment?.invoice_id === 'string' ? payment.invoice_id : '';
  if (!invoiceId) return false;
  if (order.provider_ref && invoiceId === order.provider_ref) return true;

  const res = await fetch(`${MOYASAR_INVOICES}/${encodeURIComponent(invoiceId)}`, {
    headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
  });
  if (!res.ok) return false;
  const invoice = await res.json().catch(() => null);
  return invoice?.metadata?.order_id === order.id;
}

/**
 * What Moyasar kept from a payment, written beside the order so the sales
 * report can show what is left. Moyasar gives `fee` in halalas, VAT
 * included. Best effort, on purpose: the games have already landed by the
 * time this runs, and a fee that could not be saved must never undo that —
 * the «جيب الرسوم من ميسر» button in التقارير fetches it later. A fee of 0
 * means «not worked out yet» and is left unknown.
 */
// deno-lint-ignore no-explicit-any
async function saveFee(admin: any, orderId: string, payment: any): Promise<void> {
  try {
    const fee = Number(payment?.fee);
    if (!Number.isFinite(fee) || fee <= 0) return;
    const { error } = await admin.rpc('set_order_fee', {
      p_order_id: orderId,
      p_fee: fee / 100,
      p_method: typeof payment?.source?.type === 'string' ? payment.source.type : null,
      p_scheme: typeof payment?.source?.company === 'string' ? payment.source.company : null,
    });
    if (error) console.error('set_order_fee failed', error);
  } catch (e) {
    console.error('set_order_fee failed', e);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonFor(req, { error: 'method_not_allowed' }, 405);

  const secret = Deno.env.get('MOYASAR_SECRET_KEY');
  if (!secret) return jsonFor(req, { error: 'moyasar_secret_missing' }, 500);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return jsonFor(req, { error: 'not_authenticated' }, 401);

  // As the customer: RLS decides whether this order is theirs to ask about.
  const asUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );

  let orderId: string;
  // The embedded form produces a PAYMENT and hands its id back in the
  // return URL; the hosted page produced an INVOICE, whose id is on the
  // order already. Both are supported, and neither is trusted for
  // anything except which record to go and read.
  let paymentId = '';
  try {
    const body = await req.json();
    orderId = String(body?.order_id ?? '');
    paymentId = String(body?.payment_id ?? '');
  } catch {
    return jsonFor(req, { error: 'bad_request' }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return jsonFor(req, { error: 'bad_order_id' }, 400);
  if (paymentId && !/^[A-Za-z0-9_-]{6,64}$/.test(paymentId)) {
    return jsonFor(req, { error: 'bad_payment_id' }, 400);
  }

  const { data: order, error } = await asUser
    .from('orders')
    .select('id, status, total, provider_ref')
    .eq('id', orderId)
    .single();

  if (error || !order) return jsonFor(req, { error: 'unknown_order' }, 404);
  if (order.status === 'paid') return jsonFor(req, { status: 'paid', already: true });

  const expected = Math.round(Number(order.total) * 100);

  // ── The embedded form: confirm the payment itself ──
  if (paymentId) {
    const pr = await fetch(`${MOYASAR_PAYMENTS}/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
    });
    if (!pr.ok) return jsonFor(req, { error: 'payment_lookup_failed' }, 502);
    const payment = await pr.json().catch(() => null);
    if (!payment) return jsonFor(req, { error: 'payment_lookup_failed' }, 502);

    // The payment must belong to THIS order. Without this, a customer
    // could quote somebody else's paid payment id against their own
    // unpaid order and be granted the games for free.
    if (!(await belongsToOrder(payment, order, secret))) {
      console.error('payment/order mismatch', {
        order: order.id,
        payment: paymentId,
        metadata_order: payment?.metadata?.order_id ?? null,
        invoice: payment?.invoice_id ?? null,
      });
      return jsonFor(req, { error: 'payment_not_for_order' }, 409);
    }

    if (payment.status !== 'paid') {
      return jsonFor(req, { status: order.status, provider_status: payment.status ?? null });
    }

    // The amount, checked against the ORDER — and this is the check that
    // makes the embedded form safe at all. Its amount is set in the
    // browser and can be edited there; a payment for less than the order
    // settles nothing.
    if (Number(payment.amount) !== expected) {
      console.error('amount mismatch', { order: order.id, expected, got: payment.amount });
      return jsonFor(req, { error: 'amount_mismatch' }, 409);
    }

    // And the CURRENCY. The embedded form's currency is set in the browser
    // like its amount: 4000 of a weaker currency is the same number as 40
    // riyals and a fraction of the money.
    if (String(payment.currency ?? '').toUpperCase() !== 'SAR') {
      console.error('currency mismatch', { order: order.id, got: payment.currency ?? null });
      return jsonFor(req, { error: 'currency_mismatch' }, 409);
    }

    // An order replaced by a newer one (the same limited code used again)
    // or left unpaid too long is cancelled and settles nothing. Logged
    // loudly: money moved, so this one needs a refund by hand.
    if (order.status === 'cancelled') {
      console.error('PAID A CANCELLED ORDER — refund needed', { order: order.id, payment: paymentId });
      return jsonFor(req, { error: 'order_cancelled' }, 409);
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { error: rpcErr } = await admin.rpc('mark_order_paid', {
      p_order_id: order.id,
      p_provider: 'moyasar',
      p_provider_ref: paymentId,
    });
    if (rpcErr) {
      console.error('mark_order_paid failed', rpcErr);
      return jsonFor(req, { error: 'mark_failed' }, 500);
    }
    await saveFee(admin, order.id, payment);
    return jsonFor(req, { status: 'paid' });
  }

  if (!order.provider_ref) return jsonFor(req, { status: order.status, checked: false });

  const res = await fetch(`${MOYASAR_INVOICES}/${encodeURIComponent(order.provider_ref)}`, {
    headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
  });
  if (!res.ok) return jsonFor(req, { error: 'payment_lookup_failed' }, 502);

  const invoice = await res.json().catch(() => null);
  if (!invoice) return jsonFor(req, { error: 'payment_lookup_failed' }, 502);

  // Anything that is not settled money is reported back as it is. The
  // return screen keeps asking for a while; a card can take a moment.
  if (invoice.status !== 'paid') {
    return jsonFor(req, { status: order.status, provider_status: invoice.status ?? null });
  }

  // The amount has to match. A one riyal invoice cannot settle a forty
  // riyal order, whatever else it says.
  if (Number(invoice.amount) !== expected) {
    console.error('amount mismatch', { order: order.id, expected, got: invoice.amount });
    return jsonFor(req, { error: 'amount_mismatch' }, 409);
  }
  if (String(invoice.currency ?? '').toUpperCase() !== 'SAR') {
    console.error('currency mismatch', { order: order.id, got: invoice.currency ?? null });
    return jsonFor(req, { error: 'currency_mismatch' }, 409);
  }
  if (order.status === 'cancelled') {
    console.error('PAID A CANCELLED ORDER — refund needed', { order: order.id, invoice: invoice.id });
    return jsonFor(req, { error: 'order_cancelled' }, 409);
  }

  // The service role, because marking an order paid is exactly what no
  // signed-in user may do — mark_order_paid is granted to nobody.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const paidObject = Array.isArray(invoice.payments)
    ? invoice.payments.find((p: { status?: string }) => p?.status === 'paid')
    : null;
  const paidPayment = paidObject?.id ?? invoice.id;

  const { error: rpcError } = await admin.rpc('mark_order_paid', {
    p_order_id: order.id,
    p_provider: 'moyasar',
    p_provider_ref: String(paidPayment),
  });

  if (rpcError) {
    console.error('mark_order_paid failed', rpcError);
    return jsonFor(req, { error: 'mark_failed' }, 500);
  }
  if (paidObject) await saveFee(admin, order.id, paidObject);

  return jsonFor(req, { status: 'paid' });
});
