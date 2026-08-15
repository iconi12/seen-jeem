# Prompt for Claude Design — Seen Jeem UI

> Copy everything below the line into Claude design as a single prompt.
> If the tool works better in smaller chunks, send **Part 1 (Brand + System)** first,
> approve the direction, then send **Part 2 (Screens)** screen by screen.

---

## PROMPT

Design the UI for an **Arabic, right-to-left web game platform**. The platform will
host several party games over time; right now you are designing **only the first
game**, a trivia game called **سين جيم (Seen Jeem)**, plus the shared shell it lives in.

Design for a **landscape laptop / TV screen (1440×900)** as the primary canvas — this
is a game played on one shared screen in a room, not on a phone. Provide a tablet
and a mobile variant only for the landing page and the setup wizard.

---

### 1. Brand and visual direction

**Personality:** modern, playful but premium. Think a well-made TV game show, not a
children's app. Confident, clean, lots of white space, one strong color doing the
heavy lifting. Absolutely no clip-art, no drop shadows from 2012, no neon gradients.

**Color palette — use exactly these:**

| Token | Hex | Role |
|---|---|---|
| Surface | `#FFFFFF` | Dominant background — this is a **white** product |
| Brand | `#4B0082` | Indigo. Structure, headers, category titles, score numbers, logo |
| Brand deep | `#35005C` | Hover/pressed states on brand elements, gradient end |
| Brand tint | `#F4EFFA` | Soft section fills, selected states, table stripes |
| Brand border | `#DCCBEC` | Card borders and dividers |
| Button | `#6D83E8` | **All primary buttons** — a light blue that sits beside the indigo |
| Button hover | `#5A70DC` | Button hover/press |
| Button soft | `#DDE4FB` | Secondary buttons, chips, timer track |
| Ink | `#1C1330` | Body text |
| Ink muted | `#6B6480` | Secondary text |
| Grey used | `#EFEDF3` | Used/disabled question cells |
| Success | `#1FA97A` | Correct answer, award confirmation |
| Warning | `#E0A21B` | Timer under 15s |
| Danger | `#D64550` | Timer under 5s, destructive actions |

**Color ratio: roughly 70% white, 20% indigo, 10% light blue.** Indigo is for
structure and emphasis (headers, numbers, borders). Light blue is *only* for things
you click. Never use indigo as a button fill and light blue as a header — that
inversion is wrong.

**Typography:** Arabic — **Tajawal** (or IBM Plex Sans Arabic). Weights 400/500/700/800.
Numerals should be Arabic-Indic (٠١٢٣٤٥٦٧٨٩). Scale: display 48 / h1 36 / h2 28 /
body 18 / caption 14. On the question screen, the question text is the single
largest element on the page.

**Shape and motion:** corner radius 12–20px on cards, 12px on buttons, pill shapes
for chips and badges. Shadows are soft and low (`0 4px 16px rgba(75,0,130,0.08)`).
Transitions 150–250ms ease-out. The only expressive animations are the score
count-up and the winner confetti.

**RTL is not a translation layer — it is the layout.** Everything reads right to
left. The first item in any row sits on the **right**. Directional icons mirror;
logos and clocks do not. Use logical spacing throughout.

---

### 2. Screens to design

#### Screen 1 — Hub / Landing (`/`)

The home page of the **platform**, not of the game. Design it as a games hub that
currently holds one game.

- Top bar: logo on the right, minimal links (كيف نلعب, تواصل) and a mute icon on the left.
- Hero: a short Arabic headline and subline, plenty of white space.
- **Games grid:** one large, rich card for **سين جيم** with an illustration/icon,
  a one-line description, and a primary button **ابدأ اللعب**. Beside it, two
  smaller **dimmed placeholder cards** labeled **قريباً** with a lock or sparkle
  icon and no description. These prove the layout scales; do not design their contents.
- A 3-step "كيف تلعب" strip: اختر ٦ فئات → جاوب على ٣٦ سؤال → الفريق الأعلى نقاطاً يفوز.
- Simple footer.

#### Screen 2 — Setup wizard, step 1: الفرق (`/seen-jeem/setup`)

- Centered card, step indicator ١ ٢ ٣ at the top.
- Two team blocks side by side: name input (placeholders `الفريق الأول` / `الفريق الثاني`),
  an emoji/avatar picker, and a small color swatch row.
- Buttons: **التالي** (primary, light blue) and **رجوع** (ghost).

#### Screen 3 — Setup wizard, step 2: اختر الفئات

