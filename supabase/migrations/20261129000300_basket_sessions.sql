-- ============================================================
-- السلال — counted from the moment something is added.
--
-- A basket used to live only in the customer's browser until «ادفع» was
-- pressed, so the site knew nothing of the ones that never got that far.
-- Now a SIGNED-IN account's basket is kept here too, from the first thing
-- added to it:
--
--   basket_sessions   one row per basket: when it started, what is in it
--                     now, and how it ended — still open, turned into an
--                     order («ادفع» was pressed), or emptied.
--   sync_basket()     the site calls it whenever a signed-in basket
--                     changes. Prices come from price_basket; the browser
--                     sends package ids and quantities, never a price.
--   a trigger on orders closes the open basket when its order is made.
--   admin_baskets()   the page: who has what in their basket now, how many
--                     reach the payment page and pay, and how long it
--                     takes from the first add.
--
-- Not counted: a visitor who has not signed in (no account to keep it on).
-- Counting «from the first add» starts the day this is applied; the
-- numbers about the payment page come from orders and go back further.
--
-- Supersedes 20261129000200_baskets.sql (admin_baskets is redefined here).
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create table if not exists public.basket_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  -- [{package_id, games, quantity, unit_price, line_total}] as priced when
  -- it was last changed.
  items       jsonb not null default '[]'::jsonb,
  item_count  integer not null default 0,
  games       integer not null default 0,
  value       numeric(10,2),
  started_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- open: still in the basket. ordered: «ادفع» was pressed (see order_id
  -- for whether it was paid). emptied: taken out again.
  outcome     text not null default 'open'
                check (outcome in ('open', 'ordered', 'emptied')),
  ended_at    timestamptz,
  order_id    uuid references public.orders (id) on delete set null
);

comment on table public.basket_sessions is
  'A signed-in account''s basket from the first thing added until it becomes an order or is emptied. Written by sync_basket() and the orders trigger; read by admin_baskets().';

-- One open basket per account.
create unique index if not exists basket_sessions_one_open
  on public.basket_sessions (user_id) where outcome = 'open';
create index if not exists basket_sessions_started_idx on public.basket_sessions (started_at);
create index if not exists basket_sessions_user_idx on public.basket_sessions (user_id, ended_at);

-- No policies: only the functions below touch it.
alter table public.basket_sessions enable row level security;
revoke all on public.basket_sessions from anon, authenticated;

-- ── The site says «this is my basket now» ───────────────────

