-- ============================================================
-- أكواد خصم على باقات معيّنة.
--
--   supabase/test/run.sh
--
-- A code that takes half off two packages must take NOTHING off the rest.
-- The failure worth guarding is the quiet one: a restriction that is
-- stored, shown in the admin panel, and then ignored by the arithmetic —
-- so the code discounts everything and nobody notices until the month's
-- takings are short.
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

create table if not exists cp_ctx (k text primary key, v text);
truncate cp_ctx;

delete from public.coupon_packages where coupon_id in (
  select id from public.coupons where code like 'CPTEST%');
delete from public.coupons where code like 'CPTEST%';
delete from public.order_items where package_id in (
  select id from public.packages where badge = 'اختبار الأكواد');
delete from public.packages where badge = 'اختبار الأكواد';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';
select public.admin_set_sale_percent(0);

-- Round numbers so every assertion below can be read as arithmetic.
do $$
declare v_a uuid; v_b uuid; v_c uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (1, 20, 'ر.س', '{}', 'اختبار الأكواد', 960, true) returning id into v_a;
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (5, 60, 'ر.س', '{}', 'اختبار الأكواد', 961, true) returning id into v_b;
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (9, 100, 'ر.س', '{}', 'اختبار الأكواد', 962, true) returning id into v_c;
  insert into cp_ctx values ('a', v_a::text), ('b', v_b::text), ('c', v_c::text);
end $$;

/** The basket, as jsonb, from the context table. */
create or replace function cp_basket(p_keys text[], p_qty integer default 1)
returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object(
           'package_id', (select v::uuid from cp_ctx where k = x), 'quantity', p_qty))
  from unnest(p_keys) x;
$$;

\echo
\echo '-- no restriction still means everything ----------------'

-- Every coupon written before this feature existed has no rows in
-- coupon_packages. They must behave exactly as they did.
do $$
declare v_q jsonb;
begin
  perform public.admin_save_coupon(null, 'CPTESTALL', 'percent', 50, 0, null, null, null, true);
  v_q := public.price_basket(cp_basket(array['a','b']), 'CPTESTALL');

  perform test_assert((v_q ->> 'subtotal')::numeric = 80, 'the basket is ٨٠');
  perform test_assert((v_q ->> 'discount')::numeric = 40,
    format('an unrestricted ٥٠٪ takes half of ALL of it (%s)', v_q ->> 'discount'));
  perform test_assert((v_q ->> 'coupon_error') is null, 'and is accepted');
end $$;

\echo
\echo '-- restricted to one package ---------------------------'

do $$
declare v_q jsonb;
begin
  perform public.admin_save_coupon(
    null, 'CPTESTONE', 'percent', 50, 0, null, null, null, true,
    array[(select v::uuid from cp_ctx where k = 'a')]);

  -- THE ONE THAT MATTERS. Half of the ٢٠, nothing off the ٦٠.
  v_q := public.price_basket(cp_basket(array['a','b']), 'CPTESTONE');
  perform test_assert((v_q ->> 'subtotal')::numeric = 80, 'the basket is still ٨٠');
  perform test_assert((v_q ->> 'discount')::numeric = 10,
    format('the code takes half of the ٢٠ only — ١٠, not ٤٠ (%s)', v_q ->> 'discount'));
  perform test_assert((v_q ->> 'total')::numeric = 70, 'so the total is ٧٠');

  -- And the quantity multiplies within the eligible package, not across.
  v_q := public.price_basket(cp_basket(array['a'], 3), 'CPTESTONE');
  perform test_assert((v_q ->> 'discount')::numeric = 30,
    format('three of the eligible package discount three times (%s)', v_q ->> 'discount'));
end $$;

-- Said out loud rather than silently applying zero. A code that is
-- accepted and changes no number is, to the customer, a broken site.
do $$
declare v_q jsonb;
begin
  v_q := public.price_basket(cp_basket(array['b','c']), 'CPTESTONE');
  perform test_assert((v_q ->> 'coupon_error') = 'coupon_not_for_these_packages',
    format('a basket with none of the covered packages is refused BY NAME (%s)',
           coalesce(v_q ->> 'coupon_error', 'accepted')));
  perform test_assert((v_q ->> 'discount')::numeric = 0, 'and nothing comes off');
  perform test_assert((v_q ->> 'total')::numeric = 160, 'the customer pays the full ١٦٠');
  perform test_assert(v_q -> 'coupon' = 'null'::jsonb,
    'and the code is not reported as applied');
end $$;

\echo
\echo '-- restricted to two of three --------------------------'

do $$
declare v_q jsonb;
begin
  perform public.admin_save_coupon(
    null, 'CPTESTTWO', 'percent', 50, 0, null, null, null, true,
    array[(select v::uuid from cp_ctx where k = 'a'),
          (select v::uuid from cp_ctx where k = 'b')]);

  v_q := public.price_basket(cp_basket(array['a','b','c']), 'CPTESTTWO');
  perform test_assert((v_q ->> 'subtotal')::numeric = 180, 'the basket is ١٨٠');
  perform test_assert((v_q ->> 'discount')::numeric = 40,
    format('half of ٢٠+٦٠ — ٤٠, and the ١٠٠ is untouched (%s)', v_q ->> 'discount'));
  perform test_assert((v_q ->> 'total')::numeric = 140, 'so the total is ١٤٠');
end $$;

\echo
\echo '-- a fixed code cannot spill onto what it excludes ------'