- Header with a live counter chip: **٣ / ٦ مختارة**.
- Search field and a **اختيار عشوائي** button.
- Responsive grid of category cards: icon/illustration, Arabic name, question count.
- Selected card state: indigo border, brand-tint fill, checkmark badge in the top corner.
- Once 6 are selected, unselected cards dim slightly.
- The **التالي** button is disabled until exactly 6 are chosen — show both states.

#### Screen 4 — Setup wizard, step 3: الإعدادات

- Three settings as segmented controls / toggles:
  - وقت السؤال: ٣٠ · ٦٠ · ٩٠ · بدون
  - السرقة: مفعّلة / معطّلة
  - وسائل المساعدة: مفعّلة / معطّلة
- Primary button: **ابدأ اللعب**.

#### Screen 5 — The board (`/seen-jeem/play`) — **the most important screen**

Everything must fit on one 1440×900 screen without scrolling.

- **Top bar:** logo (right), then the two team score cards. The **active team's card
  is highlighted** (indigo fill or a strong indigo border) and the inactive one is
  dimmed. Each score card shows: team name, large score number, and **three lifeline
  chips** (دبل · جاوب جوابين · وقت إضافي) — available chips are light blue, used
  chips are struck through and grey.
- Center of the top bar: a turn indicator — **دور فريق الصقور**.
- **Board:** a 6-column × 6-row grid. Column headers are the 6 category names on
  indigo header tiles. Below each: two cells of ١٠٠, two of ٣٠٠, two of ٥٠٠.
  Remember RTL — category 1 is the **rightmost** column.
- **Cell states to show all of:** available (white, indigo border, big indigo number,
  subtle hover lift + glow), hovered, and used (flat `#EFEDF3`, muted number, small
  checkmark, no interaction).
- A thin progress bar or counter: **٨ / ٣٦**.
- A small utility menu (⋯) for صوت, تعديل النقاط, إنهاء اللعبة.

#### Screen 6 — Question view

A **full-screen takeover**, not a small modal. It should feel like the screen changed.

- Pill at the top: category name + point value (`تاريخ · ٣٠٠`).
- Question text huge and centered (32–48px), max ~2 lines of comfortable width.
- Below it, a large **countdown timer** — a ring or a thick bar. Show three variants:
  normal (light blue), under 15s (amber), under 5s (red).
- The active team name in large type: **دور فريق الصقور**.
- The active team's three lifeline chips, clickable, at the bottom.
- Buttons: **عرض الإجابة** (primary) and **رجوع للوحة** (ghost).
- Also show a variant with the **دبل ×٢** lifeline active — the value pill becomes
  ×٢ and glows.

#### Screen 7 — Answer reveal

- The question shrinks to a smaller line at the top.
- The answer appears in a prominent card with a success-green accent.
- An award row with three big buttons: **فريق الصقور** · **لا أحد** · **فريق النسور**.
- Show the micro-interaction concept: `+٣٠٠` floating up toward the winning team's score.

#### Screen 8 — Winner (`/seen-jeem/result`)

- Confetti, the winning team name very large, both final scores.
- A small breakdown table: points earned per category by each team.
- Buttons: **العب مرة أخرى** · **لعبة جديدة** · **مشاركة النتيجة**.

---

### 3. Components to specify in a style sheet

Deliver a component sheet alongside the screens showing:
buttons (primary / secondary / ghost / disabled, each with hover and pressed),
input field, segmented control, toggle, category card (default + selected + dimmed),
question cell (available + hover + used), score card (active + inactive), lifeline
chip (available + active + used), timer (3 states), pill/badge, modal, and toast.

---

### 4. Rules and constraints

- **Arabic only.** Every string in the design must be real Arabic — no Lorem Ipsum,
  no English labels left in. Use the Arabic strings given above.
- **RTL throughout.** A mirrored LTR layout is a failed deliverable.
- No dark mode in this round.
- No user accounts, no login screens, no avatars-with-photos.
- Do not design any screen for the "coming soon" games.
- Keep the shell (top bar, footer, buttons, cards) **game-agnostic** — a future word
  game or card game will reuse it unchanged. Only the board, the cells, the category
  picker, and the lifelines are Seen Jeem–specific.

### 5. Deliverables

1. Brand/style sheet: palette in use, type scale, component states.
2. The 8 screens above at 1440×900.
3. Landing + setup wizard mobile variants (390×844).
4. Short notes on the key micro-interactions: cell select → question takeover,
   timer color shift, score count-up, and the win moment.

Start with the style sheet and the board screen (Screen 5) — the board is the heart
of the product, and if it works everything else follows.
