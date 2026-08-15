# Games Website — Project Specification (v0.4)

> Status: **Draft for review.** Front-end / game-design scope only.
> The backend contract is intentionally left open — the data model below is a
> placeholder that will be replaced once you describe how you want the backend to work.

---

## 1. Overview

A web-based trivia game in the style of *Seen Jeem* (سين جيم). Two teams play on a
single shared screen (laptop / TV / tablet). A host (one of the players) runs the
board: picks questions, reveals answers, and awards points.

**One-line pitch:** اختر ٦ فئات، ٣٦ سؤال، فريقين، وفريق واحد يفوز.

| Property | Value |
|---|---|
| Language | Arabic only, full **RTL** |
| Play mode | Local — 2 teams, 1 screen, human host |
| Categories per game | 6 (chosen by the players before the match) |
| Levels per category | 3 (سهل / متوسط / صعب) |
| Questions per level | 2 |
| Total questions per game | **6 × 3 × 2 = 36** |
| Point values | Level 1 = 100 · Level 2 = 300 · Level 3 = 500 |
| Max points on the board | **10,800** (6 × 1,800) |
| Lifelines | 3 types, one use each, per team |

---

## 2. Glossary

| Term | Arabic | Meaning |
|---|---|---|
| Game / Match | لعبة | One full session, from setup to the winner screen |
| Category | فئة | A topic (e.g. تاريخ, رياضة, أفلام) holding 6 questions |
| Level | مستوى | Difficulty tier 1–3, determines point value |
| Cell | خانة | One clickable question slot on the board |
| Team | فريق | One of the two competing sides |
| Host | المُقدّم | The person driving the screen; not a separate account |
| Lifeline | وسيلة مساعدة | A one-time power a team can spend |

---

## 3. Game rules

1. Before the match, the players choose **6 categories** and enter **2 team names**.
2. The board shows the 6 categories as columns. Each category has 6 cells:
   two at 100, two at 300, two at 500.
3. Teams alternate turns. The team whose turn it is picks any **unused** cell.
4. The question is shown full-screen with a **countdown timer** (default 60s,
   configurable in setup: 30 / 60 / 90 / off).
5. The team may answer. If they are wrong or time runs out, the **other team gets
   one steal attempt** with a short timer (default 15s).
   - *Alternative rule, decided at setup:* “لا سرقة” — no steal, the question just closes.
6. The host presses **عرض الإجابة** to reveal the correct answer, then awards the
   points to فريق ١, فريق ٢, or **لا أحد**.
7. The cell greys out and turn passes to the other team.
8. When all 36 cells are used, the **winner screen** appears.
9. Ties go to a single **سؤال الحسم** (sudden-death question) worth 0 points —
   first correct answer wins.

### Turn order
- A coin-flip screen (`قرعة`) decides who starts, or the host picks manually.
- Turn always alternates regardless of who scored — this keeps the pick count fair
  (18 picks each).

---

## 4. Lifelines (وسائل المساعدة)

Each team gets **one of each**, usable once per game. Shown as three chips next to
the team's score; greyed out after use. A lifeline must be declared **before** the
answer is given.

| # | Arabic name | Effect | UI behaviour |
|---|---|---|---|
| 1 | **دبل** (Double points) | Question is worth 2× its value for this team only. If they answer wrong, they lose nothing (no negative scoring in v1). | Cell value badge flips to ×2 and pulses. |
| 2 | **جاوب جوابين** (Two answers) | Team may give two guesses; if either is correct they score. | Answer panel shows two input/confirm slots. |
| 3 | **اتصل بصديق / وقت إضافي** (Call a friend / extra time) | Timer is extended by +30s and the team may consult an outside person. | Timer bar turns blue and restarts at +30s. |

**Rules:**
- Only one lifeline may be active on a single question, per team.
- Lifelines cannot be used on a steal attempt.
- The double lifeline cannot be combined with the tiebreaker question.

---

## 5. Scoring

```
points(level 1) = 100
points(level 2) = 300
points(level 3) = 500

award = points(level) × (2 if "دبل" active for that team else 1)
```

- Correct answer → award to the answering team.
- Wrong / timeout → 0. Optional steal → the other team gets the **full** value.
- No negative scoring in v1.
- Host can always **manually adjust** a team's score (± button) to correct mistakes.
- Score changes animate (count-up) and briefly highlight the leading team.

