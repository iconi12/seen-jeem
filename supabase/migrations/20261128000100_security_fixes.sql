-- ============================================================
-- Security fixes from the 28 November 2026 review.
--
--   1. حروف: a game deals at most 10 questions a letter. The count came
--      from the caller with no ceiling, so one paid game could be asked
--      for the whole bank, answers included.
--   2. A limited coupon cannot be used past its limit. Its count only rose
--      when an order was PAID, so several discounted orders could be opened
--      first and all paid afterwards. Unpaid orders now hold a place for
--      three hours, one account holds one place per code, and an order
--      that lost its place is cancelled and can no longer be settled.
--   3. Guessing coupon codes is limited: 10 wrong codes in 10 minutes.
--   4. The pictures bucket can no longer be LISTED. Files are still served
--      by their address, which is how the site shows them.
--   5. A category in an unpublished section cannot be read or played by
--      anyone but an admin.
--   6. The category_coverage view is no longer readable by players.
--   7. مافيا voice: the monthly and daily ceilings are reserved before a
--      clip is generated, so a burst of requests cannot run past them.
--
-- The long functions (build_board, huroof_start, price_basket,
-- mark_order_paid) are edited in place, as the earlier migrations do, and
-- the migration stops if a line it expects is not there.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- ── Editing a function in place ─────────────────────────────
-- Replaces p_old with p_new in the function's own source. Skips when
-- p_done (text only the new version has) is already there; stops when
-- p_old is not found.

create or replace function pg_temp.patch_fn(
  p_fn   regprocedure,
  p_what text,
  p_old  text,
  p_new  text,
  p_done text
)
returns void
language plpgsql
as $$
declare
  v_def text;
begin
  if p_fn is null then
    raise exception 'security_fixes: % is missing', p_what;
  end if;
  v_def := pg_get_functiondef(p_fn);
  if position(p_done in v_def) > 0 then
    return; -- already done
  end if;
  if position(p_old in v_def) = 0 then
    raise exception 'security_fixes: the expected line in % was not found', p_what;
  end if;
  -- CREATE OR REPLACE with the same signature keeps the grants.
  execute replace(v_def, p_old, p_new);
end;
$$;

-- ── 1. حروف: at most 10 questions a letter ──────────────────

select pg_temp.patch_fn(
  to_regprocedure('public.huroof_start(text, text, text, text, smallint, boolean)'),
  'huroof_start',
  'greatest(p_candidates, 1)',
  'least(greatest(p_candidates, 1), 10)',
  'least(greatest(p_candidates, 1), 10)'
);

-- ── 2. Limited coupons ──────────────────────────────────────

