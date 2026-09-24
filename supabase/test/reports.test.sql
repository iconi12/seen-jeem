-- ============================================================
-- التقارير — مبيعات شهر، من يوم ١ إلى يوم ١ بتوقيت الرياض.
--
--   supabase/test/run.sh
--
-- The failures worth guarding are the quiet ones: an order counted in
-- the wrong month because the boundary was drawn in UTC, an unpaid basket
-- counted as money, and per-package figures that do not add up to the
-- month's total — each of which would make the report wrong without ever
-- looking wrong.
--
-- The fixtures live in March and April 2030 so nothing else in the suite
-- can land in the months being measured.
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

drop table if exists rp_ctx;
create table rp_ctx (k text primary key, val text);
truncate rp_ctx;

-- Clean slate for the months under test.
delete from public.order_items where order_id in (
  select id from public.orders where created_at >= '2030-01-01' or paid_at >= '2030-01-01');
delete from public.orders where created_at >= '2030-01-01' or paid_at >= '2030-01-01';
delete from public.order_items where package_id in (
  select id from public.packages where badge = 'اختبار التقارير');
delete from public.packages where badge = 'اختبار التقارير';

insert into auth.users (id, email) values
  ('aaaa0000-0000-0000-0000-00000000000a', 'rep-a@test.local'),
  ('aaaa0000-0000-0000-0000-00000000000b', 'rep-b@test.local')
on conflict (id) do nothing;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

do $$
declare v_small uuid; v_big uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (1, 10, 'ر.س', '{}', 'اختبار التقارير', 970, true) returning id into v_small;
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (5, 40, 'ر.س', '{}', 'اختبار التقارير', 971, true) returning id into v_big;
  insert into rp_ctx values ('small', v_small::text), ('big', v_big::text);
end $$;

/**
 * One order, written as the checkout would have written it. `p_paid` is a
 * Riyadh wall-clock time; null leaves the order unpaid.
 */
create or replace function rp_order(
  p_user uuid, p_created text, p_paid text, p_status text,
  p_small int, p_big int, p_discount numeric default 0, p_coupon text default null,
  p_sale numeric default 0
) returns uuid language plpgsql as $$
declare
  v_id uuid; v_sub numeric;
  v_s uuid := (select val::uuid from rp_ctx where k = 'small');
  v_b uuid := (select val::uuid from rp_ctx where k = 'big');
begin
  v_sub := p_small * 10 + p_big * 40;
  insert into public.orders (user_id, status, subtotal, discount, total, currency,
                             games_total, coupon_code, provider, paid_at, created_at,
                             sale_total)
  values (p_user, p_status, v_sub, p_discount, v_sub - p_discount, 'ر.س',
          p_small * 1 + p_big * 5, p_coupon,
          case when p_status = 'paid' then 'moyasar' end,
          case when p_paid is null then null
               else (p_paid::timestamp at time zone 'Asia/Riyadh') end,
          (p_created::timestamp at time zone 'Asia/Riyadh'),
          p_sale)
  returning id into v_id;
  if p_small > 0 then
    insert into public.order_items (order_id, package_id, games, unit_price, quantity, line_total)
    values (v_id, v_s, 1, 10, p_small, p_small * 10);
  end if;
  if p_big > 0 then
    insert into public.order_items (order_id, package_id, games, unit_price, quantity, line_total)
    values (v_id, v_b, 5, 40, p_big, p_big * 40);
  end if;
  return v_id;
end $$;

-- March 2030
--  A: 2 small            = 20, paid 1 March 00:05 Riyadh (= 28 Feb 21:05 UTC)
--  A: 1 big, coupon −10  = 30, paid 12 March
--  B: 1 small + 1 big    = 50, paid 31 March 23:55 Riyadh (= 31 Mar 20:55 UTC)
--  B: 1 big              = 40, created 31 March, paid 1 April 00:10 Riyadh → APRIL
--  B: 3 small            = 30, created 20 March, never paid → not money
--  A: 1 small, 100% off  = 0,  paid 15 March → a free order
-- February 2030
--  A: 1 big              = 40, paid 10 Feb — the comparison month
select rp_order('aaaa0000-0000-0000-0000-00000000000a', '2030-03-01 00:01', '2030-03-01 00:05', 'paid', 2, 0);
select rp_order('aaaa0000-0000-0000-0000-00000000000a', '2030-03-12 10:00', '2030-03-12 10:02', 'paid', 0, 1, 10, 'RPT10');
select rp_order('aaaa0000-0000-0000-0000-00000000000b', '2030-03-31 23:50', '2030-03-31 23:55', 'paid', 1, 1);
select rp_order('aaaa0000-0000-0000-0000-00000000000b', '2030-03-31 23:58', '2030-04-01 00:10', 'paid', 0, 1);
select rp_order('aaaa0000-0000-0000-0000-00000000000b', '2030-03-20 12:00', null, 'pending_payment', 3, 0);
select rp_order('aaaa0000-0000-0000-0000-00000000000a', '2030-03-15 09:00', '2030-03-15 09:00', 'paid', 1, 0, 10, 'RPTFREE');
select rp_order('aaaa0000-0000-0000-0000-00000000000a', '2030-02-10 09:00', '2030-02-10 09:01', 'paid', 0, 1);