---

## 6. Screens & flow

```
Landing (الرئيسية)
   └─> Game setup (إعداد اللعبة)
         ├─ 1. Team names + optional avatars/colors
         ├─ 2. Category picker — choose exactly 6
         └─ 3. Options: timer length, steal on/off, lifelines on/off
               └─> Coin flip (القرعة)
                     └─> Board (لوحة اللعب)  ⇄  Question view (السؤال)
                                                   └─ Answer reveal (الإجابة)
                                                        └─ Award points
                           └─> (all 36 used) Winner (النتيجة النهائية)
                                 ├─ Play again — same categories
                                 └─ New game — back to setup
```

### 6.1 Landing — الرئيسية
- Big brand logo, headline, one primary CTA: **ابدأ لعبة جديدة**.
- Secondary: **كيف تلعب؟** (rules modal), **الفئات** (browse the question bank).
- Short 3-step "how it works" strip with icons.

### 6.2 Setup — إعداد اللعبة
Three-step wizard with a progress indicator.

**Step 1 — الفرق**
- Two name fields (default: `الفريق الأول` / `الفريق الثاني`), max 20 chars.
- Optional team color swatch and emoji/avatar.

**Step 2 — الفئات**
- Grid of category cards (image/icon + name + question count).
- Search field and a "shuffle / اختيار عشوائي" button.
- Counter chip pinned at the bottom: **٣ / ٦ مختارة**. The continue button stays
  disabled until exactly 6 are selected.
- Selected cards get an indigo border + checkmark.

**Step 3 — الإعدادات**
- Timer: ٣٠ / ٦٠ / ٩٠ ثانية / بدون.
- السرقة: مفعّلة / معطّلة.
- وسائل المساعدة: مفعّلة / معطّلة.
- Button: **ابدأ اللعب**.

### 6.3 Coin flip — القرعة
Simple animated flip choosing which team goes first, with a **تخطي** link.

### 6.4 Board — لوحة اللعب
The main screen. Layout (RTL, right column = first category):

```
┌──────────────────────────── شريط علوي ────────────────────────────┐
│  [شعار]      فريق ١  ١٢٠٠  ⟡⟡⟡    ⏳ دور فريق ٢    ٩٠٠  فريق ٢ ⟡⟡⟡ │
└────────────────────────────────────────────────────────────────────┘
┌──────┬──────┬──────┬──────┬──────┬──────┐
│ فئة٦ │ فئة٥ │ فئة٤ │ فئة٣ │ فئة٢ │ فئة١ │   ← category headers
├──────┼──────┼──────┼──────┼──────┼──────┤
│ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │
│ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │ ١٠٠  │
│ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │
│ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │ ٣٠٠  │
│ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │
│ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │ ٥٠٠  │
└──────┴──────┴──────┴──────┴──────┴──────┘
```

- The active team's score card is highlighted; the inactive one is dimmed.
- Used cells: flat light-grey, no hover, not clickable, showing a small ✓.
- Hovering an available cell lifts it slightly and shows the indigo glow.
- A thin progress bar shows `٨ / ٣٦ سؤال`.
- Top-right (RTL: top-left) utility menu: إعادة تعيين النقاط, إنهاء اللعبة, صوت.

### 6.5 Question view — السؤال
Full-screen takeover, not a small modal.

- Category name + point value as a pill at the top.
- Question text large and centered (min 32px, up to 48px on desktop).
- Optional media slot: image or audio clip.
- Circular / bar **countdown timer**; turns amber under 15s, red under 5s with a tick sound.
- Whose turn it is, in large text: **دور فريق ١**.
- Team lifeline chips are clickable here.
- Buttons: **عرض الإجابة** (primary), **رجوع للوحة** (ghost).

### 6.6 Answer reveal — الإجابة
- Question stays visible, shrunk to the top; the answer appears below in a highlighted card.
- Award row: three buttons — **فريق ١** · **لا أحد** · **فريق ٢**.
- Picking a team animates `+١٠٠` flying up to their score, then returns to the board.

### 6.7 Winner — النتيجة النهائية
- Confetti, winning team name, final scores, and a per-category breakdown table.
- Buttons: **العب مرة أخرى** (same categories) · **لعبة جديدة** (back to setup) · **مشاركة النتيجة** (copies a text summary).

