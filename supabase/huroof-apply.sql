-- ============================================================
-- فطنة — حروف: apply this whole file in the Supabase SQL editor.
--
-- Safe to run more than once. Every statement is idempotent
-- (create or replace / if not exists / drop … if exists), so
-- re-pasting it is a no-op rather than an error.
--
-- What it changes:
--   • the alphabet goes from 25 letters to all 28 — ث ذ ظ included
--   • the board still shows 25, and now picks which 25 per game
--   • answers starting with ث ذ ظ become storable
-- ============================================================

-- ─────────── 1/3  schema ───────────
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

-- ─────────── 2/3  game calls ───────────
-- ============================================================
-- حروف — the four calls the app makes.
--
--   huroof_start()       authenticated · main screen builds a board
--   huroof_host_cell()   anon + token  · host phone reads one hexagon
--   huroof_host_seen()   anon + token  · host phone records a question
--   huroof_finish()      authenticated · main screen closes the game
--
-- Only huroof_host_cell() ever returns an answer, and only to a caller
-- holding the room's host token. That is what stops the answers from
-- reaching the main screen or a player's phone.
-- ============================================================

create or replace function public.huroof_coverage()
returns table (letter text, question_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select l.letter,
         count(q.id)::integer
  from unnest(public.huroof_letters()) as l(letter)
  left join public.questions q
    on q.game = 'huroof' and q.is_active and q.answer_letter = l.letter
  group by l.letter
  order by l.letter;
$$;

-- ── Starting a game ─────────────────────────────────────────
--
-- The room code and host token are minted by the browser and handed in,
-- not generated here. That is deliberate: the QR codes have to be on
-- screen while the teams are still typing their names, and a game — with
-- its board, its row in `games` and its credit — should only exist once
-- somebody presses ابدأوا. Letting the client mint the ids keeps that as
-- one call instead of an empty-room-then-fill-it dance.
--
-- Both are checked for shape below, so a client bug cannot create a
-- one-character "token", and both are unique in the table.

drop function if exists public.huroof_start(text, text, smallint);

create or replace function public.huroof_start(
  p_code           text,
  p_host_token     text,
  p_team_a         text default 'الأخضر',
  p_team_b         text default 'البرتقالي',
  p_candidates     smallint default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_missing text[];
  v_board   jsonb;
  v_game    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  -- The alphabet the browser mints from: no 0/O or 1/I to mistype.
  if p_code is null or p_code !~ '^[A-Z2-9]{6}$' then
    raise exception 'bad_room_code' using errcode = '22023';
  end if;

  -- 22 characters of that alphabet is about 110 bits. The token is the
  -- host phone's only credential, so a short one is a real hole.
  if p_host_token is null or p_host_token !~ '^[A-Z2-9]{22,64}$' then
    raise exception 'bad_host_token' using errcode = '22023';
  end if;

  -- The alphabet has 28 letters and the board shows 25, so three may be
  -- empty without stopping a game. Fewer than 25 covered and there is no
  -- board at all — say how short, and name the empty ones, because "not
  -- enough letters" on its own sends someone hunting.
  select array_agg(c.letter order by c.letter)
    into v_missing
  from public.huroof_coverage() c
  where c.question_count = 0;

  if coalesce(array_length(public.huroof_letters(), 1), 0)
     - coalesce(array_length(v_missing, 1), 0) < public.huroof_hex_count()
  then
    raise exception 'not_enough_letters: % of % covered, empty: %',
      coalesce(array_length(public.huroof_letters(), 1), 0)
        - coalesce(array_length(v_missing, 1), 0),
      public.huroof_hex_count(),
      array_to_string(v_missing, '، ')
      using errcode = 'P0002';
  end if;

  -- Least-recently-seen first, random among equals — the same rule
  -- سين جيم uses, so a player does not meet the same question twice
  -- until the bank has been exhausted.
  with ranked as (
    select
      q.id,
      q.answer_letter,
      row_number() over (
        partition by q.answer_letter
        order by sq.seen_at nulls first, random()
      ) as pick
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
    where q.game = 'huroof' and q.is_active
  ),
  per_letter as (
    select r.answer_letter as letter,
           jsonb_agg(r.id order by r.pick) as question_ids
    from ranked r
    where r.pick <= greatest(p_candidates, 1)
    group by r.answer_letter
  ),
  -- One shuffle does two jobs: it chooses WHICH 25 of the covered letters
  -- play, and it decides where each lands. A letter with no questions never
  -- reaches here, so an empty ث simply sits the game out instead of being
  -- banned from the alphabet.
  shuffled as (
    select p.letter, p.question_ids, row_number() over (order by random()) as ord
    from per_letter p
  )
  select jsonb_agg(jsonb_build_object('letter', s.letter, 'question_ids', s.question_ids)
                   order by s.ord)
    into v_board
  from shuffled s
  where s.ord <= public.huroof_hex_count();

  insert into public.games (host_id, game, category_ids, board, team_a_name, team_b_name)
  values (v_user, 'huroof', null, v_board, p_team_a, p_team_b)
  returning id into v_game;

  begin
    insert into public.huroof_rooms (game_id, owner_id, code, host_token)
    values (v_game, v_user, p_code, p_host_token);
  exception when unique_violation then
    -- One code in 32^6 already live. The browser mints another and retries.
    raise exception 'room_code_taken' using errcode = '23505';
  end;

  -- Deliberately returns letters only. The main screen is on a wall.
  return jsonb_build_object(
    'game_id',    v_game,
    'code',       p_code,
    'host_token', p_host_token,
    'letters',    (select jsonb_agg(e -> 'letter') from jsonb_array_elements(v_board) e)
  );
end;
$$;

-- ── The host's phone ────────────────────────────────────────

create or replace function public.huroof_room_for_token(p_host_token text)
returns public.huroof_rooms
language sql
stable
security definer
set search_path = public
as $$
  select r.* from public.huroof_rooms r
  where r.host_token = p_host_token and r.expires_at > now()
  limit 1;
$$;

create or replace function public.huroof_host_cell(
  p_host_token text,
  p_hex        smallint
)
returns table (question_id uuid, text_ar text, answer_ar text, is_repeat boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_room public.huroof_rooms;
  v_ids  uuid[];
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  if p_hex < 0 or p_hex >= public.huroof_hex_count() then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  select array_agg((value #>> '{}')::uuid)
    into v_ids
  from public.games g,
       jsonb_array_elements(g.board -> p_hex -> 'question_ids')
  where g.id = v_room.game_id;

  return query
  select q.id,
         q.text_ar,
         q.answer_ar,
         (sq.seen_at is not null)
  from unnest(v_ids) with ordinality as u(qid, ord)
  join public.questions q on q.id = u.qid
  left join public.seen_questions sq
    on sq.question_id = q.id and sq.user_id = v_room.owner_id
  order by u.ord;
end;
$$;

create or replace function public.huroof_host_seen(
  p_host_token  text,
  p_question_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.huroof_rooms;
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  -- Recorded against the account that owns the room, because the people
  -- holding buzzers are anonymous. The never-repeat guarantee is
  -- therefore per host account.
  --
  -- On conflict the timestamp is refreshed, exactly as mark_question_seen
  -- does — not `do nothing`. huroof_start orders candidates by seen_at with
  -- nulls first, so a question left at its original timestamp would stay
  -- permanently near the front of the queue and come back every game once
  -- the bank had wrapped around. Refreshing sends it to the back instead.
  insert into public.seen_questions (user_id, question_id, game_id, seen_at)
  values (v_room.owner_id, p_question_id, v_room.game_id, now())
  on conflict (user_id, question_id)
  do update set seen_at = now(), game_id = excluded.game_id;
end;
$$;

-- ── Closing a game ──────────────────────────────────────────

create or replace function public.huroof_finish(
  p_game_id uuid,
  p_winner  text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.games
     set status      = 'finished',
         finished_at = now(),
         settings    = coalesce(settings, '{}'::jsonb) || jsonb_build_object('winner', p_winner)
   where id = p_game_id and host_id = v_user and game = 'huroof';

  -- The room dies with the game so a photographed QR code stops working.
  update public.huroof_rooms
     set expires_at = now()
   where game_id = p_game_id and owner_id = v_user;
end;
$$;

-- ── Grants ──────────────────────────────────────────────────
-- The two host functions are the only ones anon may call, and both
-- demand the room's host token.

revoke all on function public.huroof_letters()                          from public, anon;
revoke all on function public.huroof_hex_count()                        from public, anon;
revoke all on function public.huroof_letter(text)                       from public, anon;
revoke all on function public.huroof_coverage()                         from public, anon;
revoke all on function public.huroof_start(text, text, text, text, smallint) from public, anon;
revoke all on function public.huroof_room_for_token(text)               from public, anon, authenticated;
revoke all on function public.huroof_host_cell(text, smallint)          from public;
revoke all on function public.huroof_host_seen(text, uuid)              from public;
revoke all on function public.huroof_finish(uuid, text)                 from public, anon;

grant execute on function public.huroof_letters()                    to authenticated;
grant execute on function public.huroof_hex_count()                  to authenticated;
grant execute on function public.huroof_letter(text)                 to authenticated;
grant execute on function public.huroof_coverage()                   to authenticated;
grant execute on function public.huroof_start(text, text, text, text, smallint) to authenticated;
grant execute on function public.huroof_finish(uuid, text)           to authenticated;

grant execute on function public.huroof_host_cell(text, smallint)    to anon, authenticated;
grant execute on function public.huroof_host_seen(text, uuid)        to anon, authenticated;

-- ─────────── 3/3  admin ───────────
-- ============================================================
-- حروف — getting questions in, and seeing what is still missing.
--
-- The importer takes two columns and nothing else: the question and the
-- answer. There is no letter column and there deliberately never will be
-- one — `answer_letter` is a generated column, so the board letter is the
-- database's conclusion about the answer, not a claim a spreadsheet made
-- about it. A typo in an answer moves the question to a different hexagon
-- automatically; a typo in a letter column would have quietly filed a ب
-- word under م forever.
-- ============================================================

create or replace function public.admin_import_huroof(p_rows jsonb)
returns table (
  row_index integer,
  letter    text,
  outcome   text,   -- inserted | updated | unchanged | error
  detail    text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r          jsonb;
  i          integer := 0;
  v_text     text;
  v_answer   text;
  v_letter   text;
  v_existing uuid;
  v_old_ans  text;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i         := i + 1;
    row_index := i;
    letter    := null;
    outcome   := 'error';
    detail    := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    v_letter := public.huroof_letter(v_answer);
    letter   := v_letter;

    -- Said in full, because "row 214 failed" sends someone hunting through a
    -- spreadsheet: ث ذ ظ are off the board, and a Latin or numeric answer
    -- has no hexagon at all.
    if v_letter is null then
      detail := format('«%s» cannot be filed: its first letter is not one of the 25', v_answer);
      return next;
      continue;
    end if;

    -- Matched on the question text alone, which is exactly what
    -- questions_huroof_unique_text_idx enforces. Matching on the letter too
    -- would look like a tighter key but is the opposite: correcting an answer
    -- from الرباط to مراكش would find nothing under م and insert a second
    -- copy of the question, leaving the stale one on the ر hexagon.
    select q.id, q.answer_ar
      into v_existing, v_old_ans
      from public.questions q
     where q.game = 'huroof'
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (game, category_id, level, text_ar, answer_ar)
      values ('huroof', null, null, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer then
      update public.questions
         set answer_ar = v_answer, is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

-- ── What is still missing ───────────────────────────────────
-- The board needs all 25 letters. One empty letter and there is no game,
-- so the admin screen shows the whole grid rather than a total.

create or replace function public.admin_huroof_overview()
returns table (
  letter   text,
  total    integer,   -- every حروف question filed under this letter
  active   integer,   -- the ones a board may actually draw
  in_games integer    -- how many boards have already used one
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- Raised, not silently empty: a non-admin seeing an all-zero grid would
  -- read it as "the bank is empty" and go looking for a bug that is not there.
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  return query
  select l.letter,
         count(q.id)::integer,
         count(q.id) filter (where q.is_active)::integer,
         count(distinct sq.game_id)::integer
  from unnest(public.huroof_letters()) as l(letter)
  left join public.questions q
    on q.game = 'huroof' and q.answer_letter = l.letter
  left join public.seen_questions sq
    on sq.question_id = q.id
  group by l.letter
  order by l.letter;
end;
$$;

revoke all on function public.admin_import_huroof(jsonb)   from public, anon;
revoke all on function public.admin_huroof_overview()      from public, anon;
grant execute on function public.admin_import_huroof(jsonb) to authenticated;
grant execute on function public.admin_huroof_overview()    to authenticated;