\echo
\echo '-- the month is day 1 to day 1, in Riyadh -----------------'

do $$
declare v jsonb := public.admin_sales_report('2030-03-17');
begin
  perform test_assert(v ->> 'month' = '2030-03-01',
    format('any day in the month reports the whole month (%s)', v ->> 'month'));
  perform test_assert((v ->> 'from')::timestamptz = '2030-02-28 21:00:00+00',
    'it starts at midnight on the 1st, Riyadh time — 21:00 UTC the day before');
  perform test_assert((v ->> 'to')::timestamptz = '2030-03-31 21:00:00+00',
    'and ends at midnight on the next 1st');

  -- Four paid orders fall in March: 20 + 30 + 50 + 0.
  perform test_assert((v -> 'summary' ->> 'orders')::int = 4,
    format('four paid orders in March (%s)', v -> 'summary' ->> 'orders'));
  perform test_assert((v -> 'summary' ->> 'revenue')::numeric = 100,
    format('revenue is ١٠٠ (%s)', v -> 'summary' ->> 'revenue'));
end $$;

-- THE BOUNDARY CASES. In UTC both of these land on the wrong side.
do $$
declare v jsonb := public.admin_sales_report('2030-03-01');
        v_first jsonb; v_last jsonb;
begin
  select d into v_first from jsonb_array_elements(v -> 'daily') d where d ->> 'day' = '2030-03-01';
  select d into v_last  from jsonb_array_elements(v -> 'daily') d where d ->> 'day' = '2030-03-31';
  perform test_assert((v_first ->> 'revenue')::numeric = 20,
    format('00:05 on 1 March counts on 1 March, not 28 Feb (%s)', v_first ->> 'revenue'));
  perform test_assert((v_last ->> 'revenue')::numeric = 50,
    format('23:55 on 31 March counts on 31 March (%s)', v_last ->> 'revenue'));
  perform test_assert(jsonb_array_length(v -> 'daily') = 31,
    format('every day of March has a row, sales or not (%s)', jsonb_array_length(v -> 'daily')));
end $$;

-- The sale date is when it was PAID.
do $$
declare v jsonb := public.admin_sales_report('2030-04-01');
begin
  perform test_assert((v -> 'summary' ->> 'revenue')::numeric = 40,
    format('a basket opened 31 March and paid 1 April is April money (%s)',
           v -> 'summary' ->> 'revenue'));
end $$;

\echo
\echo '-- only paid orders are money ----------------------------'

do $$
declare v jsonb := public.admin_sales_report('2030-03-01');
begin
  perform test_assert((v -> 'summary' ->> 'pending')::int = 1,
    'the unpaid basket is reported as pending');
  perform test_assert((v -> 'summary' ->> 'pending_value')::numeric = 30,
    'with its value, ٣٠');
  perform test_assert(not exists (
      select 1 from jsonb_array_elements(v -> 'orders') o where (o ->> 'total')::numeric = 30
        and o ->> 'coupon' is null and o ->> 'items' = '1 لعبة × 3'),
    'and it is NOT in the list of sales');
  perform test_assert(exists (
      select 1 from jsonb_array_elements(v -> 'orders') o where o ->> 'items' = '1 لعبة × 2'),
    'orders name their packages in words («1 لعبة × 2»)');
  perform test_assert((v -> 'summary' ->> 'free_orders')::int = 1,
    'a 100% coupon is a sale worth nothing, counted as free');
  perform test_assert((v -> 'summary' ->> 'coupon_discount')::numeric = 20,
    format('coupon discount is ١٠ + ١٠ (%s)', v -> 'summary' ->> 'coupon_discount'));
end $$;

\echo
\echo '-- packages ----------------------------------------------'

do $$
declare v jsonb := public.admin_sales_report('2030-03-01');
        v_small jsonb; v_big jsonb; v_sum numeric;