---

## 7. Backend — Supabase (implemented)

> Changed in v0.3: the game is **paid**, so accounts are required. This
> supersedes the "No login required for v1" note in §9.

### 7.1 Tables

| Table | Purpose |
|---|---|
| `profiles` | One row per account, auto-created on signup |
| `category_sections` | Presentational grouping for the picker |
| `categories` | Slug, Arabic name, monogram letter, section |
| `questions` | `category_id`, `level` (1-3), text, answer. **Points are derived from level, never stored** |
| `seen_questions` | PK `(user_id, question_id)` — the never-repeat history |
| `games` | One row per match: teams, scores, settings, status |
| `entitlements` | Billing seam — plan, status, period end, credits |

### 7.2 The never-repeat rule

The history table is the plain junction table: one row per player per
question, composite primary key. That makes "has this player seen this?" a
single index probe and makes repeat writes idempotent.

**Selection is least-recently-seen, not hard exclusion.** The board builder
orders candidates by `seen_at nulls first, random()`. Unseen questions
always sort first, so in the normal case this is exactly "never repeat".
When a category runs dry it degrades to recycling the oldest question
instead of refusing to build a board — which is what a strict `NOT IN`
would do to your most engaged players. Recycled cells come back flagged
`is_repeat` so the UI can label them.

**History is written on reveal, not on board build.** A host who opens a
game and closes the tab burns nothing.

**History attaches to the host account**, not to a team. In same-screen
play both teams see all 36 questions, so the account that opened the site
is the only meaningful owner.

### 7.3 RPC surface

The client calls four functions; all derive the player from `auth.uid()`,
so none of them accept a user id.

| Function | Returns |
|---|---|
| `list_categories()` | Picker data + `unseen_count` + `is_playable` per category |
| `build_board(category_ids[])` | The 36 cells, already ordered for the grid |
| `start_game(...)` / `finish_game(...)` | Session record |
| `mark_question_seen(question_id, game_id)` | Idempotent; refreshes `seen_at` so a recycled question rotates to the back |

`build_board` validates before it returns: 6 distinct, active categories,
each with at least 2 questions at every level. A category that cannot fill
the board is rejected **before** the game starts rather than failing halfway.

### 7.4 Security

RLS on every table. Content is read-only to signed-in users; `seen_questions`,
`games` and `entitlements` are owner-scoped. `anon` has no table access at all.
There is deliberately **no UPDATE policy on `entitlements`** — only the
service role (the payment webhook) can grant access, so a client can never
grant itself a subscription.

Question answers are readable by any signed-in user. That is acceptable for
same-screen play, where the host sees the answer anyway, but **must be
revisited before online rooms ship** (Phase 2).

### 7.5 Entitlement seam

**Decided: one-time unlock, via Moyasar** (Saudi provider — mada, Apple Pay,
STC Pay). No schema change is needed for this: a lifetime unlock is
`status = 'active'` with a null `current_period_end`, which `can_play()`
already accepts.

`can_play(user_id)` is the single place access is decided and the only thing
the app calls. It currently allows `plan = 'free'`; **deleting that one
branch closes the gate at launch.** It also handles time-limited
subscriptions and a credit balance, so the model can still change later
without a migration.

Still to build: a Moyasar checkout flow, a webhook that flips
`entitlements.status` to `active` on a confirmed payment, and a `purchases`
table for the payment records. The webhook must use the service role — there
is deliberately no UPDATE policy on `entitlements`, so a client can never
grant itself access.

### 7.6 The real constraint is content, not schema

At 6 questions per category per game, a category needs ~60 questions to
survive 10 plays and ~300 to survive 50. **The seeded bank has 6 per
category, which one game consumes entirely** — every category recycles from
game two.

A category is bounded by its **weakest level**, not its total:
`games_supported = floor(min(L1, L2, L3) / 2)`. A hundred easy questions
and two hard ones still supports exactly one game.

### 7.7 Authoring pipeline (implemented)

| Piece | What it does |
|---|---|
| `profiles.is_admin` | Grants write access to content. Not self-assignable; set via the service role |
| `admin_import_questions(jsonb)` | Bulk upsert keyed on category + normalised text, so re-importing a corrected sheet updates in place |
| `category_coverage` view | Per-level counts and `games_supported` per category |
| `scripts/import-questions.mjs` | CSV → validate → import. `--dry-run` validates without writing |
| `scripts/report-questions.mjs` | Coverage report against a target number of games |

