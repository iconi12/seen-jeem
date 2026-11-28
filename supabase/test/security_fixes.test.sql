-- ============================================================
-- Security fixes (20261128000100_security_fixes.sql).
--
--   supabase/test/run.sh
--
-- The ones with logic worth pinning: a limited coupon cannot be used past
-- its limit through unpaid orders, guessing codes is limited, a hidden
-- section cannot be read or played, and the voice ceilings are reserved.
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
  ('5ec00000-0000-0000-0000-00000000000a', 'sec-a@test.local'),
  ('5ec00000-0000-0000-0000-00000000000b', 'sec-b@test.local'),
  ('5ec00000-0000-0000-0000-00000000000c', 'sec-c@test.local')
on conflict do nothing;

create table if not exists sec_ctx (k text primary key, v text);
truncate sec_ctx;

delete from public.coupon_attempts;
delete from public.order_items where order_id in (
  select id from public.orders where coupon_code like 'SECTEST%');
delete from public.orders where coupon_code like 'SECTEST%';
delete from public.coupons where code like 'SECTEST%';
delete from public.packages where badge = 'اختبار الأمان';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';
select public.admin_set_sale_percent(0);

do $$
declare v_p uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (2, 40, 'ر.س', '{}', 'اختبار الأمان', 970, true) returning id into v_p;
  insert into sec_ctx values ('pkg', v_p::text);
  -- One use, half off; and one with no limit.
  perform public.admin_save_coupon(null, 'SECTESTONE', 'percent', 50, 0, 1, null, null, true);
  perform public.admin_save_coupon(null, 'SECTESTTWO', 'percent', 50, 0, 1, null, null, true);
  perform public.admin_save_coupon(null, 'SECTESTANY', 'percent', 50, 0, null, null, null, true);
end $$;

create or replace function sec_basket()
returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object(
    'package_id', (select v::uuid from sec_ctx where k = 'pkg'), 'quantity', 1));
$$;

\echo
\echo '-- a one-use code holds one place -----------------------'

do $$
declare
  v_first uuid; v_second uuid; v_q jsonb; v_r jsonb; v_raised boolean := false;
begin
  -- A opens an order with the code and does not pay.
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  v_r := public.create_order(sec_basket(), 'SECTESTONE');
  v_first := (v_r ->> 'order_id')::uuid;
  perform test_assert(v_r ->> 'status' = 'pending_payment' and (v_r ->> 'total')::numeric = 20,
    'A gets the discount and an order waiting for payment');

  -- B cannot take the same one-use code while A's place is held.
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000b', false);
  v_q := public.checkout_quote(sec_basket(), 'SECTESTONE');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_used_up',
    format('B is told the code is used up (%s)', v_q ->> 'coupon_error'));
  begin
    perform public.create_order(sec_basket(), 'SECTESTONE');
  exception when others then
    v_raised := sqlerrm like 'coupon_used_up%';
  end;
  perform test_assert(v_raised, 'and B cannot open an order with it');

  -- A still can: their own place does not block them …
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  v_q := public.checkout_quote(sec_basket(), 'SECTESTONE');
  perform test_assert((v_q ->> 'coupon_error') is null, 'A can still quote with their own code');

  -- … but a second order takes the place from the first.
  v_r := public.create_order(sec_basket(), 'SECTESTONE');
  v_second := (v_r ->> 'order_id')::uuid;
  perform test_assert(
    (select status from public.orders where id = v_first) = 'cancelled'
    and (select status from public.orders where id = v_second) = 'pending_payment',
    'a second order by A cancels the first — one place per account');

  -- The cancelled one cannot be settled.
  v_raised := false;
  begin
    perform public.mark_order_paid(v_first, 'moyasar', 'pay_test_1');
  exception when others then
    v_raised := sqlerrm like 'order_cancelled%';
  end;
  perform test_assert(v_raised, 'a cancelled order is refused at settlement');
  perform test_assert(
    (select status from public.orders where id = v_first) = 'cancelled',
    'and stays cancelled');

  -- The live one settles, and the code is then spent for everybody.
  perform public.mark_order_paid(v_second, 'moyasar', 'pay_test_2');
  perform test_assert(
    (select redeemed_count from public.coupons where code = 'SECTESTONE') = 1,
    'paying the live order spends the code once');
  v_q := public.checkout_quote(sec_basket(), 'SECTESTONE');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_used_up', 'and A cannot use it again');
