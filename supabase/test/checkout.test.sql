-- ============================================================
-- The basket, the coupons, and the orders.
--
-- This is the money. The tests are weighted accordingly: less about
-- the happy path working and more about the ways someone could pay
-- less than they should, or be charged more than they were shown.
--
-- The three that matter most:
--   • the client cannot name a price,
--   • a coupon cannot be spent past its limit, or before it starts,
--     or after it ends, or below its minimum,
--   • an order records what it charged, and a later price change
--     does not rewrite it.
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
values ('55555555-5555-5555-5555-555555555555', 'buyer@test.local')
on conflict do nothing;
insert into public.profiles (id, is_admin)
values ('55555555-5555-5555-5555-555555555555', false)
on conflict (id) do update set is_admin = false;

-- A clean set of packages to price against, independent of the seed.
do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_save_package(null, 3, 20.00, array['ثلاث مباريات'], null, 90, true, 'ر.س');
  perform public.admin_save_package(null, 7, 50.00, array['سبع مباريات'], null, 91, true, 'ر.س');
end
$$;

\echo ''
\echo '── pricing the basket ──────────────────────────────────'

do $$
declare v_a uuid; v_b uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;
  select id into v_b from public.packages where games = 7 and sort_order = 91;

  v_q := public.checkout_quote(jsonb_build_array(
    jsonb_build_object('package_id', v_a, 'quantity', 2),
    jsonb_build_object('package_id', v_b, 'quantity', 1)));

  perform test_assert((v_q ->> 'subtotal')::numeric = 90.00,
    'the subtotal is the server''s arithmetic, not the client''s');
  perform test_assert((v_q ->> 'games')::int = 13,
    'and the games add up across quantities');
  perform test_assert((v_q ->> 'discount')::numeric = 0, 'no coupon, no discount');
  perform test_assert((v_q ->> 'total')::numeric = 90.00, 'so the total is the subtotal');
end
$$;

-- The whole point of pricing server-side.
do $$
declare v_a uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  -- A price, a total and a games count, all invented by the caller.
  v_q := public.checkout_quote(jsonb_build_array(jsonb_build_object(
    'package_id', v_a, 'quantity', 1,
    'price', 0.01, 'unit_price', 0.01, 'total', 0.01, 'games', 999)));

  perform test_assert((v_q ->> 'subtotal')::numeric = 20.00,
    'a price sent by the client is ignored');
  perform test_assert((v_q ->> 'games')::int = 3,
    'and so is a games count sent by the client');
end
$$;

