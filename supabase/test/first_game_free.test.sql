-- ============================================================
-- The first game is free — out of the samples.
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
  ('ffff5555-0000-0000-0000-00000000000a', 'first-a@test.local'),
  ('ffff5555-0000-0000-0000-00000000000b', 'first-b@test.local'),
  ('ffff5555-0000-0000-0000-00000000000c', 'first-c@test.local')
on conflict do nothing;

do $$
declare
  v_a    uuid := 'ffff5555-0000-0000-0000-00000000000a';
  v_b    uuid := 'ffff5555-0000-0000-0000-00000000000b';
  v_c    uuid := 'ffff5555-0000-0000-0000-00000000000c';
  v_cats uuid[];
  v_out  jsonb;
  v_ok   boolean;
  v_leak integer;
begin
  select array_agg(id order by sort_order) into v_cats
    from public.categories where slug in ('his','geo','sci','spo','art','rid');

  -- Games cost money: no site-wide free play, no free game.
  update public.app_settings set value = 'false'::jsonb where key = 'free_play';
  update public.game_config set is_free = false;
  delete from public.games where host_id in (v_a, v_b, v_c);
  delete from public.free_plays where user_id in (v_a, v_b, v_c);
  update public.entitlements set games_remaining = 0, status = 'inactive', plan = 'free'
   where user_id in (v_a, v_b, v_c);

  -- Exactly six categories carry a full set of samples: two per level.
  update public.questions set is_sample = false where game = 'seen-jeem' and is_sample;
  update public.questions q set is_sample = true
    from (
      select id, row_number() over (partition by category_id, level order by id) as rn
        from public.questions
       where category_id = any (v_cats) and is_active
    ) r
   where r.id = q.id and r.rn <= 2;

  -- ── A new account ──
  perform set_config('test.user_id', v_a::text, false);

  perform test_assert((public.free_games_available() @> array['seen-jeem']), 'a new account has its free game');
  perform test_assert(
    (select count(*) from public.list_categories(true) where is_playable) = 6,
    'and the free picker offers the six sample categories');

  v_out := public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, true);
  perform test_assert(v_out ? 'game_id', 'the free game starts with no balance');

  select count(*) into v_leak
    from jsonb_array_elements(v_out -> 'cells') c
    join public.questions q on q.id = (c ->> 'question_id')::uuid
   where not q.is_sample;
  perform test_assert(
    jsonb_array_length(v_out -> 'cells') = 36 and v_leak = 0,
    'and all 36 questions on its board are samples');

  perform test_assert(
    (select coalesce(games_remaining, 0) from public.entitlements where user_id = v_a) = 0,
    'it takes nothing from the balance');
  perform test_assert(not (public.free_games_available() @> array['seen-jeem']), 'once started, it is no longer on offer');

  v_ok := false;
  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, true);
  exception when others then
    v_ok := sqlerrm like '%free_play_used%';
  end;
  perform test_assert(v_ok, 'a second free game is refused');

  v_ok := false;
  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
  exception when others then
    v_ok := sqlerrm like '%entitlement_required%';
  end;
  perform test_assert(v_ok, 'and a full game still needs a purchase');

  -- One free game per account: spent on السوال و جوابة, حروف is closed too.
  perform test_assert(public.free_games_available() = '{}',
    'with the free game used, neither game is on offer');

  -- ── حروف: offered only while its samples can fill a board ──
  perform set_config('test.user_id', v_b::text, false);
  perform test_assert(
    (public.free_games_available() @> array['huroof'])
      = ((select count(distinct answer_letter) from public.questions
           where game = 'huroof' and is_active and is_sample) >= public.huroof_hex_count()),
    'the free حروف game is offered exactly when enough letters carry samples');
  perform test_assert((public.free_games_available() @> array['seen-jeem']),
    'and a second new account has its own free السوال و جوابة game');

  -- Spent on حروف instead (as the trigger records it): السوال و جوابة is closed.
  insert into public.free_plays (user_id, game, game_id)
  values (v_b, 'huroof', (v_out ->> 'game_id')::uuid);
  perform test_assert(public.free_games_available() = '{}',
    'a free game used on حروف leaves nothing on offer');
  v_ok := false;
  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, true);
  exception when others then
    v_ok := sqlerrm like '%free_play_used%';
  end;
  perform test_assert(v_ok, 'and a free السوال و جوابة game is then refused');

  -- ── An account with games to spend plays the full questions ──
  update public.entitlements set games_remaining = 2 where user_id = v_c;
  perform set_config('test.user_id', v_c::text, false);
  perform test_assert(not (public.free_games_available() @> array['seen-jeem']),
    'an account with a balance is not switched to the samples');

  update public.entitlements set games_remaining = 0 where user_id = v_c;
  perform test_assert((public.free_games_available() @> array['seen-jeem']),
    'its free game is still there when the balance is empty');

  -- ── Fewer than six sample categories: not offered at all ──
  update public.questions set is_sample = false
   where category_id = v_cats[1] and is_sample;
  perform test_assert(not (public.free_games_available() @> array['seen-jeem']),
    'with only five sample categories the free game is not offered');

  -- ── Signed out ──
  perform set_config('test.user_id', '', false);
  perform test_assert(not (public.free_games_available() @> array['seen-jeem']), 'a visitor is not offered it');

  -- Leave things as the other tests expect them.
  update public.questions set is_sample = false where game = 'seen-jeem' and is_sample;
  update public.app_settings set value = 'true'::jsonb where key = 'free_play';
  delete from public.games where host_id in (v_a, v_b, v_c);
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

\echo
\echo 'FIRST FREE GAME CHECKS PASSED'
