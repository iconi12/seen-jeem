<div dir="rtl">

# سين جيم

منصة ألعاب جماعية تُلعب على شاشة واحدة. اللعبة الأولى: **سين جيم** — ستّ فئات، ٣٦ سؤالاً، فريقان.

</div>

---

A right-to-left Arabic party-game platform. Two teams, one shared screen. The
first game is **Seen Jeem** (سين جيم), a *Jeopardy*-style trivia board backed by
Supabase, where a player never sees the same question twice.

> The site is built as a **hub from day one** — Seen Jeem is game #1, and adding
> game #2 means adding a folder plus one entry in the game registry, not
> redesigning the home page.

## Quick start

```bash
npm install
cp .env.example .env     # fill in your Supabase URL + anon key
npm run dev              # http://localhost:5173
```

Then apply the database schema. **Easiest: no CLI needed** — open the
Supabase SQL editor and paste the whole of `supabase/db-setup.sql`. That
file is every migration plus the seed, concatenated in order.

<details>
<summary>Or use the Supabase CLI</summary>

The CLI is not installed by default, and `.\supabase` only works if
`supabase.exe` sits in the current folder. Install it as a project
dependency instead:

```powershell
npm install supabase --save-dev
npx supabase init          # creates supabase/config.toml — back up seed.sql first
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

`supabase init` is required: without `supabase/config.toml` the CLI does
not recognise the project, even though `supabase/migrations/` exists. It
may also overwrite `supabase/seed.sql`, so copy it aside first.

**`db push` applies migrations only.** It does not run `seed.sql` against
a remote project — that file is used by local `supabase db reset`. Run the
seed separately in the SQL editor, or just use `db-setup.sql`.

</details>

To remove everything again — say the schema landed on the wrong project —
run `supabase/uninstall.sql`. It drops the `auth.users` trigger first,
which matters: left behind it fires on every signup and writes to a
`public.profiles` that no longer exists, breaking signup on that project
long after the tables are gone. Accounts in `auth.users` are not touched.

Without a `.env` the app still builds and the hub renders; the game routes
show a setup notice explaining exactly what is missing.

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint over the whole repo |
| `npm test` | Vitest unit tests (game reducer + board builder) |
| `npm run db:test` | Applies migrations + seed to a scratch Postgres and runs 79 SQL behaviour tests |
| `npm run questions:import <file.csv>` | Bulk-import questions (add `--dry-run` to validate only) |
| `npm run questions:report` | Coverage: how many games each category can serve |

Requires Node 20 or newer.

## How the game works

- Players pick **6 categories**. Each category holds 6 questions: two at 100,
  two at 300, two at 500 → **36 questions, 10,800 points on the board**.
- Teams alternate turns. The team whose turn it is picks any unused cell.
- The question opens full-screen with a countdown (30 / 60 / 90 s, or off).
- The host presses **عرض الإجابة**, then awards the points to team A, team B,
  or nobody. The turn always passes, so each team picks 18 cells.
- Each team gets three one-use lifelines:

  | Lifeline | Effect |
  | --- | --- |
  | **دبل** | The question is worth ×2 for that team |
  | **جاوب جوابين** | The team may give two guesses |
  | **وقت إضافي** | +15 seconds on the clock |

- When all 36 cells are used — or the host ends the game early — the winner
  screen appears with a per-category breakdown.
- The whole game state is mirrored to `localStorage`, so a refresh or an
  accidental tab close resumes the match.

## Project structure

The split between `platform/` and `games/` is the load-bearing idea. Anything a
second game would also need lives in `platform/`; anything specific to the
Seen Jeem board lives in `games/seen-jeem/`.

```
src/
├── platform/                 # shared, game-agnostic layer
│   ├── styles/tokens.css     # design tokens — never redefined by a game
│   ├── components/           # Button, Card, Modal, Toast, Toggle, Segmented…
│   ├── games/registry.ts     # the hub renders straight from this list
│   ├── auth/                 # AuthProvider, sign-in page, route guard
│   ├── lib/                  # supabase client, Arabic numerals, storage
│   └── pages/HubPage.tsx     # the games hub at /
│
└── games/seen-jeem/          # game #1 — nothing outside imports this
    ├── data/api.ts           # the four RPC calls
    ├── data/categories.ts    # seed source + test fixture bank
    ├── lib/board.ts          # 36-cell board builder (injectable RNG)
    ├── state/                # reducer, React context, persistence
    ├── components/           # ScoreCard, TimerRing, Confetti + game.css
    ├── pages/                # Setup, Board, Question, Reveal, Result
    └── routes.tsx            # owns the /seen-jeem/* namespace
