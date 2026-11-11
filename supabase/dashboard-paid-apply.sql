-- فطنة — لوحة التحكم تحسب مباريات الحسابات المدفوعة فقط.
--
-- الصق هذا الملف كله في Supabase → SQL Editor واضغط Run. مرة وحدة تكفي،
-- وتشغيله مرة ثانية ما يضر.
--
-- ============================================================
-- The dashboard counts paying customers' games only.
--
-- Every game number on «لوحة التحكم» used to count every game row,
-- including the admins' own test games and accounts that never paid. Now a
-- game counts only if its host has an order actually paid for (total over
-- 0 — a 100% coupon order does not count) and is neither an admin nor a
-- free player (profiles.is_free_player).
--
-- Totals of accounts and of content are unchanged. Adds players.paying.
-- ============================================================

create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_out jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  with
  -- Paying customers only. An account counts once it has an order that was
  -- actually paid for — a 100% coupon order costs nothing and does not — and
  -- it is neither an admin nor a free player (the admin panel's «مجانًا»
  -- accounts). Their games are left out of every game number below.
  paying as (
    select distinct o.user_id
      from public.orders o
      left join public.profiles p on p.id = o.user_id
     where o.status = 'paid'
       and o.total > 0
       and not coalesce(p.is_admin, false)
       and not coalesce(p.is_free_player, false)
  ),
  pg_games as (
    select gg.*
      from public.games gg
     where gg.host_id in (select user_id from paying)
  ),
  -- One pass over games, bucketed by game and by age. The windows
  -- overlap on purpose: a game from yesterday counts in both 7 and 30.
  g as (
    select
      game,
      status,
      created_at >= now() - interval '7 days'  as in7,
      created_at >= now() - interval '30 days' as in30
    from pg_games
  ),
  totals as (
    select
      count(*)                                              as started,
      count(*) filter (where status = 'finished')            as finished,
      count(*) filter (where status = 'active')              as active,
      count(*) filter (where in7)                            as started_7,
      count(*) filter (where in30)                           as started_30
    from g
  ),
  per_game as (
    select
      game,
      count(*)                                    as started,
      count(*) filter (where status = 'finished') as finished,
      count(*) filter (where in7)                 as started_7,
      count(*) filter (where in30)                as started_30
    from g
    group by game
  ),
  -- Every category, including the ones nobody has picked — a zero here
  -- is the most actionable row on the page, and an inner join would
  -- have hidden it.
  picks as (
    select c.id, count(gg.id) as games
      from public.categories c
      left join pg_games gg
        on gg.game = 'seen-jeem' and c.id = any (gg.category_ids)
     group by c.id
  ),
  cats as (
    select
      c.id,
      c.name_ar,
      c.is_active,
      s.title_ar as section_title,
      coalesce(p.games, 0) as games,
      (select count(*) from public.questions q
        where q.category_id = c.id and q.is_active) as questions
    from public.categories c
    left join public.category_sections s on s.id = c.section_id
    left join picks p on p.id = c.id
  )
  select jsonb_build_object(
    'matches', jsonb_build_object(
      'started',    t.started,
      'finished',   t.finished,
      'active',     t.active,
      'started_7',  t.started_7,
      'started_30', t.started_30
    ),
    'games', coalesce((
      select jsonb_object_agg(pg.game, jsonb_build_object(
        'started',    pg.started,
        'finished',   pg.finished,
        'started_7',  pg.started_7,
        'started_30', pg.started_30
      )) from per_game pg
    ), '{}'::jsonb),
    'content', jsonb_build_object(
      'sections',           (select count(*) from public.category_sections),
      'categories',         (select count(*) from public.categories),
      'categories_active',  (select count(*) from public.categories where is_active),
      'questions',          (select count(*) from public.questions
                              where is_active and game = 'seen-jeem'),
      'questions_huroof',   (select count(*) from public.questions
                              where is_active and game = 'huroof'),
      'questions_pictured', (select count(*) from public.questions
                              where is_active and image_url is not null)
    ),
    'players', jsonb_build_object(
      'total',   (select count(*) from public.profiles),
      -- Accounts that have paid for games (admins excluded).
      'paying',  (select count(*) from paying),
      -- A paying customer who has started at least one game, ever and lately.
      'played',  (select count(distinct host_id) from pg_games),
      'played_30', (select count(distinct host_id) from pg_games
                     where created_at >= now() - interval '30 days')
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',            x.id,
               'name_ar',       x.name_ar,
               'section_title', x.section_title,
               'is_active',     x.is_active,
               'games',         x.games,
               'questions',     x.questions
             ) order by x.games desc, x.name_ar)
        from cats x
    ), '[]'::jsonb)
  )
  into v_out
  from totals t;

  return v_out;
end;
$$;

comment on function public.admin_dashboard() is
  'Every dashboard number in one document, games counted for PAYING '
  'accounts only (a paid order over 0; not an admin, not a free player). "started" is every such game row; '
  '"finished" is only those the host ended. A category is counted per BOARD '
  'it appeared on, not per question answered.';

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
