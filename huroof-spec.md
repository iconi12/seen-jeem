# حروف — spec v0.1

Second game on the فطنة platform. Draft for review; **no code has been written.**

سين جيم is one screen and a pure local reducer. حروف is not: it is a *room* — a
main screen plus phones — and that is the single biggest thing to understand
before reading the rest. Everything else follows from it.

---

## 1. The game

A honeycomb of **25 hexagons in a 5×5 rhombus**, one Arabic letter per hexagon,
positions shuffled each game so no board is ever memorised.

Two teams: **أخضر** and **برتقالي**. The host opens a hexagon; everyone races to
buzz; whoever the host judges correct wins that hexagon for their team. A correct
answer must **begin with the letter in that hexagon**.

There is no score. The board *is* the score:

- **أخضر** wins by connecting the **top edge to the bottom edge**.
- **برتقالي** wins by connecting the **right edge to the left edge**.

Chains connect through shared hexagon edges — six neighbours per hex.

### Why there is never a draw

This is the topology of the game **Hex**, and Hex has a proven property: on a
filled rhombus, exactly one player has a connection. A draw is not merely
unlikely, it is impossible. So there are no tie-break rules to write, and the
game always ends with a winner. This holds *only* for the rhombus — an irregular
honeycomb, or a rule that permanently burns a hexagon, breaks the guarantee.

### Turn order

Whoever takes a hexagon earns the right to choose the next one. The first pick
is decided by a coin flip the app performs. Choosing is where the strategy lives:
taking a hexagon is also steering the board toward your own edge.

### Wrong answers

A wrong answer re-opens the buzzers on the same hexagon and the race runs again.
The hexagon is only claimed on an answer the host accepts.

---

## 2. The room: three surfaces

| Surface | Who | Shows |
| --- | --- | --- |
| **Main screen** | everyone | The board, whose turn it is, the two join QR codes, and the name of whoever buzzed first |
| **Host phone** | one person | The questions **and answers**, and the controls that resolve each hexagon — it never picks hexagons |
| **Player phone** | anyone in the room | A name, and one big buzzer |

The host works both surfaces at once, and that is deliberate: the board is public
on the big screen, the answers are private on the phone in their hand. It is
exactly how these games get played in a living room, and it means the answers are
never on a screen the room can see.

### The round, step by step

1. The team whose turn it is calls out a hexagon. The host taps it **on the main
   screen** — hexagons are only ever chosen there. The host's phone shows and
   judges; it does not steer. That keeps every choice visible to the room, and
   keeps the phone a single-purpose surface the host reads rather than hunts
   around in.
2. The hexagon highlights on the main screen. **The buzzers arm at this instant.**
3. The host's phone shows **five questions with answers** for that letter. The
   host picks one and reads it aloud.
4. First buzz wins. The main screen shows that person's name, large. All other
   buzzers lock.
5. The host taps **أخضر**, **برتقالي**, or **خطأ** on their phone.
   - A team → the hexagon takes that colour, win detection runs, that team picks next.
   - خطأ → buzzers re-arm on the same hexagon, back to step 4.
6. If a connection is complete, the main screen declares the winner.

**On arming buzzers instantly:** you chose this over waiting for the host to
finish reading, and it does make the game faster and more alive — buzzing before
you have heard the whole question becomes a real gamble players can take. The one
thing it needs is an escape hatch: the host gets a **إعادة** control that clears a
buzz and re-arms without penalty, for the case where someone's thumb slips while
the host is still finding the question. Cheap to build, and it stops one misfire
from turning into an argument.

### Teams are not modelled

The app does not know who is on which team, and should not try. Players tell each
other and tell the host; the host decides who a correct answer belongs to. This
is the same trust model as سين جيم — the host is the referee, the app keeps the
record — and it removes a whole category of setup friction. A player types a name
and nothing else.

The consequence: the buzzer answers *who was fastest*, not *which team was
fastest*. That is enough, because the host is looking at the room.

---

## 3. Joining

Two QR codes on the main screen. Both encode short URLs.

