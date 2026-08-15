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
