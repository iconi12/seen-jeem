-- An order that costs nothing has to complete anyway.
--
-- A 100% coupon is a legitimate thing for an admin to make — a launch
-- giveaway, a competition prize, an apology. `admin_save_coupon` allows
-- it: the check is `p_value > 100`, so exactly 100 passes. A fixed coupon
-- worth more than the basket reaches the same place.
--
-- And then the customer was stuck. The order was created at zero, the
-- payment page refused to open (Moyasar's minimum is 1 SAR), and there was
-- no other way for an order to reach `paid` — so the games never arrived
-- and the order sat in `pending_payment` forever. The prize was an error
-- message.
--
-- So: an order whose total is zero is settled at the moment it is created.
--
-- Why this is not a hole. The total is not sent by the browser; it is
-- computed by `price_basket` inside this same function, from prices read
-- out of the packages table and a coupon read out of the coupons table.
-- The only way it reaches zero is a coupon an admin deliberately created.
-- A customer cannot ask for a free order any more than they can ask for a
-- cheap one.

begin;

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

  -- Priced again here, from the same function, at the moment of the order.
  -- The quote the browser is holding may be minutes old and a price may
  -- have changed under it.
  v_q := public.price_basket(p_items, p_coupon);

  if (v_q ->> 'coupon_error') is not null then
    raise exception '%', v_q ->> 'coupon_error' using errcode = '22023';
  end if;

  v_total := (v_q ->> 'total')::numeric;

  insert into public.orders
    (user_id, subtotal, discount, total, currency, games_total, coupon_id, coupon_code)
  values
    (v_user,
     (v_q ->> 'subtotal')::numeric,
     (v_q ->> 'discount')::numeric,
     v_total,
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

  -- Nothing to charge. Settle it here — through the same function the
  -- webhook uses, so the games land, the coupon is spent, and the order
  -- carries a provider that says why it was never charged.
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

  -- Otherwise it stops here. The order exists, unpaid, and no games have
  -- been added to the account. mark_order_paid does that, and only the
  -- payment provider's webhook may call it.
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

commit;