| | Purpose | Lifetime |
| --- | --- | --- |
| **Player QR** | `…/j/<room-code>` — name + buzzer | Stays up all game so latecomers can join |
| **Host QR** | `…/h/<host-token>` — questions and answers | **Burns on first use** |

The host QR is a link to the answers, and it is displayed on a screen the whole
room can photograph. So it is single-use: the first device to open it claims the
host role and the token stops working for everyone else. If the host's phone dies
mid-game, the main screen can mint a fresh token — a deliberate, visible action,
not a silent second door.

Players never authenticate and never touch the database. They hold a name and a
button; everything they see arrives over the room's realtime channel. Only your
account and the claimed host device can read questions and answers.

This closes a note left in the schema on day one:

> *…questions are readable, which means a determined player could read answers
> from the network tab; that is acceptable for same-screen play … and must be
> revisited before online rooms ship.*

Online rooms are now shipping, and the answer is that player phones get no
database access at all.

---

## 4. The buzzer

This is the part most likely to be *almost* right, and almost right is worthless
here — a buzzer people argue about is worse than no buzzer.

**The problem.** "Fastest to press" is not "first packet to arrive." Ranking by
arrival time ranks phones by network quality. On one home wifi that is a 5–30 ms
spread and usually harmless; the moment somebody is on cellular, or their phone
is busy, they lose races they actually won. Human reaction differences are often
smaller than that spread.

**The fix.** Each phone estimates its offset from the room clock when it joins:
a handful of round trips, keep the sample with the lowest round-trip time, halve
it. Then a press carries the phone's *corrected* timestamp, not its arrival time.
The main screen collects presses for a short window — 300 ms after the first one
lands — and awards the buzz to the earliest corrected timestamp in that window.

**What the room sees.** Only the winner — one name, large. Not second and third
place. The room is watching a person, not a leaderboard, and a ranked list
invites arguing about positions that never mattered. The full ordering is still
computed; it just is not shown.

**Why the main screen decides.** It is always present, it already owns the game
state, and it makes the buzzer a pure client-side computation with no server
round trip in the hot path. No Edge Function, no new service.

**Transport.** Supabase Realtime Broadcast, already in the project. One channel
per room. Presence gives the joined-player list for free.

**Failure handling.** If the window closes with no valid press, nothing happens
and the buzzers stay armed. If a phone reconnects, it re-syncs its clock before
it may buzz again. If the main screen drops, the game pauses — it is the referee,
and there is no game without it.

---

## 5. Board and win detection

Axial coordinates, `q` and `r` each 0–4, pointy-top hexagons. Neighbours are the
six offsets `(±1,0) (0,±1) (+1,−1) (−1,+1)`.

Win detection is **union-find with four virtual nodes** — `TOP`, `BOTTOM`,
`RIGHT`, `LEFT`. When a hexagon is claimed, union it with any same-colour
neighbour, and with its team's edge node if it sits on that edge. أخضر has won
when `TOP` and `BOTTOM` are connected; برتقالي when `RIGHT` and `LEFT` are.

Exact, no search, and easy to test against hand-built boards — including the
adversarial ones: a chain that looks connected but crosses a gap, a board one
hexagon from victory, and a full board (which must report exactly one winner,
never zero and never two).

### Letters

The board carries **exactly these 25**, and nothing else:

```
ا ب ت ج ح خ د ر ز س ش ص ض ط ع غ ف ق ك ل م ن ه و ي
```

Three of the alphabet's 28 are left off: **ث، ذ، ظ** — the rarest word-initially,
and the hardest to write answers for.

**أ إ آ ء are not letters on this board. They are ا.** The same goes for every
other written form: **ة → ه**, **ى → ي**, **ئ → ي**, **ؤ → و**. A hexagon never
shows a hamza form, and an answer beginning with one counts as its base letter.
This is not only a display rule — it is enforced at import, so the bank cannot
end up with a 26th pseudo-letter nobody can ever draw.

**Consequence, stated plainly:** an answer beginning with ث، ذ or ظ is unusable
content. ثعلب، ذئب، ظبي and anything like them are rejected at import with a
message naming the letter, not silently dropped. Worth knowing before anyone
writes a batch.

