<div dir="rtl">

# سين جيم

منصة ألعاب جماعية تُلعب على شاشة واحدة. اللعبة الأولى: **سين جيم** — ستّ فئات، ٣٦ سؤالاً، فريقان.

</div>

---

A right-to-left Arabic party-game platform. Two teams, one shared screen, no
accounts and no install. The first game is **Seen Jeem** (سين جيم), a
*Jeopardy*-style trivia board.

> The site is built as a **hub from day one** — Seen Jeem is game #1, and adding
> game #2 means adding a folder plus one entry in the game registry, not
> redesigning the home page.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint over the whole repo |
| `npm test` | Vitest unit tests (game reducer + board builder) |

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
│   ├── lib/                  # Arabic numerals, namespaced localStorage
│   └── pages/HubPage.tsx     # the games hub at /
│
└── games/seen-jeem/          # game #1 — nothing outside imports this
    ├── data/categories.ts    # the question bank
    ├── lib/board.ts          # 36-cell board builder (injectable RNG)
    ├── state/                # reducer, React context, persistence
    ├── components/           # ScoreCard, TimerRing, Confetti + game.css
    ├── pages/                # Setup, Board, Question, Reveal, Result
    └── routes.tsx            # owns the /seen-jeem/* namespace
```

### Routes

| Path | Screen |
| --- | --- |
| `/` | Hub — games grid |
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

## Adding questions

Questions live in `src/games/seen-jeem/data/categories.ts` in a compact
`[level, question, answer]` shape:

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

v0.1 — local 2-team play. Online rooms, an admin panel for the question bank,
and question media are Phase 2. See `quiz-game-spec.md` for the full spec.

## License

MIT
