-- ============================================================
-- Local-only test harness.
--
-- Supabase provides the `auth` schema, auth.users and auth.uid().
-- A bare Postgres does not, so this file stubs just enough of them
-- to run the migrations and exercise the RPCs offline.
--
-- NEVER run this against a Supabase project.
-- ============================================================

create schema if not exists auth;

create table if not exists auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text unique,
  raw_user_meta_data  jsonb default '{}'::jsonb,
  created_at          timestamptz default now()
);

-- Stand-in for Supabase's request-scoped auth.uid().
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('test.user_id', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role;
  end if;
end
$$;

-- Supabase grants these to `authenticated` as part of project setup;
-- reproduce them so RLS policies calling auth.uid() behave the same
-- here as they do in production.
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;

-- Needed by the RLS tests, which materialise results while holding
-- the `authenticated` role.
do $$
begin
  execute format('grant temporary on database %I to authenticated', current_database());
end
$$;

-- ── storage ─────────────────────────────────────────────────
--
-- Supabase provides the `storage` schema, its buckets/objects tables and
-- the RLS on them. A bare Postgres does not, so this stubs just enough
-- shape for the bucket migration to apply and for its policies to be
-- checked offline.
--
-- It is NOT a working object store: nothing is uploaded here, and the
-- tests that matter about media are about the URLs in `questions`, which
-- is ordinary SQL. What this buys is that the migration runs in the suite
-- instead of being a file nobody can execute until it reaches production.

create schema if not exists storage;

create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean not null default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz not null default now()
);

create table if not exists storage.objects (
  id          uuid primary key default gen_random_uuid(),
  bucket_id   text references storage.buckets (id),
  name        text,
  owner       uuid,
  metadata    jsonb,
  created_at  timestamptz not null default now()
);

alter table storage.objects enable row level security;

grant usage on schema storage to authenticated, anon, service_role;
grant select on storage.buckets to authenticated, anon, service_role;
grant select, insert, update, delete on storage.objects
  to authenticated, anon, service_role;
