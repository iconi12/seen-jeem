# نشر فطنة — Deploying to GitHub + Vercel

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
