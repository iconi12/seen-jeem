-- ============================================================
-- فطنة — أكواد خصم على باقات معيّنة.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ⚠️ الترتيب: بعد samples-apply.sql و sale-apply.sql و video-apply.sql،
--    لأنه يعيد تعريف price_basket.
--
-- ── وش يسوي ──
--
-- كود ٥٠٪ يشتغل على باقتين بس، وما ينخصم على الباقي.
--
-- ── الخصم ينحسب على الجزء المشمول ──
--
-- كود ٥٠٪ على باقة الـ٢٠، والسلة فيها ٢٠ و٦٠:
--   المجموع ٨٠ · ينخصم ١٠ (نص الـ٢٠) · الإجمالي ٧٠
-- الباقة الثانية ما تنلمس. لو حسبناها على السلة كاملة، كان الخصم ٤٠ —
-- وهذا بالضبط عكس اللي الكود انكتب له.
--
-- ولو السلة ما فيها ولا باقة مشمولة، الكود **ينرفض باسمه** بدل ما
-- ينقبل ويخصم صفر. كود ينقبل وما يغيّر ولا رقم = تذكرة دعم.
--
-- ── بلا تحديد = كل الباقات ──
--
-- الكود غير المحدّد ما له صفوف في الجدول الجديد — وهذي بالضبط حالة كل
-- كود كتبته قبل اليوم. يعني الميزة تنزل بلا ما تلمس ولا كود موجود
-- وبلا باكفِل.
--
-- ── جدول ربط مو عمود مصفوفة ──
--
-- لو كانت مصفوفة، حذف باقة يخلي كل كود يشير لمعرّف ميت — بصمت وللأبد.
-- الصف بمفتاح أجنبي ما يعيش بعد اللي يشير له.
--
-- ── مع الخصم الموسمي ──
--
-- الكود ينحسب على السعر **بعد** الخصم الموسمي. لو انحسب على الأصلي،
-- العميل ياخذ الخصم مرتين.
-- ============================================================

-- أكواد خصم على باقات معيّنة.
--
-- A code that takes 50% off two packages and nothing off the rest.
--
-- ── Why a join table and not an array column ────────────────
--
-- `package_ids uuid[]` would be one column and no constraint. Retire a
-- package and every coupon still lists its id — silently, forever, and the
-- coupon then discounts a basket line that no longer exists or, worse,
-- matches nothing and reads as broken. A row with a foreign key cannot
-- outlive what it points at.
--
-- ── No rows means everything ───────────────────────────────
--
-- An unrestricted coupon has no rows here, which is what every coupon that
-- already exists has. So the feature arrives without touching a single
-- stored coupon and without a backfill: "restricted to nothing" and
-- "restricted to everything" are the same state only if you pick the wrong
-- default, and this picks the right one.
--
-- ── What the discount is measured against ──────────────────
--
-- The ELIGIBLE part of the basket, not the whole of it. A 50% code for the
-- single-game package, used on a basket holding that and the five-game
-- one, takes half off the single and nothing off the five. Measuring
-- against the whole basket would hand out a discount on packages the code
-- was written to exclude, which is the entire thing being asked for.
--
-- And if none of the basket is eligible, the code is REFUSED by name
-- rather than silently applying zero — a code that appears to be accepted
-- and changes no number is a support ticket.
--
-- Idempotent — safe to run more than once.

begin;

create table if not exists public.coupon_packages (
  coupon_id  uuid not null references public.coupons  (id) on delete cascade,
  package_id uuid not null references public.packages (id) on delete cascade,
  primary key (coupon_id, package_id)
);

comment on table public.coupon_packages is
  $$Which packages a coupon may discount. NO ROWS means every package —
    that is what an unrestricted coupon looks like, and what every coupon
    written before this table existed looks like.$$;

create index if not exists coupon_packages_package_idx
  on public.coupon_packages (package_id);