do $$
declare v_a uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  -- Quantity is clamped, not trusted: 0 and 10000 are both attacks on the
  -- total, in opposite directions.
  v_q := public.checkout_quote(jsonb_build_array(
    jsonb_build_object('package_id', v_a, 'quantity', 0)));
  perform test_assert((v_q ->> 'subtotal')::numeric = 20.00, 'quantity 0 is treated as 1');

  v_q := public.checkout_quote(jsonb_build_array(
    jsonb_build_object('package_id', v_a, 'quantity', 10000)));
  perform test_assert((v_q ->> 'subtotal')::numeric = 20.00 * 99,
    'and a huge quantity is capped at 99');

  begin
    perform public.checkout_quote('[]'::jsonb);
    perform test_assert(false, 'an empty basket is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  an empty basket is refused';
  end;

  begin
    perform public.checkout_quote(jsonb_build_array(jsonb_build_object(
      'package_id', '00000000-0000-0000-0000-000000000000'::uuid, 'quantity', 1)));
    perform test_assert(false, 'a package that no longer exists is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a package that no longer exists is refused';
  end;
end
$$;

-- A basket kept in a browser outlives the shop.
do $$
declare v_id uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v_id := (public.admin_save_package(null, 4, 30.00, '{}', null, 92, true) ->> 'id')::uuid;
  perform public.admin_save_package(v_id, 4, 30.00, '{}', null, 92, false);

  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  begin
    perform public.checkout_quote(jsonb_build_array(
      jsonb_build_object('package_id', v_id, 'quantity', 1)));
    perform test_assert(false, 'a package hidden since the basket was filled is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a package hidden since the basket was filled is refused';
  end;
end
$$;

\echo ''
\echo '── the coupons ─────────────────────────────────────────'

do $$
declare v_a uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_save_coupon(null, 'eid10', 'percent', 10, 0, null, null, null, true);
  perform public.admin_save_coupon(null, 'FLAT5', 'fixed', 5, 0, null, null, null, true);
  perform public.admin_save_coupon(null, 'BIG', 'fixed', 999, 0, null, null, null, true);
  perform public.admin_save_coupon(null, 'MIN100', 'percent', 50, 100, null, null, null, true);
  perform public.admin_save_coupon(null, 'OFF', 'percent', 50, 0, null, null, null, false);

  perform test_assert(exists (select 1 from public.coupons where code = 'EID10'),
    'a code typed in lower case is stored upper case');

  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'eid10');
  perform test_assert((v_q ->> 'discount')::numeric = 2.00,
    'a percent coupon takes its percent');
  perform test_assert((v_q ->> 'total')::numeric = 18.00, 'and the total follows');
  perform test_assert(v_q -> 'coupon' ->> 'code' = 'EID10',
    'and a lower-case code still matches');

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'FLAT5');
  perform test_assert((v_q ->> 'total')::numeric = 15.00, 'a fixed coupon takes its amount');

  -- The one that would hand back change.
  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'BIG');
  perform test_assert((v_q ->> 'discount')::numeric = 20.00,
    'a coupon bigger than the basket is capped at the basket');
  perform test_assert((v_q ->> 'total')::numeric = 0,
    'so the total is zero, never negative');
end
$$;

do $$
declare v_a uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'NOPE');
  perform test_assert(v_q ->> 'coupon_error' = 'unknown_coupon',
    'an unknown code is named as unknown');
  perform test_assert((v_q ->> 'total')::numeric = 20.00, 'and changes nothing');

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'OFF');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_inactive',
    'a deactivated coupon is refused');

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'MIN100');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_min_total',
    'a coupon below its minimum is refused');
  perform test_assert((v_q ->> 'discount')::numeric = 0, 'and takes nothing');

  -- Above the minimum it works, which is what makes the refusal meaningful.
  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 6)), 'MIN100');
  perform test_assert(v_q ->> 'coupon_error' is null and (v_q ->> 'discount')::numeric = 60.00,
    'and works once the basket clears it');
end
$$;

do $$
declare v_a uuid; v_q jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_save_coupon(null, 'EARLY', 'fixed', 5, 0, null,
    now() + interval '2 days', null, true);
  perform public.admin_save_coupon(null, 'LATE', 'fixed', 5, 0, null,
    null, now() - interval '1 day', true);

  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'EARLY');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_not_started',
    'a coupon that has not started is refused');

  v_q := public.checkout_quote(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'LATE');
  perform test_assert(v_q ->> 'coupon_error' = 'coupon_expired',
    'and an expired one is refused');
end
$$;

\echo ''
\echo '── placing an order ────────────────────────────────────'

do $$
declare v_a uuid; v_res jsonb; v_id uuid; v_o public.orders%rowtype;
begin
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 2)), 'EID10');
  v_id := (v_res ->> 'order_id')::uuid;
  select * into v_o from public.orders where id = v_id;

  perform test_assert(v_o.status = 'pending_payment',
    'an order starts unpaid — nothing here charges anyone');
  perform test_assert(v_o.subtotal = 40.00 and v_o.discount = 4.00 and v_o.total = 36.00,
    'and records the arithmetic it was placed on');
  perform test_assert(v_o.games_total = 6, 'with the games it will grant');
  perform test_assert(v_o.coupon_code = 'EID10', 'and the coupon it used');
  perform test_assert(
    (select count(*) from public.order_items where order_id = v_id) = 1,
    'the lines are stored');
  perform test_assert(
    (select unit_price from public.order_items where order_id = v_id) = 20.00,
    'each with the price it charged, copied not referenced');

  -- No games yet. This is the part that must not drift.
  perform test_assert(
    coalesce((select games_remaining from public.entitlements
               where user_id = '55555555-5555-5555-5555-555555555555'), 0) = 0,
    'and no games are granted before payment');
  perform test_assert(
    (select redeemed_count from public.coupons where code = 'EID10') = 0,
    'nor is the coupon spent by an unpaid order');