begin
  select p into v_small from jsonb_array_elements(v -> 'packages') p
   where p ->> 'package_id' = (select val from rp_ctx where k = 'small');
  select p into v_big from jsonb_array_elements(v -> 'packages') p
   where p ->> 'package_id' = (select val from rp_ctx where k = 'big');

  -- small: 2 + 1 + 1 = 4 units; big: 1 + 1 = 2 units.
  perform test_assert((v_small ->> 'units')::int = 4,
    format('four of the ١-game package sold (%s)', v_small ->> 'units'));
  perform test_assert((v_big ->> 'units')::int = 2,
    format('two of the ٥-game package (%s)', v_big ->> 'units'));
  perform test_assert(v -> 'packages' -> 0 ->> 'package_id' = (select val from rp_ctx where k = 'small'),
    'the best seller comes first');

  -- The coupon comes off the lines it was on. small: 20 + 10 + (10 free → 0) = 30;
  -- big: 30 (after its −10) + 40 = 70. 30 + 70 = 100, the month's revenue.
  perform test_assert((v_small ->> 'revenue')::numeric = 30,
    format('the ١-game package brought in ٣٠ after coupons (%s)', v_small ->> 'revenue'));
  perform test_assert((v_big ->> 'revenue')::numeric = 70,
    format('the ٥-game package ٧٠ (%s)', v_big ->> 'revenue'));

  select sum((p ->> 'revenue')::numeric) into v_sum from jsonb_array_elements(v -> 'packages') p;
  perform test_assert(v_sum = (v -> 'summary' ->> 'revenue')::numeric,
    format('the packages add up to exactly the month (%s = %s)', v_sum, v -> 'summary' ->> 'revenue'));
  perform test_assert((v -> 'summary' ->> 'units')::int = 6, 'six packages sold in all');
  perform test_assert((v -> 'summary' ->> 'games')::int = 4 + 10,
    format('fourteen games sold (%s)', v -> 'summary' ->> 'games'));
end $$;

\echo
\echo '-- buyers and the month before ---------------------------'

do $$
declare v jsonb := public.admin_sales_report('2030-03-01');
begin
  perform test_assert((v -> 'summary' ->> 'buyers')::int = 2, 'two buyers in March');
  -- A bought in February, so only B is new.
  perform test_assert((v -> 'summary' ->> 'new_buyers')::int = 1,
    format('one of them is new — the other bought in February (%s)',
           v -> 'summary' ->> 'new_buyers'));
  perform test_assert((v -> 'previous' ->> 'revenue')::numeric = 40,
    format('February is there to compare against, ٤٠ (%s)', v -> 'previous' ->> 'revenue'));
  perform test_assert((v -> 'previous' ->> 'units')::int = 1, 'one package in February');
end $$;

\echo
\echo '-- coupons -----------------------------------------------'

do $$
declare v jsonb := public.admin_sales_report('2030-03-01');
        c jsonb;
begin
  select x into c from jsonb_array_elements(v -> 'coupons') x where x ->> 'code' = 'RPT10';
  perform test_assert((c ->> 'uses')::int = 1 and (c ->> 'discount')::numeric = 10,
    'each code reports its uses and what it gave away');
  perform test_assert(jsonb_array_length(v -> 'coupons') = 2, 'both March codes listed');
end $$;

\echo
\echo '-- an empty month and the gate ---------------------------'

do $$
declare v jsonb := public.admin_sales_report('2031-06-01');
begin
  perform test_assert((v -> 'summary' ->> 'revenue')::numeric = 0, 'a month with no sales is zeros');
  perform test_assert(jsonb_array_length(v -> 'packages') = 0
                      and jsonb_array_length(v -> 'orders') = 0,
    'and empty lists, not nulls');
  perform test_assert(jsonb_array_length(v -> 'daily') = 30, 'June still has thirty days');
end $$;

do $$
declare v_ok boolean := false;
begin
  perform set_config('test.user_id', 'aaaa0000-0000-0000-0000-00000000000a', false);
  begin
    perform public.admin_sales_report('2030-03-01');
  exception when others then
    v_ok := sqlerrm like 'admin_required%';
  end;
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform test_assert(v_ok, 'a customer cannot read the report');
end $$;

\echo
\echo '-- the checkout now records the sale discount ------------'

-- Without this the report has no way of knowing what the site-wide sale
-- gave away: the order held only the price AFTER it.
do $$
declare v_o jsonb; v_row public.orders%rowtype; v_base numeric;
begin
  perform public.admin_set_sale_percent(20);
  perform set_config('test.user_id', 'aaaa0000-0000-0000-0000-00000000000b', false);
  v_o := public.create_order(jsonb_build_array(jsonb_build_object(
           'package_id', (select val from rp_ctx where k = 'big'), 'quantity', 1)));
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_set_sale_percent(0);

  select * into v_row from public.orders where id = (v_o ->> 'order_id')::uuid;
  select base_unit_price into v_base from public.order_items where order_id = v_row.id;

  perform test_assert(v_row.sale_total = 8,
    format('a ٤٠ package at ٢٠٪ records ٨ of sale on the order (%s)', v_row.sale_total));
  perform test_assert(v_base = 40, 'and the line keeps the price before the sale');
  perform test_assert(v_row.total = 32, 'the customer is still charged ٣٢');
end $$;

drop function if exists rp_order(uuid, text, text, text, int, int, numeric, text, numeric);

\echo
\echo 'REPORT CHECKS PASSED'
