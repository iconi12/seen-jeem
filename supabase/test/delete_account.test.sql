-- ============================================================
-- «حذف الحساب».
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

delete from public.orders where coupon_code = 'DELTEST';
delete from auth.users where email like 'del-%@test.local';

insert into auth.users (id, email, raw_user_meta_data) values
  ('ffff8888-0000-0000-0000-00000000000a', 'del-a@test.local',
   '{"display_name":"راحل","phone":"0501234567","phone_marketing":true}'),
  ('ffff8888-0000-0000-0000-00000000000b', 'del-b@test.local', '{"display_name":"باقي"}'),
  ('ffff8888-0000-0000-0000-00000000000c', 'del-c@test.local', '{"display_name":"مدير"}');

do $$
declare
  v_a uuid := 'ffff8888-0000-0000-0000-00000000000a';
  v_b uuid := 'ffff8888-0000-0000-0000-00000000000b';
  v_c uuid := 'ffff8888-0000-0000-0000-00000000000c';
  v_cats uuid[];
  v_paid uuid;
  v_open uuid;
  v_other uuid;
  v_ok boolean;
begin
  select array_agg(id order by sort_order) into v_cats
    from public.categories where slug in ('his','geo','sci','spo','art','rid');

  -- A has a balance, a match, a paid order and an unpaid one.
  update public.entitlements set games_remaining = 5, status = 'active', plan = 'paid'
   where user_id in (v_a, v_b);
  perform set_config('test.user_id', v_a::text, false);
  perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);

  insert into public.orders (user_id, status, subtotal, discount, total, games_total, coupon_code, paid_at)
  values (v_a, 'paid', 50, 0, 50, 5, 'DELTEST', now()) returning id into v_paid;
  insert into public.orders (user_id, status, subtotal, discount, total, games_total, coupon_code)
  values (v_a, 'pending_payment', 20, 0, 20, 2, 'DELTEST') returning id into v_open;
  insert into public.orders (user_id, status, subtotal, discount, total, games_total, coupon_code, paid_at)
  values (v_b, 'paid', 30, 0, 30, 3, 'DELTEST', now()) returning id into v_other;

  perform test_assert(
    exists (select 1 from public.games where host_id = v_a)
      and exists (select 1 from public.profiles where id = v_a and phone is not null),
    'before: the account has a profile with a number, and a match');

  -- ── A deletes itself ──
  perform public.delete_my_account();

  perform test_assert(not exists (select 1 from auth.users where id = v_a), 'the account is gone');
  perform test_assert(
    not exists (select 1 from public.profiles where id = v_a)
      and not exists (select 1 from public.entitlements where user_id = v_a)
      and not exists (select 1 from public.games where host_id = v_a)
      and not exists (select 1 from public.seen_questions where user_id = v_a),
    'and with it the profile, the number, the balance and the matches');
  perform test_assert(
    (select user_id is null and status = 'paid' and total = 50 from public.orders where id = v_paid),
    'the paid order is kept, with its amount, and no longer points at anyone');
  perform test_assert(not exists (select 1 from public.orders where id = v_open),
    'the unpaid order is deleted');

  perform test_assert(
    exists (select 1 from auth.users where id = v_b)
      and (select games_remaining = 5 from public.entitlements where user_id = v_b)
      and (select user_id = v_b from public.orders where id = v_other),
    'another account and its order are untouched');

  -- ── The admin still sees the kept order ──
  update public.profiles set is_admin = true where id = v_c;
  perform set_config('test.user_id', v_c::text, false);
  perform test_assert(
    (select email = 'حساب محذوف' from public.admin_list_orders(200) where id = v_paid),
    'the admin''s order list shows it as a deleted account');

  v_ok := false;
  begin
    perform public.delete_my_account();
  exception when others then
    v_ok := sqlerrm like '%admin_cannot_delete%';
  end;
  perform test_assert(v_ok and exists (select 1 from auth.users where id = v_c),
    'an admin account cannot delete itself here');

  -- ── Signed out ──
  perform set_config('test.user_id', '', false);
  v_ok := false;
  begin
    perform public.delete_my_account();
  exception when others then
    v_ok := sqlerrm like '%not_authenticated%';
  end;
  perform test_assert(v_ok, 'a visitor deletes nothing');

  -- Leave things as the other tests expect them.
  update public.profiles set is_admin = false where id = v_c;
  delete from public.orders where coupon_code = 'DELTEST';
  delete from auth.users where email like 'del-%@test.local';
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

\echo
\echo 'DELETE ACCOUNT CHECKS PASSED'