The CSV path exists because content will be authored in Excel or Sheets. The
parser handles quoted fields, embedded commas and newlines, CRLF, and the
UTF-8 BOM Excel writes. Validation is all-or-nothing: a single bad row aborts
the import, so a typo on line 400 can never leave a half-imported bank.

### 7.8 Local state

`GameState` is still mirrored to `localStorage` on every change so a refresh
resumes the match. The reducer stays pure: cells arrive from `build_board`
and are handed to it, never built inside it.

## 8. Design system

### 8.1 Colors

| Token | Hex | Use |
|---|---|---|
| `--surface` | `#FFFFFF` | Page background, cards — the dominant color |
| `--brand` | `#4B0082` | Headers, category headers, active states, score numbers, logo |
| `--brand-deep` | `#35005C` | Hover on brand elements, top bar gradient end |
| `--brand-tint` | `#F4EFFA` | Section backgrounds, selected-card fill, table stripes |
| `--brand-border` | `#DCCBEC` | Card borders, dividers |
| `--btn` | `#6D83E8` | **Primary buttons** — light blue sitting next to the brand indigo |
| `--btn-hover` | `#5A70DC` | Button hover / press |
| `--btn-soft` | `#DDE4FB` | Secondary buttons, lifeline chips, timer track |
| `--ink` | `#1C1330` | Body text |
| `--ink-muted` | `#6B6480` | Secondary text, used-cell text |
| `--grey-used` | `#EFEDF3` | Used / disabled question cells |
| `--ok` | `#1FA97A` | Correct answer, award-to-team confirmation |
| `--warn` | `#E0A21B` | Timer under 15s |
| `--danger` | `#D64550` | Timer under 5s, destructive actions |

**Ratio guidance:** white ≈ 70% of the screen, indigo ≈ 20% (structure and
emphasis), light blue ≈ 10% (interactive elements only). Buttons are the light
blue; indigo is reserved for structure, headers and numbers, so the two never
compete.

### 8.2 Typography
- Arabic font: **Tajawal** or **IBM Plex Sans Arabic** (Google Fonts), weights 400 / 500 / 700 / 800.
- Numerals: Arabic-Indic (`٠١٢٣`) in the UI, with a setting to switch to Latin digits.
- Scale: display 48 / h1 36 / h2 28 / body 18 / caption 14. Question text is the largest thing on screen.

### 8.3 Layout & RTL
- `<html dir="rtl" lang="ar">`. Use logical CSS properties (`margin-inline-start`,
  `padding-inline`, `inset-inline`) — never `left` / `right`.
- Board reads right-to-left: the first chosen category is the **rightmost** column.
- Icons that imply direction (arrows, chevrons) mirror; clocks and logos do not.

### 8.4 Components
Rounded corners (12–20px), soft shadows, generous padding. Motion is fast and
subtle: 150–250ms ease-out. No bouncy animations except confetti and the score count-up.

- **Question cell** — square-ish tile, white with indigo border, big value number in indigo.
- **Score card** — rounded card, team name, big number, three lifeline chips.
- **Timer** — thick rounded progress bar, or a ring in the question view.
- **Primary button** — light blue fill, white text, no border.
- **Secondary button** — `--btn-soft` fill, indigo text.
- **Ghost button** — transparent, indigo text and border.

### 8.5 Responsive
| Breakpoint | Board layout |
|---|---|
| ≥1280px (main target — TV / laptop) | Full 6-column grid, no scroll |
| 768–1279px | 6 columns, smaller type, board scrolls vertically |
| <768px | Categories become a horizontal swipe of 2 columns at a time, or a stacked accordion per category |

Primary target is a **landscape laptop or TV screen** — that is the real use case.

---

## 9. Non-functional notes

- **Sound:** short SFX for cell select, timer tick, correct/wrong, and win. Global mute toggle, off by default.
- **Accessibility:** all interactive elements keyboard-reachable; visible focus ring in indigo; contrast ≥ 4.5:1 (note: `--btn` on white passes for large text and UI, use `--brand` for small text on white).
- **Performance:** static-first; the whole question bank for the 6 chosen categories loads once at game start so no request is needed mid-match.
- **Accounts are required** (paid game). Email + password via Supabase Auth; the hub is public, every game route sits behind a guard.