do $$
declare v_q jsonb;
begin
  -- ٥٠ off, but only the ٢٠ package is covered. It must take ٢٠, not ٥٠,
  -- and certainly not reach into the ٦٠ beside it.
  perform public.admin_save_coupon(
    null, 'CPTESTFIX', 'fixed', 50, 0, null, null, null, true,
    array[(select v::uuid from cp_ctx where k = 'a')]);

  v_q := public.price_basket(cp_basket(array['a','b']), 'CPTESTFIX');
  perform test_assert((v_q ->> 'discount')::numeric = 20,
    format('a ٥٠ fixed code on a ٢٠ package takes ٢٠ (%s)', v_q ->> 'discount'));
  perform test_assert((v_q ->> 'total')::numeric = 60,
    'and the excluded ٦٠ is paid in full');
  perform test_assert((v_q ->> 'total')::numeric >= 0, 'the total never goes negative');
end $$;

\echo
\echo '-- the sale and the restriction stack once each ---------'

-- The coupon comes off the SALE price of the covered package. Measured on
-- the pre-sale figure it would hand out the sale twice.
do $$
declare v_q jsonb;
begin
  perform public.admin_set_sale_percent(50);
  -- ٢٠ at ٥٠٪ → ١٠ off → ١٠. ٦٠ at ٥٠٪ → ٣٠ off → ٣٠.
  v_q := public.price_basket(cp_basket(array['a','b']), 'CPTESTONE');
  perform test_assert((v_q ->> 'subtotal')::numeric = 40,
    format('the sale takes the basket to ٤٠ (%s)', v_q ->> 'subtotal'));
  perform test_assert((v_q ->> 'discount')::numeric = 5,
    format('and the code takes half of the SALE price of the ٢٠ — ٥ (%s)',
           v_q ->> 'discount'));
  perform test_assert((v_q ->> 'total')::numeric = 35, 'total ٣٥');
  perform public.admin_set_sale_percent(0);
end $$;

\echo
\echo '-- editing the restriction replaces it -----------------'

-- The form shows the whole selection, so what it sends IS the whole
-- selection. Merging would make unticking a package do nothing — a bug
-- nobody reports because they assume they misclicked.
do $$
declare v_q jsonb; v_n integer;
begin
  perform public.admin_save_coupon(
    (select id from public.coupons where code = 'CPTESTONE'),
    'CPTESTONE', 'percent', 50, 0, null, null, null, true,
    array[(select v::uuid from cp_ctx where k = 'c')]);

  select count(*) into v_n from public.coupon_packages cp
   join public.coupons c on c.id = cp.coupon_id where c.code = 'CPTESTONE';
  perform test_assert(v_n = 1, format('the old package is gone, not kept (%s rows)', v_n));

  v_q := public.price_basket(cp_basket(array['a']), 'CPTESTONE');
  perform test_assert((v_q ->> 'coupon_error') = 'coupon_not_for_these_packages',
    'the package it used to cover is no longer covered');

  v_q := public.price_basket(cp_basket(array['c']), 'CPTESTONE');
  perform test_assert((v_q ->> 'discount')::numeric = 50, 'and the new one is');
end $$;

-- Clearing the list restores «every package».
do $$
declare v_q jsonb;
begin
  perform public.admin_save_coupon(
    (select id from public.coupons where code = 'CPTESTONE'),
    'CPTESTONE', 'percent', 50, 0, null, null, null, true, '{}'::uuid[]);

  v_q := public.price_basket(cp_basket(array['a','b']), 'CPTESTONE');
  perform test_assert((v_q ->> 'discount')::numeric = 40,
    format('an emptied list means every package again (%s)', v_q ->> 'discount'));
end $$;

\echo
\echo '-- the admin screen can see the restriction ------------'

do $$
declare v_ids uuid[];
begin
  perform public.admin_save_coupon(
    (select id from public.coupons where code = 'CPTESTTWO'),
    'CPTESTTWO', 'percent', 50, 0, null, null, null, true,
    array[(select v::uuid from cp_ctx where k = 'a'),
          (select v::uuid from cp_ctx where k = 'b')]);

  select package_ids into v_ids from public.admin_list_coupons() where code = 'CPTESTTWO';
  perform test_assert(coalesce(array_length(v_ids, 1), 0) = 2,
    format('the list reports both packages (%s)', coalesce(array_length(v_ids, 1), 0)));

  select package_ids into v_ids from public.admin_list_coupons() where code = 'CPTESTALL';
  perform test_assert(coalesce(array_length(v_ids, 1), 0) = 0,
    'and an unrestricted code reports an empty list');
end $$;

-- A restriction that names a package which does not exist is a code that
-- silently discounts nothing. Refused at the door instead.
do $$
declare v_ok boolean := false;
begin
  begin
    perform public.admin_save_coupon(
      null, 'CPTESTBAD', 'percent', 10, 0, null, null, null, true,
      array['00000000-0000-0000-0000-000000000000'::uuid]);
  exception when others then
    v_ok := sqlerrm like 'unknown_package%';
  end;
  perform test_assert(v_ok, 'an unknown package id is refused by name');
end $$;

-- Retiring a package must not leave a coupon pointing at nothing.
do $$
declare v_n integer; v_pkg uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (2, 30, 'ر.س', '{}', 'اختبار الأكواد', 963, true) returning id into v_pkg;

  perform public.admin_save_coupon(
    null, 'CPTESTDEL', 'percent', 25, 0, null, null, null, true, array[v_pkg]);

  delete from public.packages where id = v_pkg;

  select count(*) into v_n from public.coupon_packages cp
   join public.coupons c on c.id = cp.coupon_id where c.code = 'CPTESTDEL';
  perform test_assert(v_n = 0,
    format('deleting a package clears it from every coupon (%s rows left)', v_n));
end $$;

drop function if exists cp_basket(text[], integer);

\echo
\echo 'COUPON PACKAGE CHECKS PASSED'