end
$$;

-- A price change must not rewrite a receipt.
do $$
declare v_a uuid; v_id uuid;
begin
  select id into v_a from public.packages where games = 3 and sort_order = 90;
  select id into v_id from public.orders
   where user_id = '55555555-5555-5555-5555-555555555555'
   order by created_at desc limit 1;

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_save_package(v_a, 3, 99.00, array['ثلاث مباريات'], null, 90, true, 'ر.س');

  perform test_assert((select total from public.orders where id = v_id) = 36.00,
    'raising the price later does not change what an old order charged');
  perform test_assert(
    (select unit_price from public.order_items where order_id = v_id) = 20.00,
    'nor its line prices');

  perform public.admin_save_package(v_a, 3, 20.00, array['ثلاث مباريات'], null, 90, true, 'ر.س');
end
$$;

\echo ''
\echo '── paying, and who may say so ──────────────────────────'

do $$
declare v_id uuid;
begin
  select id into v_id from public.orders
   where user_id = '55555555-5555-5555-5555-555555555555'
   order by created_at desc limit 1;

  -- The customer must not be able to mark their own order paid.
  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  perform test_assert(
    not has_function_privilege('authenticated',
      'public.mark_order_paid(uuid, text, text)', 'execute'),
    'a signed-in customer cannot call mark_order_paid at all');
  perform test_assert(
    not has_function_privilege('anon',
      'public.mark_order_paid(uuid, text, text)', 'execute'),
    'and neither can an anonymous visitor');

  -- The webhook runs with the service role, which bypasses grants. Here the
  -- test calls it directly, which is what that role would do.
  perform public.mark_order_paid(v_id, 'moyasar', 'test_ref_1');

  perform test_assert((select status from public.orders where id = v_id) = 'paid',
    'the webhook marks it paid');
  perform test_assert(
    (select games_remaining from public.entitlements
      where user_id = '55555555-5555-5555-5555-555555555555') = 6,
    'and THAT is when the games are granted');
  perform test_assert(
    (select redeemed_count from public.coupons where code = 'EID10') = 1,
    'and when the coupon is spent');
end
$$;

-- A provider that retries must not pay twice.
do $$
declare v_id uuid; v_res jsonb;
begin
  select id into v_id from public.orders
   where user_id = '55555555-5555-5555-5555-555555555555'
   order by created_at desc limit 1;

  v_res := public.mark_order_paid(v_id, 'moyasar', 'test_ref_1');

  perform test_assert((v_res ->> 'repeated')::boolean,
    'a repeated webhook says so');
  perform test_assert(
    (select games_remaining from public.entitlements
      where user_id = '55555555-5555-5555-5555-555555555555') = 6,
    'and does not add the games a second time');
  perform test_assert(
    (select redeemed_count from public.coupons where code = 'EID10') = 1,
    'nor spend the coupon a second time');
end
$$;

\echo ''
\echo '── the redemption cap ──────────────────────────────────'

do $$
declare v_a uuid; v_id uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_save_coupon(null, 'ONCE', 'fixed', 5, 0, 1, null, null, true);

  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  select id into v_a from public.packages where games = 3 and sort_order = 90;

  v_id := (public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'ONCE')
    ->> 'order_id')::uuid;
  perform public.mark_order_paid(v_id, 'moyasar', 'ref_once');

  perform test_assert(
    (select redeemed_count from public.coupons where code = 'ONCE') = 1,
    'the capped coupon is spent once');

  perform test_assert(
    public.checkout_quote(
      jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'ONCE')
      ->> 'coupon_error' = 'coupon_used_up',
    'and the next basket is told it is used up');

  begin
    perform public.create_order(
      jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'ONCE');
    perform test_assert(false, 'and an order cannot be placed on it');
  exception when sqlstate '22023' then
    raise notice '  PASS  and an order cannot be placed on it';
  end;
