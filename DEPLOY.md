# نشر فطنة — Deploying

> **The site is moving from Vercel to Cloudflare.** The Cloudflare steps come
> first below. The Vercel steps further down stay valid until the move is
> finished; then `vercel.json` can be deleted.

---

## Cloudflare (Workers, static site)

The repo already has what Cloudflare needs:

- `wrangler.jsonc` — the site is a static build in `dist/`, and every path
  that is not a file gets `index.html` (`not_found_handling:
  "single-page-application"`), so links like `/qa/setup` and
  `/mafia/join/ABC123` and a reload mid-game all work. Vercel did this with
  the rewrite in `vercel.json`.
- `public/_headers` — the year-long cache for the hashed files in
  `/assets/`. Vite copies it into `dist/`; it is read by Cloudflare, never
  served.
- `npm run deploy:check` builds and packages without uploading.
  `npm run deploy` builds and uploads from your machine (after
  `npx wrangler login`), if you ever need to deploy by hand.

Do these in order. Vercel keeps serving the site until step 5, so there is
no downtime.

### 1. Connect the GitHub repo

Cloudflare dashboard → **Workers & Pages** → **Create** → import a
repository → pick `seen-jeem`.

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy` (the default)

### 2. Build variables — before the first build

Worker → **Settings** → **Build** → build variables. Same values as your
local `.env` / Vercel:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | from `.env` |
| `VITE_SUPABASE_ANON_KEY` | from `.env` |
| `VITE_MOYASAR_PUBLISHABLE_KEY` | the `pk_` key only — never `sk_` |
| `VITE_SAMSUNG_PAY_SERVICE_ID` / `VITE_SAMSUNG_PAY_ENV` | only if you use them |

These are put into the JavaScript when the site is BUILT, so they go under
**Build**, not under "Variables & Secrets" (that is for server code, which
this site has none of). Added after a build? Retry the build.

### 3. Test on the workers.dev address

Cloudflare gives the Worker an address like
`https://ftnah.<your-account>.workers.dev`. Before it can sign anyone in:

Supabase → **Authentication** → **URL Configuration** → **Redirect URLs**
→ add `https://ftnah.<your-account>.workers.dev/**`.

Then check: the home page loads, sign in, reload `/qa/setup`, open a
Mafia room and join from a phone.

### 4. The new domain in Supabase and payments

- Supabase → **Authentication** → **URL Configuration**:
  - **Site URL** → `https://<your-domain>`
  - **Redirect URLs** → add `https://<your-domain>/**` (keep the
    workers.dev one and `http://localhost:5173/**`)
- Where Moyasar sends the customer back after paying:
  ```
  supabase secrets set SITE_ORIGIN=https://<your-domain>
  ```
  (No need to redeploy the functions; they read it on every request.)
- Apple Pay, if you registered the old address with Moyasar: register the
  new domain too, and put Moyasar's verification file at
  `public/.well-known/apple-developer-merchantid-domain-association`.
- The Moyasar webhook points at Supabase, not at the site, so it does not
  change.

### 5. Attach the domain

Worker → **Settings** → **Domains & Routes** → add a custom domain →
your domain (and `www.` if you want it too). The domain was bought on
Cloudflare, so it is already on your account and this takes a minute.

From here the domain serves the Cloudflare site.

### 6. Retire Vercel — after a few days of normal traffic

Remove the old project on Vercel, then delete `vercel.json` from the repo.
People with the old `*.vercel.app` link lose it at that point; share the
new domain before.

### Rolling back

`npx wrangler rollback` returns to the previous deploy. While Vercel still
exists, you can also point people back at the old address.

---

# Vercel (the old setup)


Everything here is run from **your** machine, in PowerShell, from `C:\Users\Admin\QA`.
Steps 1–2 put the code on GitHub. Steps 3–5 put it on the internet.

---

## 1. Commit what's in the folder

The local repo is real but it stopped at commit `bd2f01b`; everything since then
is sitting in the folder uncommitted. One commit catches it up.

```powershell
cd C:\Users\Admin\QA
git status --short          # look it over — nothing here should surprise you
git add -A
git commit -m "feat: Fitna rebrand, admin panel, replay, count-up clock, deploy config"
```

`.env` is in `.gitignore`, so your Supabase keys are **not** in this commit.
Verify any time with `git ls-files | Select-String "\.env$"` — it should print nothing.

## 2. Push to GitHub

**If you already made a repo on github.com**, point at it and push:

```powershell
git remote add origin https://github.com/<your-username>/<repo-name>.git
git branch -M main
git push -u origin main
```

**If you haven't**, the fastest route is the GitHub CLI (`winget install GitHub.cli`,
then `gh auth login` once):

```powershell
gh repo create fitna --private --source=. --remote=origin --push
```

Private is the right default. It costs you nothing on Vercel — Vercel deploys from
private repos on the free plan, and your friends only ever get the live URL.

## 3. Import into Vercel

1. Go to <https://vercel.com/new> and sign in with GitHub.
2. Pick the repo. Vercel detects Vite on its own; `vercel.json` in the repo already
   pins the build command, the output directory, and — importantly — a rewrite that
   sends every path to `index.html`. Without that rewrite, sharing a link to
   `/seen-jeem/setup` or reloading mid-game returns a 404, because those routes only
   exist inside React Router, not on disk.