The 25 are a single exported constant, not a rule scattered through the code, so
if the coverage grid later shows ض or غ starving worse than ذ, swapping which
three are dropped is a one-line change.

Placement is shuffled per game; the letter *set* is fixed.

---

## 6. Schema

One `questions` table serves both games, with a discriminator and a CHECK that
keeps each game's rows structurally valid. Both games then share one
`seen_questions` history, one never-repeat guarantee, and one importer.

**This SQL has been applied to a real Postgres carrying the existing schema and
144 seeded rows, and the constraints were tested from both sides.**

```sql
alter table public.questions
  add column game text not null default 'seen-jeem'
    check (game in ('seen-jeem', 'huroof')),
  add column answer_letter text;

-- حروف rows have no category and no level; سين جيم rows have both.
alter table public.questions
  alter column category_id drop not null,
  alter column level       drop not null;

alter table public.questions
  add constraint questions_shape check (
    case game
      when 'seen-jeem' then category_id is not null
                        and level is not null
                        and answer_letter is null
      when 'huroof'    then category_id is null
                        and level is null
                        and answer_letter is not null
    end
  );

create index questions_letter_idx
  on public.questions (answer_letter)
  where is_active and game = 'huroof';

-- The existing duplicate guard is on (category_id, md5(text)); a NULL
-- category_id makes every row distinct, so حروف needs its own.
create unique index questions_huroof_no_duplicate_text_idx
  on public.questions (answer_letter, md5(btrim(text_ar)))
  where game = 'huroof';

alter table public.games
  add column game text not null default 'seen-jeem'
    check (game in ('seen-jeem', 'huroof')),
  alter column category_ids drop not null;

alter table public.games drop constraint games_six_categories;
alter table public.games
  add constraint games_six_categories check (
    case game
      when 'seen-jeem' then category_ids is not null and cardinality(category_ids) = 6
      when 'huroof'    then category_ids is null
    end
  );
```

> **A bug this testing caught.** My first draft of that last constraint read
> `game <> 'seen-jeem' or cardinality(category_ids) = 6`. With a NULL array,
> `cardinality(NULL)` is NULL, and a CHECK only rejects on *false* — so
> `false OR NULL` is NULL and the row sailed through. A سين جيم game could have
> been saved with no categories at all. The `is not null` clause is what fixes it.
> Worth stating plainly because the same trap is waiting in any CHECK written
> over a nullable column.

Existing rows need no backfill: the `default 'seen-jeem'` tags all 144 of them
correctly on the way in.

### Rooms

```sql
create table public.rooms (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,
  code          text not null unique,          -- short, public, in the player QR
  host_token    text not null unique,          -- long, secret, single-use
  host_claimed  boolean not null default false,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '6 hours'
);
```

Claiming the host role is an RPC that flips `host_claimed` and refuses if it is
already true — one `update … where not host_claimed returning …`, so two devices
racing produce exactly one winner.

### Never-repeat, for حروف

`seen_questions` keys on `(user_id, question_id)` and needs no change. The
"player" is the **account that owns the room** — the host — because the people
holding buzzers are anonymous. So the never-repeat guarantee is per host account:
run three games at your own gathering and you will not see a repeat.

---

## 7. Authoring questions

### CSV

```csv
question,answer
ما عاصمة المغرب؟,الرباط
من أول من مشى على القمر؟,نيل أرمسترونغ
```

**No letter column.** The letter is derived from the answer — asking authors to
tag it by hand is how a bank ends up quietly mis-filed. An optional third column
`letter` overrides the derived value for the rare ambiguous case.

### Deriving the letter

Fiddly enough to deserve its own tested module. The rules, in order:

1. Strip diacritics and tatweel.
2. Strip leading quotes and punctuation.
3. Strip the definite article **ال**, unless the word is on a small exception
   list (الله، التي، الذي، الآن …) or is too short to survive it.
4. Fold the written forms: **أ إ آ ٱ ء → ا**, **ى ئ → ي**, **ؤ → و**, **ة → ه**.
5. **Check the result is one of the 25.** Anything else is an error, never a
   silent import.

