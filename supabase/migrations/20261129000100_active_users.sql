-- ============================================================
-- Active users, and free games on the dashboard.
--
--   1. user_activity_days: one row per signed-in account per day it used
--      the site (Riyadh days), with the last moment it was seen that day.
--      The site calls touch_activity() when a signed-in page opens and
--      every few minutes while it stays open.
--   2. admin_active_users(): how many accounts are on the site now, today
--      and this month, and the averages per day and per month.
--   3. admin_dashboard(): adds matches.free — the games played as the free
--      first game (games.is_free), which the paid-only numbers leave out.
--
-- Counted: signed-in accounts, admins left out. Not counted: visitors who
-- are not signed in, and players who join a room from their phone without
-- an account — neither has an account to count.
--
-- Counting starts the day this is applied; there is no history before it.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create table if not exists public.user_activity_days (
  user_id      uuid not null references auth.users (id) on delete cascade,
  -- The day in Riyadh, where the customers are.
  day          date not null,
  last_seen_at timestamptz not null default now(),
  primary key (user_id, day)
);

comment on table public.user_activity_days is
  'One row per account per day it used the site (Riyadh days). Written by touch_activity(), read by admin_active_users().';

create index if not exists user_activity_days_day_idx on public.user_activity_days (day);
create index if not exists user_activity_days_seen_idx on public.user_activity_days (last_seen_at);

-- No policies: only the two functions below touch it.
alter table public.user_activity_days enable row level security;
revoke all on public.user_activity_days from anon, authenticated;

-- ── The site says «this account is here» ────────────────────

create or replace function public.touch_activity()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    return;
  end if;
  insert into public.user_activity_days as a (user_id, day, last_seen_at)
  values (v_user, (now() at time zone 'Asia/Riyadh')::date, now())
  on conflict (user_id, day) do update
    set last_seen_at = now()
    -- A page left open pings every few minutes; nothing closer together
    -- than a minute is worth a write.
    where a.last_seen_at < now() - interval '1 minute';
end;
$$;

revoke all on function public.touch_activity() from public, anon;
grant execute on function public.touch_activity() to authenticated;

-- ── What the admin panel shows ──────────────────────────────