-- Same rule as the coupons table itself: a customer must never be able to
-- read which codes exist or what they cover. Every read goes through a
-- security-definer function that answers about one code at a time.
alter table public.coupon_packages enable row level security;

-- ── Pricing ─────────────────────────────────────────────────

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
  v_base     numeric(10,2) := 0;
  v_games    integer := 0;
  v_currency text := 'ر.س';
  v_code     text := nullif(upper(btrim(coalesce(p_coupon, ''))), '');
  v_c        public.coupons%rowtype;
  v_discount numeric(10,2) := 0;
  v_reason   text := null;
  r          jsonb;
  v_pkg      public.packages%rowtype;
  v_qty      integer;
  v_sale     numeric;
  v_unit     numeric(8,2);
  -- The part of the basket this coupon is allowed to touch.
  v_eligible numeric(10,2) := 0;
  v_limited  boolean := false;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'basket_empty' using errcode = '22023';
  end if;

  -- Read once. Reading it per line would let a sale that changed mid-basket
  -- price two lines differently.
  v_sale := public.sale_percent();

  -- Resolved before the loop so each line can be tested as it is priced.
  if v_code is not null then
    select * into v_c from public.coupons where code = v_code;
    v_limited := v_c.id is not null and exists (
      select 1 from public.coupon_packages cp where cp.coupon_id = v_c.id
    );
  end if;

  for r in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, least(99, coalesce((r ->> 'quantity')::integer, 1)));

    select * into v_pkg from public.packages
     where id = (r ->> 'package_id')::uuid and is_published;

    -- A basket held in a browser can outlive the package it names.
    if v_pkg.id is null then
      raise exception 'package_unavailable' using errcode = '22023';
    end if;

    -- The sale is taken off the UNIT price, once per package, so the
    -- rounding is the same number the customer saw on the card.
    v_unit := (v_pkg.price - public.sale_cut(v_pkg.price, v_sale))::numeric(8,2);

    v_currency := v_pkg.currency;
    v_base     := v_base + (v_pkg.price * v_qty);
    v_subtotal := v_subtotal + (v_unit * v_qty);
    v_games    := v_games + (v_pkg.games * v_qty);

    -- Measured on the SALE price, not the original: the coupon comes off
    -- what is actually owed, and stacking it on the pre-sale figure would
    -- hand out the sale twice.
    if v_c.id is not null and (
      not v_limited
      or exists (select 1 from public.coupon_packages cp
                  where cp.coupon_id = v_c.id and cp.package_id = v_pkg.id)
    ) then
      v_eligible := v_eligible + (v_unit * v_qty);
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'package_id',      v_pkg.id,
      'games',           v_pkg.games,
      'unit_price',      v_unit,
      'base_unit_price', v_pkg.price,
      'quantity',        v_qty,
      'line_total',      round(v_unit * v_qty, 2)
    ));
  end loop;

  -- ── The coupon ──
  if v_code is not null then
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
    -- Against the WHOLE basket: min_total is a minimum ORDER, not a
    -- minimum of the discounted part.
    elsif v_subtotal < v_c.min_total then
      v_reason := 'coupon_min_total';
    -- Said out loud. A code that is accepted and changes no number is
    -- indistinguishable, to the customer, from a code that did nothing
    -- because the site is broken.
    elsif v_eligible = 0 then
      v_reason := 'coupon_not_for_these_packages';
    else
      v_discount := case v_c.kind
        when 'percent' then round(v_eligible * v_c.value / 100, 2)
        else least(v_c.value, v_eligible)
      end;
      -- A fixed coupon bigger than the part it covers must not spill onto
      -- the packages it was written to exclude, and must not hand back
      -- change.
      v_discount := least(v_discount, v_eligible, v_subtotal);
    end if;
  end if;

  return jsonb_build_object(
    'lines',         v_lines,
    'subtotal',      v_subtotal,
    'base_subtotal', v_base,
    'sale_percent',  v_sale,
    'sale_total',    (v_base - v_subtotal)::numeric(10,2),
    'discount',      v_discount,
    'total',         v_subtotal - v_discount,
    'games',         v_games,
    'currency',      v_currency,
    'coupon',        case when v_reason is null and v_c.id is not null
                       then jsonb_build_object('id', v_c.id, 'code', v_c.code,
                                               'kind', v_c.kind, 'value', v_c.value,
                                               -- So the screen can say WHICH
                                               -- lines it came off.
                                               'limited', v_limited,
                                               'applies_to', v_eligible)
                       else null end,
    'coupon_error',  v_reason
  );
