-- ============================================================
-- فطنة — السلة والأكواد والطلبات.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ملاحظة مهمة: ما فيه دفع هنا. الطلب ينحفظ بحالة
-- «بانتظار الدفع»، و mark_order_paid تركتها لويب-هوك ميسر
-- يناديها بالـ service role — ومو مصرّح فيها لأي مستخدم مسجّل.
-- ============================================================

-- ============================================================
-- Coupons, orders, and the money.
--
-- The one rule this file exists to enforce: the browser never says
-- what anything costs. It sends package ids and a coupon code; the
-- server looks the prices up, applies the discount, and writes the
-- total. Anything else and a customer edits a number in devtools and
-- buys five games for a riyal.
--
-- What is NOT here: the charge. Moyasar needs live keys and a
-- webhook, so `create_order` stops at status 'pending_payment' and
-- `mark_order_paid` is left for the webhook to call with the service
-- role. Nothing in this file pretends money moved.
--
-- A coupon is spent when an order is PAID, not when it is created —
-- otherwise an abandoned basket burns a limited code.
--
-- Idempotent — safe to run more than once.
-- ============================================================

-- ── Coupons ─────────────────────────────────────────────────

create table if not exists public.coupons (
  id              uuid primary key default gen_random_uuid(),
  -- Stored upper-case; matched upper-case. A customer typing "eid10"
  -- and a poster saying "EID10" are the same coupon.
  code            text not null unique check (code = upper(btrim(code)) and length(code) between 3 and 32),
  kind            text not null check (kind in ('percent', 'fixed')),
  -- percent: 1..100. fixed: an amount in the same currency as the packages.
  value           numeric(8, 2) not null check (value > 0),
  min_total       numeric(8, 2) not null default 0 check (min_total >= 0),
  -- null means unlimited.
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  redeemed_count  integer not null default 0 check (redeemed_count >= 0),
  starts_at       timestamptz,
  ends_at         timestamptz,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint coupons_percent_range
    check (kind <> 'percent' or value <= 100)
);

comment on table public.coupons is
  'Discount codes. Never read by the client directly — the browser sends a '
  'code and the server answers with a total.';

-- RLS with no policy at all: a customer must never be able to LIST the
-- coupons, only to try one. Every read goes through a SECURITY DEFINER
-- function that answers about a single code.
alter table public.coupons enable row level security;

create or replace function public.coupons_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.code := upper(btrim(new.code));
  return new;
end;
$$;

drop trigger if exists coupons_touch_trg on public.coupons;
create trigger coupons_touch_trg
  before insert or update on public.coupons
  for each row execute function public.coupons_touch();

-- ── Orders ──────────────────────────────────────────────────

create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  status         text not null default 'pending_payment'
                   check (status in ('pending_payment', 'paid', 'failed', 'cancelled')),
  -- Every figure copied, not referenced. A price edited in the admin
  -- panel next week must not rewrite what this customer was charged.
  subtotal       numeric(10, 2) not null check (subtotal >= 0),
  discount       numeric(10, 2) not null default 0 check (discount >= 0),
  total          numeric(10, 2) not null check (total >= 0),
  currency       text not null default 'ر.س',
  games_total    integer not null check (games_total > 0),
  coupon_id      uuid references public.coupons (id),
  coupon_code    text,
  -- Filled by the payment provider when there is one.
  provider       text,
  provider_ref   text,
  paid_at        timestamptz,
  created_at     timestamptz not null default now(),
  constraint orders_total_adds_up check (total = subtotal - discount)
);

create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists orders_status_idx on public.orders (status) where status = 'pending_payment';

create table if not exists public.order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id) on delete cascade,
  package_id  uuid references public.packages (id),
  -- Copied for the same reason as above: this is a receipt, not a view.
  games       integer not null check (games > 0),
  unit_price  numeric(8, 2) not null check (unit_price >= 0),
  quantity    integer not null check (quantity between 1 and 99),
  line_total  numeric(10, 2) not null check (line_total >= 0)
);

create index if not exists order_items_order_idx on public.order_items (order_id);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists orders_select_own on public.orders;
create policy orders_select_own on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists order_items_select_own on public.order_items;
create policy order_items_select_own on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o
                  where o.id = order_id and o.user_id = (select auth.uid())));

