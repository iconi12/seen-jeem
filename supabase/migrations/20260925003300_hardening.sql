-- ============================================================
-- مراجعة شاملة — سد ثغرات قبل الإطلاق.
--
-- ١. أي مستخدم كان يقدر يحط نفسه أدمن: profiles كان قابل للتعديل بكل
--    أعمدته، ومنها is_admin. الآن الاسم واللغة بس.
-- ٢. جدول games كان قابل للتعديل والإضافة من المتصفح مباشرة، فيقدر
--    أحد يقلب لعبة مجانية لمدفوعة ويسحب أسئلة مدفوعة. كل الكتابة الحين
--    عن طريق الدوال (create_game, huroof_start, finish_game ...).
-- ٣. كل الأسئلة بإجاباتها كانت مقروءة لأي حساب من الجدول مباشرة، وعبر
--    build_board و board_from_ids. الحين ما تنقرأ إلا من خلال دوال
--    اللعب اللي تخصم الرصيد.
-- ٤. كود محدود الاستخدام كان يقدر ينستخدم أكثر من حدّه بطلبات متزامنة.
-- ٥. طلب يطلع بأقل من ريال بعد الكود ما كان ينقدر يندفع.
-- ٦. خصم عام ١٠٠٪ كان يخلي كل سلة مجانية.
-- ٧. سجل المباريات يعرف أي لعبة كانت.
-- ٨. admin_sample_readiness صار للأدمن بس.
-- ============================================================

begin;

-- ── 1. profiles: only the harmless columns ─────────────────
revoke update on public.profiles from authenticated;
grant update (display_name, locale) on public.profiles to authenticated;

-- ── 2. games: written by the game functions only ───────────
-- Every one of them is SECURITY DEFINER, so none needs these grants.
revoke insert, update, delete on public.games from authenticated;
drop policy if exists games_insert_own on public.games;
drop policy if exists games_update_own on public.games;

-- ── 3. questions: no direct reads for players ──────────────
-- Admins keep questions_admin_read_all; players get questions through
-- create_game / replay_game / huroof_* which charge for them.
drop policy if exists questions_read on public.questions;
revoke execute on function public.build_board(uuid[], boolean) from authenticated;
revoke execute on function public.board_from_ids(uuid[]) from authenticated;

-- ── 4–6. create_order ──────────────────────────────────────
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

  -- Serialise orders that use the same code. Without the lock, N requests
  -- fired together with a one-use 100% code all saw «0 used» and all came
  -- out free. The second waits here and then prices against the count the
  -- first one committed.
  if nullif(btrim(coalesce(p_coupon, '')), '') is not null then
    perform 1 from public.coupons
     where upper(code) = upper(btrim(p_coupon))
       for update;
  end if;

  v_q := public.price_basket(p_items, p_coupon);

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

-- ── 7. match history says which game ───────────────────────
drop function if exists public.list_games(integer);
create function public.list_games(p_limit integer default 30)
returns table (
  id              uuid,
  game            text,
  created_at      timestamptz,
  finished_at     timestamptz,
  status          text,
  team_a_name     text,
  team_b_name     text,
  team_a_score    integer,
  team_b_score    integer,
  category_names  text[],
  is_replayable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    g.id,
    g.game,
    g.created_at,
    g.finished_at,
    g.status,
    g.team_a_name,
    g.team_b_name,
    g.team_a_score,
    g.team_b_score,
    coalesce(
      (select array_agg(c.name_ar order by x.ord)
         from unnest(g.category_ids) with ordinality as x(cid, ord)
         join public.categories c on c.id = x.cid),
      '{}'::text[]
    ) as category_names,
    (g.game = 'seen-jeem'
      and g.board_question_ids is not null
      and cardinality(g.board_question_ids) = 36) as is_replayable
  from public.games g
  where g.host_id = (select auth.uid())
  order by g.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function public.list_games(integer) from public, anon;
grant execute on function public.list_games(integer) to authenticated;

-- ── 8. readiness is admin data ─────────────────────────────
create or replace function public.admin_sample_readiness()
returns table (sj_ready integer, sj_needed integer, sj_short integer,
               hf_letters integer, hf_needed integer, hf_questions integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return query
select
    (
      -- A category is ready only when ALL THREE of its levels carry two
      -- samples. Two levels out of three builds nothing.
      select count(*)::integer
      from (
        select lv.category_id
        from (
          select q.category_id, q.level
          from public.questions q
          where q.game = 'seen-jeem' and q.is_active and q.is_sample
          group by q.category_id, q.level
          having count(*) >= 2
        ) lv
        group by lv.category_id
        having count(*) = 3
      ) ok
    ),
    6,
    (
      -- Cannot afford one: some level holds fewer than four active
      -- questions, so taking two would starve the paid board.
      select count(*)::integer
      from public.categories c
      where c.is_active
        and not exists (
          select 1
          from (
            select q.level
            from public.questions q
            where q.category_id = c.id and q.is_active and q.game = 'seen-jeem'
            group by q.level
            having count(*) >= 4
          ) lv
          having count(*) = 3
        )
    ),
    (
      select count(distinct q.answer_letter)::integer
      from public.questions q
      where q.game = 'huroof' and q.is_active and q.is_sample
    ),
    public.huroof_hex_count(),
    (
      select count(*)::integer
      from public.questions q
      where q.game = 'huroof' and q.is_active and q.is_sample
    );
end;
$$;
revoke all on function public.admin_sample_readiness() from public, anon;
grant execute on function public.admin_sample_readiness() to authenticated;

commit;