```

### Routes

| Path | Screen |
| --- | --- |
| `/` | Hub — games grid (public) |
| `/signin`, `/signup` | Account (public) |
| `/seen-jeem/setup` | Categories, teams, settings |
| `/seen-jeem/play` | The 6×6 board |
| `/seen-jeem/question` | Full-screen question + timer |
| `/seen-jeem/reveal` | Answer + award points |
| `/seen-jeem/result` | Winner + breakdown |

## Adding a second game

1. Create `src/games/<your-game>/` with its own `routes.tsx`.
2. Add an entry to `GAMES` in `src/platform/games/registry.ts`.
3. Mount its routes in `src/App.tsx`.

Do not touch `tokens.css` or the shared components to make a new game fit — if
something is missing there, add it as a general primitive.

## Backend

Accounts are required — the game is paid. Access is decided by `can_play()`,
the single function the app consults.

**Never-repeat questions.** `seen_questions` holds one row per (player,
question). The board builder orders candidates by `seen_at nulls first`, so
unseen questions always come first and a category that runs dry recycles the
oldest rather than refusing to start a game. History is written when the
answer is *revealed*, so abandoning a game costs the player nothing.

Selection happens entirely in Postgres — `build_board()` returns the 36 cells
already ordered for the grid. The client sends six category IDs; it never
filters, and never downloads the whole bank.

```
supabase/
├── migrations/
│   ├── ..._init.sql        schema, indexes, RLS, signup trigger
│   └── ..._functions.sql   list_categories, build_board, start/finish_game,
│                           mark_question_seen, can_play
├── seed.sql                8 categories, 48 questions (idempotent)
└── test/run.sh             56 behaviour tests against a local Postgres
```

> **Content is the real constraint.** Each game consumes 6 questions per
> category. The seeded bank has exactly 6 per category, so every category
> recycles from game two. Plan on roughly 60 per category to survive 10 plays.

## Authoring questions

Content volume is the binding constraint on "never repeat a question", so
there is a pipeline for it. Author in Excel or Google Sheets, export CSV,
import.

### 1. Write the CSV

Four columns, one question per row. `scripts/questions-template.csv` is a
starting point.

```csv
category_slug,level,question,answer
his,1,من هو أول خليفة في الإسلام؟,أبو بكر الصديق
his,2,في أي عام بدأت الحرب العالمية الأولى؟,عام ١٩١٤م
```

`level` is 1, 2 or 3 → 100, 300 or 500 points. Fields containing commas
must be quoted; the parser handles quotes, embedded newlines, CRLF and the
UTF-8 BOM Excel adds.

### 2. Validate before writing anything

```bash
npm run questions:import -- questions.csv --dry-run
```

Reports unknown categories, bad levels, blank fields and duplicates — both
against the database and *within the file* — with spreadsheet line numbers.
**Nothing is written unless the whole file passes**, so a typo on line 400
can't leave a half-imported bank.

### 3. Import

```bash
npm run questions:import -- questions.csv
```

Needs a service-role key in `.env.local` (gitignored — never put it in
`.env`, which the browser bundle reads):

```
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>
```

Imports are **idempotent**: rows are matched on category + normalised
question text, so re-importing a corrected spreadsheet updates answers in
place instead of creating duplicates. Every row comes back as
`inserted` / `updated` / `unchanged`.

### 4. Check coverage

```bash
npm run questions:report -- --target 20
```

```
  category        L1    L2    L3   total   games   need
  ──────────────────────────────────────────────────────
  his              2     2     2       6       1     114 ·
```

`games` is what matters: a match takes 2 questions per level, so a category
serves `floor(min(L1,L2,L3) / 2)` games before recycling. **A category is
bounded by its weakest level, not its total** — 100 easy questions and 2
hard ones still only supports one game.

Rough targets: **60 per category** (20 per level) for 10 games, **300** for 50.

### Granting admin rights

Writing questions requires `profiles.is_admin`. Set it once from the
Supabase SQL editor:

```sql
update public.profiles set is_admin = true where id = '<user-uuid>';
```

It is not self-assignable: RLS gives players read-only access to content,
and the import RPC checks `is_admin()` before touching anything.

### The seed bank

`src/games/seen-jeem/data/categories.ts` remains the **seed source and test
fixture** — it is what `supabase/seed.sql` is generated from and what the
unit tests build boards against. Its compact `[level, question, answer]`
shape:

```ts
{
  id: 'his',
  name: 'تاريخ',
  letter: 'ت',
  sectionId: 'general',
  questions: [
    [1, 'من هو أول خليفة في الإسلام؟', 'أبو بكر الصديق'],
    // level 1 = 100, level 2 = 300, level 3 = 500
  ],
}
```

A category needs **at least 2 questions at every level** to be selectable —
`isCategoryPlayable` enforces this and a test asserts it for the whole bank. Add
more than 2 per level and the board builder picks randomly, so repeat games stay
fresh.

## Design system

| Token | Value | Role |
| --- | --- | --- |
| `--surface` | `#FFFFFF` | Dominant background |
| `--brand` | `#4B0082` | Structure, headers, score numbers |
| `--brand-deep` | `#35005C` | Hover on brand elements |
| `--brand-tint` | `#F4EFFA` | Soft fills, selected states |
| `--brand-border` | `#DCCBEC` | Borders and dividers |
| `--btn` | `#6D83E8` | **All primary buttons** |
| `--btn-hover` | `#5A70DC` | Button hover |
| `--btn-soft` | `#DDE4FB` | Secondary buttons, chips |
| `--ok` / `--warn` / `--danger` | `#1FA97A` / `#E0A21B` / `#D64550` | Answer, timer ≤15s, timer ≤5s |

Roughly 70% white, 20% indigo, 10% light blue. Indigo is for structure; light
blue is only for things you click. Typeface is **Tajawal**; UI numerals are
Arabic-Indic (٠١٢٣٤٥٦٧٨٩) via `ar()`.

RTL is the layout, not a translation layer: `dir="rtl"` on `<html>`, logical CSS
properties everywhere, and the first chosen category is the **rightmost** board
column.

## Deploying

The build is fully static. For GitHub Pages from a project repo, set the base
path to the repo name:

```bash
VITE_BASE=/seen-jeem/ npm run build
```

Then publish `dist/`. On Netlify or Vercel no base path is needed — just add a
SPA rewrite so client-side routes resolve.

## Status

v0.2 — local 2-team play on Supabase, with accounts and never-repeat question
history. Payment/entitlement is stubbed behind `can_play()`. An admin panel for
the question bank, question media, and online rooms are Phase 2. See
`quiz-game-spec.md` §7 for the full backend model.

## License

MIT