end $$;

\echo
\echo '-- a place lapses after three hours ---------------------'

do $$
declare v_old uuid; v_q jsonb; v_r jsonb;
begin
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000b', false);
  v_old := (public.create_order(sec_basket(), 'SECTESTTWO') ->> 'order_id')::uuid;
  update public.orders set created_at = now() - interval '4 hours' where id = v_old;

  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  v_q := public.checkout_quote(sec_basket(), 'SECTESTTWO');
  perform test_assert((v_q ->> 'coupon_error') is null,
    'an order left unpaid for four hours no longer holds the code');

  v_r := public.create_order(sec_basket(), 'SECTESTTWO');
  perform test_assert(v_r ->> 'status' = 'pending_payment', 'so A can order with it');
  perform test_assert((select status from public.orders where id = v_old) = 'cancelled',
    'and the stale order is cancelled, not left payable');
end $$;

\echo
\echo '-- a code with no limit is left alone -------------------'

do $$
declare v_one uuid; v_two uuid;
begin
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  v_one := (public.create_order(sec_basket(), 'SECTESTANY') ->> 'order_id')::uuid;
  v_two := (public.create_order(sec_basket(), 'SECTESTANY') ->> 'order_id')::uuid;
  perform test_assert(
    (select count(*) from public.orders
      where id in (v_one, v_two) and status = 'pending_payment') = 2,
    'two unpaid orders with an unlimited code both stand');
  perform public.mark_order_paid(v_one, 'moyasar', 'pay_test_3');
  perform test_assert((select status from public.orders where id = v_one) = 'paid',
    'and settle as before');
end $$;

\echo
\echo '-- guessing codes -----------------------------------------'

do $$
declare v_q jsonb; v_r jsonb; i integer;
begin
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000c', false);

  v_r := public.create_order(sec_basket(), 'SECTESTNOPE');
  perform test_assert(v_r ->> 'coupon_error' = 'unknown_coupon' and (v_r ->> 'order_id') is null,
    'a code that does not exist comes back as an answer, with no order');
  perform test_assert(
    (select count(*) from public.coupon_attempts
      where who = 'u:5ec00000-0000-0000-0000-00000000000c') = 1,
    'and the wrong guess is counted');

  for i in 2 .. 10 loop
    v_q := public.checkout_quote(sec_basket(), 'SECTESTNOPE' || i);
  end loop;
  perform test_assert(v_q ->> 'coupon_error' = 'unknown_coupon', 'ten wrong guesses are answered');

  v_q := public.checkout_quote(sec_basket(), 'SECTESTANY');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_too_many_tries'
                      and (v_q ->> 'discount')::numeric = 0,
    'after ten, even a real code is not looked at');
  v_r := public.create_order(sec_basket(), 'SECTESTANY');
  perform test_assert(v_r ->> 'coupon_error' = 'coupon_too_many_tries',
    'nor through create_order');

  -- Without a code the basket still prices and orders.
  v_q := public.checkout_quote(sec_basket(), null);
  perform test_assert((v_q ->> 'total')::numeric = 40, 'a basket with no code is unaffected');

  -- Somebody else is not held up by C's guesses.
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000b', false);
  v_q := public.checkout_quote(sec_basket(), 'SECTESTANY');
  perform test_assert((v_q ->> 'coupon_error') is null, 'another account is not affected');

  -- And the limit lifts with time.
  update public.coupon_attempts set at = now() - interval '11 minutes';
  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000c', false);
  v_q := public.checkout_quote(sec_basket(), 'SECTESTANY');
  perform test_assert((v_q ->> 'coupon_error') is null, 'ten minutes later the code works again');
end $$;