---

## 10. Platform vision — the site is a games hub

**Important context for every decision below and for the design work:**
this site is **not** a single-game site. It is a platform that will host **several
games** over time. *Seen Jeem* (سين جيم) is simply **game #1** — the only one being
designed and built right now.

Everything in this document describes Seen Jeem specifically. What follows is the
frame it has to fit inside so that adding game #2 later is an addition, not a rewrite.

### 10.1 What ships now vs. later

| | Now (v1) | Later |
|---|---|---|
| Games live | سين جيم only | + more games, added one at a time |
| Landing page | Hub layout, but showing **one** game card + a “قريباً” placeholder or two | Grid of real game cards |
| Navigation | Minimal shell — logo, home, rules | Game switcher, categories, profile |

The landing page should be designed as a **hub from day one**, just a sparse one.
It shows the Seen Jeem card large and prominent, with one or two dimmed
**“قريباً / Coming soon”** tiles beside it. That way adding game #2 means adding a
card, not redesigning the home page. Do **not** design detail screens for the
coming-soon games — they are placeholders only.

### 10.2 Routing

```
/                      → hub (games grid)
/seen-jeem             → game landing / rules
/seen-jeem/setup       → setup wizard
/seen-jeem/play        → board + question + reveal
/seen-jeem/result      → winner screen
/<future-game>/...     → same pattern, mirrored per game
```

Every game owns its own URL namespace. Nothing about Seen Jeem should live at a
top-level route.

### 10.3 Shared vs. game-specific

**Shared platform layer** (built once, reused by every future game):

- Brand identity: logo, colors, typography, RTL setup
- App shell: top bar, footer, page transitions
- Base UI kit: buttons, cards, modals, inputs, toasts, timer, confetti
- Team/player setup pattern (names, colors, avatars) — most party games need it
- Score display and score-award pattern
- Sound manager and mute toggle
- `localStorage` game-resume mechanism, keyed by game id
- Hub / game-card component

**Seen Jeem–specific** (lives inside the game module, nothing else imports it):

- The 6×6 board grid and question cells
- Category picker constrained to exactly 6
- Level → point mapping (100/300/500)
- The three lifelines
- The steal rule and turn alternation

### 10.4 Data & code conventions this implies

- Question and category tables carry a `gameId` (or live under a game-scoped
  namespace) from the start, even while there is only one game.
- Code is organized by feature: `/platform/*` (shell, ui-kit, brand) and
  `/games/seen-jeem/*`. A new game = a new folder + one entry in the game registry.
- A `games` registry object drives the hub: `{ id, nameAr, description, status: 'live' | 'soon', icon, route }`.
- Design tokens (Section 8.1) are platform-level, not game-level. A future game may
  add an accent color but never redefines `--brand` or `--btn`.

### 10.5 What this means for the designer

Design **only Seen Jeem** now, but design it as *a game inside a product*, not as a
standalone microsite: the visual language, the shell, and the button/card styles
must feel like they belong to a brand that will also host a word game, a guessing
game, or a card game later.

---

## 11. Scope

**Phase 1 — MVP (this build)**
Hub landing (one live game + coming-soon placeholders) · Seen Jeem: setup wizard · board · question/reveal · scoring · lifelines · winner screen · localStorage resume · seed question bank (10 categories × 20+ questions).

**Phase 2 — later**
Admin panel for managing categories and questions · question media (images/audio) · game history · online rooms with a room code · custom category packs · English/RTL toggle.

**Phase 3 — platform**
Game #2 added to the hub, reusing the shared platform layer from Section 10.3.

---

## 12. Open questions for you

1. How many categories should exist in the bank at launch, and do you have the Arabic questions already, or should they be generated?
2. Should the host be able to **edit team scores manually** mid-game? (Assumed yes.)
3. Do you want the steal rule ON by default?
4. Should category cards use **illustrations/images** or flat icons?
5. Is there a logo / brand name for the site yet, or should the design prompt invent one?
6. Preferred stack — plain HTML/CSS/JS, React + Vite, or Next.js? (Affects the design prompt slightly.)

---

*Next step: once you approve this, I'll turn Sections 6 and 8 into a detailed prompt for Claude design to generate the UI.*