-- Places held on a limited code by OTHER accounts' unpaid orders. An order
-- holds its place for three hours; after that it is cancelled the next
-- time the code is used (create_order below).
create or replace function public.coupon_reserved(p_coupon_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.orders o
   where o.coupon_id = p_coupon_id
     and o.status = 'pending_payment'
     and o.created_at > now() - interval '3 hours'
     and o.user_id is distinct from (select auth.uid());
$$;

revoke all on function public.coupon_reserved(uuid) from public, anon, authenticated;

select pg_temp.patch_fn(
  to_regprocedure('public.price_basket(jsonb, text)'),
  'price_basket',
  'v_c.redeemed_count >= v_c.max_redemptions',
  'v_c.redeemed_count + public.coupon_reserved(v_c.id) >= v_c.max_redemptions',
  'public.coupon_reserved(v_c.id)'
);

-- A cancelled order settles nothing. The payment functions check this
-- before they get here; this is the last line behind them.
select pg_temp.patch_fn(
  to_regprocedure('public.mark_order_paid(uuid, text, text)'),
  'mark_order_paid',
  E'  if v_o.status = ''paid'' then',
  E'  if v_o.status = ''cancelled'' then\n'
  || E'    raise exception ''order_cancelled'' using errcode = ''22023'';\n'
  || E'  end if;\n\n'
  || E'  if v_o.status = ''paid'' then',
  'order_cancelled'
);

-- ── 3. Guessing codes ───────────────────────────────────────

create table if not exists public.coupon_attempts (
  id  bigint generated always as identity primary key,
  -- The account, or the visitor's address when signed out.
  who text not null,
  at  timestamptz not null default now()
);

comment on table public.coupon_attempts is
  'Wrong coupon codes typed lately, to slow down guessing. Rows older than a day are removed as new ones arrive.';

create index if not exists coupon_attempts_who_idx on public.coupon_attempts (who, at);
create index if not exists coupon_attempts_at_idx on public.coupon_attempts (at);

-- No policies: nobody reads or writes it except the functions below.
alter table public.coupon_attempts enable row level security;
revoke all on public.coupon_attempts from anon, authenticated;

create or replace function public.coupon_attempt_key()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
  v_h    json;
  v_ip   text;
begin
  if v_user is not null then
    return 'u:' || v_user::text;
  end if;
  begin
    v_h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_h := null;
  end;
  v_ip := coalesce(
    nullif(btrim(v_h ->> 'cf-connecting-ip'), ''),
    nullif(btrim(v_h ->> 'x-real-ip'), ''),
    nullif(btrim(split_part(coalesce(v_h ->> 'x-forwarded-for', ''), ',', 1)), '')
  );
  return 'ip:' || coalesce(left(v_ip, 60), 'unknown');
end;
$$;

revoke all on function public.coupon_attempt_key() from public, anon, authenticated;

-- True when this caller has typed too many wrong codes lately. Signed-out
-- visitors also share one ceiling between them, in case their address
-- cannot be told apart.
create or replace function public.coupon_tries_exceeded()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (select count(*) from public.coupon_attempts a
           where a.who = public.coupon_attempt_key()
             and a.at > now() - interval '10 minutes') >= 10
      or ((select auth.uid()) is null
          and (select count(*) from public.coupon_attempts a
                where a.who like 'ip:%'
                  and a.at > now() - interval '10 minutes') >= 200);
$$;

revoke all on function public.coupon_tries_exceeded() from public, anon, authenticated;

create or replace function public.coupon_note_wrong()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.coupon_attempts where at < now() - interval '1 day';
  insert into public.coupon_attempts (who) values (public.coupon_attempt_key());
$$;

revoke all on function public.coupon_note_wrong() from public, anon, authenticated;

-- The quote. As before, plus: a caller over the limit is told so and the
-- code is not looked at; a code that does not exist is counted.
create or replace function public.checkout_quote(p_items jsonb, p_coupon text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := nullif(btrim(coalesce(p_coupon, '')), '');
  v_q    jsonb;
begin
  if v_code is null then
    return public.price_basket(p_items, null);
  end if;

  if public.coupon_tries_exceeded() then
    return jsonb_set(public.price_basket(p_items, null),
                     '{coupon_error}', to_jsonb('coupon_too_many_tries'::text));
  end if;

  v_q := public.price_basket(p_items, v_code);
  if v_q ->> 'coupon_error' = 'unknown_coupon' then
    perform public.coupon_note_wrong();
  end if;
  return v_q;
end;
$$;

revoke all on function public.checkout_quote(jsonb, text) from public, anon;
grant execute on function public.checkout_quote(jsonb, text) to anon, authenticated;

-- ── create_order ────────────────────────────────────────────
-- As 20260925003300_hardening.sql, plus the coupon rules above.
--
-- A code that does not exist, or a caller over the guessing limit, comes
-- back as {"coupon_error": …} instead of an exception: an exception would
-- undo the row that counts the wrong guess.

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
  v_user   uuid := auth.uid();
  v_code   text := nullif(btrim(coalesce(p_coupon, '')), '');
  v_coupon public.coupons%rowtype;
  v_q      jsonb;
  v_id     uuid;
  v_line   jsonb;
  v_total  numeric(10,2);
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if v_code is not null then
    if public.coupon_tries_exceeded() then
      return jsonb_build_object('coupon_error', 'coupon_too_many_tries');
    end if;

    -- Serialise orders that use the same code. Without the lock, N requests
    -- fired together with a one-use 100% code all saw «0 used» and all came
    -- out free. The second waits here and then prices against the count the
    -- first one committed.
    select * into v_coupon from public.coupons
     where upper(code) = upper(v_code)
       for update;

    if v_coupon.id is null then
      perform public.coupon_note_wrong();
      return jsonb_build_object('coupon_error', 'unknown_coupon');
    end if;

    -- A limited code: this account's earlier unpaid orders with it give
    -- their place up to this one, and anybody's left unpaid for three
    -- hours lose theirs. A cancelled order cannot be settled afterwards.
    if v_coupon.max_redemptions is not null then
      update public.orders o
         set status = 'cancelled'
       where o.coupon_id = v_coupon.id
         and o.status = 'pending_payment'
         and (o.user_id = v_user or o.created_at <= now() - interval '3 hours');
    end if;
  end if;

  v_q := public.price_basket(p_items, v_code);

  if (v_q ->> 'coupon_error') is not null then
    raise exception '%', v_q ->> 'coupon_error' using errcode = '22023';
  end if;

  v_total := (v_q ->> 'total')::numeric;

  -- A fixed code can leave a few halalas. The payment provider refuses
  -- anything under one riyal, so that order could never be paid — and the
  -- basket was already emptied. Under a riyal after a code is free.
  if v_total > 0 and v_total < 1 and (v_q -> 'coupon') is not null
     and v_q -> 'coupon' <> 'null'::jsonb then
    v_q := jsonb_set(v_q, '{discount}', to_jsonb((v_q ->> 'discount')::numeric + v_total));
    v_q := jsonb_set(v_q, '{total}', to_jsonb(0));
    v_total := 0;
  end if;

  -- Nothing to pay and no code to explain it (a sale set so high it ate
  -- the price): refuse rather than hand out free games to every basket.
  if v_total = 0 and (v_q -> 'coupon' is null or v_q -> 'coupon' = 'null'::jsonb) then
    raise exception 'nothing_to_pay' using errcode = '22023';
  end if;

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

-- ── 4. The pictures bucket cannot be listed ─────────────────
-- A public bucket serves a file to anyone who has its address without any
-- policy at all. The read policy added one thing only: the list API, which
-- let anybody enumerate every question and answer picture. Admins keep it
-- (the admin panel replaces and removes files).

drop policy if exists question_media_read on storage.objects;
create policy question_media_read on storage.objects
  for select
  to authenticated
  using (bucket_id = 'question-media' and (select public.is_admin()));

-- ── 5. Unpublished sections ─────────────────────────────────

drop policy if exists sections_read on public.category_sections;
create policy sections_read on public.category_sections
  for select to authenticated
  using (is_published or (select public.is_admin()));

drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories
  for select to authenticated
  using (
    (is_active
     and (section_id is null
          or exists (select 1 from public.category_sections cs
                      where cs.id = section_id and cs.is_published)))
    or (select public.is_admin())
  );

select pg_temp.patch_fn(
  to_regprocedure('public.build_board(uuid[], boolean)'),
  'build_board',
  'where c.id = x and c.is_active',
  'where c.id = x and c.is_active'
  || ' and (c.section_id is null or (select public.is_admin())'
  || ' or exists (select 1 from public.category_sections cs'
  || ' where cs.id = c.section_id and cs.is_published))',
  'cs.id = c.section_id and cs.is_published'
);

-- ── 6. The coverage view ────────────────────────────────────
-- Only the admin functions read it, and they run as its owner.

revoke all on public.category_coverage from anon, authenticated;

-- ── 7. مافيا voice: reserve before generating ───────────────

create table if not exists public.mafia_voice_reservations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid,
  chars      integer not null check (chars > 0),
  created_at timestamptz not null default now()
);

comment on table public.mafia_voice_reservations is
  'Clips being generated right now (mafia-voice function). Counted against the ceilings until the clip is recorded or three minutes pass.';

alter table public.mafia_voice_reservations enable row level security;
revoke all on public.mafia_voice_reservations from anon, authenticated;

create or replace function public.mafia_voice_reserve(
  p_user      uuid,
  p_chars     integer,
  p_month_cap integer,
  p_daily_cap integer
)
returns table (id uuid, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month bigint;
  v_today bigint;
  v_id    uuid;
begin
  -- One at a time: the check and the reservation are one step.
  perform pg_advisory_xact_lock(hashtextextended('mafia_voice', 0));

  delete from public.mafia_voice_reservations r
   where r.created_at < now() - interval '3 minutes';

  select coalesce((select sum(c.chars) from public.mafia_voice_clips c
                    where c.created_at >= date_trunc('month', now())), 0)
       + coalesce((select sum(r.chars) from public.mafia_voice_reservations r), 0)
    into v_month;

  select (select count(*) from public.mafia_voice_clips c
           where c.user_id = p_user
             and c.created_at >= now() - interval '24 hours')
       + (select count(*) from public.mafia_voice_reservations r
           where r.user_id = p_user)
    into v_today;

  if v_month + p_chars > p_month_cap then
    return query select null::uuid, 'monthly_cap'::text;
    return;
  end if;
  if v_today >= p_daily_cap then
    return query select null::uuid, 'daily_cap'::text;
    return;
  end if;

  insert into public.mafia_voice_reservations (user_id, chars)
  values (p_user, p_chars)
  returning mafia_voice_reservations.id into v_id;

  return query select v_id, null::text;
end;
$$;

create or replace function public.mafia_voice_release(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.mafia_voice_reservations where id = p_id;
$$;

revoke all on function public.mafia_voice_reserve(uuid, integer, integer, integer)
  from public, anon, authenticated;
revoke all on function public.mafia_voice_release(uuid) from public, anon, authenticated;
grant execute on function public.mafia_voice_reserve(uuid, integer, integer, integer) to service_role;
grant execute on function public.mafia_voice_release(uuid) to service_role;

commit;
