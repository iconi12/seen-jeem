-- ============================================================
-- الصافي — the payment company's fee, and what is left after it.
--
--   supabase/test/run.sh
--
-- Guarded here: the fee is written only by the service role and only onto
-- a paid order; a nonsense fee is refused; «الدخل» does not move; the net
-- is the income minus the fees that are known; and an order whose fee is
-- not known yet is counted as missing, not as free of charge.
--
-- The fixtures live in May and June 2031.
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

delete from public.orders where created_at >= '2031-01-01' and created_at < '2032-01-01';

insert into auth.users (id, email) values
  ('aaaa0000-0000-0000-0000-0000000000f1', 'fee-a@test.local')
on conflict (id) do nothing;

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

drop table if exists fee_ctx;
create table fee_ctx (k text primary key, id uuid);

create or replace function fee_order(p_k text, p_at text, p_total numeric, p_status text)
returns void language plpgsql as $$
declare v_id uuid;
begin
  insert into public.orders (user_id, status, subtotal, discount, total, currency,
                             games_total, provider, paid_at, created_at, sale_total)
  values ('aaaa0000-0000-0000-0000-0000000000f1', p_status, p_total, 0, p_total, 'ر.س', 1,
          case when p_status = 'paid' then 'moyasar' end,
          case when p_status = 'paid' then (p_at::timestamp at time zone 'Asia/Riyadh') end,
          (p_at::timestamp at time zone 'Asia/Riyadh'), 0)
  returning id into v_id;
  insert into fee_ctx values (p_k, v_id);
end $$;

-- May 2031: 100 by Visa, 40 by mada, 20 whose fee is not known, a free one,
-- and one never paid. April 2031: 50, fee 1.
select fee_order('visa',    '2031-05-03 10:00', 100, 'paid');
select fee_order('mada',    '2031-05-04 10:00', 40,  'paid');
select fee_order('unknown', '2031-05-05 10:00', 20,  'paid');
select fee_order('free',    '2031-05-06 10:00', 0,   'paid');
select fee_order('pending', '2031-05-07 10:00', 30,  'pending_payment');
select fee_order('april',   '2031-04-10 10:00', 50,  'paid');

\echo
\echo '-- the fee is written by the payment functions only ------'

do $$
begin
  perform test_assert(
    not has_function_privilege('authenticated', 'public.set_order_fee(uuid, numeric, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.set_order_fee(uuid, numeric, text, text)', 'execute'),
    'a signed-in account cannot write a fee');
  perform test_assert(
    has_function_privilege('service_role', 'public.set_order_fee(uuid, numeric, text, text)', 'execute'),
    'the service role can');
end $$;

do $$
declare v_ok boolean;
begin
  v_ok := public.set_order_fee((select id from fee_ctx where k = 'visa'), 3.16, 'CreditCard', ' Visa ');
  perform test_assert(v_ok, 'a fee on a paid order is kept');
  perform test_assert(
    (select provider_fee = 3.16 and pay_method = 'creditcard' and pay_scheme = 'visa'
       from public.orders where id = (select id from fee_ctx where k = 'visa')),
    'with how it was paid, tidied');

  v_ok := public.set_order_fee((select id from fee_ctx where k = 'mada'), 0.46, 'applepay', 'mada');
  perform test_assert(v_ok, 'a second one');
  perform public.set_order_fee((select id from fee_ctx where k = 'april'), 1, 'creditcard', 'mada');

  v_ok := public.set_order_fee((select id from fee_ctx where k = 'pending'), 1, 'creditcard', 'visa');
  perform test_assert(not v_ok
    and (select provider_fee is null from public.orders where id = (select id from fee_ctx where k = 'pending')),
    'an order that is not paid takes no fee');

  v_ok := public.set_order_fee((select id from fee_ctx where k = 'unknown'), 25, 'creditcard', 'visa');
  perform test_assert(not v_ok, 'a fee bigger than the payment is refused');
  v_ok := public.set_order_fee((select id from fee_ctx where k = 'unknown'), -1, 'creditcard', 'visa');
  perform test_assert(not v_ok, 'and a negative one');
  v_ok := public.set_order_fee((select id from fee_ctx where k = 'unknown'), null, 'creditcard', 'visa');
  perform test_assert(not v_ok
    and (select provider_fee is null and pay_scheme is null
           from public.orders where id = (select id from fee_ctx where k = 'unknown')),
    'and an empty one — the order stays «not known»');

  -- Asking again with a corrected figure replaces it (the fee is an estimate
  -- until Moyasar settles), and an empty scheme does not wipe a known one.
  perform public.set_order_fee((select id from fee_ctx where k = 'visa'), 3.20, null, null);
  perform test_assert(
    (select provider_fee = 3.20 and pay_scheme = 'visa'
       from public.orders where id = (select id from fee_ctx where k = 'visa')),
    'a later answer replaces the fee and keeps the scheme');
end $$;

\echo
\echo '-- the report -------------------------------------------'

do $$
declare v jsonb := public.admin_sales_report('2031-05-15');
        s jsonb := v -> 'summary';
        v_visa jsonb; v_mada jsonb; v_o jsonb;
begin
  perform test_assert((s ->> 'revenue')::numeric = 160,
    format('«الدخل» is still what was paid: 100 + 40 + 20 + 0 (%s)', s ->> 'revenue'));
  perform test_assert((s ->> 'fees')::numeric = 3.66,
    format('the fees are the known ones: 3.20 + 0.46 (%s)', s ->> 'fees'));
  perform test_assert((s ->> 'net')::numeric = 156.34,
    format('the net is the income minus them (%s)', s ->> 'net'));
  perform test_assert((s ->> 'fee_missing')::int = 1,
    format('one paid order has no fee yet — the free one is not counted (%s)', s ->> 'fee_missing'));
  perform test_assert((v -> 'previous' ->> 'net')::numeric = 49,
    format('last month''s net: 50 − 1 (%s)', v -> 'previous' ->> 'net'));

  select x into v_visa from jsonb_array_elements(v -> 'schemes') x where x ->> 'scheme' = 'visa';
  select x into v_mada from jsonb_array_elements(v -> 'schemes') x where x ->> 'scheme' = 'mada';
  perform test_assert((v_visa ->> 'revenue')::numeric = 100 and (v_visa ->> 'fees')::numeric = 3.20,
    'Visa: 100 in, 3.20 kept');
  perform test_assert((v_mada ->> 'revenue')::numeric = 40 and (v_mada ->> 'fees')::numeric = 0.46,
    'mada: 40 in, 0.46 kept');
  perform test_assert(jsonb_array_length(v -> 'schemes') = 3,
    format('and a line for the one not known; the free order is in none (%s)',
           jsonb_array_length(v -> 'schemes')));

  select x into v_o from jsonb_array_elements(v -> 'orders') x
   where x ->> 'id' = (select id::text from fee_ctx where k = 'visa');
  perform test_assert((v_o ->> 'fee')::numeric = 3.20 and v_o ->> 'scheme' = 'visa',
    'each order carries its own fee');
end $$;

-- Tidy.
delete from public.orders where created_at >= '2031-01-01' and created_at < '2032-01-01';
drop function fee_order(text, text, numeric, text);
drop table fee_ctx;

\echo
\echo 'payment fees: all passed'