create or replace function public.sync_basket(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_q     jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_count integer := 0;
begin
  if v_user is null then
    return;
  end if;

  -- An empty basket, or something that is not a short list of lines.
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    update public.basket_sessions
       set outcome = 'emptied', ended_at = now(), updated_at = now()
     where user_id = v_user and outcome = 'open';
    return;
  end if;

  -- Priced by the server, the same way the checkout prices it. A basket
  -- that cannot be priced (a package no longer on sale) is still a basket:
  -- it is kept without a value.
  begin
    v_q := public.price_basket(p_items, null);
    v_lines := coalesce(v_q -> 'lines', '[]'::jsonb);
  exception when others then
    v_q := null;
  end;

  select coalesce(sum((l ->> 'quantity')::integer), 0)
    into v_count
    from jsonb_array_elements(v_lines) l;
  if v_q is null then
    v_count := jsonb_array_length(p_items);
  end if;

  insert into public.basket_sessions as b (user_id, items, item_count, games, value)
  values (v_user, v_lines, v_count,
          coalesce((v_q ->> 'games')::integer, 0),
          (v_q ->> 'subtotal')::numeric)
  on conflict (user_id) where outcome = 'open' do update
    set items      = excluded.items,
        item_count = excluded.item_count,
        games      = excluded.games,
        value      = excluded.value,
        updated_at = now();
end;
$$;

revoke all on function public.sync_basket(jsonb) from public, anon;
grant execute on function public.sync_basket(jsonb) to authenticated;

-- ── An order closes the basket it came from ─────────────────

create or replace function public.basket_ordered()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if new.user_id is null then
    return new;
  end if;

  select b.id into v_id
    from public.basket_sessions b
   where b.user_id = new.user_id and b.outcome = 'open'
   for update;

  -- The site empties the basket around the moment the order is made; if
  -- that reached here first, the basket it just «emptied» is this one.
  if v_id is null then
    select b.id into v_id
      from public.basket_sessions b
     where b.user_id = new.user_id and b.outcome = 'emptied'
       and b.order_id is null
       and b.ended_at > now() - interval '2 minutes'
     order by b.ended_at desc
     limit 1
     for update;
  end if;

  if v_id is not null then
    update public.basket_sessions
       set outcome = 'ordered', order_id = new.id, ended_at = now(), updated_at = now()
     where id = v_id;
  end if;
  return new;
end;
$$;

revoke all on function public.basket_ordered() from public, anon, authenticated;

drop trigger if exists orders_close_basket on public.orders;
create trigger orders_close_basket
  after insert on public.orders
  for each row execute function public.basket_ordered();

-- ── The page ────────────────────────────────────────────────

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
  -- Paid with real money in the last 30 days, and how long each took from
  -- the payment page.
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
  ),
  -- Baskets, from the first thing added. Admins' own baskets left out.
  b as (
    select s.*
      from public.basket_sessions s
      left join public.profiles p on p.id = s.user_id
     where not coalesce(p.is_admin, false)
  ),
  -- In a basket right now: open and touched in the last 7 days. A basket
  -- nobody has opened for a week is not «now».
  in_basket as (
    select * from b where outcome = 'open' and updated_at >= now() - interval '7 days'
  ),
  b30 as (
    select * from b where started_at >= now() - interval '30 days'
  ),
  -- From the first add to the money arriving.
  timed_full as (
    select extract(epoch from (ord.paid_at - s.started_at)) as secs
      from b s
      join public.orders ord on ord.id = s.order_id
     where s.outcome = 'ordered'
       and ord.status = 'paid' and ord.total > 0 and ord.paid_at is not null
       and ord.paid_at >= now() - interval '30 days'
       and ord.paid_at >= s.started_at
  )
  select jsonb_build_object(
    'currency',        coalesce((select currency from o order by created_at desc limit 1), 'ر.س'),

    -- ── from the first add (basket_sessions) ──
    'since',           (select min(started_at) from b),
    'in_basket',       (select count(*) from in_basket),
    'in_basket_value', coalesce((select sum(value) from in_basket), 0),
    'in_basket_hour',  (select count(*) from in_basket
                         where updated_at >= now() - interval '1 hour'),
    'in_basket_idle',  (select count(*) from in_basket
                         where updated_at < now() - interval '24 hours'),
    'started_today',   (select count(*) from b where started_at >= v_today),
    'started_30',      (select count(*) from b30),
    'ordered_30',      (select count(*) from b30 where outcome = 'ordered'),
    'bpaid_30',        (select count(*) from b30 s
                         join public.orders ord on ord.id = s.order_id
                        where s.outcome = 'ordered' and ord.status = 'paid'),
    'emptied_30',      (select count(*) from b30 where outcome = 'emptied'),
    'still_open_30',   (select count(*) from b30 where outcome = 'open'),
    'timed_full',      (select count(*) from timed_full),
    'avg_full_secs',   (select round(avg(secs)) from timed_full),
    'median_full_secs', (select round((percentile_cont(0.5) within group (order by secs))::numeric)
                           from timed_full),
    'basket_list', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',      x.id,
               'started', x.started_at,
               'updated', x.updated_at,
               'email',   u.email,
               'phone',   p.phone,
               'items',   x.item_count,
               'games',   x.games,
               'value',   x.value
             ) order by x.updated_at desc)
        from (select * from in_basket order by updated_at desc limit 50) x
        left join auth.users u on u.id = x.user_id
        left join public.profiles p on p.id = x.user_id
    ), '[]'::jsonb),

    -- ── from the payment page (orders) ──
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
  'Baskets: who has something in their basket now (signed-in accounts, from the first add), how many reach the payment page and pay, and how long it takes. Admins'' own baskets left out of the basket numbers.';

commit;
