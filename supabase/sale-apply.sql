-- ============================================================
-- فطنة — خصم على كل الباقات.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ⚠️ الترتيب: بعد samples-apply.sql وبعد باقي ملفات apply المتأخرة.
--
-- ── وش يسوي ──
--
-- نسبة وحدة تنحط من لوحة التحكّم وتنطبق على كل الباقات.
--
-- ── التقريب ──
--
-- الخصم نفسه يتقرّب لأعلى ريال كامل، مو السعر:
--
--   ٣٤ مع ٢٠٪  →  ٦٫٨  →  ينحسب ٧  →  السعر ٢٧
--   ١٥ مع ١٤٪  →  ٢٫١  →  ينحسب ٣  →  السعر ١٢
--
-- دايماً لصالح العميل، والسعر يبقى رقم صحيح.
--
-- شغلتان لازم تعرفها:
--
--   • على باقة رخيصة الخصم الفعلي يطلع أكبر من المكتوب. ٣ ريال مع ٢٠٪
--     تساوي ٠٫٦ فتنحسب ١، يعني ٣٣٪ فعلياً. هذي القاعدة زي ما طلبتها،
--     بس تصير مفاجأة إذا ما أحد قالها.
--   • الخصم محدود بالسعر نفسه. بدون هذا، ١٠٠٪ على باقة بنص ريال تتقرّب
--     لريال كامل ويطلع السعر بالسالب — وجداول الطلبات تقبله بكل هدوء.
--
-- ── وين ينطبق ──
--
-- في price_basket، وهي نفس الدالة اللي يناديها العرض والطلب عشان
-- «الرقم اللي يشوفه العميل والرقم اللي ينسحب منه ما يقدرون يختلفون».
-- خصم في العرض بس معناه إعلان بـ٢٧ وسحب ٣٤ — وما أحد يكتشفها إلا
-- لما يفتح تطبيق بنكه.
--
-- ── مع الكوبون ──
--
-- الكوبون ينحسب بعد الخصم، على السعر المخفّض. لو انحسب على السعر
-- الأصلي، العميل ياخذ الخصم مرتين.
-- ============================================================

-- الخصم الموسمي — one percentage, applied to every package.
--
-- ── Where it is applied ─────────────────────────────────────
--
-- In price_basket, which is the function the quote AND the order both call
-- precisely so that "the number the customer is shown and the number they
-- are charged cannot drift apart". A sale applied only in the pricing cards
-- would advertise ٢٧ and charge ٣٤ — the worst possible bug in this part of
-- the product, and an invisible one until somebody checks their bank app.
--
-- ── The rounding ────────────────────────────────────────────
--
-- The DISCOUNT rounds up to the whole riyal, not the price:
--
--   ٣٤ at ٢٠٪  →  ٦٫٨  →  ٧ off  →  ٢٧
--   ١٥ at ١٤٪  →  ٢٫١  →  ٣ off  →  ١٢
--
-- Always in the customer's favour, and it keeps every shown price a whole
-- number as long as the base price is one.
--
-- Two consequences worth knowing:
--
--   • On a cheap package the effective discount is larger than the stated
--     one. ٣ ريال at ٢٠٪ is ٠٫٦ → ١ off, which is ٣٣٪. That is the rule as
--     asked for; it is only a surprise if nobody says it out loud.
--   • The cut is CLAMPED to the price. Without that, ١٠٠٪ on a ٠٫٥٠ package
--     would round up to ١ and sell it for ٠٫٥٠- — a negative total, which
--     the order tables would happily accept.
--
-- ── Why `price` becomes the discounted one ──────────────────
--
-- list_packages keeps returning `price` and gains `base_price` beside it,
-- rather than the other way round. Any screen that has not been taught
-- about the sale therefore shows and charges the LOW number. A forgotten
-- screen that undercharges is a bug; one that overcharges is a complaint.
--
-- Idempotent — safe to run more than once.

begin;

insert into public.app_settings (key, value)
values ('sale_percent', '0'::jsonb)
on conflict (key) do nothing;

-- ── The arithmetic ──────────────────────────────────────────
--
-- Immutable and parameterised, so it can be checked against a table of
-- cases without touching app_settings — the rounding rule is the part
-- worth testing, and it should not need a fixture to test it.

create or replace function public.sale_cut(p_price numeric, p_percent numeric)
returns numeric
language sql
immutable
as $$
  select case
    when coalesce(p_percent, 0) <= 0 or coalesce(p_price, 0) <= 0 then 0::numeric
    -- least(): the cut can never exceed the price, so a total can never
    -- go negative however the percentage is set.
    else least(ceil(p_price * p_percent / 100.0), p_price)
  end::numeric(10,2);
$$;

comment on function public.sale_cut(numeric, numeric) is
  'The riyals taken off one price by the sale: the percentage rounded UP to '
  'a whole riyal, and never more than the price itself.';