end
$$;

\echo ''
\echo '── who can see what ────────────────────────────────────'

do $$
begin
  -- The coupons table has RLS on and NO policy: a customer must be able to
  -- try a code, never to list them.
  perform test_assert(
    (select relrowsecurity from pg_class where oid = 'public.coupons'::regclass),
    'row security is on for coupons');
  perform test_assert(
    (select count(*) from pg_policies where tablename = 'coupons') = 0,
    'and no policy lets anyone read the list directly');

  perform set_config('test.user_id', '55555555-5555-5555-5555-555555555555', false);
  begin
    perform public.admin_list_coupons();
    perform test_assert((select count(*) from public.admin_list_coupons()) = 0,
      'a non-admin sees no coupons in the admin listing');
  exception when others then
    raise notice '  PASS  a non-admin cannot read the admin coupon listing';
  end;

  begin
    perform public.admin_save_coupon(null, 'HACK', 'percent', 90);
    perform test_assert(false, 'a non-admin cannot create a coupon');
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot create a coupon';
  end;

  perform test_assert(not exists (select 1 from public.coupons where code = 'HACK'),
    'and none was created');
end
$$;

do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  begin
    perform public.admin_save_coupon(null, 'خصم', 'percent', 10);
    perform test_assert(false, 'an Arabic code is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  an Arabic code is refused — it has to be typed on a phone';
  end;

  begin
    perform public.admin_save_coupon(null, 'TOOBIG', 'percent', 150);
    perform test_assert(false, 'a percent over 100 is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a percent over 100 is refused';
  end;

  begin
    perform public.admin_save_coupon(null, 'BACKWARDS', 'fixed', 5, 0, null,
      now() + interval '2 days', now(), true);
    perform test_assert(false, 'a window that ends before it starts is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a window that ends before it starts is refused';
  end;

  -- A coupon an order points at is history; deleting it would erase what a
  -- customer was given.
  begin
    perform public.admin_delete_coupon((select id from public.coupons where code = 'EID10'));
    perform test_assert(false, 'a coupon that was used cannot be deleted');
  exception when sqlstate '22023' then
    raise notice '  PASS  a coupon that was used cannot be deleted';
  end;

  perform test_assert(
    (select orders_paid from public.admin_list_coupons() where code = 'EID10') = 1,
    'and the admin listing shows how many paid orders used it');

  -- One that nobody used is a typo, not history.
  perform public.admin_save_coupon(null, 'TYPO', 'fixed', 1, 0, null, null, null, true);
  perform public.admin_delete_coupon((select id from public.coupons where code = 'TYPO'));
  perform test_assert(not exists (select 1 from public.coupons where code = 'TYPO'),
    'an unused coupon can be deleted');
end
$$;

\echo ''
-- ── The webhook has to be able to find the order twice ──────
--
-- Moyasar delivers a webhook more than once. The second delivery arrives
-- holding the INVOICE id and looks the order up by provider_ref. If
-- marking it paid moved that column to the payment id, the retry finds
-- nothing, gets a 404, and Moyasar keeps retrying an order that is
-- already settled.

\echo '-- a retried webhook still finds its order ---------------'

do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_pkg   uuid;
  v_order uuid;
  v_o     public.orders%rowtype;
  v_found uuid;
begin
  perform set_config('test.user_id', v_user::text, false);

  select id into v_pkg from public.packages where is_published order by games limit 1;
  v_order := (public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)),
    null) ->> 'order_id')::uuid;

  -- What moyasar-create writes: the invoice it opened.
  update public.orders set provider = 'moyasar', provider_ref = 'inv_TEST_1'
   where id = v_order;

  perform public.mark_order_paid(v_order, 'moyasar', 'pay_TEST_1');

  select * into v_o from public.orders where id = v_order;
  perform test_assert(v_o.status = 'paid', 'the order is paid');
  perform test_assert(v_o.provider_ref = 'inv_TEST_1',
    'paying does not move provider_ref off the invoice');
  perform test_assert(v_o.payment_ref = 'pay_TEST_1',
    'and the payment that settled it is recorded separately');

  -- The retry's lookup, exactly as the webhook does it.
  select id into v_found from public.orders where provider_ref = 'inv_TEST_1';
  perform test_assert(v_found = v_order,
    'a retried webhook can still find the order by invoice id');

  perform test_assert(
    (public.mark_order_paid(v_order, 'moyasar', 'pay_TEST_1') ->> 'repeated') = 'true',
    'and marking it again is a no-op that reports itself');