3. **Before clicking Deploy**, open *Environment Variables* and add both of these,
   ticking Production, Preview and Development for each:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | the same value as in your local `.env` |
   | `VITE_SUPABASE_ANON_KEY` | the same value as in your local `.env` |

   These are baked into the JavaScript bundle at build time, not read at runtime —
   so if you add them *after* deploying, you must redeploy for them to take effect.
   That is expected and safe: the anon key is designed to be public. Your data is
   protected by Row Level Security, not by hiding the key.
4. Deploy. You'll get a URL like `https://fitna.vercel.app`.

## 4. Tell Supabase about the new domain — don't skip this

Auth will look broken until you do. In your Supabase dashboard, under
**Authentication → URL Configuration**:

- **Site URL** → `https://<your-project>.vercel.app`
- **Redirect URLs** → add both:
  - `https://<your-project>.vercel.app/**`
  - `http://localhost:5173/**` (so local development keeps working)

The `/**` matters — Vercel gives every branch and every commit its own preview
domain, and a bare URL won't match them.

### Also worth doing before you send the link

Under **Authentication → Sign In / Providers → Email**, decide about
**Confirm email**. It's on by default, which means each friend must click a link
in an email before they can log in. Supabase's built-in mailer is rate-limited to
a handful of messages per hour and lands in spam often enough to ruin a demo.
For a small group of friends, turn it off — accounts then work the moment they're
created. Turn it back on before real users show up.

## 5. Check it end to end

Open the deployed URL and confirm, in this order:

1. The landing page renders — if you see a message about Supabase not being
   configured, the env vars didn't make it into the build. Add them and redeploy.
2. Create an account, then **reload the page** — you should stay logged in.
3. Go to `/seen-jeem/setup` and reload there too. This is the test that proves the
   SPA rewrite is working.
4. Play through one question and check the score buttons and the clock.

---

## Making yourself admin on the live site

The admin panel at `/admin` is gated on a flag in the database, not on your email.
After creating your account on the live site, run this once in the Supabase SQL
editor:

```sql
update public.profiles
   set is_admin = true
 where id = (select id from auth.users where email = 'you@example.com');
```

Then `/admin` will let you add classes and import category CSVs.

## Turning on payments

The Moyasar side is written but has never been run against Moyasar. Doing it
in this order means a mistake costs nothing:

0. **Apply the SQL** in this order, pasting each into the Supabase SQL
   editor: `supabase/checkout-apply.sql`, then
   `supabase/payment-ref-apply.sql`, then `supabase/spend-apply.sql`.
   Each is safe to run more than once.

1. **Server secrets** — the secret key goes here and nowhere else:

   ```
   supabase secrets set MOYASAR_SECRET_KEY=sk_test_xxx
   supabase secrets set MOYASAR_WEBHOOK_TOKEN=$(openssl rand -hex 24)
   supabase secrets set SITE_ORIGIN=https://your-site
   supabase functions deploy moyasar-create
   supabase functions deploy moyasar-verify
   supabase functions deploy moyasar-webhook --no-verify-jwt
   ```

   ⚠ In PowerShell `$(openssl rand -hex 24)` saves an EMPTY token (that
   is what happened here until 10 Nov 2026), and an empty token makes the
   webhook answer 500 to everything. Make the token first, then paste it:

       python -c "import secrets; print(secrets.token_hex(24))"
       supabase secrets set MOYASAR_WEBHOOK_TOKEN=<the value it printed>

   `supabase secrets list` shows a fingerprint per secret; an empty one is
   always `e3b0c442…b855`.

2. **The site's own key** — in Vercel's environment variables, the
   **publishable** key only:

   ```
   VITE_MOYASAR_PUBLISHABLE_KEY=pk_test_xxx
   ```

   Every `VITE_` variable is compiled into the JavaScript every visitor
   downloads. A secret key put there is public the moment you deploy. If one
   ever has been, rotate it in the Moyasar dashboard. The checkout screen
   shows a red banner when it sees an `sk_` key, for exactly this.

3. **Buy something** with a test key and Moyasar's test card. The order must
   flip to `paid` and the games must land on the account.

4. **Then** swap both keys for live ones.

`supabase/functions/README.md` has the detail, including the webhook URL.

## حروف needs Realtime switched on

The phone-join room runs over Supabase Realtime Broadcast. If Realtime is
off on the project, the room never connects: the main screen and the
phones each wait, and nothing arrives. The screens now say so — a red bar
naming the setting — but it is easier to turn it on first.

Supabase dashboard → Project Settings → Realtime. No table needs to be
added to a publication; only Broadcast is used, no database changes are
listened to.

Not verified against a live project from here — there is no Supabase
server in this environment. What IS verified is that a room which cannot
connect now says so instead of waiting silently.

## What your friends can and can't do yet

They can sign up and play — even without paying. `can_play()` still has a
`plan = 'free'` branch that lets any account start a game. That's deliberate
for now: it's what makes this shareable. Deleting that one branch closes the
gate once you actually want to charge.

Two things to know before they play:

- **Questions come from your database.** If a category has fewer than two questions
  per level, it won't be offered at setup. Import CSVs through `/admin` first.
- **Questions recycle.** Each player sees the least-recently-seen questions, so with
  a small bank the same ones come back on the second or third game.

## Redeploying later

Vercel watches the repo. Any `git push` to `main` builds and deploys automatically;
pushes to other branches get their own preview URL. Nothing else to run.
