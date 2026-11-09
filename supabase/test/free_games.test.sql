-- ============================================================
-- «مجانًا» — a game free for everyone signed in.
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
values ('ffff4444-0000-0000-0000-00000000000f', 'free@test.local')
on conflict do nothing;

do $$
declare
  v_user uuid := 'ffff4444-0000-0000-0000-00000000000f';
  v_cats uuid[];
  v_out  jsonb;
  v_ok   boolean := false;
begin
  select array_agg(id order by sort_order) into v_cats
    from public.categories where slug in ('his','geo','sci','spo','art','rid');

  -- No balance, and free play off: games cost money.
  update public.entitlements set games_remaining = 0, status = 'inactive'
   where user_id = v_user;
  update public.app_settings set value = 'false'::jsonb where key = 'free_play';
  update public.game_config set is_free = false where id = 'seen-jeem';
  delete from public.games where host_id = v_user;
  delete from public.free_plays where user_id = v_user;

  perform set_config('test.user_id', v_user::text, false);

  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
  exception when others then
    v_ok := sqlerrm like '%entitlement_required%';
  end;
  perform test_assert(v_ok, 'a paid game needs a balance');

  -- Switched to free.
  update public.game_config set is_free = true where id = 'seen-jeem';
  perform test_assert(public.game_is_free('seen-jeem'), 'the game reads as free');
  perform test_assert(
    (select g.is_free from public.list_game_catalog() g where g.id = 'seen-jeem'),
    'and the catalog says so');

  v_out := public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
  perform test_assert(v_out ? 'game_id', 'a free game starts with no balance');
  perform test_assert(
    (select coalesce(games_remaining, 0) from public.entitlements where user_id = v_user) = 0,
    'and takes nothing');
  perform test_assert(
    not exists (select 1 from public.free_plays where user_id = v_user and game_id is not null),
    'and leaves the free sample unused');

  -- حروف is still paid.
  perform test_assert(not public.game_is_free('huroof'), 'another game stays paid');

  -- Saving without the flag keeps it.
  update public.profiles set is_admin = true where id = v_user;
  perform public.admin_save_game('seen-jeem',
    (select name_ar from public.game_config where id = 'seen-jeem'));
  perform test_assert(public.game_is_free('seen-jeem'), 'saving without the flag keeps it free');
  perform public.admin_save_game('seen-jeem',
    (select name_ar from public.game_config where id = 'seen-jeem'),
    p_is_free => false);
  perform test_assert(not public.game_is_free('seen-jeem'), 'the admin switches it back to paid');

  -- Put things back.
  update public.profiles set is_admin = false where id = v_user;
  update public.app_settings set value = 'true'::jsonb where key = 'free_play';
  delete from public.games where host_id = v_user;
end $$;
