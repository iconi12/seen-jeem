-- ============================================================
-- الخصم الموسمي — one percentage over every package.
--
--   supabase/test/run.sh
--
-- The property that matters is not the arithmetic, it is the AGREEMENT:
-- the price on the landing card and the price price_basket charges have to
-- be the same number. A sale applied in one and not the other advertises
-- ٢٧ and takes ٣٤, and nobody finds out until a customer reads their bank
-- app.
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

delete from public.order_items where order_id in (
  select id from public.orders where id in (
    select order_id from public.order_items oi
     join public.packages p on p.id = oi.package_id
    where p.badge = 'اختبار الخصم'));
delete from public.packages where badge = 'اختبار الخصم';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';
select public.admin_set_sale_percent(0);

\echo
\echo '-- the rounding rule ------------------------------------'

-- Rounded UP, always, and the customer's example is the first row.
do $$
declare
  base    numeric[] := array[34,   15,  10,  40,   3,   34,  100, 0.50, 7,   1];
  pct     numeric[] := array[20,   14,  20,  20,   20,  0,   100, 100,  1,   50];
  cut     numeric[] := array[7,    3,   2,   8,    1,   0,   100, 0.50, 1,   1];
  i       integer;
begin
  for i in 1 .. array_length(base, 1) loop
    perform test_assert(
      public.sale_cut(base[i], pct[i]) = cut[i],
      format('%s at %s%% → %s off (got %s)',
             base[i], pct[i], cut[i], public.sale_cut(base[i], pct[i])));
  end loop;
end $$;

-- 6.8 must never become 6. The whole rule is that the fraction goes UP.
do $$
begin
  perform test_assert(public.sale_cut(34, 20) = 7, '٦٫٨ rounds to ٧, not ٦');
  perform test_assert(public.sale_cut(15, 14) = 3, '٢٫١ rounds to ٣, not ٢');
  perform test_assert(public.sale_cut(21, 10) = 3, '٢٫١ from another base rounds the same');
end $$;

-- The clamp. Without it a percentage on a sub-riyal price sells it for
-- less than nothing, and the order tables would accept that happily.
do $$
begin
  perform test_assert(public.sale_cut(0.50, 100) = 0.50,
    'a cut can never exceed the price it comes off');
  perform test_assert(public.sale_cut(0.10, 100) = 0.10, 'not even on ten halalas');
  perform test_assert(public.sale_cut(5, 0) = 0, 'and zero percent takes nothing');
  perform test_assert(public.sale_cut(0, 50) = 0, 'a free package stays free');
  perform test_assert(public.sale_cut(null, 20) = 0, 'a null price is not an error');
end $$;

\echo
\echo '-- setting it -------------------------------------------'

do $$
declare v_ok boolean;
begin
  perform public.admin_set_sale_percent(20);
  perform test_assert(public.sale_percent() = 20, 'the percentage is stored and read back');

  -- Whole percentages only: a stored 12.5 prices fine and then reads back
  -- as «١٢٫٥٪» on a card built for two digits.
  perform public.admin_set_sale_percent(12.4);
  perform test_assert(public.sale_percent() = 12, 'a fraction is rounded to a whole percent');

  v_ok := false;
  begin
    perform public.admin_set_sale_percent(101);
  exception when others then
    v_ok := sqlerrm like 'sale_percent_out_of_range%';
  end;
  perform test_assert(v_ok, 'over a hundred is refused');

  v_ok := false;
  begin
    perform public.admin_set_sale_percent(-5);
  exception when others then
    v_ok := sqlerrm like 'sale_percent_out_of_range%';
  end;
  perform test_assert(v_ok, 'and so is a negative');

  -- Even a value written straight into the table cannot produce a negative
  -- price, because the read clamps too.
  update public.app_settings set value = to_jsonb(500) where key = 'sale_percent';
  perform test_assert(public.sale_percent() = 100,
    'a value edited into the table by hand is clamped on the way out');

  perform public.admin_set_sale_percent(20);
end $$;

\echo
\echo '-- the card and the charge say the same thing -----------'