create or replace function public.sale_percent()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, least(100, coalesce(
    (select (value #>> '{}')::numeric from public.app_settings where key = 'sale_percent'),
    0)));
$$;

comment on function public.sale_percent() is
  'The site-wide discount, 0-100. Clamped on read as well as on write, so a '
  'value edited straight into the table cannot produce a negative price.';

create or replace function public.admin_set_sale_percent(p_percent numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pct numeric;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if p_percent is null or p_percent < 0 or p_percent > 100 then
    raise exception 'sale_percent_out_of_range' using errcode = '22023';
  end if;

  -- Whole percentages only. A stored 12.5 would price correctly and then
  -- read back as «١٢٫٥٪» on a card built for two digits.
  v_pct := round(p_percent, 0);

  insert into public.app_settings (key, value, updated_at)
  values ('sale_percent', to_jsonb(v_pct), now())
  on conflict (key) do update set value = to_jsonb(v_pct), updated_at = now();

  return v_pct;
end;
$$;

-- ── The pricing cards ───────────────────────────────────────

drop function if exists public.list_packages();

create function public.list_packages()
returns table (
  id           uuid,
  games        integer,
  price        numeric,   -- what they pay
  base_price   numeric,   -- what it was, struck through when they differ
  sale_percent numeric,
  currency     text,
  perks        text[],
  badge        text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.games,
    (p.price - public.sale_cut(p.price, public.sale_percent()))::numeric(8,2),
    p.price,
    public.sale_percent(),
    p.currency,
    p.perks,
    p.badge
  from public.packages p
  where p.is_published
  order by p.sort_order, p.games;
$$;

comment on function public.list_packages() is
  'The published pricing cards, in display order, priced with the sale '
  'already applied. base_price is the pre-sale number; show it struck '
  'through only when it is higher than price.';

revoke all on function public.list_packages() from public;
grant execute on function public.list_packages() to anon, authenticated;

-- ── Pricing the basket ──────────────────────────────────────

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
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'basket_empty' using errcode = '22023';
  end if;

  -- Read once. Reading it per line would let a sale that changed mid-basket
  -- price two lines differently.
  v_sale := public.sale_percent();

  for r in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, least(99, coalesce((r ->> 'quantity')::integer, 1)));

    select * into v_pkg from public.packages
     where id = (r ->> 'package_id')::uuid and is_published;

    -- A basket held in a browser can outlive the package it names.
    if v_pkg.id is null then
      raise exception 'package_unavailable' using errcode = '22023';
    end if;

    -- The sale is taken off the UNIT price, once per package, so the
    -- rounding is the same number the customer saw on the card. Taking it
    -- off the line total instead would make two of a ٣٤ package cost ٥٤
    -- while the card said ٢٧ each.
    v_unit := (v_pkg.price - public.sale_cut(v_pkg.price, v_sale))::numeric(8,2);

    v_currency := v_pkg.currency;
    v_base     := v_base + (v_pkg.price * v_qty);
    v_subtotal := v_subtotal + (v_unit * v_qty);
    v_games    := v_games + (v_pkg.games * v_qty);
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
  -- Applied AFTER the sale, to the already-discounted subtotal. A coupon
  -- measured against the pre-sale total would hand out the sale twice.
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
      v_discount := least(v_discount, v_subtotal);
    end if;
  end if;

  return jsonb_build_object(
    'lines',        v_lines,
    'subtotal',     v_subtotal,
    'base_subtotal', v_base,
    'sale_percent', v_sale,
    'sale_total',   (v_base - v_subtotal)::numeric(10,2),
    'discount',     v_discount,
    'total',        v_subtotal - v_discount,
    'games',        v_games,
    'currency',     v_currency,
    'coupon',       case when v_reason is null and v_c.id is not null
                      then jsonb_build_object('id', v_c.id, 'code', v_c.code,
                                              'kind', v_c.kind, 'value', v_c.value)
                      else null end,
    'coupon_error', v_reason
  );
end;
$$;

comment on function public.price_basket(jsonb, text) is
  'Prices a basket of package ids server-side, sale included. The client '
  'never sends a price. Used by both the quote and create_order so the shown '
  'and charged totals come from one place.';

-- ── What the admin sees ─────────────────────────────────────
--
-- The panel edits the BASE price, so it needs to show what that becomes
-- once the sale is on — otherwise setting a price is guesswork.

drop function if exists public.admin_list_packages();

create function public.admin_list_packages()
returns table (
  id           uuid,
  games        integer,
  price        numeric,
  sale_price   numeric,
  currency     text,
  perks        text[],
  badge        text,
  sort_order   integer,
  is_published boolean,
  can_delete   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.games,
    p.price,
    (p.price - public.sale_cut(p.price, public.sale_percent()))::numeric(8,2),
    p.currency,
    p.perks,
    p.badge,
    p.sort_order,
    p.is_published,
    (p.published_at is null)
  from public.packages p
  where public.is_admin()
  order by p.sort_order, p.games;
$$;

revoke all on function public.sale_cut(numeric, numeric)      from public, anon;
revoke all on function public.sale_percent()                  from public;
revoke all on function public.admin_set_sale_percent(numeric) from public, anon;
revoke all on function public.admin_list_packages()           from public, anon;

grant execute on function public.sale_cut(numeric, numeric)      to authenticated;
grant execute on function public.sale_percent()                  to anon, authenticated;
grant execute on function public.admin_set_sale_percent(numeric) to authenticated;
grant execute on function public.admin_list_packages()           to authenticated;

commit;
