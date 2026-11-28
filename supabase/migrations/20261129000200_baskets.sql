-- ============================================================
-- السلال — baskets that reached the payment step.
--
-- A basket lives in the customer's browser until they press «ادفع»; only
-- then does the site hear of it, as an order waiting for payment. So what
-- can be counted is every basket that got as far as the payment page:
--
--   open      waiting for payment, opened in the last 24 hours
--   abandoned waiting for payment for more than 24 hours (last 30 days)
--   paid      and how long it took from opening to paying
--
-- Orders that cost nothing (a 100% code) settle the instant they are made;
-- they are left out of the time-to-pay figures, which they would drag to
-- zero.
--
-- Read-only: adds one function and changes no data.
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create or replace function public.admin_baskets()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz    constant text := 'Asia/Riyadh';
  v_today timestamptz := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_out   jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  with
  o as (
    select ord.id, ord.user_id, ord.status, ord.total, ord.currency, ord.games_total,
           ord.coupon_code, ord.created_at, ord.paid_at
      from public.orders ord
  ),
  -- Opened in the last 30 days: what the rates are worked out over.
  recent as (
    select * from o where created_at >= now() - interval '30 days'
  ),
  -- Paid with real money in the last 30 days, and how long each took.
  timed as (
    select extract(epoch from (paid_at - created_at)) as secs
      from o
     where status = 'paid' and total > 0 and paid_at is not null
       and paid_at >= now() - interval '30 days'
       and paid_at >= created_at
  ),
  open_now as (
    select * from o
     where status = 'pending_payment' and created_at >= now() - interval '24 hours'
  ),
  abandoned as (
    select * from recent
     where status = 'pending_payment' and created_at < now() - interval '24 hours'
  )
  select jsonb_build_object(
    'currency',        coalesce((select currency from o order by created_at desc limit 1), 'ر.س'),
    'open',            (select count(*) from open_now),
    'open_value',      coalesce((select sum(total) from open_now), 0),
    'open_hour',       (select count(*) from open_now
                         where created_at >= now() - interval '1 hour'),
    'abandoned',       (select count(*) from abandoned),
    'abandoned_value', coalesce((select sum(total) from abandoned), 0),
    'opened_today',    (select count(*) from o where created_at >= v_today),
    'paid_today',      (select count(*) from o
                         where status = 'paid' and total > 0 and paid_at >= v_today),
    'opened_30',       (select count(*) from recent),
    'paid_30',         (select count(*) from recent where status = 'paid'),
    'cancelled_30',    (select count(*) from recent where status in ('cancelled', 'failed')),
    'timed',           (select count(*) from timed),
    'avg_secs',        (select round(avg(secs)) from timed),
    'median_secs',     (select round((percentile_cont(0.5) within group (order by secs))::numeric)
                          from timed),
    'within_5m',       (select count(*) from timed where secs <= 300),
    'over_1h',         (select count(*) from timed where secs > 3600),
    'average_value',   (select round(avg(total), 2) from recent where status = 'paid' and total > 0),
    -- The open ones themselves, newest first, for following up by hand.
    'open_list', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',      x.id,
               'at',      x.created_at,
               'email',   u.email,
               'phone',   p.phone,
               'games',   x.games_total,
               'total',   x.total,
               'coupon',  x.coupon_code
             ) order by x.created_at desc)
        from (select * from open_now order by created_at desc limit 50) x
        left join auth.users u on u.id = x.user_id
        left join public.profiles p on p.id = x.user_id
    ), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.admin_baskets() from public, anon;
grant execute on function public.admin_baskets() to authenticated;

comment on function public.admin_baskets() is
  'Baskets that reached the payment step (orders): open in the last 24 hours, abandoned, the share paid, and the time from opening to paying over the last 30 days.';

commit;