end;
$$;

comment on function public.price_basket(jsonb, text) is
  'Prices a basket of package ids server-side: sale first, then the coupon '
  'against the part of the basket that coupon is allowed to touch. The '
  'client never sends a price. Used by both the quote and create_order so '
  'the shown and charged totals come from one place.';

-- ── What the admin sees and sets ────────────────────────────

drop function if exists public.admin_list_coupons();

create function public.admin_list_coupons()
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
  orders_paid     bigint,
  -- Empty means every package. The screen says so in words rather than
  -- showing an empty list, which reads as "none".
  package_ids     uuid[]
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.code, c.kind, c.value, c.min_total, c.max_redemptions,
         c.redeemed_count, c.starts_at, c.ends_at, c.is_active,
         (select count(*) from public.orders o
           where o.coupon_id = c.id and o.status = 'paid'),
         coalesce(
           (select array_agg(cp.package_id) from public.coupon_packages cp
             where cp.coupon_id = c.id),
           '{}'::uuid[])
    from public.coupons c
   where public.is_admin()
   order by c.is_active desc, c.created_at desc;
$$;

drop function if exists public.admin_save_coupon(
  uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean);
drop function if exists public.admin_save_coupon(
  uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean, uuid[]);

create function public.admin_save_coupon(
  p_id       uuid,
  p_code     text,
  p_kind     text,
  p_value    numeric,
  p_min_total numeric default 0,
  p_max      integer default null,
  p_starts   timestamptz default null,
  p_ends     timestamptz default null,
  p_active   boolean default true,
  -- NULL and '{}' both mean "every package". Two spellings of the same
  -- thing because a client that omits the argument entirely and one that
  -- sends an empty selection mean the same and must behave the same.
  p_packages uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_id   uuid;
  v_bad  text;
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

  -- Named before anything is written. A coupon pointing at a package that
  -- does not exist is a code that silently discounts nothing.
  select string_agg(x::text, ', ')
    into v_bad
  from unnest(coalesce(p_packages, '{}'::uuid[])) x
  where not exists (select 1 from public.packages p where p.id = x);
  if v_bad is not null then
    raise exception 'unknown_package: %', v_bad using errcode = '22023';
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
           is_active = coalesce(p_active, true),
           updated_at = now()
     where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'coupon_not_found' using errcode = '42704';
    end if;
  end if;

  -- Replace, never merge: the form shows the whole selection, so what it
  -- sends IS the whole selection. Merging would make unticking a package
  -- do nothing, which is the kind of bug nobody reports because they
  -- assume they misclicked.
  delete from public.coupon_packages where coupon_id = v_id;
  insert into public.coupon_packages (coupon_id, package_id)
  select v_id, x from unnest(coalesce(p_packages, '{}'::uuid[])) x
  on conflict do nothing;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$function$;

revoke all on function public.admin_list_coupons() from public, anon;
revoke all on function public.admin_save_coupon(
  uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean, uuid[])
  from public, anon;

grant execute on function public.admin_list_coupons() to authenticated;
grant execute on function public.admin_save_coupon(
  uuid, text, text, numeric, numeric, integer, timestamptz, timestamptz, boolean, uuid[])
  to authenticated;

commit;
