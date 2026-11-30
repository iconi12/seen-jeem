-- ============================================================
-- شغّل هذا الملف مرة وحدة: Supabase → SQL Editor → الصق الملف كامل → Run.
-- آمن لو انشغل أكثر من مرة. ما يغيّر أي رقم موجود ولا يحذف شي.
-- (نسخة من supabase/migrations/20261130000100_payment_fees.sql)
--
-- الصافي — what is left after the payment company's cut.
--
-- «الدخل» in التقارير is what the customer paid. Moyasar keeps a fee from
-- each payment (a share, plus VAT on that share), so less than that reaches
-- the bank. Moyasar says what it kept on every payment; this keeps that
-- figure on the order, and the report shows it:
--
--   orders.provider_fee   what Moyasar kept from this order, VAT included
--   orders.pay_method     creditcard / applepay / samsungpay / stcpay
--   orders.pay_scheme     mada / visa / master / amex
--   set_order_fee()       written by the payment functions (service role
--                         only), never by a browser
--   admin_sales_report()  gains fees, net, fee_missing, and a line per
--                         scheme
--
-- Orders paid before this was applied have no fee yet; the «جيب الرسوم من
-- ميسر» button in التقارير asks Moyasar for them.
--
-- Changes no existing figure: «الدخل» stays what it was.
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.orders
  add column if not exists provider_fee numeric(10,2),
  add column if not exists pay_method   text,
  add column if not exists pay_scheme   text;

comment on column public.orders.provider_fee is
  'What the payment company kept from this order, VAT included, as it reported it. Null = not known yet.';
comment on column public.orders.pay_method is
  'How it was paid, as the payment company names it: creditcard, applepay, samsungpay, stcpay.';
comment on column public.orders.pay_scheme is
  'The card scheme: mada, visa, master, amex.';

-- ── The payment functions write the fee here ────────────────

