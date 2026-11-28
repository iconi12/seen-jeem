-- ============================================================
-- السلال (20261129000300_basket_sessions.sql).
--
--   supabase/test/run.sh
--
-- Two halves: the basket kept on the account from the first add, and the
-- numbers worked out from orders.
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
  ('11111111-1111-1111-1111-111111111111', 'admin@test.local'),
  ('ba500000-0000-0000-0000-00000000000a', 'bask-a@test.local'),
  ('ba500000-0000-0000-0000-00000000000b', 'bask-b@test.local'),
  ('ba500000-0000-0000-0000-00000000000c', 'bask-c@test.local')
on conflict do nothing;
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

-- A clean slate: the numbers below are exact.
delete from public.basket_sessions;
delete from public.order_items;
delete from public.orders;
delete from public.packages where badge = 'اختبار السلال';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
select public.admin_set_sale_percent(0);

create table if not exists bk_ctx (k text primary key, v text);
truncate bk_ctx;
do $$
declare v_p uuid;
begin
  insert into public.packages (games, price, currency, perks, badge, sort_order, is_published)
  values (2, 40, 'ر.س', '{}', 'اختبار السلال', 980, true) returning id into v_p;
  insert into bk_ctx values ('pkg', v_p::text);
end $$;

create or replace function bk_items(p_qty integer default 1)
returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object(
    'package_id', (select v::uuid from bk_ctx where k = 'pkg'), 'quantity', p_qty));
$$;

\echo
\echo '-- the basket is kept from the first add ------------------'

