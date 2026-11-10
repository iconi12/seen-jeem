# The Moyasar seam

Three Edge Functions, and the split between them IS the security design:

- `moyasar-create` — takes an order id, asks Moyasar to open a **hosted
  invoice** for the amount **stored on that order**, and returns the URL
  to send the customer to. It never accepts an amount from the browser.
- `moyasar-verify` — called by the screen the customer lands on when they
  come back. Asks Moyasar what that invoice actually is, checks the
  amount against the order, and only then settles it.
- `moyasar-webhook` — receives Moyasar's callback and does the same
  checks, so a customer who closes the tab still gets their games.

All three use the SECRET key. None of them runs in the browser, so the
secret key never reaches a customer's machine. The browser only ever
holds the publishable key, which is what it is for.

## Why an invoice and not a payment

Creating a payment directly through `/v1/payments` requires the card
number, which means collecting card details on our own page — our
problem, our liability, our PCI scope. A hosted invoice is a page Moyasar
serves, priced from what we told it. The card never touches this site and
the amount is still ours.

## Why `moyasar-verify` exists as well as the webhook

A webhook that has not been configured yet fails silently: the customer
pays, comes back, and their games never arrive. The return screen calls
`moyasar-verify` directly, so a purchase completes **whether or not the
webhook is set up**. When both run, they call the same idempotent
`mark_order_paid` and the second one is a no-op.

## The two ids

`orders.provider_ref` holds the **invoice** — what we opened, and what the
webhook arrives holding. It does not change when the order is paid,
because Moyasar delivers a webhook more than once and every delivery
looks the order up by it. `orders.payment_ref` holds the **payment** that
actually settled it, which is what a refund needs.

## What is NOT tested

These were written from Moyasar's documented API and have never been run
against it — no keys here, no sandbox, no way to watch a webhook arrive.
The first live run IS the test:

1. Deploy with a **test** key (`sk_test_…`).
2. Buy the cheapest package with Moyasar's test card.
3. Check the order flips to `paid` and the games land on the account.
4. Only then switch to the live key.

What IS tested, in the browser half: the key-kind check
(`src/platform/lib/moyasar.test.ts`), and every money figure on the
checkout screen (`supabase/test/checkout.test.sql`).

## Deploying

    supabase secrets set MOYASAR_SECRET_KEY=sk_test_xxx
    supabase secrets set MOYASAR_WEBHOOK_TOKEN=$(openssl rand -hex 24)
    supabase secrets set SITE_ORIGIN=https://your-site
    supabase functions deploy moyasar-create
    supabase functions deploy moyasar-verify
    supabase functions deploy moyasar-webhook --no-verify-jwt
⚠ In PowerShell `$(openssl rand -hex 24)` saves an EMPTY token (that
is what happened here until 10 Nov 2026), and an empty token makes the
webhook answer 500 to everything. Make the token first, then paste it:

    python -c "import secrets; print(secrets.token_hex(24))"
    supabase secrets set MOYASAR_WEBHOOK_TOKEN=<the value it printed>

`supabase secrets list` shows a fingerprint per secret; an empty one is
always `e3b0c442…b855`.


`SITE_ORIGIN` matters: it is what the customer's browser is sent back to
after paying, and it is the allowed origin on the CORS headers. Wrong or
missing, and the customer pays and lands nowhere.

`--no-verify-jwt` on the webhook only: Moyasar calls it and does not carry
a Supabase session. It is protected by the shared token in the URL AND by
the verification call back to Moyasar — never by trusting the body.

Then set the webhook URL in the Moyasar dashboard to:

    https://<project>.supabase.co/functions/v1/moyasar-webhook?token=<MOYASAR_WEBHOOK_TOKEN>

And in the site's own `.env`, the publishable key **only**:

    VITE_MOYASAR_PUBLISHABLE_KEY=pk_test_xxx

Every `VITE_` variable is inlined into the JavaScript served to every
visitor. A secret key put there is public the moment the site deploys; if
that has ever happened, rotate it in the Moyasar dashboard. The checkout
screen shows a red banner when it sees an `sk_` key, for exactly this.
