// PASTE-READY — Supabase Dashboard → Edge Functions → Deploy a new function.
//
// Identical logic to supabase/functions/moyasar-create/index.ts, with the shared
// CORS module inlined so it is a single self-contained file.
//
// Verify JWT: **OFF**. The function checks the Authorization header
// itself and acts AS that user, so row level security decides what it may
// touch. Platform verification rejects the CORS preflight — which carries
// no Authorization header — before this code runs.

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
 * Opens a Moyasar HOSTED INVOICE for an order that already exists, and
 * returns the URL to send the customer to.
 *
 * Why an invoice and not a payment: creating a payment directly requires
 * the card number, which means collecting card details on our own page.
 * An invoice is a page Moyasar hosts and prices from what WE told it —
 * the card never touches this site, and the amount is still ours.
 *
 * The one rule: the amount comes from the ORDER ROW, never from the
 * request. The browser sends an order id and nothing else; if it could
 * send an amount, it could send 1 riyal.
 *
 * NOT TESTED against Moyasar — see ../README.md. Written from their
 * documented API; the first live run with a test key is the real test.
 */

const MOYASAR_INVOICES = 'https://api.moyasar.com/v1/invoices';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonFor(req, { error: 'method_not_allowed' }, 405);

  const secret = Deno.env.get('MOYASAR_SECRET_KEY');
  if (!secret) {
    // Said out loud rather than failing vaguely: a missing secret is the
    // single most likely reason this function does nothing after a deploy.
    return jsonFor(req, { error: 'moyasar_secret_missing' }, 500);
  }

  // The caller must be a signed-in user, and we act as THEM — so the row
  // level policy on orders decides whether this order is theirs to pay.
  // Using the service role here would let anyone pay for anyone's order.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return jsonFor(req, { error: 'not_authenticated' }, 401);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );

  let orderId: string;
  try {
    const body = await req.json();
    orderId = String(body?.order_id ?? '');
  } catch {
    return jsonFor(req, { error: 'bad_request' }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return jsonFor(req, { error: 'bad_order_id' }, 400);

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, status, total, currency, games_total, provider_ref')
    .eq('id', orderId)
    .single();

  if (error || !order) return jsonFor(req, { error: 'unknown_order' }, 404);
  if (order.status === 'paid') return jsonFor(req, { error: 'already_paid' }, 409);
  if (order.status !== 'pending_payment') return jsonFor(req, { error: 'order_not_payable' }, 409);

  // Moyasar takes the smallest unit — halalas, not riyals. Getting this
  // wrong by a factor of 100 in either direction is the classic mistake,
  // so it is one line with a name on it.
  const amountHalalas = Math.round(Number(order.total) * 100);
  if (!Number.isFinite(amountHalalas) || amountHalalas < 100) {
    // Moyasar's own minimum is 1 SAR. A zeroed basket (a 100% coupon)
    // cannot go through a card at all and needs its own path.
    return jsonFor(req, { error: 'amount_below_minimum', amount: amountHalalas }, 422);
  }

  const site = Deno.env.get('SITE_ORIGIN') ?? '';
  const callback = `${site}/checkout/return?order=${order.id}`;

  // An order the customer already started paying for: reuse that invoice
  // rather than opening a second one. Otherwise a customer who presses
  // back and tries again leaves a trail of unpaid invoices for one order,
  // and the amount check on the way back has two candidates to match.
  if (order.provider_ref) {
    const again = await fetch(`${MOYASAR_INVOICES}/${encodeURIComponent(order.provider_ref)}`, {
      headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
    });
    if (again.ok) {
      const inv = await again.json().catch(() => null);
      // Only an invoice still waiting for money, still for the right
      // amount, may be handed back.
      if (inv?.url && inv.status === 'initiated' && Number(inv.amount) === amountHalalas) {
        return jsonFor(req, { payment_id: inv.id, redirect_url: inv.url, status: inv.status });
      }
    }
  }

  const res = await fetch(MOYASAR_INVOICES, {
    method: 'POST',
    headers: {
      // Basic auth, secret key as the username and an empty password.
      Authorization: `Basic ${btoa(`${secret}:`)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountHalalas,
      // NOT `order.currency`. That column holds a DISPLAY label — «ر.س» —
      // which is what the price is rendered with on screen. Moyasar takes
      // an ISO 4217 code, and «ر.س» is exactly what it refuses, with the
      // unhelpfully generic "rejected" that sent us hunting through keys
      // that were correct all along. The site prices in riyals only.
      currency: 'SAR',
      description: `فطنة — ${order.games_total} لعبة`,
      success_url: callback,
      back_url: callback,
      // Echoed back on the payment, which is one of the two ways the
      // order is found again on the way back.
      metadata: { order_id: order.id },
    }),
  });

  const invoice = await res.json().catch(() => null);
  if (!res.ok || !invoice?.id || !invoice?.url) {
    return jsonFor(req, { error: 'moyasar_rejected', detail: invoice ?? null }, 502);
  }

  // Record which invoice belongs to this order. This is what lets the
  // return screen verify the payment without a webhook, and what lets a
  // webhook that arrives with no metadata still find its order.
  //
  // With the SERVICE ROLE. Customers have no update right on orders (only
  // select), so this write made as the customer changed nothing and said
  // nothing — every order went out with no invoice id on it. The order was
  // already proven to be this customer's by the select above, made as them.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { error: refErr } = await admin
    .from('orders')
    .update({ provider: 'moyasar', provider_ref: invoice.id })
    .eq('id', order.id)
    .eq('status', 'pending_payment');
  if (refErr) console.error('saving the invoice id failed', { order: order.id, refErr });

  return jsonFor(req, {
    payment_id: invoice.id,
    // The Moyasar-hosted page. This is where the customer goes.
    redirect_url: invoice.url,
    status: invoice.status ?? null,
  });
});
