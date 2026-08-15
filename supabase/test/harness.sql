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
