-- ============================================================
-- فطنة — الباقات ولوحة المعلومات.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
--
-- ينقل الباقات الثلاث من الكود إلى جدول، بنفس أسعارها الحالية —
-- فلا يتغيّر شيء يراه الزائر إلى أن تعدّله من لوحة التحكّم.
-- ============================================================

-- ============================================================
-- Packages — prices that can be changed without a deploy.
--
-- The three packages lived in src/platform/brand.ts as a frozen
-- array, which meant a price change was a code change. They move
-- here so the admin panel can edit them.
--
-- Two things this table does NOT do, deliberately:
--
--   • It is not a purchase record. Nothing links an entitlement to
--     a package row yet, because there is no payment provider yet.
--     When Moyasar is wired in, a purchase should copy the price it
--     charged rather than point at this row — otherwise editing a
--     price would rewrite history.
--   • It does not delete. A retired package is unpublished, so it
--     leaves the site immediately and can come back without being
--     retyped. Deletion is offered only for a package that has never
--     been published.
--
-- Idempotent — safe to run more than once.
-- ============================================================

create table if not exists public.packages (
  id           uuid primary key default gen_random_uuid(),
  games        integer not null check (games between 1 and 999),
  price        numeric(8, 2) not null check (price >= 0),
  currency     text not null default 'ر.س' check (length(btrim(currency)) > 0),
  -- Free text, up to three lines on the card. An array rather than three
  -- columns because the card renders whatever it is given, and a package
  -- with two lines should not carry an empty third.
  perks        text[] not null default '{}',
  badge        text,
  sort_order   integer not null default 0,
  is_published boolean not null default true,
  -- Set the first time a package goes live. Its only job is to decide
  -- whether deleting is still safe.
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.packages is
  'The pricing cards on the landing page. Prices are editable from the admin panel; '
  'a purchase must copy the price it charged rather than reference a row here.';

-- Players read the published ones; only admins write.
alter table public.packages enable row level security;

drop policy if exists packages_select_published on public.packages;
create policy packages_select_published on public.packages
  for select
  to anon, authenticated
  using (is_published);

create index if not exists packages_order_idx
  on public.packages (sort_order, games)
  where is_published;

-- ── updated_at ──────────────────────────────────────────────

create or replace function public.packages_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  -- Stamped once, on the transition into published. Re-publishing a
  -- package that was live before must not reset it, or a package could
  -- be unpublished and deleted despite having been on the site.
  if new.is_published and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists packages_touch_trg on public.packages;
create trigger packages_touch_trg
  before insert or update on public.packages
  for each row execute function public.packages_touch();

-- ── Seed ────────────────────────────────────────────────────
-- The three packages exactly as they were hard-coded, so applying this
-- migration changes nothing a visitor sees. Guarded on emptiness rather
-- than upserted: once an admin edits a price, re-running the file must
-- not put the old one back.

insert into public.packages (games, price, currency, perks, badge, sort_order)
select * from (values
  (1, 10.00, 'ر.س',
   array['تصلح لأي لعبة', 'سين جيم أو حروف', 'بلا اشتراك ولا تجديد'],
   null::text, 1),
  (2, 15.00, 'ر.س',
   array['كل ما في الباقة الأولى', 'أسئلة جديدة في كل مباراة', 'وفّر ٥ ريالات'],
   'الأكثر طلباً', 2),
  (5, 40.00, 'ر.س',
   array['كل ما في الباقات السابقة', 'تكفي لعدة جلسات', 'وفّر ١٠ ريالات'],
   null::text, 3)
) as v(games, price, currency, perks, badge, sort_order)
where not exists (select 1 from public.packages);

-- ── What players see ────────────────────────────────────────

drop function if exists public.list_packages();

create or replace function public.list_packages()
returns table (
  id       uuid,
  games    integer,
  price    numeric,
  currency text,
  perks    text[],
  badge    text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.games, p.price, p.currency, p.perks, p.badge
    from public.packages p
   where p.is_published
   order by p.sort_order, p.games;
$$;

comment on function public.list_packages() is
  'The published pricing cards, in display order. Callable signed-out: the '
  'landing page shows prices before anyone has an account.';

revoke all on function public.list_packages() from public;
grant execute on function public.list_packages() to anon, authenticated;

-- ── What the admin sees ─────────────────────────────────────

drop function if exists public.admin_list_packages();

create or replace function public.admin_list_packages()
returns table (
  id           uuid,
  games        integer,
  price        numeric,
  currency     text,
  perks        text[],
  badge        text,
  sort_order   integer,
  is_published boolean,
  -- Drives whether the delete button is offered at all, so the client
  -- does not have to encode the rule.
  can_delete   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.games, p.price, p.currency, p.perks, p.badge,
         p.sort_order, p.is_published,
         (p.published_at is null)
    from public.packages p
   where public.is_admin()
   order by p.sort_order, p.games;
$$;

-- ── Create / update ─────────────────────────────────────────
-- One function for both. The admin form is the same form either way,
-- and splitting it would mean two places to keep the validation in step.

create or replace function public.admin_save_package(
  p_id        uuid,
  p_games     integer,
  p_price     numeric,
  p_perks     text[] default '{}',
  p_badge     text default null,
  p_order     integer default 0,
  p_published boolean default true,
  p_currency  text default 'ر.س'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid;
  v_perks text[];
  v_badge text;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if p_games is null or p_games < 1 then
    raise exception 'games_must_be_at_least_one' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'price_cannot_be_negative' using errcode = '22023';
  end if;

  -- Blank perk lines are dropped rather than stored: an empty string
  -- would render as a bullet with nothing after it.
  select coalesce(array_agg(x order by ord), '{}')
    into v_perks
    from unnest(coalesce(p_perks, '{}')) with ordinality as t(x, ord)
   where btrim(x) <> '';

  v_badge := nullif(btrim(coalesce(p_badge, '')), '');

  if p_id is null then
    insert into public.packages
      (games, price, currency, perks, badge, sort_order, is_published)
    values
      (p_games, p_price, coalesce(nullif(btrim(p_currency), ''), 'ر.س'),
       v_perks, v_badge, coalesce(p_order, 0), coalesce(p_published, true))
    returning id into v_id;
  else
    update public.packages
       set games        = p_games,
           price        = p_price,
           currency     = coalesce(nullif(btrim(p_currency), ''), 'ر.س'),
           perks        = v_perks,
           badge        = v_badge,
           sort_order   = coalesce(p_order, 0),
           is_published = coalesce(p_published, true)
     where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'unknown_package' using errcode = '22023';
    end if;
  end if;

  return jsonb_build_object('id', v_id);
end;
$$;

-- ── Delete ──────────────────────────────────────────────────
-- Only a package that never went live. Anything a customer may have
-- seen is unpublished instead, via admin_save_package.

create or replace function public.admin_delete_package(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_published timestamptz;
  v_found     boolean;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  select true, p.published_at into v_found, v_published
    from public.packages p where p.id = p_id;

  if not coalesce(v_found, false) then
    raise exception 'unknown_package' using errcode = '22023';
  end if;
  if v_published is not null then
    raise exception 'package_was_published' using errcode = '22023';
  end if;

  delete from public.packages where id = p_id;
end;
$$;

revoke all on function public.admin_list_packages()                             from public, anon;
revoke all on function public.admin_save_package(uuid, integer, numeric, text[], text, integer, boolean, text) from public, anon;
revoke all on function public.admin_delete_package(uuid)                        from public, anon;
grant execute on function public.admin_list_packages()                             to authenticated;
grant execute on function public.admin_save_package(uuid, integer, numeric, text[], text, integer, boolean, text) to authenticated;
grant execute on function public.admin_delete_package(uuid)                        to authenticated;

-- ============================================================
-- The dashboard.
--
-- One RPC returning one document, rather than a metric per call:
-- the panel shows everything at once, and eight round trips to draw
-- one screen would make the numbers arrive at eight different times.
--
-- Two definitions worth being explicit about, because a dashboard
-- that quietly picks one of them is a dashboard nobody can act on:
--
--   • "started" counts every game row. "finished" counts only those
--     the host actually ended. Both are shown, because the gap
--     between them is the interesting number — games abandoned
--     halfway are a product signal, not noise to be hidden.
--   • A category's count is how many BOARDS it appeared on, not how
--     many questions were answered from it. That is the number that
--     answers "which categories do people pick".
--
-- Idempotent — safe to run more than once.
-- ============================================================

-- games.category_ids is a uuid[]; ranking categories means unnesting
-- it once per game. Small today, and an index keeps it small later.
create index if not exists games_category_ids_idx
  on public.games using gin (category_ids);

create index if not exists games_created_idx
  on public.games (created_at desc);

drop function if exists public.admin_dashboard();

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
  -- One pass over games, bucketed by game and by age. The windows
  -- overlap on purpose: a game from yesterday counts in both 7 and 30.
  g as (
    select
      game,
      status,
      created_at >= now() - interval '7 days'  as in7,
      created_at >= now() - interval '30 days' as in30
    from public.games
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
      left join public.games gg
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
      -- Someone who has started at least one game, ever and lately.
      'played',  (select count(distinct host_id) from public.games),
      'played_30', (select count(distinct host_id) from public.games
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
  'Every dashboard number in one document. "started" is every game row; '
  '"finished" is only those the host ended. A category is counted per BOARD '
  'it appeared on, not per question answered.';

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