\echo
\echo '-- a hidden section cannot be played ----------------------'

do $$
declare
  v_ids uuid[]; v_sec text; v_was boolean; v_err text := '';
begin
  -- Six playable categories, the first of which sits in a section.
  select array_agg(id) into v_ids from (
    select lc.id from public.list_categories(false) lc
     where lc.is_playable order by (lc.section_id is null), lc.id limit 6) t;
  if coalesce(array_length(v_ids, 1), 0) < 6 then
    raise notice '  SKIP  fewer than six playable categories in the seed';
    return;
  end if;
  select c.section_id into v_sec from public.categories c where c.id = v_ids[1];
  if v_sec is null then
    raise notice '  SKIP  no sectioned category to hide';
    return;
  end if;
  select is_published into v_was from public.category_sections where id = v_sec;
  update public.category_sections set is_published = false where id = v_sec;

  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  begin
    perform count(*) from public.build_board(v_ids, false);
  exception when others then
    v_err := sqlerrm;
  end;
  perform test_assert(v_err like 'unknown_or_inactive_category%',
    format('a player cannot build a board from a hidden section (%s)', v_err));

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v_err := '';
  begin
    perform count(*) from public.build_board(v_ids, false);
  exception when others then
    v_err := sqlerrm;
  end;
  perform test_assert(v_err not like 'unknown_or_inactive_category%',
    'an admin still can, to check it before publishing');

  update public.category_sections set is_published = v_was where id = v_sec;
end $$;

-- The table policies, as a signed-in player would meet them.
do $$
declare v_sec text; v_cat uuid; v_was boolean; v_n integer; v_m integer;
begin
  select c.section_id, c.id into v_sec, v_cat
    from public.categories c where c.section_id is not null and c.is_active limit 1;
  if v_sec is null then
    raise notice '  SKIP  no sectioned category';
    return;
  end if;
  select is_published into v_was from public.category_sections where id = v_sec;
  update public.category_sections set is_published = false where id = v_sec;

  perform set_config('test.user_id', '5ec00000-0000-0000-0000-00000000000a', false);
  set local role authenticated;
  select count(*) into v_n from public.category_sections where id = v_sec;
  select count(*) into v_m from public.categories where id = v_cat;
  reset role;
  perform test_assert(v_n = 0, 'a player cannot read a hidden section');
  perform test_assert(v_m = 0, 'nor a category inside it');

  update public.category_sections set is_published = v_was where id = v_sec;
end $$;

\echo
\echo '-- حروف: the deal is capped -------------------------------'

select test_assert(
  position('least(greatest(p_candidates, 1), 10)' in pg_get_functiondef(
    to_regprocedure('public.huroof_start(text, text, text, text, smallint, boolean)'))) > 0,
  'huroof_start deals at most ten questions a letter');

\echo
\echo '-- مافيا voice: reserved before generating ----------------'

do $$
declare v_a record; v_b record; v_c record;
begin
  delete from public.mafia_voice_reservations;
  select * into v_a from public.mafia_voice_reserve(
    '5ec00000-0000-0000-0000-00000000000a', 60, 100, 2);
  perform test_assert(v_a.id is not null, 'the first clip is reserved');

  select * into v_b from public.mafia_voice_reserve(
    '5ec00000-0000-0000-0000-00000000000b', 60, 100, 2);
  perform test_assert(v_b.id is null and v_b.reason = 'monthly_cap',
    'a second that would pass the monthly ceiling is refused while the first is in flight');

  perform public.mafia_voice_release(v_a.id);
  select * into v_b from public.mafia_voice_reserve(
    '5ec00000-0000-0000-0000-00000000000b', 30, 100, 1);
  select * into v_c from public.mafia_voice_reserve(
    '5ec00000-0000-0000-0000-00000000000b', 30, 100, 1);
  perform test_assert(v_b.id is not null and v_c.id is null and v_c.reason = 'daily_cap',
    'and one account cannot hold more than its daily count at once');
  delete from public.mafia_voice_reservations;
end $$;

\echo
\echo 'security fixes: all passed'
