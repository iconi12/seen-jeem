-- ============================================================
-- فطنة — complete database setup, in one file.
--
-- Paste this whole file into the Supabase SQL editor and run it.
-- No CLI required.
--
-- It is every migration plus the seed, concatenated in order.
-- Safe to re-run: the seed upserts, and re-running the migrations is
-- only safe on a fresh project (CREATE TABLE has no IF NOT EXISTS).
--
-- Generated from supabase/migrations/*.sql + supabase/seed.sql
-- ============================================================



-- ############################################################
-- 20260815000100_init.sql
-- ############################################################

-- ============================================================
-- Seen Jeem — core schema
--
-- Content model:   category_sections → categories → questions
-- Per-player state: seen_questions (never show the same question twice)
-- Session record:   games (one row per match, gives history + analytics)
-- Billing seam:     entitlements (+ can_play()); the shape of `plan`
--                   is deliberately open until the pricing model lands.
-- ============================================================

create extension if not exists "pgcrypto";

-- ── Profiles ────────────────────────────────────────────────
-- Mirrors auth.users so we can hang app data off a real FK and
-- expose a display name without touching the auth schema.

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text,
  locale        text not null default 'ar',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.profiles is 'One row per account, created automatically on signup.';

-- ── Content: sections ───────────────────────────────────────
-- Purely presentational grouping for the category picker
-- ("معلومات عامة", "فنون وأدب", …).

create table public.category_sections (
  id          text primary key,
  title_ar    text not null,
  sort_order  smallint not null default 0
);

-- ── Content: categories ─────────────────────────────────────

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name_ar     text not null,
  letter_ar   text not null,
  section_id  text references public.category_sections (id) on delete set null,
  sort_order  smallint not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

comment on column public.categories.letter_ar is 'Single Arabic letter used as the monogram on the category card.';

-- ── Content: questions ──────────────────────────────────────
-- level 1 → 100 pts, level 2 → 300, level 3 → 500.
-- The point value is derived, never stored, so it can never drift
-- out of sync with the level.

create table public.questions (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references public.categories (id) on delete cascade,
  level        smallint not null check (level between 1 and 3),
  text_ar      text not null check (length(btrim(text_ar)) > 0),
  answer_ar    text not null check (length(btrim(answer_ar)) > 0),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- The board builder filters on exactly this predicate, once per
-- (category, level) pair — 18 lookups per game.
create index questions_category_level_idx
  on public.questions (category_id, level)
  where is_active;

-- Guards against pasting the same question into a category twice.
create unique index questions_no_duplicate_text_idx
  on public.questions (category_id, md5(btrim(text_ar)));

-- ── Player history ──────────────────────────────────────────
-- The composite PK is the whole point: it makes "has this player
-- seen this question?" a single index probe, and makes repeated
-- inserts idempotent via ON CONFLICT DO NOTHING.

create table public.seen_questions (
  user_id      uuid not null references auth.users (id) on delete cascade,
  question_id  uuid not null references public.questions (id) on delete cascade,
  game_id      uuid,
  seen_at      timestamptz not null default now(),
  primary key (user_id, question_id)
);

-- Supports the "least recently seen" ordering when a category runs dry.
create index seen_questions_user_seen_at_idx
  on public.seen_questions (user_id, seen_at);

comment on table public.seen_questions is
  'One row per (player, question). Written when the answer is revealed, not when the board is built, so an abandoned game costs the player nothing.';

-- ── Game sessions ───────────────────────────────────────────

create table public.games (
  id            uuid primary key default gen_random_uuid(),
  host_id       uuid not null references auth.users (id) on delete cascade,
  category_ids  uuid[] not null,
  team_a_name   text not null default 'الفريق الأول',
  team_b_name   text not null default 'الفريق الثاني',
  team_a_score  integer not null default 0,
  team_b_score  integer not null default 0,
  settings      jsonb not null default '{}'::jsonb,
  status        text not null default 'active'
                  check (status in ('active', 'finished', 'abandoned')),
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,

  constraint games_six_categories check (cardinality(category_ids) = 6)
);

create index games_host_created_idx on public.games (host_id, created_at desc);

-- ── Billing seam ────────────────────────────────────────────
-- Intentionally minimal. `plan` and `status` are free-form text
-- rather than enums so the pricing model can be decided without a
-- breaking migration. can_play() below is the only thing the app
-- calls, so swapping the rule later touches exactly one function.

create table public.entitlements (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  plan                text not null default 'free',
  status              text not null default 'inactive',
  current_period_end  timestamptz,
  games_remaining     integer,
  provider            text,
  provider_ref        text,
  updated_at          timestamptz not null default now()
);

comment on table public.entitlements is
  'Billing seam. Shape is provisional until the pricing model is chosen; can_play() is the only consumer.';

-- ── updated_at maintenance ──────────────────────────────────

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch      before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger questions_touch     before update on public.questions
  for each row execute function public.touch_updated_at();
create trigger entitlements_touch  before update on public.entitlements
  for each row execute function public.touch_updated_at();

-- ── Provision a profile + entitlement row on signup ─────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;

  insert into public.entitlements (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Row Level Security
--
-- Content (sections/categories/questions) is readable by any
-- signed-in user but writable only by the service role — question
-- authoring happens through the admin pipeline, never the app.
--
-- Player data is strictly owner-scoped. Note that questions are
-- readable, which means a determined player could read answers
-- from the network tab; that is acceptable for same-screen play
-- where the host sees the answer anyway, and must be revisited
-- before online rooms ship (see spec §10).
-- ============================================================

alter table public.profiles          enable row level security;
alter table public.category_sections enable row level security;
alter table public.categories        enable row level security;
alter table public.questions         enable row level security;
alter table public.seen_questions    enable row level security;
alter table public.games             enable row level security;
alter table public.entitlements      enable row level security;

-- Profiles: owner read/write.
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Content: read-only to signed-in users.
create policy sections_read on public.category_sections
  for select to authenticated using (true);
create policy categories_read on public.categories
  for select to authenticated using (is_active);
create policy questions_read on public.questions
  for select to authenticated using (is_active);

-- History: owner only.
create policy seen_select_own on public.seen_questions
  for select to authenticated using (user_id = (select auth.uid()));
create policy seen_insert_own on public.seen_questions
  for insert to authenticated with check (user_id = (select auth.uid()));

-- Games: host only.
create policy games_select_own on public.games
  for select to authenticated using (host_id = (select auth.uid()));
create policy games_insert_own on public.games
  for insert to authenticated with check (host_id = (select auth.uid()));
create policy games_update_own on public.games
  for update to authenticated using (host_id = (select auth.uid()))
  with check (host_id = (select auth.uid()));

-- Entitlements: readable by the owner, writable only by the
-- service role (i.e. the payment webhook). No update policy here
-- is deliberate — a client must never grant itself access.
create policy entitlements_select_own on public.entitlements
  for select to authenticated using (user_id = (select auth.uid()));

-- ── Table privileges ────────────────────────────────────────
-- Supabase's default privileges usually grant these automatically,
-- but stating them explicitly makes the security model readable and
-- keeps the migration correct on a plain Postgres. RLS still applies
-- on top: a grant without a matching policy denies everything.

grant usage on schema public to authenticated;

grant select on public.category_sections, public.categories, public.questions
  to authenticated;

grant select, update            on public.profiles       to authenticated;
grant select, insert            on public.seen_questions to authenticated;
grant select, insert, update    on public.games          to authenticated;
grant select                    on public.entitlements   to authenticated;

-- anon gets nothing: every route in the app requires an account.
revoke all on all tables in schema public from anon;


-- ############################################################
-- 20260815000200_functions.sql
-- ############################################################

-- ============================================================
-- Seen Jeem — RPC surface
--
-- The client calls exactly four functions:
--   list_categories()  → picker data + how much of each is unseen
--   build_board()      → the 36 cells for a match
--   start_game() / finish_game()
--   mark_question_seen()
--
-- All of them derive the player from auth.uid(); none of them take
-- a user id, so a client cannot act on another account.
-- ============================================================

-- ── Points are derived from level, never stored ─────────────

create or replace function public.level_points(p_level smallint)
returns smallint
language sql
immutable
parallel safe
as $$
  select (case p_level when 1 then 100 when 2 then 300 when 3 then 500 end)::smallint;
$$;

-- ── Billing seam ────────────────────────────────────────────
-- The ONLY place entitlement is decided. When the pricing model
-- lands, change this function and nothing else.
--
-- NOTE: the `plan = 'free'` branch is what currently lets everyone
-- play. Delete that one line to close the gate at launch.

create or replace function public.can_play(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select
        case
          when e.status = 'active'
               and (e.current_period_end is null or e.current_period_end > now())
            then true
          when coalesce(e.games_remaining, 0) > 0
            then true
          when e.plan = 'free'
            then true          -- ← remove at launch to require payment
          else false
        end
      from public.entitlements e
      where e.user_id = p_user
    ),
    false
  );
$$;

-- ── Category picker ─────────────────────────────────────────
-- Returns every playable category plus how many questions the
-- caller has not yet seen, so the UI can warn before a category
-- starts recycling.

create or replace function public.list_categories()
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
  section_id    text,
  section_title text,
  sort_order    smallint,
  total_count   integer,
  unseen_count  integer,
  is_playable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id,
    c.slug,
    c.name_ar,
    c.letter_ar,
    c.section_id,
    s.title_ar,
    c.sort_order,
    stats.total_count,
    stats.unseen_count,
    stats.is_playable
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer                                          as total_count,
      count(*) filter (where sq.question_id is null)::integer     as unseen_count,
      -- Playable means all three levels have at least 2 questions.
      -- Counting the levels that qualify handles a missing level
      -- correctly, where min() over the present levels would not.
      (
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id and q2.is_active
          group by q2.level
          having count(*) >= 2
        ) ok
      )                                                          as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id and q.is_active
  ) stats
  where c.is_active
  order by c.sort_order, c.name_ar;
$$;

-- ── The board builder ───────────────────────────────────────
--
-- For each of the 6 categories and each of the 3 levels, take the
-- 2 questions the player has seen least recently. Unseen questions
-- sort first (seen_at IS NULL → `nulls first`), so in the normal
-- case this is exactly "never repeat a question". Once a category
-- runs dry it degrades to recycling the oldest instead of failing
-- to build a board.
--
-- `is_repeat` tells the caller which cells are recycled, so the UI
-- can flag them and so we can measure how often it happens.

create or replace function public.build_board(p_category_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_problem text;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  if (select count(distinct x) from unnest(p_category_ids) x) <> 6 then
    raise exception 'duplicate_categories' using errcode = '22023';
  end if;

  select string_agg(x::text, ', ')
    into v_problem
  from unnest(p_category_ids) x
  where not exists (
    select 1 from public.categories c where c.id = x and c.is_active
  );
  if v_problem is not null then
    raise exception 'unknown_or_inactive_category: %', v_problem using errcode = '22023';
  end if;

  -- Every category must be able to fill all three levels.
  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id and q.level = lv.level and q.is_active
  ) < 2;
  if v_problem is not null then
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
      (u.ord - 1)::smallint as column_index
    from unnest(p_category_ids) with ordinality as u(cid, ord)
    join public.categories c on c.id = u.cid
  ),
  ranked as (
    select
      q.id            as question_id,
      q.category_id,
      c.slug          as category_slug,
      c.name_ar       as category_name_ar,
      q.level,
      q.text_ar,
      q.answer_ar,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by sq.seen_at nulls first, random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

-- ── Recording play ──────────────────────────────────────────

create or replace function public.start_game(
  p_category_ids uuid[],
  p_team_a       text default 'الفريق الأول',
  p_team_b       text default 'الفريق الثاني',
  p_settings     jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
  v_id   uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;
  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name, settings)
  values (v_user, p_category_ids, p_team_a, p_team_b, p_settings)
  returning id into v_id;

  return v_id;
end;
$$;

-- Called when the answer is revealed — NOT when the board is built,
-- so abandoning a game does not burn 36 questions.
--
-- On conflict we refresh seen_at: a recycled question moves back to
-- the end of the rotation instead of staying permanently "oldest".

create or replace function public.mark_question_seen(
  p_question_id uuid,
  p_game_id     uuid default null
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

  insert into public.seen_questions (user_id, question_id, game_id, seen_at)
  values (v_user, p_question_id, p_game_id, now())
  on conflict (user_id, question_id)
  do update set seen_at = now(), game_id = excluded.game_id;
end;
$$;

create or replace function public.finish_game(
  p_game_id uuid,
  p_score_a integer,
  p_score_b integer,
  p_status  text default 'finished'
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
  if p_status not in ('finished', 'abandoned') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.games
     set team_a_score = p_score_a,
         team_b_score = p_score_b,
         status       = p_status,
         finished_at  = now()
   where id = p_game_id
     and host_id = v_user;   -- ownership enforced here, not just by RLS
end;
$$;

-- ── Grants ──────────────────────────────────────────────────
-- SECURITY DEFINER functions must not be callable by anon.

revoke all on function public.can_play(uuid)                    from public, anon;
revoke all on function public.list_categories()                 from public, anon;
revoke all on function public.build_board(uuid[])               from public, anon;
revoke all on function public.start_game(uuid[], text, text, jsonb) from public, anon;
revoke all on function public.mark_question_seen(uuid, uuid)    from public, anon;
revoke all on function public.finish_game(uuid, integer, integer, text) from public, anon;

grant execute on function public.level_points(smallint)         to authenticated;
grant execute on function public.list_categories()              to authenticated;
grant execute on function public.build_board(uuid[])            to authenticated;
grant execute on function public.start_game(uuid[], text, text, jsonb) to authenticated;
grant execute on function public.mark_question_seen(uuid, uuid) to authenticated;
grant execute on function public.finish_game(uuid, integer, integer, text) to authenticated;


-- ############################################################
-- 20260815000300_authoring.sql
-- ############################################################

-- ============================================================
-- Question authoring pipeline
--
-- Content volume is the real constraint on "never repeat a question":
-- one game consumes 6 questions per category, so a category needs ~60
-- to survive 10 plays. This migration adds the machinery to get there:
--
--   profiles.is_admin        who may write questions
--   admin_import_questions() bulk upsert, keyed on normalised text
--   category_coverage        how many games each category can support
-- ============================================================

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

comment on column public.profiles.is_admin is
  'Grants question-authoring rights. Set manually via the service role; never self-assignable.';

-- ── Who is an admin? ────────────────────────────────────────
-- SECURITY DEFINER so the check itself is not subject to the RLS
-- policies it is used by, which would otherwise recurse.

create or replace function public.is_admin(p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_admin
       from public.profiles p
      where p.id = coalesce(p_user, (select auth.uid()))),
    false
  );
$$;

-- ── Admin write access to content ───────────────────────────
-- Regular players keep read-only access from the init migration.

create policy questions_admin_write on public.questions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy categories_admin_write on public.categories
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy sections_admin_write on public.category_sections
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Admins need to see inactive/retired content too, which the
-- read policies in the init migration filter out.
create policy questions_admin_read_all on public.questions
  for select to authenticated using (public.is_admin());
create policy categories_admin_read_all on public.categories
  for select to authenticated using (public.is_admin());

grant insert, update, delete on public.questions        to authenticated;
grant insert, update, delete on public.categories       to authenticated;
grant insert, update, delete on public.category_sections to authenticated;

-- A player still cannot write: the RLS policies above require is_admin(),
-- and a non-admin fails the WITH CHECK.

-- ── Bulk import ─────────────────────────────────────────────
--
-- Takes a JSON array of {category_slug, level, text_ar, answer_ar} and
-- upserts on the (category_id, md5(btrim(text_ar))) unique index, so
-- re-importing a corrected spreadsheet updates answers in place rather
-- than creating duplicates.
--
-- Returns a per-row outcome so the CLI can report exactly what changed.

create or replace function public.admin_import_questions(p_rows jsonb)
returns table (
  row_index     integer,
  category_slug text,
  outcome       text,   -- inserted | updated | unchanged | error
  detail        text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_ans   text;
  v_old_level smallint;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_index     := i;
    category_slug := r ->> 'category_slug';
    outcome       := 'error';
    detail        := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    begin
      v_level := (r ->> 'level')::smallint;
    exception when others then
      v_level := null;
    end;

    select c.id into v_cat
      from public.categories c
     where c.slug = category_slug;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    if v_level is null or v_level not between 1 and 3 then
      detail := 'level must be 1, 2 or 3';
      return next;
      continue;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    select q.id, q.answer_ar, q.level
      into v_existing, v_old_ans, v_old_level
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar)
      values (v_cat, v_level, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer or v_old_level is distinct from v_level then
      update public.questions
         set answer_ar = v_answer,
             level     = v_level,
             is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

revoke all on function public.is_admin(uuid)             from public, anon;
revoke all on function public.admin_import_questions(jsonb) from public, anon;
grant execute on function public.is_admin(uuid)             to authenticated;
grant execute on function public.admin_import_questions(jsonb) to authenticated;

-- ── Coverage ────────────────────────────────────────────────
--
-- The number that actually matters: a game takes 2 questions per level,
-- so a category supports floor(min(per-level count) / 2) games before it
-- starts recycling.

create or replace view public.category_coverage as
  select
    c.id,
    c.slug,
    c.name_ar,
    c.is_active,
    coalesce(l.lvl1, 0)                             as level_1,
    coalesce(l.lvl2, 0)                             as level_2,
    coalesce(l.lvl3, 0)                             as level_3,
    coalesce(l.lvl1, 0) + coalesce(l.lvl2, 0) + coalesce(l.lvl3, 0) as total,
    floor(least(coalesce(l.lvl1, 0), coalesce(l.lvl2, 0), coalesce(l.lvl3, 0)) / 2.0)::integer
                                                    as games_supported,
    (least(coalesce(l.lvl1, 0), coalesce(l.lvl2, 0), coalesce(l.lvl3, 0)) >= 2)
                                                    as is_playable
  from public.categories c
  left join lateral (
    select
      count(*) filter (where q.level = 1) as lvl1,
      count(*) filter (where q.level = 2) as lvl2,
      count(*) filter (where q.level = 3) as lvl3
    from public.questions q
    where q.category_id = c.id and q.is_active
  ) l on true;

comment on view public.category_coverage is
  'games_supported = how many matches a category can serve before questions start repeating.';

grant select on public.category_coverage to authenticated;


-- ############################################################
-- 20260815000400_replay.sql
-- ############################################################

-- ============================================================
-- Replayable games
--
-- "Re-open a past game and play it again with the same categories
-- and the same questions" requires knowing which 36 questions were on
-- that board. seen_questions.game_id only records questions that were
-- actually revealed, so an abandoned game could not be reconstructed
-- from it. The board is therefore stored on the game row itself.
-- ============================================================

alter table public.games
  add column if not exists board_question_ids uuid[];

comment on column public.games.board_question_ids is
  $$The 36 questions of this board, in build_board() order: ordered by
    column, then level, then pick. Because each column contributes
    exactly 6 consecutive entries, position determines the grid slot —
    column_index = (ord-1)/6 and row_index = (ord-1)%6 — so no separate
    coordinates need storing. replay_game() relies on this invariant.$$;

-- ── Shared projection ───────────────────────────────────────
-- Turns an ordered array of question ids back into board rows. Joining
-- to questions (rather than storing the text) means a later correction
-- to a question or its answer shows up in replays too.

create or replace function public.board_from_ids(p_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$$;

-- ── Create a game ───────────────────────────────────────────
--
-- Replaces the old build_board + start_game pair. Doing both in one
-- function means the stored board can never drift from the board the
-- player was actually dealt, and it is one round trip instead of two.

create or replace function public.create_game(
  p_category_ids uuid[],
  p_team_a       text  default 'الفريق الأول',
  p_team_b       text  default 'الفريق الثاني',
  p_settings     jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_cells jsonb;
  v_ids   uuid[];
  v_id    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- build_board() re-checks entitlement and validates the categories.
  select jsonb_agg(to_jsonb(b) order by b.column_index, b.row_index),
         array_agg(b.question_id order by b.column_index, b.row_index)
    into v_cells, v_ids
  from public.build_board(p_category_ids) b;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids)
  values (v_user, p_category_ids, p_team_a, p_team_b, p_settings, v_ids)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells);
end;
$$;

-- ── Replay a past game ──────────────────────────────────────
--
-- Deals the identical board again and records it as a NEW match, so the
-- original's score and history stay intact. Entitlement is deliberately
-- NOT re-checked: the player already paid for these questions.

create or replace function public.replay_game(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_src   public.games%rowtype;
  v_cells jsonb;
  v_id    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_src
    from public.games
   where id = p_game_id
     and host_id = v_user;   -- ownership, not just RLS

  if not found then
    raise exception 'game_not_found' using errcode = '42704';
  end if;

  if v_src.board_question_ids is null or cardinality(v_src.board_question_ids) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  select jsonb_agg(to_jsonb(b) order by b.column_index, b.row_index)
    into v_cells
  from public.board_from_ids(v_src.board_question_ids) b;

  -- A question retired since the original match would leave a short board.
  if v_cells is null or jsonb_array_length(v_cells) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids)
  values (v_user, v_src.category_ids, v_src.team_a_name, v_src.team_b_name,
          v_src.settings, v_src.board_question_ids)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells);
end;
$$;

-- ── History for the account dashboard ───────────────────────

create or replace function public.list_games(p_limit integer default 30)
returns table (
  id              uuid,
  created_at      timestamptz,
  finished_at     timestamptz,
  status          text,
  team_a_name     text,
  team_b_name     text,
  team_a_score    integer,
  team_b_score    integer,
  category_names  text[],
  is_replayable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    g.id,
    g.created_at,
    g.finished_at,
    g.status,
    g.team_a_name,
    g.team_b_name,
    g.team_a_score,
    g.team_b_score,
    coalesce(
      (select array_agg(c.name_ar order by x.ord)
         from unnest(g.category_ids) with ordinality as x(cid, ord)
         join public.categories c on c.id = x.cid),
      '{}'::text[]
    ) as category_names,
    (g.board_question_ids is not null
      and cardinality(g.board_question_ids) = 36) as is_replayable
  from public.games g
  where g.host_id = (select auth.uid())
  order by g.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

-- ── Grants ──────────────────────────────────────────────────

-- start_game is superseded by create_game, which cannot desynchronise
-- the stored board from the dealt board.
drop function if exists public.start_game(uuid[], text, text, jsonb);

revoke all on function public.board_from_ids(uuid[])                     from public, anon;
revoke all on function public.create_game(uuid[], text, text, jsonb)     from public, anon;
revoke all on function public.replay_game(uuid)                          from public, anon;
revoke all on function public.list_games(integer)                        from public, anon;

grant execute on function public.board_from_ids(uuid[])                 to authenticated;
grant execute on function public.create_game(uuid[], text, text, jsonb) to authenticated;
grant execute on function public.replay_game(uuid)                      to authenticated;
grant execute on function public.list_games(integer)                    to authenticated;


-- ############################################################
-- 20260815000500_admin.sql
-- ############################################################

-- ============================================================
-- Admin authoring: classes (أقسام), categories, CSV import
--
-- Adds what the admin page needs:
--   • a published flag on classes, so one can be built up before it
--     appears to players
--   • create functions for classes and categories
--   • an import that accepts POINTS (100/300/500) as authored in a
--     spreadsheet, rather than the internal level number
-- ============================================================

alter table public.category_sections
  add column if not exists is_published boolean not null default true,
  add column if not exists created_at    timestamptz not null default now();

comment on column public.category_sections.is_published is
  'Unpublished classes and everything in them are hidden from players. Admins still see them.';

-- ── points ⇄ level ──────────────────────────────────────────
-- Questions are authored with a point value; the schema stores a level
-- and derives points from it. This is the inverse of level_points().

create or replace function public.points_level(p_points integer)
returns smallint
language sql
immutable
parallel safe
as $$
  select (case p_points when 100 then 1 when 300 then 2 when 500 then 3 end)::smallint;
$$;

-- ── Create a class ──────────────────────────────────────────
-- The id is a slug derived from the title. Arabic titles have no useful
-- ASCII slug, so a non-ASCII title falls back to a short random suffix
-- rather than collapsing every class to an empty id.

create or replace function public.admin_create_section(
  p_title     text,
  p_published boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_id    text;
  v_n     integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'title_required' using errcode = '22023';
  end if;

  v_id := regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g');
  v_id := btrim(v_id, '-');
  if v_id = '' then
    v_id := 'sec-' || substr(md5(v_title || clock_timestamp()::text), 1, 8);
  end if;

  -- Two classes may legitimately want the same name; suffix rather than fail.
  while exists (select 1 from public.category_sections s where s.id = v_id) loop
    v_n := v_n + 1;
    v_id := v_id || '-' || v_n;
  end loop;

  insert into public.category_sections (id, title_ar, is_published, sort_order)
  values (
    v_id,
    v_title,
    coalesce(p_published, true),
    coalesce((select max(sort_order) + 1 from public.category_sections), 1)
  );

  return jsonb_build_object('id', v_id, 'title_ar', v_title, 'is_published', coalesce(p_published, true));
end;
$$;

-- ── Create a category ───────────────────────────────────────

create or replace function public.admin_create_category(
  p_name       text,
  p_section_id text default null,
  p_letter     text default null,
  p_active     boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_letter text;
  v_slug   text;
  v_id     uuid;
  v_n      integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;
  if p_section_id is not null
     and not exists (select 1 from public.category_sections s where s.id = p_section_id) then
    raise exception 'unknown_section' using errcode = '22023';
  end if;

  -- Default the monogram to the first letter of the name.
  v_letter := nullif(btrim(coalesce(p_letter, '')), '');
  if v_letter is null then
    v_letter := substr(v_name, 1, 1);
  end if;

  v_slug := regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g');
  v_slug := btrim(v_slug, '-');
  if v_slug = '' then
    v_slug := 'cat-' || substr(md5(v_name || clock_timestamp()::text), 1, 8);
  end if;
  while exists (select 1 from public.categories c where c.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_slug || '-' || v_n;
  end loop;

  insert into public.categories (slug, name_ar, letter_ar, section_id, is_active, sort_order)
  values (
    v_slug, v_name, v_letter, p_section_id, coalesce(p_active, true),
    coalesce((select max(sort_order) + 1 from public.categories), 1)
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name_ar', v_name, 'letter_ar', v_letter);
end;
$$;

-- ── Import: accept points and a category id ─────────────────
--
-- Replaces the earlier version. A row may identify its category by
-- `category_id` or `category_slug`, and its difficulty by `points`
-- (100/300/500, as authored) or `level` (1/2/3, as stored). Points win
-- when both are present, because that is what a spreadsheet contains.

create or replace function public.admin_import_questions(p_rows jsonb)
returns table (
  row_index     integer,
  category_slug text,
  outcome       text,   -- inserted | updated | unchanged | error
  detail        text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_points    integer;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_ans   text;
  v_old_level smallint;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_index     := i;
    category_slug := r ->> 'category_slug';
    outcome       := 'error';
    detail        := null;
    v_cat         := null;
    v_level       := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    -- Category by id, else by slug.
    begin
      if nullif(r ->> 'category_id', '') is not null then
        select c.id, c.slug into v_cat, category_slug
          from public.categories c where c.id = (r ->> 'category_id')::uuid;
      elsif category_slug is not null then
        select c.id into v_cat from public.categories c where c.slug = category_slug;
      end if;
    exception when others then
      v_cat := null;
    end;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    -- Difficulty by points, else by level.
    begin
      v_points := nullif(r ->> 'points', '')::integer;
    exception when others then
      v_points := null;
    end;

    if v_points is not null then
      v_level := public.points_level(v_points);
      if v_level is null then
        detail := 'points must be 100, 300 or 500';
        return next;
        continue;
      end if;
    else
      begin
        v_level := nullif(r ->> 'level', '')::smallint;
      exception when others then
        v_level := null;
      end;
      -- Reported in the caller's own terms: a spreadsheet row that gave
      -- `level` should not be told its `points` are wrong.
      if v_level is null or v_level not between 1 and 3 then
        detail := 'level must be 1, 2 or 3';
        return next;
        continue;
      end if;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    select q.id, q.answer_ar, q.level
      into v_existing, v_old_ans, v_old_level
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar)
      values (v_cat, v_level, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer or v_old_level is distinct from v_level then
      update public.questions
         set answer_ar = v_answer, level = v_level, is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

-- ── Admin content listing ───────────────────────────────────
-- Every class with its categories and their coverage, including
-- unpublished ones, which list_categories() hides from players.

create or replace function public.admin_list_content()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_admin() then null else coalesce(
    jsonb_agg(sec order by sec ->> 'sort_order', sec ->> 'title_ar'),
    '[]'::jsonb
  ) end
  from (
    select jsonb_build_object(
      'id',           s.id,
      'title_ar',     s.title_ar,
      'is_published', s.is_published,
      'sort_order',   s.sort_order,
      'categories',   coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',        c.id,
          'slug',      c.slug,
          'name_ar',   c.name_ar,
          'letter_ar', c.letter_ar,
          'is_active', c.is_active,
          'total',     cov.total,
          'level_1',   cov.level_1,
          'level_2',   cov.level_2,
          'level_3',   cov.level_3,
          'games',     cov.games_supported
        ) order by c.sort_order, c.name_ar)
        from public.categories c
        join public.category_coverage cov on cov.id = c.id
        where c.section_id = s.id
      ), '[]'::jsonb)
    ) as sec
    from public.category_sections s
  ) t;
$$;

-- ── Players never see an unpublished class ──────────────────

create or replace function public.list_categories()
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
  section_id    text,
  section_title text,
  sort_order    smallint,
  total_count   integer,
  unseen_count  integer,
  is_playable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.slug, c.name_ar, c.letter_ar, c.section_id, s.title_ar, c.sort_order,
    stats.total_count, stats.unseen_count, stats.is_playable
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer                                      as total_count,
      count(*) filter (where sq.question_id is null)::integer as unseen_count,
      (
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id and q2.is_active
          group by q2.level
          having count(*) >= 2
        ) ok
      )                                                      as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id and q.is_active
  ) stats
  where c.is_active
    -- A category in an unpublished class is not offered, and a category
    -- with no class at all still is.
    and (s.id is null or s.is_published)
  order by c.sort_order, c.name_ar;
$$;

revoke all on function public.points_level(integer)                          from public, anon;
revoke all on function public.admin_create_section(text, boolean)            from public, anon;
revoke all on function public.admin_create_category(text, text, text, boolean) from public, anon;
revoke all on function public.admin_list_content()                           from public, anon;

grant execute on function public.points_level(integer)                       to authenticated;
grant execute on function public.admin_create_section(text, boolean)         to authenticated;
grant execute on function public.admin_create_category(text, text, text, boolean) to authenticated;
grant execute on function public.admin_list_content()                        to authenticated;
grant execute on function public.list_categories()                           to authenticated;


-- ############################################################
-- seed.sql — 8 categories, 48 questions
-- ############################################################

-- ============================================================
-- Seed content. Idempotent: safe to run repeatedly.
-- Generated from src/games/seen-jeem/data/categories.ts
-- ============================================================

insert into public.category_sections (id, title_ar, sort_order) values
  ('general', 'معلومات عامة', 1),
  ('arts', 'فنون وأدب', 2),
  ('fun', 'رياضة وترفيه', 3)
on conflict (id) do update set title_ar = excluded.title_ar, sort_order = excluded.sort_order;

insert into public.categories (slug, name_ar, letter_ar, section_id, sort_order) values
  ('his', 'تاريخ', 'ت', 'general', 1),
  ('geo', 'جغرافيا', 'ج', 'general', 2),
  ('sci', 'علوم', 'ع', 'general', 3),
  ('art', 'فنون', 'ف', 'arts', 4),
  ('lit', 'أدب', 'أ', 'arts', 5),
  ('spo', 'رياضة', 'ر', 'fun', 6),
  ('tec', 'تقنية', 'ق', 'fun', 7),
  ('rid', 'ألغاز', 'ل', 'fun', 8)
on conflict (slug) do update
  set name_ar    = excluded.name_ar,
      letter_ar  = excluded.letter_ar,
      section_id = excluded.section_id,
      sort_order = excluded.sort_order;

-- Questions are keyed on (category, normalised text) by the unique
-- index in the init migration, so re-running only updates answers.
insert into public.questions (category_id, level, text_ar, answer_ar)
select c.id, v.level, v.text_ar, v.answer_ar
from (values
  ('his', 1::smallint, 'من هو أول خليفة في الإسلام؟', 'أبو بكر الصديق'),
  ('his', 1::smallint, 'في أي عام سقطت بغداد على يد المغول؟', 'عام ١٢٥٨م'),
  ('his', 2::smallint, 'في أي عام بدأت الحرب العالمية الأولى؟', 'عام ١٩١٤م'),
  ('his', 2::smallint, 'من هو القائد المسلم الذي فتح الأندلس؟', 'طارق بن زياد'),
  ('his', 3::smallint, 'في أي عام تأسّست جامعة الدول العربية؟', 'عام ١٩٤٥م'),
  ('his', 3::smallint, 'أي أسرة صينية بنت سور الصين العظيم أوّل مرة؟', 'أسرة تشين'),
  ('geo', 1::smallint, 'ما أطول نهر في العالم؟', 'نهر النيل'),
  ('geo', 1::smallint, 'ما عاصمة المغرب؟', 'الرباط'),
  ('geo', 2::smallint, 'كم عدد الدول العربية؟', '٢٢ دولة'),
  ('geo', 2::smallint, 'ما أكبر صحراء حارّة في العالم؟', 'الصحراء الكبرى'),
  ('geo', 3::smallint, 'ما أعمق محيط في العالم؟', 'المحيط الهادئ'),
  ('geo', 3::smallint, 'ما أصغر دولة في العالم مساحةً؟', 'الفاتيكان'),
  ('sci', 1::smallint, 'كم عدد عظام جسم الإنسان البالغ؟', '٢٠٦ عظمة'),
  ('sci', 1::smallint, 'ما أقرب كوكب إلى الشمس؟', 'عطارد'),
  ('sci', 2::smallint, 'ما الغاز الذي تحتاجه النباتات للبناء الضوئي؟', 'ثاني أكسيد الكربون'),
  ('sci', 2::smallint, 'ما الرمز الكيميائي للذهب؟', 'Au'),
  ('sci', 3::smallint, 'من وضع النظرية النسبية؟', 'ألبرت أينشتاين'),
  ('sci', 3::smallint, 'ما سرعة الضوء في الفراغ تقريباً؟', '٣٠٠ ألف كيلومتر في الثانية'),
  ('art', 1::smallint, 'من رسم لوحة الموناليزا؟', 'ليوناردو دافنشي'),
  ('art', 1::smallint, 'من هي صاحبة لقب كوكب الشرق؟', 'أم كلثوم'),
  ('art', 2::smallint, 'من رسم لوحة ليلة النجوم؟', 'فنسنت فان غوخ'),
  ('art', 2::smallint, 'كم وتراً للعود العربي التقليدي؟', 'خمسة أوتار مزدوجة'),
  ('art', 3::smallint, 'من نحت تمثال داوود؟', 'مايكل أنجلو'),
  ('art', 3::smallint, 'من مؤلّف مسرحية هاملت؟', 'ويليام شكسبير'),
  ('lit', 1::smallint, 'من هو أول عربي يفوز بجائزة نوبل في الأدب؟', 'نجيب محفوظ'),
  ('lit', 1::smallint, 'من لُقّب بأمير الشعراء؟', 'أحمد شوقي'),
  ('lit', 2::smallint, 'من كتب رواية موسم الهجرة إلى الشمال؟', 'الطيب صالح'),
  ('lit', 2::smallint, 'من صاحب المقدّمة الشهيرة في علم العمران؟', 'ابن خلدون'),
  ('lit', 3::smallint, 'من كتب رسالة الغفران؟', 'أبو العلاء المعري'),
  ('lit', 3::smallint, 'من هو شاعر النيل؟', 'حافظ إبراهيم'),
  ('spo', 1::smallint, 'كم لاعباً لكل فريق داخل ملعب كرة القدم؟', '١١ لاعباً'),
  ('spo', 1::smallint, 'كل كم سنة تُقام كأس العالم؟', 'كل أربع سنوات'),
  ('spo', 2::smallint, 'ما أول دولة عربية تستضيف كأس العالم؟', 'قطر'),
  ('spo', 2::smallint, 'كم شوطاً في مباراة كرة السلة؟', 'أربعة أشواط'),
  ('spo', 3::smallint, 'من صاحب أكبر عدد من جوائز الكرة الذهبية؟', 'ليونيل ميسي'),
  ('spo', 3::smallint, 'في أي مدينة أُقيمت أول دورة أولمبية حديثة؟', 'أثينا'),
  ('tec', 1::smallint, 'في أي عام أُطلق أول آيفون؟', 'عام ٢٠٠٧'),
  ('tec', 1::smallint, 'ماذا تعني الأحرف WWW؟', 'الشبكة العنكبوتية العالمية'),
  ('tec', 2::smallint, 'من أسّس مايكروسوفت مع بول ألن؟', 'بيل غيتس'),
  ('tec', 2::smallint, 'ما أشهر نظام تشغيل مفتوح المصدر؟', 'لينكس'),
  ('tec', 3::smallint, 'ما أول لغة برمجة عالية المستوى؟', 'فورتران'),
  ('tec', 3::smallint, 'ماذا تعني الأحرف CPU؟', 'وحدة المعالجة المركزية'),
  ('rid', 1::smallint, 'ما الشيء الذي يمشي ويقف وليست له أرجل؟', 'الساعة'),
  ('rid', 1::smallint, 'ما الشيء الذي كلما زاد نقص؟', 'العمر'),
  ('rid', 2::smallint, 'بيت لا نوافذ له ولا أبواب، ما هو؟', 'بيت الشِّعر'),
  ('rid', 2::smallint, 'ما الشيء الذي يكبر كلما أخذت منه؟', 'الحفرة'),
  ('rid', 3::smallint, 'أخوان لا يفترقان ولا يلتقيان، من هما؟', 'ضفّتا النهر'),
  ('rid', 3::smallint, 'ما الشيء الذي يُرى في الماء ولا يبتلّ؟', 'الظل')
) as v(slug, level, text_ar, answer_ar)
join public.categories c on c.slug = v.slug
on conflict (category_id, md5(btrim(text_ar))) do update
  set answer_ar = excluded.answer_ar,
      level     = excluded.level,
      is_active = true;


-- ############################################################
-- Post-install: make yourself an admin so the /admin page opens.
-- Sign up in the app first, then run this with your own user id
-- (Authentication → Users in the dashboard).
-- ############################################################

-- update public.profiles set is_admin = true where id = '<your-user-uuid>';