create or replace function public.admin_active_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz    constant text := 'Asia/Riyadh';
  v_today date := (now() at time zone v_tz)::date;
  v_month date := date_trunc('month', (now() at time zone v_tz))::date;
  v_first date;
  -- The first month counted from its first day; months before it are partial.
  v_whole date;
  v_out   jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  -- Admin accounts are left out of every number, as on the dashboard.
  select min(a.day) into v_first
    from public.user_activity_days a
    left join public.profiles p on p.id = a.user_id
   where not coalesce(p.is_admin, false);

  v_whole := case
    when v_first is null then v_month
    when extract(day from v_first) = 1 then v_first
    else (date_trunc('month', v_first) + interval '1 month')::date
  end;

  with act as (
    select a.user_id, a.day, a.last_seen_at
      from public.user_activity_days a
      left join public.profiles p on p.id = a.user_id
     where not coalesce(p.is_admin, false)
  ),
  -- The days before today, back to thirty or to the first day counted —
  -- today is still filling up and would pull the average down.
  day_span as (
    select d::date as day
      from generate_series(
             greatest(v_today - 30, coalesce(v_first, v_today)),
             v_today - 1,
             interval '1 day') d
  ),
  per_day as (
    select s.day, count(a.user_id) as users
      from day_span s
      left join act a on a.day = s.day
     group by s.day
  ),
  -- Whole months only, back to twelve or to the first one counted from
  -- its first day.
  month_span as (
    select m::date as month
      from generate_series(
             greatest((v_month - interval '12 months')::date, v_whole),
             (v_month - interval '1 month')::date,
             interval '1 month') m
  ),
  per_month as (
    select s.month, count(distinct a.user_id) as users
      from month_span s
      left join act a on a.day >= s.month and a.day < (s.month + interval '1 month')::date
     group by s.month
  ),
  -- The last fourteen days including today, for the small chart.
  recent as (
    select d::date as day,
           (select count(*) from act a where a.day = d::date) as users
      from generate_series(v_today - 13, v_today, interval '1 day') d
  )
  select jsonb_build_object(
    'now',        (select count(*) from act a
                    where a.last_seen_at > now() - interval '5 minutes'),
    'today',      (select count(*) from act a where a.day = v_today),
    'month',      (select count(distinct a.user_id) from act a where a.day >= v_month),
    'avg_day',    (select round(avg(users), 1) from per_day),
    'days_counted', (select count(*) from per_day),
    'avg_month',  (select round(avg(users), 1) from per_month),
    'months_counted', (select count(*) from per_month),
    'since',      v_first,
    'today_date', v_today,
    'daily',      coalesce((select jsonb_agg(jsonb_build_object('day', r.day, 'users', r.users)
                                             order by r.day) from recent r), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.admin_active_users() from public, anon;
grant execute on function public.admin_active_users() to authenticated;

comment on function public.admin_active_users() is
  'Signed-in accounts on the site: now (seen in the last 5 minutes), today, this month, and the averages per whole day (last 30) and per whole month (last 12). Admins left out.';

-- ── The dashboard: free games beside the paid numbers ───────
-- As 20261111000100_dashboard_paid_only.sql, plus matches.free.

create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_out jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  with
  -- Paying customers only. An account counts once it has an order that was
  -- actually paid for — a 100% coupon order costs nothing and does not — and
  -- it is neither an admin nor a free player (the admin panel's «مجانًا»
  -- accounts). Their games are left out of every game number below.
  paying as (
    select distinct o.user_id
      from public.orders o
      left join public.profiles p on p.id = o.user_id
     where o.status = 'paid'
       and o.total > 0
       and not coalesce(p.is_admin, false)
       and not coalesce(p.is_free_player, false)
  ),
  pg_games as (
    select gg.*
      from public.games gg
     where gg.host_id in (select user_id from paying)
  ),
  -- The free first game (games.is_free), whoever played it — most of these
  -- are accounts that have not paid, which is why they are not above.
  -- Admins' own test games are still left out.
  free_games as (
    select gg.game, gg.host_id, gg.created_at
      from public.games gg
      left join public.profiles p on p.id = gg.host_id
     where gg.is_free
       and not coalesce(p.is_admin, false)
  ),
  -- One pass over games, bucketed by game and by age. The windows
  -- overlap on purpose: a game from yesterday counts in both 7 and 30.
  g as (
    select
      game,
      status,
      created_at >= now() - interval '7 days'  as in7,
      created_at >= now() - interval '30 days' as in30
    from pg_games
  ),
  totals as (
    select
      count(*)                                              as started,
      count(*) filter (where status = 'finished')            as finished,
      count(*) filter (where status = 'active')              as active,
      count(*) filter (where in7)                            as started_7,
      count(*) filter (where in30)                           as started_30
    from g
  ),
  per_game as (
    select
      game,
      count(*)                                    as started,
      count(*) filter (where status = 'finished') as finished,
      count(*) filter (where in7)                 as started_7,
      count(*) filter (where in30)                as started_30
    from g
    group by game
  ),
  -- Every category, including the ones nobody has picked — a zero here
  -- is the most actionable row on the page, and an inner join would
  -- have hidden it.
  picks as (
    select c.id, count(gg.id) as games
      from public.categories c
      left join pg_games gg
        on gg.game = 'seen-jeem' and c.id = any (gg.category_ids)
     group by c.id
  ),
  cats as (
    select
      c.id,
      c.name_ar,
      c.is_active,
      s.title_ar as section_title,
      coalesce(p.games, 0) as games,
      (select count(*) from public.questions q
        where q.category_id = c.id and q.is_active) as questions
    from public.categories c
    left join public.category_sections s on s.id = c.section_id
    left join picks p on p.id = c.id
  )
  select jsonb_build_object(
    'matches', jsonb_build_object(
      'started',    t.started,
      'finished',   t.finished,
      'active',     t.active,
      'started_7',  t.started_7,
      'started_30', t.started_30,
      'free', jsonb_build_object(
        'started',    (select count(*) from free_games),
        'started_7',  (select count(*) from free_games
                        where created_at >= now() - interval '7 days'),
        'started_30', (select count(*) from free_games
                        where created_at >= now() - interval '30 days'),
        'players',    (select count(distinct host_id) from free_games),
        'by_game',    coalesce((select jsonb_object_agg(x.game, x.n)
                                  from (select game, count(*) as n
                                          from free_games group by game) x),
                               '{}'::jsonb)
      )
    ),
    'games', coalesce((
      select jsonb_object_agg(pg.game, jsonb_build_object(
        'started',    pg.started,
        'finished',   pg.finished,
        'started_7',  pg.started_7,
        'started_30', pg.started_30
      )) from per_game pg
    ), '{}'::jsonb),
    'content', jsonb_build_object(
      'sections',           (select count(*) from public.category_sections),
      'categories',         (select count(*) from public.categories),
      'categories_active',  (select count(*) from public.categories where is_active),
      'questions',          (select count(*) from public.questions
                              where is_active and game = 'seen-jeem'),
      'questions_huroof',   (select count(*) from public.questions
                              where is_active and game = 'huroof'),
      'questions_pictured', (select count(*) from public.questions
                              where is_active and image_url is not null)
    ),
    'players', jsonb_build_object(
      'total',   (select count(*) from public.profiles),
      -- Accounts that have paid for games (admins excluded).
      'paying',  (select count(*) from paying),
      -- A paying customer who has started at least one game, ever and lately.
      'played',  (select count(distinct host_id) from pg_games),
      'played_30', (select count(distinct host_id) from pg_games
                     where created_at >= now() - interval '30 days')
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',            x.id,
               'name_ar',       x.name_ar,
               'section_title', x.section_title,
               'is_active',     x.is_active,
               'games',         x.games,
               'questions',     x.questions
             ) order by x.games desc, x.name_ar)
        from cats x
    ), '[]'::jsonb)
  )
  into v_out
  from totals t;

  return v_out;
end;
$$;

comment on function public.admin_dashboard() is
  'Every dashboard number in one document, games counted for PAYING '
  'accounts only (a paid order over 0; not an admin, not a free player). "started" is every such game row; '
  '"finished" is only those the host ended. A category is counted per BOARD '
  'it appeared on, not per question answered. matches.free counts the free '
  'first games (games.is_free) separately, admins left out.';

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;

commit;
