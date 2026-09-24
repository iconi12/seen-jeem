-- ============================================================
-- The pre-launch hardening: every hole found in review, each shown shut
-- from the side a player would try it — the `authenticated` role.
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

grant execute on function test_assert(boolean, text) to authenticated;

-- A plain player, never an admin.
insert into auth.users (id, email)
values ('cccc0000-0000-0000-0000-00000000000c', 'plain@test.local')
on conflict (id) do nothing;
insert into public.profiles (id) values ('cccc0000-0000-0000-0000-00000000000c')
on conflict (id) do nothing;
update public.profiles set is_admin = false where id = 'cccc0000-0000-0000-0000-00000000000c';

select set_config('test.user_id', 'cccc0000-0000-0000-0000-00000000000c', false);

\echo
\echo '-- a player cannot make themselves admin ----------------'

begin;
set local role authenticated;
do $$
declare v_ok boolean := false;
begin
  begin
    update public.profiles set is_admin = true where id = auth.uid();
  exception when insufficient_privilege then v_ok := true;
  end;
  perform test_assert(v_ok, 'updating is_admin on your own profile is refused');
  perform test_assert(not public.is_admin(), 'and the player is still not an admin');
end $$;
-- The harmless columns still work.
update public.profiles set display_name = 'لاعب' where id = auth.uid();
commit;

\echo
\echo '-- games are written by the game functions only ---------'

begin;
set local role authenticated;
do $$
declare v_ins boolean := false; v_upd boolean := false;
begin
  begin
    insert into public.games (host_id, category_ids, team_a_name, team_b_name, game, is_free)
    values (auth.uid(), '{}', 'a', 'b', 'huroof', true);
  exception when insufficient_privilege then v_ins := true;
  end;
  begin
    update public.games set is_free = false where host_id = auth.uid();
  exception when insufficient_privilege then v_upd := true;
  end;
  perform test_assert(v_ins, 'a player cannot insert a game row directly');
  perform test_assert(v_upd, 'nor flip a free game to paid afterwards');
end $$;
commit;

\echo
\echo '-- the question bank is not readable directly -----------'

begin;
set local role authenticated;
do $$
declare v_n int; v_bb boolean := false; v_ids boolean := false;
begin
  select count(*) into v_n from public.questions;
  perform test_assert(v_n = 0, format('a player reads no questions from the table (%s)', v_n));
  begin
    perform public.build_board(array[]::uuid[], false);
  exception when insufficient_privilege then v_bb := true;
  end;
  begin
    perform public.board_from_ids(array[]::uuid[]);
  exception when insufficient_privilege then v_ids := true;
  end;
  perform test_assert(v_bb, 'build_board cannot be called to deal boards for free');
  perform test_assert(v_ids, 'nor board_from_ids to read questions by id');
end $$;
commit;

-- An admin still reads everything.
select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
begin;
set local role authenticated;
select test_assert((select count(*) from public.questions) > 0, 'an admin still reads the bank');
commit;

\echo
\echo '-- create_order: small totals and a price-eating sale ----'

delete from public.coupons where code like 'HARD%';
delete from public.order_items where package_id in (select id from public.packages where badge = 'اختبار الإغلاق');
delete from public.packages where badge = 'اختبار الإغلاق';
insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
values (1, 10, 'ر.س', '{}', 'اختبار الإغلاق', 980, true);
select public.admin_save_coupon(null, 'HARDNINE', 'fixed', 9.5, 0, null, null, null, true);

select set_config('test.user_id', 'cccc0000-0000-0000-0000-00000000000c', false);

do $$
declare v jsonb; v_pkg uuid := (select id from public.packages where badge = 'اختبار الإغلاق');
begin
  -- 10 − 9.5 = 0.5: under the provider's one-riyal minimum.
  v := public.create_order(jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)),
                           'HARDNINE');
  perform test_assert(v ->> 'status' = 'paid' and (v ->> 'total')::numeric = 0,
    format('an order left under a riyal by a code is settled free (%s, %s)', v ->> 'status', v ->> 'total'));
  perform test_assert((select total = subtotal - discount from public.orders
                        where id = (v ->> 'order_id')::uuid),
    'and its figures still add up');
end $$;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
select public.admin_set_sale_percent(100);
select set_config('test.user_id', 'cccc0000-0000-0000-0000-00000000000c', false);

do $$
declare v_ok boolean := false; v_pkg uuid := (select id from public.packages where badge = 'اختبار الإغلاق');
begin
  begin
    perform public.create_order(jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 99)));
  exception when others then v_ok := sqlerrm like 'nothing_to_pay%';
  end;
  perform test_assert(v_ok, 'a 100% sale does not hand out free games to every basket');
end $$;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
select public.admin_set_sale_percent(0);

\echo
\echo '-- history names the game ------------------------------'

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
select test_assert(
  not exists (select 1 from public.list_games(100) where game is null),
  'every match in the history says which game it was');
select test_assert(
  not exists (select 1 from public.list_games(100) where game = 'huroof' and is_replayable),
  'and a حروف match is never offered as a سين جيم replay');

\echo
\echo '-- admin-only readiness ----------------------------------'

select set_config('test.user_id', 'cccc0000-0000-0000-0000-00000000000c', false);
do $$
declare v_ok boolean := false;
begin
  begin
    perform * from public.admin_sample_readiness();
  exception when others then v_ok := sqlerrm like 'admin_required%';
  end;
  perform test_assert(v_ok, 'sample readiness is for admins only');
end $$;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

\echo
\echo 'HARDENING CHECKS PASSED'