do $$
declare v_row public.basket_sessions%rowtype; v_started timestamptz;
begin
  -- Signed out: nothing is kept.
  perform set_config('test.user_id', '', false);
  perform public.sync_basket(bk_items());
  perform test_assert((select count(*) from public.basket_sessions) = 0,
    'a signed-out basket is not kept');

  perform set_config('test.user_id', 'ba500000-0000-0000-0000-00000000000a', false);
  perform public.sync_basket(bk_items(1));
  select * into v_row from public.basket_sessions
   where user_id = 'ba500000-0000-0000-0000-00000000000a';
  perform test_assert(v_row.outcome = 'open' and v_row.value = 40 and v_row.games = 2
                      and v_row.item_count = 1,
    format('adding a package starts a basket, priced by the server (%s, %s games)',
           v_row.value, v_row.games));
  v_started := v_row.started_at;

  -- Changing it updates the same basket; the start does not move.
  perform public.sync_basket(bk_items(3));
  perform test_assert(
    (select count(*) from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000a') = 1,
    'changing the basket is still one basket');
  select * into v_row from public.basket_sessions
   where user_id = 'ba500000-0000-0000-0000-00000000000a';
  perform test_assert(v_row.value = 120 and v_row.item_count = 3 and v_row.started_at = v_started,
    'with the new contents and the original start');

  -- A price sent by the browser is ignored: only ids and quantities count.
  perform public.sync_basket(jsonb_build_array(jsonb_build_object(
    'package_id', (select v::uuid from bk_ctx where k = 'pkg'),
    'quantity', 1, 'unit_price', 1, 'line_total', 1)));
  perform test_assert(
    (select value from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000a' and outcome = 'open') = 40,
    'a price sent from the browser is ignored');

  -- A package that is not on sale: still a basket, with no value.
  perform set_config('test.user_id', 'ba500000-0000-0000-0000-00000000000b', false);
  perform public.sync_basket(jsonb_build_array(jsonb_build_object(
    'package_id', '00000000-0000-4000-8000-000000000000', 'quantity', 1)));
  perform test_assert(
    (select value is null and outcome = 'open' from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000b'),
    'a basket that cannot be priced is kept without a value');

  -- Emptying it closes it.
  perform public.sync_basket('[]'::jsonb);
  perform test_assert(
    (select outcome = 'emptied' and ended_at is not null from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000b'),
    'emptying the basket closes it as emptied');
  -- And adding again is a new basket.
  perform public.sync_basket(bk_items(1));
  perform test_assert(
    (select count(*) from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000b') = 2,
    'adding again after emptying starts a new basket');
end $$;

\echo
\echo '-- an order closes the basket it came from ----------------'

do $$
declare v_order uuid; v_row public.basket_sessions%rowtype;
begin
  perform set_config('test.user_id', 'ba500000-0000-0000-0000-00000000000a', false);
  update public.basket_sessions set started_at = now() - interval '30 minutes'
   where user_id = 'ba500000-0000-0000-0000-00000000000a' and outcome = 'open';

  v_order := (public.create_order(bk_items(1), null) ->> 'order_id')::uuid;
  select * into v_row from public.basket_sessions
   where user_id = 'ba500000-0000-0000-0000-00000000000a';
  perform test_assert(v_row.outcome = 'ordered' and v_row.order_id = v_order,
    'pressing «ادفع» turns the basket into its order');

  -- The site then empties the basket: nothing is open, so nothing changes.
  perform public.sync_basket('[]'::jsonb);
  perform test_assert(
    (select outcome from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000a') = 'ordered',
    'the empty basket that follows does not undo it');

  perform public.mark_order_paid(v_order, 'moyasar', 'pay_bk_1');

  -- The other order of events: the basket is emptied a moment BEFORE the
  -- order row lands.
  perform set_config('test.user_id', 'ba500000-0000-0000-0000-00000000000c', false);
  perform public.sync_basket(bk_items(1));
  perform public.sync_basket('[]'::jsonb);
  v_order := (public.create_order(bk_items(1), null) ->> 'order_id')::uuid;
  perform test_assert(
    (select outcome = 'ordered' and order_id = v_order from public.basket_sessions
      where user_id = 'ba500000-0000-0000-0000-00000000000c'),
    'a basket emptied just before its order is still counted as ordered');
end $$;

\echo
\echo '-- the page: from the first add ---------------------------'

do $$
declare v jsonb;
begin
  -- The admin's own basket is left out.
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.sync_basket(bk_items(1));

  v := public.admin_baskets();
  -- Baskets: A ordered+paid, B emptied then open again, C ordered (unpaid).
  perform test_assert((v ->> 'in_basket')::int = 1 and (v ->> 'in_basket_value')::numeric = 40,
    format('one account has something in its basket now (%s, %s)',
           v ->> 'in_basket', v ->> 'in_basket_value'));
  perform test_assert((v ->> 'started_30')::int = 4,
    format('four baskets were started (%s)', v ->> 'started_30'));
  perform test_assert((v ->> 'ordered_30')::int = 2 and (v ->> 'bpaid_30')::int = 1,
    'two reached the payment page and one was paid');
  perform test_assert((v ->> 'emptied_30')::int = 1 and (v ->> 'still_open_30')::int = 1,
    'one was emptied and one is still open');
  perform test_assert((v ->> 'timed_full')::int = 1
                      and (v ->> 'avg_full_secs')::int between 1795 and 1810,
    format('time to pay is counted from the first add: about 30 minutes (%s s)',
           v ->> 'avg_full_secs'));
  perform test_assert(jsonb_array_length(v -> 'basket_list') = 1
                      and v -> 'basket_list' -> 0 ->> 'email' = 'bask-b@test.local',
    'and the open basket is listed with whose it is');

  -- A basket untouched for more than a week is not «now».
  update public.basket_sessions set updated_at = now() - interval '9 days'
   where user_id = 'ba500000-0000-0000-0000-00000000000b' and outcome = 'open';
  v := public.admin_baskets();
  perform test_assert((v ->> 'in_basket')::int = 0, 'a basket untouched for nine days is not «now»');
end $$;

\echo
\echo '-- the page: from the payment page ------------------------'

delete from public.basket_sessions;
delete from public.order_items;
delete from public.orders;

insert into public.orders
  (user_id, subtotal, discount, total, currency, games_total, status, created_at, paid_at)
values
  -- open: waiting, 10 minutes and 5 hours old
  ('ba500000-0000-0000-0000-00000000000a', 40, 0, 40, 'ر.س', 2, 'pending_payment', now() - interval '10 minutes', null),
  ('ba500000-0000-0000-0000-00000000000a', 60, 0, 60, 'ر.س', 4, 'pending_payment', now() - interval '5 hours', null),
  -- abandoned: waiting for three days
  ('ba500000-0000-0000-0000-00000000000a', 20, 0, 20, 'ر.س', 1, 'pending_payment', now() - interval '3 days', null),
  -- paid: after 2 minutes, 4 minutes and 2 hours
  ('ba500000-0000-0000-0000-00000000000a', 20, 0, 20, 'ر.س', 1, 'paid', now() - interval '2 days', now() - interval '2 days' + interval '2 minutes'),
  ('ba500000-0000-0000-0000-00000000000a', 20, 0, 20, 'ر.س', 1, 'paid', now() - interval '4 days', now() - interval '4 days' + interval '4 minutes'),
  ('ba500000-0000-0000-0000-00000000000a', 50, 0, 50, 'ر.س', 3, 'paid', now() - interval '6 days', now() - interval '6 days' + interval '2 hours'),
  -- a free (100% code) order: paid at once, not a time-to-pay
  ('ba500000-0000-0000-0000-00000000000a', 20, 20, 0, 'ر.س', 1, 'paid', now() - interval '1 day', now() - interval '1 day'),
  -- cancelled
  ('ba500000-0000-0000-0000-00000000000a', 20, 0, 20, 'ر.س', 1, 'cancelled', now() - interval '2 days', null),
  -- too old to count in the 30 days
  ('ba500000-0000-0000-0000-00000000000a', 20, 0, 20, 'ر.س', 1, 'pending_payment', now() - interval '45 days', null);

do $$
declare v jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v := public.admin_baskets();

  perform test_assert((v ->> 'open')::int = 2 and (v ->> 'open_value')::numeric = 100,
    format('two are at the payment page, worth 100 (%s, %s)', v ->> 'open', v ->> 'open_value'));
  perform test_assert((v ->> 'open_hour')::int = 1, 'one of them in the last hour');
  perform test_assert((v ->> 'abandoned')::int = 1 and (v ->> 'abandoned_value')::numeric = 20,
    'one is abandoned — the 45-day-old one is outside the window');
  perform test_assert((v ->> 'opened_30')::int = 8 and (v ->> 'paid_30')::int = 4
                      and (v ->> 'cancelled_30')::int = 1,
    format('eight opened in 30 days, four paid, one cancelled (%s/%s/%s)',
           v ->> 'opened_30', v ->> 'paid_30', v ->> 'cancelled_30'));
  perform test_assert((v ->> 'timed')::int = 3, 'the free order is not timed');
  perform test_assert((v ->> 'avg_secs')::int = 2520,
    format('2, 4 and 120 minutes average 42 minutes (%s s)', v ->> 'avg_secs'));
  perform test_assert((v ->> 'median_secs')::int = 240,
    format('and the middle one is 4 minutes (%s s)', v ->> 'median_secs'));
  perform test_assert((v ->> 'within_5m')::int = 2 and (v ->> 'over_1h')::int = 1,
    'two paid within five minutes, one took over an hour');
  perform test_assert((v ->> 'average_value')::numeric = 30, 'the average paid order is 30');
  perform test_assert(jsonb_array_length(v -> 'open_list') = 2
                      and v -> 'open_list' -> 0 ->> 'email' = 'bask-a@test.local'
                      and (v -> 'open_list' -> 0 ->> 'total')::numeric = 40,
    'the open ones are listed, newest first, with who they belong to');
end $$;

do $$
declare v_raised boolean := false;
begin
  perform set_config('test.user_id', 'ba500000-0000-0000-0000-00000000000a', false);
  begin
    perform public.admin_baskets();
  exception when others then
    v_raised := sqlerrm like 'admin_required%';
  end;
  perform test_assert(v_raised, 'a player cannot read the baskets');
end $$;

-- Nothing at all: the page must still get an answer.
delete from public.orders;
do $$
declare v jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v := public.admin_baskets();
  perform test_assert((v ->> 'open')::int = 0 and (v ->> 'avg_secs') is null
                      and (v ->> 'in_basket')::int = 0 and (v ->> 'since') is null
                      and jsonb_array_length(v -> 'open_list') = 0
                      and jsonb_array_length(v -> 'basket_list') = 0,
    'with nothing at all it answers with zeros and no averages');
end $$;

delete from public.packages where badge = 'اختبار السلال';

\echo
\echo 'baskets: all passed'
