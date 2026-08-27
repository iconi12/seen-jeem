-- ============================================================
-- فطنة — تثبيت رقم الفاتورة على الطلب.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
-- شغّله بعد checkout-apply.sql.
--
-- المشكلة: ميسر ترسل الويب-هوك أكثر من مرة عمداً. الويب-هوك
-- يلقى الطلب عن طريق رقم الفاتورة المحفوظ في provider_ref.
-- لكن mark_order_paid كانت تكتب فوقه رقم عملية الدفع — فالمحاولة
-- الثانية ما تلقى الطلب، ترجع ٤٠٤، وميسر تعيد المحاولة إلى ما
-- لا نهاية على طلب مدفوع ومنتهي أصلاً.
--
-- الحل: رقمين، عمودين. provider_ref يظل رقم الفاتورة،
-- و payment_ref يسجّل عملية الدفع اللي سدّدت الطلب.
-- ============================================================

-- Keeping the invoice id findable after the order is paid.
--
-- The webhook finds an order two ways: the order id echoed in the
-- payment's metadata, or the INVOICE id, which moyasar-create writes onto
-- the order as `provider_ref`. Moyasar delivers a webhook more than once
-- by design — that is what makes `mark_order_paid` idempotent.
--
-- But `mark_order_paid` was overwriting `provider_ref` with the PAYMENT
-- id. So the second delivery looked the order up by invoice id, found
-- nothing, and got a 404 — which Moyasar reads as "not delivered yet" and
-- retries, forever, for an order that is already paid and settled.
--
-- Two ids, two columns. `provider_ref` stays the invoice — the thing we
-- opened and the thing the webhook arrives holding. `payment_ref` records
-- which payment actually settled it, which is what a refund or a support
-- question needs.

begin;

alter table public.orders
  add column if not exists payment_ref text;

comment on column public.orders.provider_ref is
  'The invoice opened for this order. Stable once written — the webhook '
  'looks orders up by it, and a retry has to keep finding this row.';

comment on column public.orders.payment_ref is
  'The payment that settled the order. Written by mark_order_paid.';

-- The webhook''s lookup path. Without this it is a sequential scan of
-- every order, on a request with a provider''s timeout attached.
create index if not exists orders_provider_ref_idx
  on public.orders (provider_ref)
  where provider_ref is not null;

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
     set status = 'paid',
         provider = p_provider,
         -- NOT overwritten when it already holds the invoice id: the
         -- webhook finds this row by that value, and a retry that cannot
         -- find it retries forever.
         provider_ref = coalesce(v_o.provider_ref, p_provider_ref),
         payment_ref = p_provider_ref,
         paid_at = now()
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
  'calling it. Idempotent: a retried webhook adds the games once, and leaves '
  'provider_ref pointing at the invoice so the retry can still find the row.';

commit;
