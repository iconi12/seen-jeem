# Deploying without the CLI, and the CORS trap

## Check whether a function is actually deployed

Open the URL in a browser:

    https://<project-ref>.supabase.co/functions/v1/moyasar-create

    404 → not deployed
    401 → deployed (and asking for a session, which is correct)

A deployed function never answers 404 on its own path. `supabase functions
deploy` on Windows needs Docker Desktop running; without it the deploy
fails and nothing reaches the project.

## Deploy all three with Verify JWT OFF

    supabase functions deploy moyasar-create  --use-api --no-verify-jwt
    supabase functions deploy moyasar-verify  --use-api --no-verify-jwt
    supabase functions deploy moyasar-webhook --use-api --no-verify-jwt

`--use-api` bundles server-side, so Docker is not needed.

**Why JWT verification is off, including on the two the customer calls.**
A browser sends a CORS preflight (`OPTIONS`) before a POST that carries an
`Authorization` header — and a preflight carries no `Authorization` header
of its own, by specification. With platform JWT verification on, that
preflight can be rejected before the function runs. A rejected preflight
means the real request is never sent, nothing reaches the server, nothing
is logged, and the browser reports only a generic network failure. That is
the dead end this file exists to prevent.

Nothing is weakened by turning it off. Both functions check the
`Authorization` header themselves and then act **as that user**, so row
level security decides what they can touch. A forged token is not a valid
session, so it sees no rows. The webhook is protected separately, by the
shared `?token=` in its URL and by verifying the payment against Moyasar's
own API rather than trusting the body it was sent.

## Or deploy from the dashboard

The three files here are the same functions with the shared CORS module
**inlined**, so each is one self-contained file — the dashboard editor
deploys a single file and has nothing to resolve `../_shared/cors.ts`
against.

Supabase dashboard → **Edge Functions** → **Deploy a new function**:

| Function name     | Paste from                 | Verify JWT |
| ----------------- | -------------------------- | ---------- |
| `moyasar-create`  | `moyasar-create/index.ts`  | **off**    |
| `moyasar-verify`  | `moyasar-verify/index.ts`  | **off**    |
| `moyasar-webhook` | `moyasar-webhook/index.ts` | **off**    |
| `moyasar-fees`    | `moyasar-fees/index.ts`    | **off**    |

The names must match exactly. A function deployed as `create` or
`moyasar_create` is a 404 all over again.

## CORS comes from the request, not from a setting

`_shared/cors.ts` reflects the caller's `Origin` header. It used to return
a single `SITE_ORIGIN` fixed at deploy time, which blocked every browser on
any other origin — localhost during development, a Vercel preview URL, the
apex domain when `SITE_ORIGIN` named the www one. Reflecting the origin
removes that whole class of failure, and costs nothing: these endpoints
carry no cookies and no ambient authority.

`SITE_ORIGIN` is still used, for one thing only: the URL Moyasar sends the
customer back to after paying. Set it to the site they will actually be
returning to.

## The secrets still have to be set

Dashboard → **Edge Functions → Secrets**, or `supabase secrets set`:

| Secret                  | What it is                                           |
| ----------------------- | ---------------------------------------------------- |
| `MOYASAR_SECRET_KEY`    | The `sk_test_…` key. Never in a `VITE_` variable.    |
| `MOYASAR_WEBHOOK_TOKEN` | Any long random string; goes in the webhook URL too. |
| `SITE_ORIGIN`           | Where the customer returns after paying.             |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
injected by the platform — do not set those yourself.

## Keeping the two copies in step

`supabase/functions/` is the source of truth. These are generated from it
by inlining `_shared/cors.ts`. Change a function there and re-inline, or
the dashboard copy quietly drifts.