create or replace function public.set_order_fee(
  p_order_id uuid,
  p_fee      numeric,
  p_method   text default null,
  p_scheme   text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric;
begin
  select o.total into v_total
    from public.orders o
   where o.id = p_order_id and o.status = 'paid'
   for update;
  if not found then
    return false;
  end if;

  -- A fee is never negative and never more than the payment. Anything else
  -- is a misread answer, and is left unknown rather than written down.
  if p_fee is null or p_fee < 0 or p_fee > v_total then
    return false;
  end if;

  update public.orders
     set provider_fee = round(p_fee, 2),
         pay_method   = coalesce(nullif(left(lower(btrim(p_method)), 24), ''), pay_method),
         pay_scheme   = coalesce(nullif(left(lower(btrim(p_scheme)), 24), ''), pay_scheme)
   where id = p_order_id;
  return true;
end;
$$;

-- Nobody signed in may call it: only the payment functions, with the
-- service role.
revoke all on function public.set_order_fee(uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function public.set_order_fee(uuid, numeric, text, text) to service_role;

comment on function public.set_order_fee(uuid, numeric, text, text) is
  'Records what the payment company kept from a paid order. Service role only.';

-- ── The report ──────────────────────────────────────────────

create or replace function public.admin_sales_report(p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz    constant text := 'Asia/Riyadh';
  v_m     date;
  v_from  timestamptz;
  v_to    timestamptz;
  v_pfrom timestamptz;
  v_out   jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  v_m     := date_trunc('month', coalesce(p_month, (now() at time zone v_tz)::date))::date;
  v_from  := v_m::timestamp at time zone v_tz;
  v_to    := (v_m + interval '1 month')::timestamp at time zone v_tz;
  v_pfrom := (v_m - interval '1 month')::timestamp at time zone v_tz;

  with
  -- Both months in one pass: this one, and the one before it for the
  -- «مقارنة بالشهر الماضي» figures.
  po as (
    select o.*, coalesce(o.paid_at, o.created_at) as at
      from public.orders o
     where o.status = 'paid'
       and coalesce(o.paid_at, o.created_at) >= v_pfrom
       and coalesce(o.paid_at, o.created_at) <  v_to
  ),
  cur  as (select * from po where at >= v_from),
  prev as (select * from po where at <  v_from),

  items as (
    select i.*, c.at, c.user_id,
           -- The coupon, spread over the order's lines by their share of it.
           case when c.subtotal > 0
                then i.line_total * c.total / c.subtotal
                else 0 end as net
      from public.order_items i
      join cur c on c.id = i.order_id
  ),

  -- A buyer is «new» if this month holds their first paid order ever.
  firsts as (
    select user_id, min(coalesce(paid_at, created_at)) as first_at
      from public.orders
     where status = 'paid'
     group by user_id
  ),

  summary as (
    select
      coalesce(sum(total), 0)                        as revenue,
      count(*)                                       as orders,
      coalesce(sum(games_total), 0)                  as games,
      coalesce(sum(subtotal + sale_total), 0)        as gross,
      coalesce(sum(sale_total), 0)                   as sale_discount,
      coalesce(sum(discount), 0)                     as coupon_discount,
      count(distinct user_id)                        as buyers,
      count(*) filter (where total = 0)              as free_orders,
      count(*) filter (where coupon_code is not null) as coupon_orders,
      -- What the payment company kept, where it is known.
      coalesce(sum(provider_fee), 0)                 as fees,
      count(*) filter (where total > 0 and provider_fee is null) as fee_missing
      from cur
  ),
  prev_summary as (
    select coalesce(sum(total), 0) as revenue,
           coalesce(sum(total), 0) - coalesce(sum(provider_fee), 0) as net,
           count(*)                as orders,
           coalesce(sum(games_total), 0) as games,
           count(distinct user_id) as buyers,
           coalesce((select sum(i.quantity)
                       from public.order_items i
                       join prev p on p.id = i.order_id), 0) as units
      from prev
  ),

  -- Everything OPENED this month, whatever became of it: how many baskets
  -- reached the payment page, and how many of those paid.
  opened as (
    select
      count(*)                                                   as created,
      count(*) filter (where status = 'paid')                    as paid,
      count(*) filter (where status = 'pending_payment')         as pending,
      coalesce(sum(total) filter (where status = 'pending_payment'), 0) as pending_value,
      count(*) filter (where status in ('failed', 'cancelled'))  as failed
      from public.orders
     where created_at >= v_from and created_at < v_to
  ),

  pkgs as (
    select
      i.package_id,
      i.games,
      max(p.badge)                   as badge,
      max(p.price)                   as price_now,
      bool_or(p.is_published)        as published,
      sum(i.quantity)                as units,
      count(distinct i.order_id)     as orders,
      sum(i.games * i.quantity)      as games_sold,
      sum(i.line_total)              as gross,
      round(sum(i.net), 2)           as revenue
      from items i
      left join public.packages p on p.id = i.package_id
     group by i.package_id, i.games
  ),

  days as (
    select d::date as day
      from generate_series(v_m::timestamp,
                           (v_m + interval '1 month' - interval '1 day')::timestamp,
                           interval '1 day') d
  ),
  daily as (
    select dd.day,
           coalesce(sum(c.total), 0)       as revenue,
           count(c.id)                     as orders,
           coalesce(sum(c.games_total), 0) as games
      from days dd
      left join cur c on (c.at at time zone v_tz)::date = dd.day
     group by dd.day
  ),

  coupons as (
    select coupon_code        as code,
           count(*)           as uses,
           sum(discount)      as discount,
           sum(total)         as revenue
      from cur
     where coupon_code is not null
     group by coupon_code
  ),

  -- How it was paid: mada, Visa, Mastercard… with what each cost.
  schemes as (
    select coalesce(pay_scheme, pay_method, '—') as scheme,
           count(*)                              as orders,
           sum(total)                            as revenue,
           coalesce(sum(provider_fee), 0)        as fees
      from cur
     where total > 0
     group by coalesce(pay_scheme, pay_method, '—')
  ),

  providers as (
    select coalesce(provider, '—') as provider,
           count(*)                as orders,
           sum(total)              as revenue
      from cur
     group by coalesce(provider, '—')
  ),

  lines as (
    select c.id,
           c.at,
           u.email::text as email,
           c.subtotal, c.sale_total, c.discount, c.total, c.games_total,
           c.coupon_code, c.provider, c.payment_ref,
           c.provider_fee, c.pay_method, c.pay_scheme,
           -- «5 ألعاب × 2 + 1 لعبة» — the words, not a code to decode.
           (select string_agg(
                     case i.games when 1 then '1 لعبة' when 2 then '2 لعبتان'
                                  else i.games || ' ألعاب' end
                     || case when i.quantity > 1 then ' × ' || i.quantity else '' end,
                     ' + ' order by i.games desc)
              from public.order_items i where i.order_id = c.id) as items
      from cur c
      left join auth.users u on u.id = c.user_id
  )

  select jsonb_build_object(
    'month',       v_m,
    'from',        v_from,
    'to',          v_to,
    'timezone',    v_tz,
    'currency',    coalesce((select max(currency) from cur), 'ر.س'),
    'first_month', (select date_trunc('month', min(created_at) at time zone v_tz)::date
                      from public.orders),

    'summary', (
      select jsonb_build_object(
        'revenue',         s.revenue,
        'fees',            s.fees,
        'net',             s.revenue - s.fees,
        'fee_missing',     s.fee_missing,
        'orders',          s.orders,
        'units',           coalesce((select sum(quantity) from items), 0),
        'games',           s.games,
        'gross',           s.gross,
        'sale_discount',   s.sale_discount,
        'coupon_discount', s.coupon_discount,
        'avg_order',       case when s.orders > 0 then round(s.revenue / s.orders, 2) else 0 end,
        'buyers',          s.buyers,
        'new_buyers',      (select count(*) from firsts f
                             where f.first_at >= v_from and f.first_at < v_to),
        'free_orders',     s.free_orders,
        'coupon_orders',   s.coupon_orders,
        'opened',          o.created,
        'opened_paid',     o.paid,
        'pending',         o.pending,
        'pending_value',   o.pending_value,
        'failed',          o.failed
      )
      from summary s, opened o
    ),

    'previous', (
      select jsonb_build_object(
        'month',   (v_m - interval '1 month')::date,
        'revenue', p.revenue,
        'net',     p.net,
        'orders',  p.orders,
        'units',   p.units,
        'games',   p.games,
        'buyers',  p.buyers
      ) from prev_summary p
    ),

    'packages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'package_id', package_id,
               'games',      games,
               'badge',      badge,
               'price_now',  price_now,
               'published',  published,
               'units',      units,
               'orders',     orders,
               'games_sold', games_sold,
               'gross',      gross,
               'revenue',    revenue
             ) order by units desc, revenue desc, games)
        from pkgs), '[]'::jsonb),

    'daily', (
      select jsonb_agg(jsonb_build_object(
               'day', day, 'revenue', revenue, 'orders', orders, 'games', games
             ) order by day)
        from daily),

    'coupons', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', code, 'uses', uses, 'discount', discount, 'revenue', revenue
             ) order by uses desc, code)
        from coupons), '[]'::jsonb),

    'schemes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'scheme', scheme, 'orders', orders, 'revenue', revenue, 'fees', fees
             ) order by revenue desc, scheme)
        from schemes), '[]'::jsonb),

    'providers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'provider', provider, 'orders', orders, 'revenue', revenue
             ) order by revenue desc)
        from providers), '[]'::jsonb),

    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',          id,
               'at',          at,
               'email',       email,
               'items',       items,
               'games',       games_total,
               'subtotal',    subtotal,
               'sale',        sale_total,
               'discount',    discount,
               'total',       total,
               'coupon',      coupon_code,
               'provider',    provider,
               'payment_ref', payment_ref,
               'fee',         provider_fee,
               'method',      pay_method,
               'scheme',      pay_scheme
             ) order by at)
        from lines), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.admin_sales_report(date) from public, anon;
grant execute on function public.admin_sales_report(date) to authenticated;

comment on function public.admin_sales_report(date) is
  'Sales for one calendar month (Asia/Riyadh, day 1 to day 1): totals, the payment company''s fees and what is left after them, per package, per day, coupons, and every paid order. Admin only.';

commit;