-- ── Pricing the basket ──────────────────────────────────────
-- One function, used by both the quote and the order, so the number the
-- customer is shown and the number they are charged cannot drift apart.

create or replace function public.price_basket(p_items jsonb, p_coupon text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lines    jsonb := '[]'::jsonb;
  v_subtotal numeric(10,2) := 0;
  v_games    integer := 0;
  v_currency text := 'ر.س';
  v_code     text := nullif(upper(btrim(coalesce(p_coupon, ''))), '');
  v_c        public.coupons%rowtype;
  v_discount numeric(10,2) := 0;
  v_reason   text := null;
  r          jsonb;
  v_pkg      public.packages%rowtype;
  v_qty      integer;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'basket_empty' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, least(99, coalesce((r ->> 'quantity')::integer, 1)));

    select * into v_pkg from public.packages
     where id = (r ->> 'package_id')::uuid and is_published;

    -- A basket held in a browser can outlive the package it names.
    if v_pkg.id is null then
      raise exception 'package_unavailable' using errcode = '22023';
    end if;

    v_currency := v_pkg.currency;
    v_subtotal := v_subtotal + (v_pkg.price * v_qty);
    v_games    := v_games + (v_pkg.games * v_qty);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'package_id', v_pkg.id,
      'games',      v_pkg.games,
      'unit_price', v_pkg.price,
      'quantity',   v_qty,
      'line_total', round(v_pkg.price * v_qty, 2)
    ));
  end loop;

  -- ── The coupon ──
  if v_code is not null then
    select * into v_c from public.coupons where code = v_code;

    if v_c.id is null then
      v_reason := 'unknown_coupon';
    elsif not v_c.is_active then
      v_reason := 'coupon_inactive';
    elsif v_c.starts_at is not null and now() < v_c.starts_at then
      v_reason := 'coupon_not_started';
    elsif v_c.ends_at is not null and now() > v_c.ends_at then
      v_reason := 'coupon_expired';
    elsif v_c.max_redemptions is not null and v_c.redeemed_count >= v_c.max_redemptions then
      v_reason := 'coupon_used_up';
    elsif v_subtotal < v_c.min_total then
      v_reason := 'coupon_min_total';
    else
      v_discount := case v_c.kind
        when 'percent' then round(v_subtotal * v_c.value / 100, 2)
        else least(v_c.value, v_subtotal)
      end;
      -- A fixed coupon bigger than the basket must not make the total
      -- negative, and must not hand back change.
      v_discount := least(v_discount, v_subtotal);
    end if;
  end if;

  return jsonb_build_object(
    'lines',     v_lines,
    'subtotal',  v_subtotal,
    'discount',  v_discount,
    'total',     v_subtotal - v_discount,
    'games',     v_games,
    'currency',  v_currency,
    'coupon',    case when v_reason is null and v_c.id is not null
                   then jsonb_build_object('id', v_c.id, 'code', v_c.code,
                                           'kind', v_c.kind, 'value', v_c.value)
                   else null end,
    -- Named rather than a bare false, so the screen can say WHY.
    'coupon_error', v_reason
  );
end;
$$;

comment on function public.price_basket(jsonb, text) is
  'Prices a basket of package ids server-side. The client never sends a price. '
  'Used by both the quote and create_order so the shown and charged totals '
  'come from one place.';