do $$
declare
  v_a uuid;
  v_b uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (3, 34, 'ر.س', '{}', 'اختبار الخصم', 900, true) returning id into v_a;
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (9, 15, 'ر.س', '{}', 'اختبار الخصم', 901, true) returning id into v_b;

  perform test_assert(
    (select price from public.list_packages() where id = v_a) = 27,
    'the ٣٤ card shows ٢٧ at ٢٠٪');
  perform test_assert(
    (select base_price from public.list_packages() where id = v_a) = 34,
    'and carries ٣٤ beside it to strike through');
  perform test_assert(
    (select sale_percent from public.list_packages() where id = v_a) = 20,
    'and the percentage, for the badge');

  -- THE ONE THAT MATTERS.
  perform test_assert(
    (select price from public.list_packages() where id = v_a)
      = ((public.price_basket(jsonb_build_array(
            jsonb_build_object('package_id', v_a, 'quantity', 1)))
          ->> 'total')::numeric),
    'the price on the card is the price the basket charges');

  -- Per UNIT, not per line: two of a ٣٤ package is ٢٧ twice, not ٣٤×٢ less
  -- one rounding. Taking the cut off the line total would charge ٥٤ while
  -- the card said ٢٧ each.
  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 2)))
      ->> 'total')::numeric) = 54,
    'two of them cost exactly twice the card price');

  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 1),
        jsonb_build_object('package_id', v_b, 'quantity', 1)))
      ->> 'total')::numeric) = 27 + 12,
    'a mixed basket is the sum of the two card prices');

  -- What the screen needs to show the saving.
  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 1)))
      ->> 'sale_total')::numeric) = 7,
    'the quote reports what the sale took off');
  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 1)))
      ->> 'base_subtotal')::numeric) = 34,
    'and what it was before');
end $$;

\echo
\echo '-- the coupon stacks on top, and only once --------------'

do $$
declare
  v_a uuid := (select id from public.packages where badge = 'اختبار الخصم' and price = 34);
  v_q jsonb;
begin
  insert into public.coupons (code, kind, value, is_active, min_total)
  values ('SALETEST', 'percent', 50, true, 0)
  on conflict (code) do update set kind = 'percent', value = 50, is_active = true, min_total = 0;

  v_q := public.price_basket(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'SALETEST');

  -- The coupon is measured against the SALE price, not the original. Against
  -- ٣٤ it would take ١٧ and the customer would get the sale twice.
  perform test_assert((v_q ->> 'subtotal')::numeric = 27,
    'the subtotal is already the sale price');
  perform test_assert((v_q ->> 'discount')::numeric = 13.50,
    format('the coupon takes half of ٢٧, not half of ٣٤ (got %s)', v_q ->> 'discount'));
  perform test_assert((v_q ->> 'total')::numeric = 13.50, 'and the total follows');

  -- A fixed coupon bigger than the sale price must not hand back change.
  update public.coupons set kind = 'fixed', value = 500 where code = 'SALETEST';
  v_q := public.price_basket(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), 'SALETEST');
  perform test_assert((v_q ->> 'total')::numeric = 0,
    'a fixed coupon larger than the basket floors the total at zero');
end $$;

\echo
\echo '-- turning it off puts every price back -----------------'

do $$
declare
  v_a uuid := (select id from public.packages where badge = 'اختبار الخصم' and price = 34);
begin
  perform public.admin_set_sale_percent(0);

  perform test_assert(
    (select price from public.list_packages() where id = v_a) = 34,
    'the card is back to ٣٤');
  perform test_assert(
    (select base_price from public.list_packages() where id = v_a) = 34,
    'and base_price equals price, so nothing is struck through');
  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 1)))
      ->> 'sale_total')::numeric) = 0,
    'and the quote reports no saving');
  perform test_assert(
    ((public.price_basket(jsonb_build_array(
        jsonb_build_object('package_id', v_a, 'quantity', 1)))
      ->> 'total')::numeric) = 34,
    'and charges the full price again');
end $$;

\echo
\echo '-- an order keeps the price it was charged --------------'

-- The packages table says it in its own comment: a purchase must copy the
-- price it charged rather than point at a row here, or editing a price
-- rewrites history. A sale is the same hazard, faster.
do $$
declare
  v_a    uuid := (select id from public.packages where badge = 'اختبار الخصم' and price = 34);
  v_out  jsonb;
  v_paid numeric;
begin
  perform public.admin_set_sale_percent(20);

  insert into public.entitlements (user_id, plan, status)
  values ('11111111-1111-1111-1111-111111111111', 'free', 'active')
  on conflict (user_id) do update set status = 'active';

  v_out := public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_a, 'quantity', 1)), null);

  select oi.unit_price into v_paid
    from public.order_items oi
   where oi.order_id = (v_out ->> 'order_id')::uuid;
  perform test_assert(v_paid = 27, format('the order stored the sale price (%s)', v_paid));

  -- The sale ends. The receipt must not change.
  perform public.admin_set_sale_percent(0);
  select oi.unit_price into v_paid
    from public.order_items oi
   where oi.order_id = (v_out ->> 'order_id')::uuid;
  perform test_assert(v_paid = 27,
    'and still says ٢٧ after the sale ends — history is not rewritten');
end $$;

-- Tidy up so a re-run starts clean and the pricing cards are not left with
-- test rows on them.
delete from public.coupons where code = 'SALETEST';
delete from public.packages where badge = 'اختبار الخصم'
   and id not in (select package_id from public.order_items where package_id is not null);
select public.admin_set_sale_percent(0) \gset discard_

\echo
\echo 'SALE CHECKS PASSED'
