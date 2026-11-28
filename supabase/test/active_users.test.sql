-- ============================================================
-- Active users, and free games on the dashboard
-- (20261129000100_active_users.sql).
--
--   supabase/test/run.sh
-- ============================================================

\set ON_ERROR_STOP on
\pset footer off

create or replace function test_assert(p_condition boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_condition then raise notice '  PASS  %', p_label;
  else raise exception 'FAIL  %', p_label;
  end if;
end $$;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'admin@test.local'),
  ('ac700000-0000-0000-0000-00000000000a', 'act-a@test.local'),
  ('ac700000-0000-0000-0000-00000000000b', 'act-b@test.local'),
  ('ac700000-0000-0000-0000-00000000000c', 'act-c@test.local')
on conflict do nothing;

delete from public.user_activity_days;
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

\echo
\echo '-- the ping -----------------------------------------------'

do $$
declare v jsonb; v_today date := (now() at time zone 'Asia/Riyadh')::date;
begin
  -- Signed out: nothing is written, and nothing breaks.
  perform set_config('test.user_id', '', false);
  perform public.touch_activity();
  perform test_assert((select count(*) from public.user_activity_days) = 0,
    'a signed-out ping writes nothing');

  perform set_config('test.user_id', 'ac700000-0000-0000-0000-00000000000a', false);
  perform public.touch_activity();
  perform public.touch_activity();
  perform test_assert(
    (select count(*) from public.user_activity_days
      where user_id = 'ac700000-0000-0000-0000-00000000000a' and day = v_today) = 1,
    'two pings in one day are one row');

  perform set_config('test.user_id', 'ac700000-0000-0000-0000-00000000000b', false);
  perform public.touch_activity();

  -- The admin's own visits are not counted.
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.touch_activity();

  v := public.admin_active_users();
  perform test_assert((v ->> 'now')::int = 2, format('two accounts are on the site now (%s)', v ->> 'now'));
  perform test_assert((v ->> 'today')::int = 2, 'and two today — the admin is left out');
  perform test_assert((v ->> 'month')::int = 2, 'and two this month');
  perform test_assert((v ->> 'days_counted')::int = 0 and (v ->> 'avg_day') is null,
    'no average per day until a whole day exists');
  perform test_assert((v ->> 'months_counted')::int = 0 and (v ->> 'avg_month') is null,
    'nor per month until a whole month exists');
  perform test_assert(jsonb_array_length(v -> 'daily') = 14
                      and (v -> 'daily' -> 13 ->> 'users')::int = 2,
    'fourteen days for the chart, today last');
end $$;

\echo
\echo '-- now means the last five minutes ------------------------'

do $$
declare v jsonb;
begin
  update public.user_activity_days set last_seen_at = now() - interval '10 minutes'
   where user_id = 'ac700000-0000-0000-0000-00000000000b';
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v := public.admin_active_users();
  perform test_assert((v ->> 'now')::int = 1 and (v ->> 'today')::int = 2,
    'an account quiet for ten minutes is not «now» but still «today»');
end $$;

\echo
\echo '-- averages over whole days and whole months --------------'

do $$
declare
  v jsonb;
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_month date := date_trunc('month', (now() at time zone 'Asia/Riyadh'))::date;
  v_prev  date := (date_trunc('month', (now() at time zone 'Asia/Riyadh')) - interval '1 month')::date;
  v_prev2 date := (date_trunc('month', (now() at time zone 'Asia/Riyadh')) - interval '2 months')::date;
begin
  delete from public.user_activity_days;
  -- Two months back, from its first day: A, B and C. Last month: A only.
  insert into public.user_activity_days (user_id, day, last_seen_at) values
    ('ac700000-0000-0000-0000-00000000000a', v_prev2,      v_prev2::timestamptz),
    ('ac700000-0000-0000-0000-00000000000b', v_prev2 + 1,  v_prev2::timestamptz),
    ('ac700000-0000-0000-0000-00000000000c', v_prev2 + 2,  v_prev2::timestamptz),
    ('ac700000-0000-0000-0000-00000000000a', v_prev2 + 3,  v_prev2::timestamptz),
    ('ac700000-0000-0000-0000-00000000000a', v_prev + 4,   v_prev::timestamptz);

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v := public.admin_active_users();
  perform test_assert((v ->> 'months_counted')::int = 2,
    format('two whole months are counted (%s)', v ->> 'months_counted'));
  perform test_assert((v ->> 'avg_month')::numeric = 2,
    format('three accounts one month and one the next average two (%s)', v ->> 'avg_month'));
  perform test_assert((v ->> 'since')::date = v_prev2, 'counting is dated from the first day');
  perform test_assert((v ->> 'today')::int = 0 and (v ->> 'now')::int = 0, 'nobody today');

  -- A count that began mid-month: that first month is partial and left out.
  delete from public.user_activity_days;
  insert into public.user_activity_days (user_id, day, last_seen_at) values
    ('ac700000-0000-0000-0000-00000000000a', v_prev + 9, v_prev::timestamptz);
  v := public.admin_active_users();
  perform test_assert((v ->> 'months_counted')::int = 0 and (v ->> 'avg_month') is null,
    'a month the count began part-way through is not averaged');

  -- Per day: yesterday two accounts, the day before none, the one before one.
  delete from public.user_activity_days;
  insert into public.user_activity_days (user_id, day, last_seen_at) values
    ('ac700000-0000-0000-0000-00000000000a', v_today - 1, now() - interval '1 day'),
    ('ac700000-0000-0000-0000-00000000000b', v_today - 1, now() - interval '1 day'),
    ('ac700000-0000-0000-0000-00000000000a', v_today - 3, now() - interval '3 days');
  v := public.admin_active_users();
  perform test_assert((v ->> 'days_counted')::int = 3,
    format('three whole days since the count began (%s)', v ->> 'days_counted'));
  perform test_assert((v ->> 'avg_day')::numeric = 1,
    format('two, none and one average one a day — the empty day counts (%s)', v ->> 'avg_day'));
end $$;

\echo
\echo '-- only an admin may read it ------------------------------'

do $$
declare v_raised boolean := false;
begin
  perform set_config('test.user_id', 'ac700000-0000-0000-0000-00000000000a', false);
  begin
    perform public.admin_active_users();
  exception when others then
    v_raised := sqlerrm like 'admin_required%';
  end;
  perform test_assert(v_raised, 'a player cannot read the active-users numbers');
end $$;

\echo
\echo '-- free games on the dashboard ----------------------------'

do $$
declare v jsonb; v_before int; v_game uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v := public.admin_dashboard();
  perform test_assert(v -> 'matches' ? 'free', 'the dashboard carries the free games');
  v_before := (v -> 'matches' -> 'free' ->> 'started')::int;

  -- A free حروف game by a player, written the way huroof_start writes it.
  insert into public.games (host_id, game, category_ids, board, team_a_name, team_b_name, is_free)
  values ('ac700000-0000-0000-0000-00000000000c', 'huroof', null, '[]'::jsonb, 'أ', 'ب', true)
  returning id into v_game;

  v := public.admin_dashboard();
  perform test_assert((v -> 'matches' -> 'free' ->> 'started')::int = v_before + 1,
    'a free game by a player is counted');
  perform test_assert((v -> 'matches' -> 'free' ->> 'started_7')::int >= 1
                      and (v -> 'matches' -> 'free' -> 'by_game' ->> 'huroof')::int >= 1,
    'in the last seven days, and under its game');

  delete from public.games where id = v_game;
  delete from public.free_plays where game_id = v_game;
end $$;

delete from public.user_activity_days;

\echo
\echo 'active users: all passed'
