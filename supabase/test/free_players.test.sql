-- ============================================================
-- Free players: unlimited games, set from the database only.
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

insert into auth.users (id, email)
values ('dddd7777-0000-0000-0000-00000000000d', 'family@test.local')
on conflict do nothing;

select test_assert(
  not has_column_privilege('authenticated', 'public.profiles', 'is_free_player', 'UPDATE'),
  'a player cannot switch it on for themselves');

do $$
declare
  v_user uuid := 'dddd7777-0000-0000-0000-00000000000d';
  v_cats uuid[];
  v_out  jsonb;
  v_ok   boolean := false;
begin
  select array_agg(id order by sort_order) into v_cats
    from public.categories where slug in ('his','geo','sci','spo','art','rid');

  update public.entitlements set games_remaining = 0, status = 'inactive' where user_id = v_user;
  update public.app_settings set value = 'false'::jsonb where key = 'free_play';
  update public.game_config set is_free = false;
  update public.profiles set is_free_player = false where id = v_user;
  delete from public.games where host_id = v_user;

  perform set_config('test.user_id', v_user::text, false);

  perform test_assert(not public.can_play(v_user), 'an ordinary account with no balance cannot play');
  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
  exception when others then
    v_ok := sqlerrm like '%entitlement_required%';
  end;
  perform test_assert(v_ok, 'and is refused a game');

  -- Switched on, as the owner would from the SQL editor.
  update public.profiles set is_free_player = true where id = v_user;
  perform test_assert(public.can_play(v_user), 'a free player can play');

  for i in 1..3 loop
    v_out := public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
  end loop;
  perform test_assert(v_out ? 'game_id', 'and starts game after game');
  perform test_assert(
    (select coalesce(games_remaining, 0) from public.entitlements where user_id = v_user) = 0,
    'without anything taken off the balance');

  -- Off again.
  update public.profiles set is_free_player = false where id = v_user;
  perform test_assert(not public.can_play(v_user), 'switched off, the account is ordinary again');

  update public.app_settings set value = 'true'::jsonb where key = 'free_play';
  delete from public.games where host_id = v_user;
end $$;
