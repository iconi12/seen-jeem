-- ============================================================
-- حروف
--
-- One questions table serves both games. The discriminator plus a
-- CHECK keeps each game's rows structurally valid, so both games
-- share one seen_questions history, one never-repeat guarantee and
-- one importer.
--
-- The board letter is never supplied by a human. huroof_letter() is
-- IMMUTABLE so it can drive a GENERATED column: the letter is derived
-- from the answer by the database, which means it cannot be typed
-- wrong, and it follows the answer if someone later fixes a typo.
-- ============================================================

-- ── The letter rule ─────────────────────────────────────────

create or replace function public.huroof_letters()
returns text[]
language sql
immutable
as $$
  select array['ا','ب','ت','ث','ج','ح','خ','د','ذ','ر','ز','س','ش','ص','ض',
               'ط','ظ','ع','غ','ف','ق','ك','ل','م','ن','ه','و','ي'];
$$;

comment on function public.huroof_letters is
  $$The whole alphabet — 28 letters, none excluded. The board is 5×5, so a
    game shows 25 of them and picks which 25 at random; see huroof_start.
    An earlier version dropped ث ذ ظ to make the counts line up, which
    quietly made "ثعلب" an answer nobody could ever store.$$;

-- The board's own size, named once. huroof_start deals this many letters
-- and huroof_host_cell refuses a hexagon beyond it.
create or replace function public.huroof_hex_count()
returns integer
language sql
immutable
as $$ select 25; $$;

create or replace function public.huroof_letter(answer text)
returns text
language plpgsql
immutable
as $$
declare
  s     text;
  first text;
  ch    text;
begin
  if answer is null then return null; end if;

  -- Harakat, dagger alif and tatweel are decoration, never the letter.
  s := regexp_replace(answer, '[ً-ْٰـ]', '', 'g');
  s := btrim(regexp_replace(s, '^[[:space:]"''«»(){}\[\].،\-–—]+', ''));
  if s = '' then return null; end if;

  first := split_part(s, ' ', 1);

  -- Strip the definite article, unless the word is an exception or is
  -- too short to be carrying one: الفلك is ف, but الف is ألف, "a thousand".
  if s like 'ال%'
     and first not in ('الله','اللهم','التي','الذي','الذين','اللاتي','اللائي','الآن')
     and length(first) > 3
  then
    s := substr(s, 3);
  end if;

  ch := left(s, 1);

  -- Written forms that are not letters of their own.
  ch := case ch
          when 'أ' then 'ا' when 'إ' then 'ا' when 'آ' then 'ا'
          when 'ٱ' then 'ا' when 'ء' then 'ا'
          when 'ى' then 'ي' when 'ئ' then 'ي'
          when 'ؤ' then 'و'
          when 'ة' then 'ه'
          else ch
        end;

  if ch = any (public.huroof_letters()) then
    return ch;
  end if;

  -- Latin, digits, punctuation: not an Arabic letter, so not playable.
  return null;
end;
$$;

-- ── questions: one table, two games ─────────────────────────

alter table public.questions
  add column if not exists game text not null default 'seen-jeem'
    check (game in ('seen-jeem', 'huroof'));

alter table public.questions
  add column if not exists answer_letter text
    generated always as (
      case when game = 'huroof' then public.huroof_letter(answer_ar) end
    ) stored;

comment on column public.questions.answer_letter is
  $$Derived, never supplied. NULL for سين جيم rows; for حروف it is the
    hexagon the question belongs to, computed from answer_ar.$$;

-- حروف rows carry no category and no level; سين جيم rows must have both.
alter table public.questions
  alter column category_id drop not null,
  alter column level       drop not null;

alter table public.questions
  drop constraint if exists questions_shape;

alter table public.questions
  add constraint questions_shape check (
    case game
      when 'seen-jeem' then category_id is not null and level is not null
      when 'huroof'    then category_id is null and level is null
                        -- a NULL letter means the answer does not begin with
                        -- an Arabic letter at all: unusable on any board.
                        and answer_letter is not null
    end
  );

-- The board builder probes one letter at a time, 25 per game.
create index if not exists questions_letter_idx
  on public.questions (answer_letter)
  where is_active and game = 'huroof';

-- The existing duplicate guard is on (category_id, md5(text)); a NULL
-- category_id makes every row distinct, so حروف needs its own.
--
-- Keyed on the question text alone, deliberately not on (letter, text).
-- A حروف question has no category to be scoped by, so its text is its
-- identity — and since the letter is derived, including it in the key would
-- mean that fixing a typo'd answer into a different letter created a second
-- copy of the same question under the new hexagon instead of moving it.
drop index if exists public.questions_huroof_no_duplicate_text_idx;
create unique index if not exists questions_huroof_unique_text_idx
  on public.questions (md5(btrim(text_ar)))
  where game = 'huroof';

-- ── games: one row per match, either game ───────────────────

alter table public.games
  add column if not exists game text not null default 'seen-jeem'
    check (game in ('seen-jeem', 'huroof'));

alter table public.games
  add column if not exists board jsonb;

comment on column public.games.board is
  $$حروف only: the 25 hexagons in order, each {letter, question_ids}.
    Stored so the host's phone can be served its questions later, and so
    a game can be replayed with the same board.$$;

alter table public.games
  alter column category_ids drop not null;

alter table public.games drop constraint if exists games_six_categories;
alter table public.games
  add constraint games_six_categories check (
    case game
      when 'seen-jeem' then category_ids is not null
                        and cardinality(category_ids) = 6
      when 'huroof'    then category_ids is null and board is not null
    end
  );

-- ── Rooms ───────────────────────────────────────────────────
-- The host's phone has no account: it arrives from a scanned QR code.
-- The token is its only credential, so it is long, single-purpose and
-- expiring, and every anon-callable function below checks it.

create table if not exists public.huroof_rooms (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references public.games (id) on delete cascade,
  owner_id     uuid not null references auth.users (id) on delete cascade,
  code         text not null unique,
  host_token   text not null unique,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '12 hours'
);

create index if not exists huroof_rooms_game_idx on public.huroof_rooms (game_id);

alter table public.huroof_rooms enable row level security;

-- Nobody reads this table directly. The host token is a capability and
-- must never be listable; the functions below are the only way in.
drop policy if exists huroof_rooms_owner_read on public.huroof_rooms;
create policy huroof_rooms_owner_read on public.huroof_rooms
  for select to authenticated
  using (owner_id = (select auth.uid()));
