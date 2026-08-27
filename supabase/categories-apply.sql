-- ============================================================
-- فطنة — صورة الفئة.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
--
-- شغّل images-apply.sql أولاً (صور الأسئلة) إن لم تكن شغّلته.
-- ============================================================

-- ============================================================
-- A picture for the category itself.
--
-- One column on `categories`, and then every place a category is named
-- has to carry it or the picture never arrives: list_categories() for the
-- picker, build_board and board_from_ids for the board's own header, and
-- admin_list_content() so the panel can show and edit it.
--
-- Same rule as the question pictures: https only, checked in the database
-- rather than only in the form.
-- ============================================================

alter table public.categories
  add column if not exists image_url text;

comment on column public.categories.image_url is
  $$Optional picture for the category — shown on the picker card and above
    the category's name on the board. An https URL; nothing is uploaded.$$;

alter table public.categories
  drop constraint if exists categories_image_url;

alter table public.categories
  add constraint categories_image_url check (
    image_url is null or image_url ~ '^https://[^[:space:]]+$'
  );

-- ── The picker ──────────────────────────────────────────────

drop function if exists public.list_categories();

create or replace function public.list_categories()
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
  image_url     text,
  section_id    text,
  section_title text,
  sort_order    smallint,
  total_count   integer,
  unseen_count  integer,
  is_playable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.slug, c.name_ar, c.letter_ar, c.image_url, c.section_id, s.title_ar, c.sort_order,
    stats.total_count, stats.unseen_count, stats.is_playable
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer                                      as total_count,
      count(*) filter (where sq.question_id is null)::integer as unseen_count,
      (
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id and q2.is_active
          group by q2.level
          having count(*) >= 2
        ) ok
      )                                                      as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id and q.is_active
  ) stats
  where c.is_active
    -- A category in an unpublished class is not offered, and a category
    -- with no class at all still is.
    and (s.id is null or s.is_published)
  order by c.sort_order, c.name_ar;
$$;

-- ── The board ───────────────────────────────────────────────

drop function if exists public.build_board(uuid[]);
drop function if exists public.board_from_ids(uuid[]);

create or replace function public.build_board(p_category_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  category_image_url text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_problem text;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  if (select count(distinct x) from unnest(p_category_ids) x) <> 6 then
    raise exception 'duplicate_categories' using errcode = '22023';
  end if;

  select string_agg(x::text, ', ')
    into v_problem
  from unnest(p_category_ids) x
  where not exists (
    select 1 from public.categories c where c.id = x and c.is_active
  );
  if v_problem is not null then
    raise exception 'unknown_or_inactive_category: %', v_problem using errcode = '22023';
  end if;

  -- Every category must be able to fill all three levels.
  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id and q.level = lv.level and q.is_active
  ) < 2;
  if v_problem is not null then
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
      c.image_url,
      (u.ord - 1)::smallint as column_index
    from unnest(p_category_ids) with ordinality as u(cid, ord)
    join public.categories c on c.id = u.cid
  ),
  ranked as (
    select
      q.id            as question_id,
      q.category_id,
      c.slug          as category_slug,
      c.name_ar       as category_name_ar,
      c.image_url     as category_image_url,
      q.level,
      q.text_ar,
      q.answer_ar,
      q.image_url,
      q.answer_image_url,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by sq.seen_at nulls first, random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.category_image_url,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.image_url,
    r.answer_image_url,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

create or replace function public.board_from_ids(p_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  category_image_url text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    c.image_url,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    q.image_url,
    q.answer_image_url,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$$;

revoke all on function public.list_categories()      from public, anon;
revoke all on function public.build_board(uuid[])    from public, anon;
revoke all on function public.board_from_ids(uuid[]) from public, anon;
grant execute on function public.list_categories()      to authenticated;
grant execute on function public.build_board(uuid[])    to authenticated;
grant execute on function public.board_from_ids(uuid[]) to authenticated;

-- ── The admin's view of a category ──────────────────────────

create or replace function public.admin_set_category_image(
  p_category_id uuid,
  p_image_url   text
)
returns table (id uuid, image_url text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text := nullif(btrim(coalesce(p_image_url, '')), '');
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  -- Blank clears the picture. Stored as null, never as an empty string,
  -- which would pass a NOT NULL check and then render as a broken image.
  if v_url is not null and v_url !~ '^https://[^[:space:]]+$' then
    raise exception 'bad_image_url: %', v_url using errcode = '22023';
  end if;

  return query
  update public.categories c
     set image_url = v_url
   where c.id = p_category_id
  returning c.id, c.image_url;
end;
$$;

revoke all on function public.admin_set_category_image(uuid, text) from public, anon;
grant execute on function public.admin_set_category_image(uuid, text) to authenticated;

-- admin_list_content drives the panel's category table, so it carries the
-- column too — otherwise the editor could set a picture it could not show.

create or replace function public.admin_list_content()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_admin() then null else coalesce(
    jsonb_agg(sec order by sec ->> 'sort_order', sec ->> 'title_ar'),
    '[]'::jsonb
  ) end
  from (
    select jsonb_build_object(
      'id',           s.id,
      'title_ar',     s.title_ar,
      'is_published', s.is_published,
      'sort_order',   s.sort_order,
      'categories',   coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',        c.id,
          'slug',      c.slug,
          'name_ar',   c.name_ar,
          'letter_ar', c.letter_ar,
          'image_url', c.image_url,
          'is_active', c.is_active,
          'total',     cov.total,
          'level_1',   cov.level_1,
          'level_2',   cov.level_2,
          'level_3',   cov.level_3,
          'games',     cov.games_supported
        ) order by c.sort_order, c.name_ar)
        from public.categories c
        join public.category_coverage cov on cov.id = c.id
        where c.section_id = s.id
      ), '[]'::jsonb)
    ) as sec
    from public.category_sections s
  ) t;
$$;

revoke all on function public.admin_list_content() from public, anon;
grant execute on function public.admin_list_content() to authenticated;