end $$;

-- An order paid with no invoice recorded still keeps a reference.
do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_pkg   uuid;
  v_order uuid;
  v_o     public.orders%rowtype;
begin
  perform set_config('test.user_id', v_user::text, false);
  select id into v_pkg from public.packages where is_published order by games limit 1;
  v_order := (public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)),
    null) ->> 'order_id')::uuid;

  perform public.mark_order_paid(v_order, 'moyasar', 'pay_TEST_2');
  select * into v_o from public.orders where id = v_order;
  perform test_assert(v_o.provider_ref = 'pay_TEST_2',
    'with no invoice on the order, provider_ref falls back to the payment id');
end $$;


-- ── An order that costs nothing ─────────────────────────────
--
-- A 100% coupon is a legitimate thing to hand out, and it used to leave
-- the customer with an order that could never be paid: the payment page
-- refuses anything under 1 SAR, and nothing else could move an order to
-- `paid`. The prize was an error message.

\echo '-- a free order completes itself ------------------------'

do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_pkg   uuid;
  v_res   jsonb;
  v_o     public.orders%rowtype;
  v_before integer;
  v_after  integer;
  v_games  integer;
begin
  perform set_config('test.user_id', v_user::text, false);
  update public.profiles set is_admin = true where id = v_user;

  perform public.admin_save_coupon(
    null, 'ALLFREE', 'percent', 100, 0, null, null, null, true);

  select id, games into v_pkg, v_games
    from public.packages where is_published order by games limit 1;

  select coalesce(games_remaining, 0) into v_before
    from public.entitlements where user_id = v_user;

  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)),
    'ALLFREE');

  perform test_assert((v_res ->> 'total')::numeric = 0, 'the order costs nothing');
  perform test_assert(v_res ->> 'status' = 'paid',
    'and is reported as settled, not left awaiting a payment that cannot happen');

  select * into v_o from public.orders where id = (v_res ->> 'order_id')::uuid;
  perform test_assert(v_o.status = 'paid', 'the row says paid too');
  perform test_assert(v_o.provider = 'coupon',
    'and records WHY it was never charged: ' || coalesce(v_o.provider, 'null'));

  select coalesce(games_remaining, 0) into v_after
    from public.entitlements where user_id = v_user;
  perform test_assert(v_after = v_before + v_games,
    format('the games actually landed (%s -> %s)', v_before, v_after));

  perform test_assert(
    (select redeemed_count from public.coupons where code = 'ALLFREE') = 1,
    'and the coupon was spent');
end $$;

-- A basket that still costs something must NOT take this path.
do $$
declare
  v_user uuid := '11111111-1111-1111-1111-111111111111';
  v_pkg  uuid;
  v_res  jsonb;
begin
  perform set_config('test.user_id', v_user::text, false);
  select id into v_pkg from public.packages where is_published order by games limit 1;

  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)), null);

  perform test_assert((v_res ->> 'total')::numeric > 0, 'a normal basket costs something');
  perform test_assert(v_res ->> 'status' = 'pending_payment',
    'and is still left unpaid until money actually moves: ' || (v_res ->> 'status'));
end $$;

\echo 'CHECKOUT CHECKS PASSED'
