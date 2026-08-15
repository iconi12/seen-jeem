-- ============================================================
-- Tests for create_game / replay_game / list_games.
-- Runs after authoring.test.sql against the same scratch database.
-- ============================================================

\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

-- Each psql -f runs in its own session, so the settings board.test.sql
-- established are gone. Re-derive them here.
select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

do $$
declare v_cats uuid[];
begin
  select array_agg(id order by sort_order) into v_cats
  from public.categories where slug in ('his','geo','sci','spo','art','rid');
  perform set_config('test.cats', v_cats::text, false);
end
$$;

\echo ''
\echo '── create_game ─────────────────────────────────────────'

create temp table made as
  select public.create_game(current_setting('test.cats')::uuid[],
                            'الصقور', 'النسور', '{"timerSeconds":60}'::jsonb) as g;

select test_assert(
  (select jsonb_array_length(g -> 'cells') from made) = 36,
  'create_game returns 36 cells');

select test_assert(
  (select (g ->> 'game_id') is not null from made),
  'create_game returns a game id');

select test_assert(
  (select cardinality(board_question_ids) = 36
     from public.games where id = (select (g ->> 'game_id')::uuid from made)),
  'the board is stored on the game row');

-- The stored order must match the dealt order, or replay deals a
-- different grid than the player saw.
select test_assert(
  (select bool_and(
      (c ->> 'question_id')::uuid = g.board_question_ids[ord]
    )
   from made m
   join public.games g on g.id = (m.g ->> 'game_id')::uuid
   cross join lateral jsonb_array_elements(m.g -> 'cells') with ordinality as e(c, ord)),
  'stored board order matches the dealt order');

-- Position encodes the grid slot: column = (ord-1)/6, row = (ord-1)%6.
select test_assert(
  (select bool_and(
      (c ->> 'column_index')::int = (ord - 1) / 6
      and (c ->> 'row_index')::int = (ord - 1) % 6)
   from made m
   cross join lateral jsonb_array_elements(m.g -> 'cells') with ordinality as e(c, ord)),
  'cell order encodes column and row by position');

\echo ''
\echo '── replay_game ─────────────────────────────────────────'

create temp table replayed as
  select public.replay_game((select (g ->> 'game_id')::uuid from made)) as g;

select test_assert(
  (select jsonb_array_length(g -> 'cells') from replayed) = 36,
  'replay returns 36 cells');

select test_assert(
  (select (r.g ->> 'game_id') <> (m.g ->> 'game_id') from replayed r, made m),
  'replay creates a NEW game rather than reopening the old one');

-- The whole point of the feature.
select test_assert(
  (select array_agg((c ->> 'question_id') order by ord)
     from replayed r cross join lateral
          jsonb_array_elements(r.g -> 'cells') with ordinality as e(c, ord))
  =
  (select array_agg((c ->> 'question_id') order by ord)
     from made m cross join lateral
          jsonb_array_elements(m.g -> 'cells') with ordinality as e(c, ord)),
  'replay deals exactly the same questions in the same order');

select test_assert(
  (select bool_and((c ->> 'is_repeat')::boolean)
     from replayed r cross join lateral jsonb_array_elements(r.g -> 'cells') c),
  'every replayed cell is flagged as a repeat');

select test_assert(
  (select team_a_name from public.games
    where id = (select (g ->> 'game_id')::uuid from replayed)) = 'الصقور',
  'replay carries the original team names over');

-- The original match must not be disturbed.
select test_assert(
  (select status from public.games where id = (select (g ->> 'game_id')::uuid from made))
    = 'active',
  'the original game row is untouched by a replay');

\echo ''
\echo '── replay ownership + edge cases ───────────────────────'

do $$
declare v_id uuid;
begin
  select (g ->> 'game_id')::uuid into v_id from made;
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  begin
    perform public.replay_game(v_id);
    raise exception 'FAIL  another user replayed someone else''s game';
  exception when sqlstate '42704' then
    raise notice '  PASS  a different user cannot replay someone else''s game';
  end;
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end
$$;

do $$
begin
  begin
    perform public.replay_game('00000000-0000-0000-0000-000000000000');
    raise exception 'FAIL  unknown game id should be rejected';
  exception when sqlstate '42704' then
    raise notice '  PASS  unknown game id rejected';
  end;
end
$$;

-- A game created before this migration has no stored board.
do $$
declare v_id uuid;
begin
  insert into public.games (host_id, category_ids, board_question_ids)
  values ('11111111-1111-1111-1111-111111111111',
          current_setting('test.cats')::uuid[], null)
  returning id into v_id;

  begin
    perform public.replay_game(v_id);
    raise exception 'FAIL  a game with no stored board should not be replayable';
  exception when sqlstate '22023' then
    raise notice '  PASS  a legacy game with no stored board is not replayable';
  end;

  perform test_assert(
    (select not is_replayable from public.list_games(100) where id = v_id),
    'list_games marks it as not replayable');
end
$$;

-- A question retired after the match must not yield a 35-cell board.
do $$
declare v_id uuid; v_q uuid;
begin
  select (g ->> 'game_id')::uuid into v_id from made;
  select board_question_ids[1] into v_q from public.games where id = v_id;

  delete from public.questions where id = v_q;

  begin
    perform public.replay_game(v_id);
    raise exception 'FAIL  a board missing a question should be refused';
  exception when sqlstate '22023' then
    raise notice '  PASS  a board whose question was deleted is refused, not truncated';
  end;
end
$$;

\echo ''
\echo '── list_games ──────────────────────────────────────────'

select test_assert(
  (select count(*) from public.list_games(100)) >= 2,
  'history returns the caller''s games');

select test_assert(
  (select bool_and(cardinality(category_names) = 6)
     from public.list_games(100) where is_replayable),
  'each replayable game lists its six category names');

select test_assert(
  (select created_at from public.list_games(100) limit 1)
    >= (select created_at from public.list_games(100) offset 1 limit 1),
  'history is newest first');

do $$
declare v_mine int; v_theirs int;
begin
  select count(*) into v_mine from public.list_games(100);
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  select count(*) into v_theirs from public.list_games(100);
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform test_assert(v_theirs < v_mine, 'history is scoped to the caller');
end
$$;

select test_assert(
  (select count(*) from public.list_games(1)) = 1,
  'the limit is respected');

\echo ''
\echo 'REPLAY CHECKS PASSED'