Step 5 is the one that keeps the bank honest. Without it, a question whose answer
starts with ث sits in the database looking fine and can never appear on a board.

I prototyped the whole thing and ran it against **41 cases, all passing**:

| Answer | Result | Why |
| --- | --- | --- |
| الرباط | ر | article stripped |
| الف | ا | too short to strip — this is ألف, "a thousand" |
| الفلك | ف | long enough, so the article goes |
| الله | ا | exception list; not ل |
| أسد / إيران / آدم / ءامن | ا | every hamza form is ا |
| الأردن | ا | article stripped, *then* أ folds to ا |
| المملكة العربية السعودية | م | first word only |
| ثعلب / ذئب / ظبي | **rejected** | a real letter, but not on the board |
| الثلج / الذهب | **rejected** | article stripped first, then rejected |
| Paris / 12 / *(blank)* | **rejected** | not Arabic, or nothing there |

Each rejection names its reason and its row number, so a bad batch is a list to
fix rather than a wall of red.

One genuinely ambiguous case: **الياس** is either "ال + ياس" (ي) or the name
إلياس written without its hamza (ا). No rule settles that, which is exactly why
the importer shows the derived letter for every row in the preview before
anything is written, and why the override column exists.

### Admin panel

The existing importer gains a game selector. When حروف is chosen the preview
changes shape: instead of counts per point value, a **25-letter coverage grid**
showing how many questions each letter has, with the thin ones flagged.

Coverage is not cosmetic here. In سين جيم a thin category is simply not offered.
In حروف, **a missing letter means no board can be built at all** — the game
cannot start until all 25 letters have questions. The grid is the thing that
tells you when you are ready to launch.

---

## 8. What this costs

**Content is the long pole, and it is longer than سين جيم's.** 25 letters is a
hard floor just to boot the game. To stop repeats inside one evening you want
roughly 20 per letter — call it **500 questions** — and they must be spread
across letters, not piled onto م and ا.

**Code.** The platform layer carries over untouched: accounts, credits, the admin
shell, the design system, replay, history. New: the realtime room, the clock-sync
buzzer, three new screens (main/host/player), the hex board, union-find, letter
derivation, and the schema migration above. Realistically several times the size
of the سين جيم board work — the room is the expensive part, not the game.

**Price.** One credit per game, the same as سين جيم. The counter beside the
account button is game-agnostic, so nothing in the billing seam changes: `can_play()`
is asked the same question whichever game is starting.

**Free tier.** Supabase Realtime allows 200 concurrent connections and 2M
messages a month. A room of ten people is about a dozen connections and a few
hundred messages a game. Not a constraint at this stage.

---

## 9. Do the rename at the same time

`LIVE_GAMES` was built for exactly this moment, and it will work. But
`/seen-jeem/*` in the URLs, the `seen-jeem` folder, and the `seen-jeem`
localStorage namespace all start to read wrong once there are two games and the
brand is فطنة.

Renaming is cheap today and gets steadily more expensive: once players have saved
games in the wild, changing the storage namespace strands them. I would fold it
into this work rather than schedule it separately.

---

## 10. Suggested phasing

Each phase is playable or verifiable on its own, so nothing is built on a guess.

1. **Board and rules, one screen.** Hex grid, union-find, turn order, host taps
   everything. No phones, no realtime. Proves the game is fun before any
   infrastructure exists.
2. **Schema and importer.** The migration, letter derivation with its tests, the
   coverage grid. Now questions can be loaded.
3. **The room.** QR codes, join flow, presence, the host phone. Buzzer is naive
   arrival-order at this stage.
4. **The fair buzzer.** Clock sync and the adjudication window. Split out
   deliberately — it is the piece worth measuring rather than assuming, and it
   can be tested against simulated latency.
5. **Polish.** Reconnection, host hand-off, the إعادة control, replay.

---

## 11. Open questions

- What happens if the room **empties mid-game** — every phone gone? Pause and
  keep the board, or end it?
