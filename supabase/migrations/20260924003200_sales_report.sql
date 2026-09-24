-- ============================================================
-- التقارير — المبيعات لشهر كامل، من يوم ١ إلى يوم ١.
--
-- ── الشهر بتوقيت الرياض ──
--
-- طلب انْدفع الساعة ١١:٣٠ الليل آخر يوم في الشهر هو من مبيعات ذاك
-- الشهر، مو الشهر الجاي. بتوقيت UTC كان يطيح في الشهر الغلط — فالحدود
-- تنحسب بتوقيت Asia/Riyadh، والأيام كذلك.
--
-- ── تاريخ البيع = وقت الدفع ──
--
-- مو وقت إنشاء الطلب. سلة انفتحت ٣٠ سبتمبر وانْدفعت ١ أكتوبر هي دخل
-- أكتوبر. paid_at موجود لكل طلب مدفوع؛ created_at احتياط بس.
--
-- ── خصم العروض ──
--
-- الطلب كان يحفظ السعر بعد الخصم العام ولا يحفظ قبله، فما كان فيه طريقة
-- نعرف كم «أعطينا» من خصم العروض. صار يُحفظ من اليوم: sale_total على
-- الطلب و base_unit_price على كل سطر. الطلبات القديمة تطلع بصفر خصم
-- عروض، وهذا صحيح لأغلبها (الخصم العام نزل قبل أيام).
--
-- ── دخل كل باقة ──
--
-- خصم الكوبون ينحفظ على الطلب كامل، مو على كل سطر. فدخل الباقة = سطرها
-- × (إجمالي الطلب ÷ مجموعه قبل الكوبون). توزيع بالنسبة، والمجموع يطابق
-- الدخل الكلي بالضبط لأن كل طلب يتوزّع على أسطره كامل.
-- ============================================================

begin;

alter table public.orders
  add column if not exists sale_total numeric(10, 2) not null default 0
    check (sale_total >= 0);

alter table public.order_items
  add column if not exists base_unit_price numeric(8, 2)
    check (base_unit_price is null or base_unit_price >= 0);

-- Same signature as before, so this REPLACES create_order rather than
-- adding an overload beside it.
create or replace function public.create_order(
  p_items  jsonb,
  p_coupon text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_q     jsonb;
  v_id    uuid;
  v_line  jsonb;
  v_total numeric(10,2);
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  v_q := public.price_basket(p_items, p_coupon);

  if (v_q ->> 'coupon_error') is not null then
    raise exception '%', v_q ->> 'coupon_error' using errcode = '22023';
  end if;

  v_total := (v_q ->> 'total')::numeric;

  insert into public.orders
    (user_id, subtotal, discount, total, currency, games_total, coupon_id, coupon_code,
     sale_total)
  values
    (v_user,
     (v_q ->> 'subtotal')::numeric,
     (v_q ->> 'discount')::numeric,
     v_total,
     v_q ->> 'currency',
     (v_q ->> 'games')::integer,
     nullif(v_q -> 'coupon' ->> 'id', '')::uuid,
     v_q -> 'coupon' ->> 'code',
     coalesce((v_q ->> 'sale_total')::numeric, 0))
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(v_q -> 'lines') loop
    insert into public.order_items
      (order_id, package_id, games, unit_price, quantity, line_total, base_unit_price)
    values
      (v_id,
       (v_line ->> 'package_id')::uuid,
       (v_line ->> 'games')::integer,
       (v_line ->> 'unit_price')::numeric,
       (v_line ->> 'quantity')::integer,
       (v_line ->> 'line_total')::numeric,
       nullif(v_line ->> 'base_unit_price', '')::numeric);
  end loop;

  if v_total = 0 then
    perform public.mark_order_paid(v_id, 'coupon', v_q -> 'coupon' ->> 'code');
    return jsonb_build_object(
      'order_id', v_id,
      'total',    v_total,
      'currency', v_q ->> 'currency',
      'games',    (v_q ->> 'games')::integer,
      'status',   'paid'
    );
  end if;

  return jsonb_build_object(
    'order_id', v_id,
    'total',    v_total,
    'currency', v_q ->> 'currency',
    'games',    (v_q ->> 'games')::integer,
    'status',   'pending_payment'
  );
end;
$$;

revoke all on function public.create_order(jsonb, text) from public, anon;
grant execute on function public.create_order(jsonb, text) to authenticated;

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
      count(*) filter (where coupon_code is not null) as coupon_orders
      from cur
  ),
  prev_summary as (
    select coalesce(sum(total), 0) as revenue,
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
               'payment_ref', payment_ref
             ) order by at)
        from lines), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.admin_sales_report(date) from public, anon;
grant execute on function public.admin_sales_report(date) to authenticated;

comment on function public.admin_sales_report(date) is
  'Sales for one calendar month (Asia/Riyadh, day 1 to day 1): totals, per package, per day, coupons, and every paid order. Admin only.';

commit;