create or replace function public.checkout_quote(p_items jsonb, p_coupon text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.price_basket(p_items, p_coupon);
$$;

revoke all on function public.price_basket(jsonb, text)   from public, anon;
revoke all on function public.checkout_quote(jsonb, text) from public, anon;
grant execute on function public.checkout_quote(jsonb, text) to anon, authenticated;

-- ── Placing the order ───────────────────────────────────────

create or replace function public.create_order(p_items jsonb, p_coupon text default null)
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
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- Priced again here, from the same function, at the moment of the order.
  -- The quote the browser is holding may be minutes old and a price may
  -- have changed under it.
  v_q := public.price_basket(p_items, p_coupon);

  if (v_q ->> 'coupon_error') is not null then
    raise exception '%', v_q ->> 'coupon_error' using errcode = '22023';
  end if;

  insert into public.orders
    (user_id, subtotal, discount, total, currency, games_total, coupon_id, coupon_code)
  values
    (v_user,
     (v_q ->> 'subtotal')::numeric,
     (v_q ->> 'discount')::numeric,
     (v_q ->> 'total')::numeric,
     v_q ->> 'currency',
     (v_q ->> 'games')::integer,
     nullif(v_q -> 'coupon' ->> 'id', '')::uuid,
     v_q -> 'coupon' ->> 'code')
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(v_q -> 'lines') loop
    insert into public.order_items
      (order_id, package_id, games, unit_price, quantity, line_total)
    values
      (v_id,
       (v_line ->> 'package_id')::uuid,
       (v_line ->> 'games')::integer,
       (v_line ->> 'unit_price')::numeric,
       (v_line ->> 'quantity')::integer,
       (v_line ->> 'line_total')::numeric);
  end loop;

  -- Deliberately stops here. The order exists, unpaid, and no games have
  -- been added to the account. mark_order_paid does that, and only the
  -- payment provider's webhook may call it.
  return jsonb_build_object(
    'order_id', v_id,
    'total',    (v_q ->> 'total')::numeric,
    'currency', v_q ->> 'currency',
    'games',    (v_q ->> 'games')::integer,
    'status',   'pending_payment'
  );
end;
$$;

revoke all on function public.create_order(jsonb, text) from public, anon;
grant execute on function public.create_order(jsonb, text) to authenticated;

-- ── The seam the payment provider will call ─────────────────
-- Granted to nobody. When Moyasar is wired in, its webhook runs with the
-- service role, which bypasses these grants; leaving it ungranted means a
-- signed-in customer cannot mark their own order paid by calling the RPC.

create or replace function public.mark_order_paid(
  p_order_id    uuid,
  p_provider    text default 'moyasar',
  p_provider_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if v_o.id is null then
    raise exception 'unknown_order' using errcode = '22023';
  end if;

  -- Idempotent: a provider that retries a webhook must not add the games
  -- twice or spend the coupon twice.
  if v_o.status = 'paid' then
    return jsonb_build_object('order_id', v_o.id, 'status', 'paid', 'repeated', true);
  end if;

  update public.orders
     set status = 'paid', provider = p_provider,
         provider_ref = p_provider_ref, paid_at = now()
   where id = p_order_id;

  -- The games land now, not at checkout.
  insert into public.entitlements (user_id, plan, status, games_remaining)
  values (v_o.user_id, 'paid', 'active', v_o.games_total)
  on conflict (user_id) do update
    set games_remaining = coalesce(public.entitlements.games_remaining, 0) + v_o.games_total,
        plan = 'paid',
        status = 'active',
        updated_at = now();

  -- And the coupon is spent now, for the same reason: an abandoned basket
  -- must not burn a limited code.
  if v_o.coupon_id is not null then
    update public.coupons
       set redeemed_count = redeemed_count + 1
     where id = v_o.coupon_id;
  end if;

  return jsonb_build_object('order_id', v_o.id, 'status', 'paid', 'repeated', false);
end;
$$;

revoke all on function public.mark_order_paid(uuid, text, text) from public, anon, authenticated;

comment on function public.mark_order_paid(uuid, text, text) is
  'Called by the payment webhook with the service role — never granted to a '
  'signed-in user, who would otherwise be able to pay for their own order by '
  'calling it. Idempotent: a retried webhook adds the games once.';

-- ── The customer''s own orders ──────────────────────────────

drop function if exists public.list_my_orders(integer);

create or replace function public.list_my_orders(p_limit integer default 20)
returns table (
  id          uuid,
  status      text,
  total       numeric,
  currency    text,
  games_total integer,
  coupon_code text,
  created_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.status, o.total, o.currency, o.games_total, o.coupon_code, o.created_at
    from public.orders o
   where o.user_id = auth.uid()
   order by o.created_at desc
   limit greatest(1, least(100, coalesce(p_limit, 20)));
$$;

revoke all on function public.list_my_orders(integer) from public, anon;
grant execute on function public.list_my_orders(integer) to authenticated;

-- ── Admin: the coupons ──────────────────────────────────────

drop function if exists public.admin_list_coupons();

create or replace function public.admin_list_coupons()
returns table (
  id              uuid,
  code            text,
  kind            text,
  value           numeric,
  min_total       numeric,
  max_redemptions integer,
  redeemed_count  integer,
  starts_at       timestamptz,
  ends_at         timestamptz,
  is_active       boolean,
  -- Orders that actually used it, whatever the counter says. The counter
  -- can only be trusted going forward; this is the audit.
  orders_paid     bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.code, c.kind, c.value, c.min_total, c.max_redemptions,
         c.redeemed_count, c.starts_at, c.ends_at, c.is_active,
         (select count(*) from public.orders o
           where o.coupon_id = c.id and o.status = 'paid')
    from public.coupons c
   where public.is_admin()
   order by c.is_active desc, c.created_at desc;
$$;

create or replace function public.admin_save_coupon(
  p_id       uuid,
  p_code     text,
  p_kind     text,
  p_value    numeric,
  p_min_total numeric default 0,
  p_max      integer default null,
  p_starts   timestamptz default null,
  p_ends     timestamptz default null,
  p_active   boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_id   uuid;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if length(v_code) < 3 then
    raise exception 'code_too_short' using errcode = '22023';
  end if;
  if v_code !~ '^[A-Z0-9_-]+$' then
    -- Latin and digits only: a code is read off a poster and typed on a
    -- phone keyboard, and an Arabic code is a support ticket waiting.
    raise exception 'code_must_be_latin' using errcode = '22023';
  end if;
  if p_kind not in ('percent', 'fixed') then
    raise exception 'bad_kind' using errcode = '22023';
  end if;
  if p_value is null or p_value <= 0 then
    raise exception 'value_must_be_positive' using errcode = '22023';
  end if;
  if p_kind = 'percent' and p_value > 100 then
    raise exception 'percent_over_100' using errcode = '22023';
  end if;
  if p_starts is not null and p_ends is not null and p_ends <= p_starts then
    raise exception 'ends_before_starts' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.coupons
      (code, kind, value, min_total, max_redemptions, starts_at, ends_at, is_active)
    values
      (v_code, p_kind, p_value, coalesce(p_min_total, 0), p_max, p_starts, p_ends,
       coalesce(p_active, true))
    returning id into v_id;
  else
    update public.coupons
       set code = v_code, kind = p_kind, value = p_value,
           min_total = coalesce(p_min_total, 0), max_redemptions = p_max,
           starts_at = p_starts, ends_at = p_ends,
           is_active = coalesce(p_active, true)
     where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'unknown_coupon' using errcode = '22023';
    end if;
  end if;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;

-- Deleting a coupon an order points at would erase what that customer was
-- given, so a used coupon is deactivated instead.
create or replace function public.admin_delete_coupon(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_used boolean;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  select exists (select 1 from public.orders where coupon_id = p_id) into v_used;
  if v_used then
    raise exception 'coupon_in_use' using errcode = '22023';
  end if;

  delete from public.coupons where id = p_id;
end;
$$;

-- ── Admin: the orders ───────────────────────────────────────

drop function if exists public.admin_list_orders(integer);

create or replace function public.admin_list_orders(p_limit integer default 50)
returns table (
  id          uuid,
  status      text,
  total       numeric,
  currency    text,
  games_total integer,
  coupon_code text,
  email       text,
  created_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.status, o.total, o.currency, o.games_total, o.coupon_code,
         u.email::text, o.created_at
    from public.orders o
    join auth.users u on u.id = o.user_id
   where public.is_admin()
   order by o.created_at desc
   limit greatest(1, least(200, coalesce(p_limit, 50)));
$$;

revoke all on function public.admin_list_coupons()                                                    from public, anon;
revoke all on function public.admin_save_coupon(uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean) from public, anon;
revoke all on function public.admin_delete_coupon(uuid)                                               from public, anon;
revoke all on function public.admin_list_orders(integer)                                              from public, anon;
grant execute on function public.admin_list_coupons()                                                    to authenticated;
grant execute on function public.admin_save_coupon(uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.admin_delete_coupon(uuid)                                               to authenticated;
grant execute on function public.admin_list_orders(integer)                                              to authenticated;
