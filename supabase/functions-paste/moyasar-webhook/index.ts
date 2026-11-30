// PASTE-READY — Supabase Dashboard → Edge Functions → Deploy a new function.
//
// Identical logic to supabase/functions/moyasar-webhook/index.ts, with the shared
// CORS module inlined so it is a single self-contained file.
//
// Verify JWT: **OFF**. Moyasar calls this and carries no Supabase
// session. It is protected by the ?token= in the URL and by verifying the
// payment against Moyasar itself — never by trusting the body.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/**
 * Moyasar's callback. This is the only thing that may mark an order paid.
 *
 * Three defences, and the third is the one that matters:
 *
 *   1. A shared token in the URL, so a stranger who guesses the function
 *      name still gets nothing.
 *   2. The body is NOT trusted. Anybody can POST JSON that says
 *      {"status":"paid"} — so the payment id is taken from the body and
 *      then the payment is FETCHED FROM MOYASAR to find out what it
 *      really is.
 *   3. The amount Moyasar reports is compared against the amount stored
 *      on the order. A payment for 1 riyal cannot settle a 40 riyal
 *      order, whatever the metadata claims.
 *
 * NOT TESTED against Moyasar — see ../README.md.
 */

const MOYASAR_API = 'https://api.moyasar.com/v1/payments';
const MOYASAR_INVOICES = 'https://api.moyasar.com/v1/invoices';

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
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

  const secret = Deno.env.get('MOYASAR_SECRET_KEY');
  const token = Deno.env.get('MOYASAR_WEBHOOK_TOKEN');
  if (!secret || !token) return new Response('not_configured', { status: 500 });

  // ── 1. the shared token ──
  const url = new URL(req.url);
  if (url.searchParams.get('token') !== token) {
    // Deliberately vague to the caller, and a 404 rather than a 403: an
    // endpoint that says "wrong token" confirms it exists.
    return new Response('not_found', { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response('bad_request', { status: 400 });
  }

  const eventData = (body?.data ?? null) as Record<string, unknown> | null;

  // ── Moyasar's check that this endpoint is ours ──
  // When the webhook is added, Moyasar sends a `webhook_verification` event
  // with a 6-digit code in data.verification_code, to be typed back into
  // its dashboard. It is written to this function's logs (Supabase →
  // Edge Functions → moyasar-webhook → Logs) — the token in the URL has
  // already been checked, so only Moyasar can have sent it — and answered
  // with 200. It expires after 30 minutes.
  if (body?.type === 'webhook_verification') {
    console.log(`Moyasar webhook verification code: ${String(eventData?.verification_code ?? '')}`);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // The id is the ONLY thing taken from the body. A webhook event carries
  // the PAYMENT in `data` and its own event id at the top level, so data.id
  // comes first; the top-level id is only for a bare payment object.
  const paymentId = String((eventData?.id as string) ?? (body?.id as string) ?? '');
  if (!paymentId) return new Response('no_payment_id', { status: 400 });

  // ── 2. ask Moyasar what this payment actually is ──
  const res = await fetch(`${MOYASAR_API}/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
  });
  if (!res.ok) return new Response('payment_lookup_failed', { status: 502 });

  const payment = await res.json();

  // Anything that is not a settled payment is acknowledged and ignored.
  // Returning 200 stops Moyasar retrying a webhook that will never change.
  if (payment.status !== 'paid') {
    return new Response(JSON.stringify({ ok: true, ignored: payment.status }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // The service role, because marking an order paid is exactly what no
  // signed-in user may do — mark_order_paid is granted to nobody.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // Three ways to find the order, because a payment made through a hosted
  // invoice does not carry the invoice's metadata. The payment's metadata
  // first because it is exact; then the INVOICE's metadata, read from
  // Moyasar with the secret key (only our server opens invoices, so the
  // order id on one is ours); last the invoice id, which moyasar-create
  // writes onto the order itself — and `mark_order_paid` deliberately
  // leaves it there, so that lookup still works on the second and third
  // delivery of the same webhook.
  let orderId: string | null = payment?.metadata?.order_id ?? null;
  const invoiceId: string | null = payment?.invoice_id ?? null;
  if (!orderId && invoiceId) {
    const ir = await fetch(`${MOYASAR_INVOICES}/${encodeURIComponent(invoiceId)}`, {
      headers: { Authorization: `Basic ${btoa(`${secret}:`)}` },
    });
    if (ir.ok) {
      const invoice = await ir.json().catch(() => null);
      const fromInvoice = invoice?.metadata?.order_id;
      if (typeof fromInvoice === 'string' && fromInvoice) orderId = fromInvoice;
    }
  }
  if (!orderId && !invoiceId) {
    return new Response('no_order_in_metadata', { status: 400 });
  }

  const q = admin.from('orders').select('id, total, status');
  const { data: order } = await (orderId
    ? q.eq('id', orderId)
    : q.eq('provider_ref', invoiceId as string)
  ).single();

  if (!order) return new Response('unknown_order', { status: 404 });

  const expected = Math.round(Number(order.total) * 100);
  if (Number(payment.amount) !== expected) {
    // Not an error to Moyasar — a 200 stops the retries — but it must not
    // grant anything, and it must be findable afterwards.
    console.error('amount mismatch', {
      order: order.id,
      expected,
      got: payment.amount,
    });
    return new Response(JSON.stringify({ ok: true, ignored: 'amount_mismatch' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // The currency too: 4000 of a weaker currency is the same number as 40
  // riyals and a fraction of the money.
  if (String(payment.currency ?? '').toUpperCase() !== 'SAR') {
    console.error('currency mismatch', { order: order.id, got: payment.currency ?? null });
    return new Response(JSON.stringify({ ok: true, ignored: 'currency_mismatch' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // A cancelled order settles nothing (see moyasar-verify). A 200, so
  // Moyasar stops retrying; the log line is what gets it refunded.
  if (order.status === 'cancelled') {
    console.error('PAID A CANCELLED ORDER — refund needed', { order: order.id, payment: paymentId });
    return new Response(JSON.stringify({ ok: true, ignored: 'order_cancelled' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data, error } = await admin.rpc('mark_order_paid', {
    p_order_id: order.id,
    p_provider: 'moyasar',
    p_provider_ref: paymentId,
  });

  if (error) {
    console.error('mark_order_paid failed', error);
    // A 500 here is right: Moyasar SHOULD retry, because the money moved
    // and the games have not landed yet.
    return new Response('mark_failed', { status: 500 });
  }

  // Moyasar delivers a webhook more than once; each delivery refreshes the
  // fee, which is an estimate until the payment settles.
  await saveFee(admin, order.id, payment);

  return new Response(JSON.stringify({ ok: true, result: data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
