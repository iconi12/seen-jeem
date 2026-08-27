-- ============================================================
-- Behavioural tests for build_board() and the seen-history rules.
-- Run with: supabase/test/run.sh
-- Every check raises an exception on failure, so a clean run = pass.
-- ============================================================

\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

create or replace function test_assert(p_condition boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_condition then
    raise notice '  PASS  %', p_label;
  else
    raise exception 'FAIL  %', p_label;
  end if;
end;
$$;

-- ── Fixtures ────────────────────────────────────────────────

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local')
on conflict do nothing;

do $$
declare v_cats uuid[];
begin
  select array_agg(id order by sort_order) into v_cats
  from public.categories where slug in ('his','geo','sci','spo','art','rid');
  perform set_config('test.cats', v_cats::text, false);
end
$$;

\echo ''
\echo '── seed sanity ─────────────────────────────────────────'

select test_assert((select count(*) from public.categories) = 8, '8 categories seeded');
select test_assert((select count(*) from public.questions) = 48, '48 questions seeded');
select test_assert(
  (select bool_and(cnt = 2) from (
     select count(*) as cnt from public.questions group by category_id, level
   ) t),
  'every category has exactly 2 questions per level');

\echo ''
\echo '── auth + entitlement gates ────────────────────────────'

select set_config('test.user_id', '', false);
do $$
begin
  begin
    perform public.build_board(current_setting('test.cats')::uuid[]);
    raise exception 'FAIL  anonymous call should be rejected';
  exception when sqlstate '28000' then
    raise notice '  PASS  anonymous call rejected';
  end;
end
$$;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

-- The on_auth_user_created trigger should have provisioned both rows
-- the moment the user was inserted above.
select test_assert(
  (select count(*) from public.profiles) = 2,
  'signup trigger created a profile for each user');
select test_assert(
  (select count(*) from public.entitlements) = 2,
  'signup trigger created an entitlement for each user');

-- With no entitlement row at all, the gate must close.
do $$
begin
  delete from public.entitlements where user_id = '11111111-1111-1111-1111-111111111111';
  begin
    perform public.build_board(current_setting('test.cats')::uuid[]);
    raise exception 'FAIL  user without entitlement should be rejected';
  exception when sqlstate '42501' then
    raise notice '  PASS  user with no entitlement row rejected';
  end;
  insert into public.entitlements (user_id, plan)
  values ('11111111-1111-1111-1111-111111111111', 'free');
end
$$;

select test_assert(
  public.can_play('11111111-1111-1111-1111-111111111111'),
  'free plan can play');

-- The gate that actually matters at launch: a paid plan that is not
-- active must be refused even though the row exists.
--
-- Free play is switched OFF for this, and that is not a workaround — it is
-- what the assertion means. Free play is now an explicit switch rather
-- than a `plan = 'free'` branch, and while it is on EVERY account plays by
-- definition. The paid gate is what is being tested here, so the paid gate
-- is what gets turned on.
do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  update public.profiles set is_admin = true
   where id = '11111111-1111-1111-1111-111111111111';
  perform public.admin_set_free_play(false);

  update public.entitlements
     set plan = 'monthly', status = 'inactive', current_period_end = null
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform test_assert(
    not public.can_play('11111111-1111-1111-1111-111111111111'),
    'unpaid account on a paid plan cannot play');

  update public.entitlements
     set plan = 'free', status = 'inactive'
   where user_id = '11111111-1111-1111-1111-111111111111';
end
$$;

-- Credit-based access, for a per-game pricing model.
do $$
begin
  update public.entitlements
     set plan = 'credits', status = 'inactive', games_remaining = 3
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform test_assert(
    public.can_play('11111111-1111-1111-1111-111111111111'),
    'remaining credits grant access');

  update public.entitlements set games_remaining = 0
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform test_assert(
    not public.can_play('11111111-1111-1111-1111-111111111111'),
    'zero credits denies access');

  update public.entitlements
     set plan = 'free', games_remaining = null
   where user_id = '11111111-1111-1111-1111-111111111111';
end
$$;

-- An expired subscription on a non-free plan must be refused.
update public.entitlements
   set plan = 'monthly', status = 'active', current_period_end = now() - interval '1 day'
 where user_id = '22222222-2222-2222-2222-222222222222';
select test_assert(
  not public.can_play('22222222-2222-2222-2222-222222222222'),
  'expired subscription cannot play');

update public.entitlements
   set current_period_end = now() + interval '30 days'
 where user_id = '22222222-2222-2222-2222-222222222222';
select test_assert(
  public.can_play('22222222-2222-2222-2222-222222222222'),
  'active subscription can play');

-- Free play back on. Everything after this point expects the shareable
-- default, and a switch left off would fail the rest by surprise.
select public.admin_set_free_play(true);

-- And the admin flag back off. It was granted only to reach
-- admin_set_free_play; leaving it on made authoring.test's "a new account
-- is not an admin" fail two files later, which is a horrible way to find
-- out that a test leaked state.
update public.profiles set is_admin = false
 where id = '11111111-1111-1111-1111-111111111111';

\echo ''
\echo '── input validation ────────────────────────────────────'

do $$
declare v_five uuid[];
begin
  select array_agg(id) into v_five from (
    select id from public.categories order by sort_order limit 5
  ) t;
  begin
    perform public.build_board(v_five);
    raise exception 'FAIL  5 categories should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  wrong category count rejected';
  end;
end
$$;

do $$
declare v_dup uuid[]; v_one uuid;
begin
  select id into v_one from public.categories order by sort_order limit 1;
  v_dup := array[v_one, v_one, v_one, v_one, v_one, v_one];
  begin
    perform public.build_board(v_dup);
    raise exception 'FAIL  duplicate categories should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  duplicate categories rejected';
  end;
end
$$;

\echo ''
\echo '── board shape ─────────────────────────────────────────'

create temp table board_1 as
  select * from public.build_board(current_setting('test.cats')::uuid[]);

select test_assert((select count(*) from board_1) = 36, 'board has 36 cells');
select test_assert(
  (select count(distinct question_id) from board_1) = 36,
  'no question appears twice on one board');
select test_assert(
  (select count(*) from board_1 where points = 100) = 12
  and (select count(*) from board_1 where points = 300) = 12
  and (select count(*) from board_1 where points = 500) = 12,
  '12 cells at each of 100 / 300 / 500');
select test_assert(
  (select bool_and(points = public.level_points(level)) from board_1),
  'points always match level');
select test_assert(
  (select count(distinct column_index) from board_1) = 6
  and (select min(column_index) from board_1) = 0
  and (select max(column_index) from board_1) = 5,
  'six columns, indexed 0..5');
select test_assert(
  (select bool_and(cnt = 6) from (
     select count(*) as cnt from board_1 group by column_index
   ) t),
  'each column holds 6 cells');
select test_assert(
  (select bool_and(rows = array[0,1,2,3,4,5]::smallint[]) from (
     select column_index, array_agg(row_index order by row_index) as rows
     from board_1 group by column_index
   ) t),
  'each column has row_index 0..5 exactly once');
select test_assert(
  (select bool_and(
     case when row_index in (0,1) then points = 100
          when row_index in (2,3) then points = 300
          else points = 500 end)
   from board_1),
  'rows 0-1 are 100, rows 2-3 are 300, rows 4-5 are 500');

-- column_index must follow the order the caller passed, so the UI can
-- lay the grid out without re-sorting.
select test_assert(
  (select bool_and(b.category_id = (current_setting('test.cats')::uuid[])[b.column_index + 1])
   from board_1 b),
  'column order matches the requested category order');

select test_assert(
  (select bool_and(not is_repeat) from board_1),
  'a fresh player sees no repeats');

\echo ''
\echo '── history excludes seen questions ─────────────────────'

-- IMPORTANT: the seeded bank holds exactly 2 questions per level, which
-- is the precise size of one board — a single game consumes the whole
-- category. To test exclusion at all we need spare questions, so deepen
-- the six test categories to 6 per level (3 boards' worth).
do $$
declare c record; lv smallint; i int;
begin
  for c in select id, slug from public.categories
            where id = any(current_setting('test.cats')::uuid[]) loop
    for lv in 1..3 loop
      for i in 1..4 loop
        insert into public.questions (category_id, level, text_ar, answer_ar)
        values (c.id, lv, format('سؤال إضافي %s-%s-%s', c.slug, lv, i), format('إجابة %s', i));
      end loop;
    end loop;
  end loop;
end
$$;

select test_assert(
  (select bool_and(cnt = 6) from (
     select count(*) as cnt from public.questions
      where category_id = any(current_setting('test.cats')::uuid[])
      group by category_id, level
   ) t),
  'test categories deepened to 6 questions per level');

-- Play through the whole first board.
do $$
declare r record;
begin
  for r in select question_id from board_1 loop
    perform public.mark_question_seen(r.question_id);
  end loop;
end
$$;

select test_assert(
  (select count(*) from public.seen_questions
    where user_id = '11111111-1111-1111-1111-111111111111') = 36,
  '36 questions recorded as seen');

create temp table board_2 as
  select * from public.build_board(current_setting('test.cats')::uuid[]);

select test_assert(
  not exists (select 1 from board_2 b join board_1 a using (question_id)),
  'second board shares no question with the first');
select test_assert(
  (select bool_and(not is_repeat) from board_2),
  'second board is still all-unseen');

do $$
declare r record;
begin
  for r in select question_id from board_2 loop
    perform public.mark_question_seen(r.question_id);
  end loop;
end
$$;

create temp table board_2b as
  select * from public.build_board(current_setting('test.cats')::uuid[]);

select test_assert(
  not exists (
    select 1 from board_2b b
    where b.question_id in (select question_id from board_1)
       or b.question_id in (select question_id from board_2)
  ),
  'third board avoids both previous boards while stock remains');

\echo ''
\echo '── another player is unaffected ────────────────────────'

select set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
create temp table board_b as
  select * from public.build_board(current_setting('test.cats')::uuid[]);
select test_assert(
  (select bool_and(not is_repeat) from board_b),
  'player B sees no repeats despite player A''s history');
select test_assert(
  (select count(*) from public.seen_questions
    where user_id = '22222222-2222-2222-2222-222222222222') = 0,
  'player B has no history of their own yet');

\echo ''
\echo '── recycling when the bank runs dry ────────────────────'

-- Exhaust the deepened bank completely, so the next board MUST recycle
-- rather than fail to build.
select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
do $$
declare r record;
begin
  for r in select question_id from board_2b loop
    perform public.mark_question_seen(r.question_id);
  end loop;
end
$$;

select test_assert(
  (select count(*) from public.questions q
    where q.category_id = any(current_setting('test.cats')::uuid[])
      and not exists (
        select 1 from public.seen_questions s
        where s.question_id = q.id
          and s.user_id = '11111111-1111-1111-1111-111111111111')) = 0,
  'every question in these categories is now seen');

create temp table board_3 as
  select * from public.build_board(current_setting('test.cats')::uuid[]);

select test_assert((select count(*) from board_3) = 36,
  'board still builds when every question has been seen');
select test_assert(
  (select bool_and(is_repeat) from board_3),
  'every cell is correctly flagged as a repeat');
select test_assert(
  (select count(distinct question_id) from board_3) = 36,
  'recycled board still has no duplicate within itself');

-- The oldest-seen questions must come back first. board_1 was marked
-- before board_2, which was marked before board_2b — so a recycled board
-- should be drawn from board_1's questions, not the most recent ones.
select test_assert(
  (select count(*) from board_3 b join board_1  a using (question_id)) >
  (select count(*) from board_3 b join board_2b a using (question_id)),
  'recycling prefers least-recently-seen over most-recently-seen');
select test_assert(
  (select count(*) from board_3 b join board_1 a using (question_id)) = 36,
  'recycling picks the entire oldest board first');

\echo ''
\echo '── a category short on questions is refused ────────────'

do $$
declare v_cat uuid; v_cats uuid[];
begin
  insert into public.categories (slug, name_ar, letter_ar, section_id, sort_order)
  values ('thin', 'ناقصة', 'ن', 'fun', 99)
  returning id into v_cat;

  insert into public.questions (category_id, level, text_ar, answer_ar) values
    (v_cat, 1, 'سؤال أول',  'إجابة'),
    (v_cat, 1, 'سؤال ثانٍ', 'إجابة'),
    (v_cat, 2, 'سؤال ثالث', 'إجابة');  -- only 1 at level 2, none at level 3

  select array_agg(id) into v_cats from (
    select id from public.categories where slug in ('his','geo','sci','spo','art') order by slug
  ) t;
  v_cats := v_cats || v_cat;

  begin
    perform public.build_board(v_cats);
    raise exception 'FAIL  under-stocked category should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  under-stocked category rejected before the game starts';
  end;
end
$$;

select test_assert(
  (select not is_playable from public.list_categories() where slug = 'thin'),
  'list_categories marks the under-stocked category unplayable');
select test_assert(
  (select bool_and(is_playable) from public.list_categories() where slug <> 'thin'),
  'all seeded categories report as playable');
select test_assert(
  (select unseen_count from public.list_categories() where slug = 'his') = 0,
  'unseen_count reflects the current player''s history');

\echo ''
\echo '── mark_question_seen is idempotent ────────────────────'

do $$
declare v_q uuid; v_before timestamptz; v_after timestamptz;
begin
  select question_id into v_q from board_1 limit 1;
  select seen_at into v_before from public.seen_questions
   where user_id = '11111111-1111-1111-1111-111111111111' and question_id = v_q;
  perform pg_sleep(0.05);
  perform public.mark_question_seen(v_q);
  select seen_at into v_after from public.seen_questions
   where user_id = '11111111-1111-1111-1111-111111111111' and question_id = v_q;

  perform test_assert(
    (select count(*) from public.seen_questions
      where user_id = '11111111-1111-1111-1111-111111111111' and question_id = v_q) = 1,
    'marking twice does not create a second row');
  perform test_assert(v_after > v_before,
    'marking again refreshes seen_at so the question rotates to the back');
end
$$;

\echo ''
\echo '── game session lifecycle ──────────────────────────────'

do $$
declare v_game uuid;
begin
  v_game := (public.create_game(current_setting('test.cats')::uuid[], 'الصقور', 'النسور',
                                '{"timerSeconds":30}'::jsonb) ->> 'game_id')::uuid;
  perform test_assert(v_game is not null, 'create_game returns a game id');
  perform test_assert(
    (select status from public.games where id = v_game) = 'active',
    'new game is active');

  perform public.finish_game(v_game, 2400, 1800);
  perform test_assert(
    (select status = 'finished' and team_a_score = 2400 and finished_at is not null
       from public.games where id = v_game),
    'finish_game records the final score');
end
$$;

-- finish_game must not touch another host's game.
do $$
declare v_game uuid;
begin
  select id into v_game from public.games limit 1;
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  perform public.finish_game(v_game, 99, 99);
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform test_assert(
    (select team_a_score from public.games where id = v_game) <> 99,
    'a different user cannot overwrite someone else''s game');
end
$$;

\echo ''
\echo '── row level security ──────────────────────────────────'

-- Everything above ran as the table owner, which bypasses RLS entirely.
-- The client also reads tables directly via supabase-js, so the policies
-- have to be exercised while actually holding the `authenticated` role.
-- These run as plain SQL in an explicit transaction rather than inside a
-- DO block, because SET LOCAL ROLE does not reliably apply to statements
-- planned within plpgsql.

-- Give player B some history of their own, otherwise "rows visible to A"
-- and "rows in the table" are trivially equal and the check proves nothing.
do $$
declare r record;
begin
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  for r in select id from public.questions limit 5 loop
    perform public.mark_question_seen(r.id);
  end loop;
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end
$$;

select test_assert(
  (select count(*) from public.seen_questions
    where user_id = '22222222-2222-2222-2222-222222222222') = 5,
  'player B now has 5 rows of history');

create temp table rls_probe (label text primary key, n bigint);
grant insert, select on rls_probe to authenticated;

insert into rls_probe values
  ('seen_total',  (select count(*) from public.seen_questions)),
  ('seen_own',    (select count(*) from public.seen_questions
                    where user_id = '11111111-1111-1111-1111-111111111111')),
  ('games_own',   (select count(*) from public.games
                    where host_id = '11111111-1111-1111-1111-111111111111'));

begin;
set local role authenticated;
insert into rls_probe values
  ('seen_visible',  (select count(*) from public.seen_questions)),
  ('games_visible', (select count(*) from public.games)),
  ('ents_visible',  (select count(*) from public.entitlements));
commit;

select test_assert(
  (select n from rls_probe where label = 'seen_visible')
    < (select n from rls_probe where label = 'seen_total'),
  format('RLS hides other players'' history (%s of %s rows visible)',
         (select n from rls_probe where label = 'seen_visible'),
         (select n from rls_probe where label = 'seen_total')));

select test_assert(
  (select n from rls_probe where label = 'seen_visible')
    = (select n from rls_probe where label = 'seen_own'),
  'a player sees exactly their own history');

select test_assert(
  (select n from rls_probe where label = 'games_visible')
    = (select n from rls_probe where label = 'games_own'),
  'a player sees only their own games');

select test_assert(
  (select n from rls_probe where label = 'ents_visible') = 1,
  'a player sees only their own entitlement');

-- Writing another player's history must be blocked by the WITH CHECK
-- clause on seen_insert_own.
begin;
set local role authenticated;
do $$
begin
  insert into public.seen_questions (user_id, question_id)
  values ('22222222-2222-2222-2222-222222222222',
          (select id from public.questions limit 1));
  raise exception 'FAIL  a player was able to write another player''s history';
exception
  when insufficient_privilege then
    raise notice '  PASS  a player cannot write another player''s history';
end
$$;
commit;

-- There is no UPDATE policy on entitlements at all, so this must fail
-- regardless of what the client sends.
begin;
set local role authenticated;
do $$
declare v_rows int;
begin
  update public.entitlements set plan = 'lifetime', status = 'active'
   where user_id = '11111111-1111-1111-1111-111111111111';
  get diagnostics v_rows = row_count;
  raise exception 'FAIL  a player updated % entitlement row(s)', v_rows;
exception
  when insufficient_privilege then
    raise notice '  PASS  a player cannot grant themselves entitlement';
end
$$;
commit;

select test_assert(
  (select plan from public.entitlements
    where user_id = '11111111-1111-1111-1111-111111111111') <> 'lifetime',
  'entitlement row is unchanged after the attempted self-grant');

\echo ''
\echo 'ALL CHECKS PASSED'
