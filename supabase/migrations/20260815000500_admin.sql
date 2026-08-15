-- ============================================================
-- Admin authoring: classes (أقسام), categories, CSV import
--
-- Adds what the admin page needs:
--   • a published flag on classes, so one can be built up before it
--     appears to players
--   • create functions for classes and categories
--   • an import that accepts POINTS (100/300/500) as authored in a
--     spreadsheet, rather than the internal level number
-- ============================================================

alter table public.category_sections
  add column if not exists is_published boolean not null default true,
  add column if not exists created_at    timestamptz not null default now();

comment on column public.category_sections.is_published is
  'Unpublished classes and everything in them are hidden from players. Admins still see them.';

-- ── points ⇄ level ──────────────────────────────────────────
-- Questions are authored with a point value; the schema stores a level
-- and derives points from it. This is the inverse of level_points().

create or replace function public.points_level(p_points integer)
returns smallint
language sql
immutable
parallel safe
as $$
  select (case p_points when 100 then 1 when 300 then 2 when 500 then 3 end)::smallint;
$$;

-- ── Create a class ──────────────────────────────────────────
-- The id is a slug derived from the title. Arabic titles have no useful
-- ASCII slug, so a non-ASCII title falls back to a short random suffix
-- rather than collapsing every class to an empty id.

create or replace function public.admin_create_section(
  p_title     text,
  p_published boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_id    text;
  v_n     integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'title_required' using errcode = '22023';
  end if;

  v_id := regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g');
  v_id := btrim(v_id, '-');
  if v_id = '' then
    v_id := 'sec-' || substr(md5(v_title || clock_timestamp()::text), 1, 8);
  end if;

  -- Two classes may legitimately want the same name; suffix rather than fail.
  while exists (select 1 from public.category_sections s where s.id = v_id) loop
    v_n := v_n + 1;
    v_id := v_id || '-' || v_n;
  end loop;

  insert into public.category_sections (id, title_ar, is_published, sort_order)
  values (
    v_id,
    v_title,
    coalesce(p_published, true),
    coalesce((select max(sort_order) + 1 from public.category_sections), 1)
  );

  return jsonb_build_object('id', v_id, 'title_ar', v_title, 'is_published', coalesce(p_published, true));
end;
$$;

-- ── Create a category ───────────────────────────────────────

create or replace function public.admin_create_category(
  p_name       text,
  p_section_id text default null,
  p_letter     text default null,
  p_active     boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_letter text;
  v_slug   text;
  v_id     uuid;
  v_n      integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;
  if p_section_id is not null
     and not exists (select 1 from public.category_sections s where s.id = p_section_id) then
    raise exception 'unknown_section' using errcode = '22023';
  end if;

  -- Default the monogram to the first letter of the name.
  v_letter := nullif(btrim(coalesce(p_letter, '')), '');
  if v_letter is null then
    v_letter := substr(v_name, 1, 1);
  end if;

  v_slug := regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g');
  v_slug := btrim(v_slug, '-');
  if v_slug = '' then
    v_slug := 'cat-' || substr(md5(v_name || clock_timestamp()::text), 1, 8);
  end if;
  while exists (select 1 from public.categories c where c.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_slug || '-' || v_n;
  end loop;

  insert into public.categories (slug, name_ar, letter_ar, section_id, is_active, sort_order)
  values (
    v_slug, v_name, v_letter, p_section_id, coalesce(p_active, true),
    coalesce((select max(sort_order) + 1 from public.categories), 1)
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name_ar', v_name, 'letter_ar', v_letter);
end;
$$;

-- ── Import: accept points and a category id ─────────────────
--
-- Replaces the earlier version. A row may identify its category by
-- `category_id` or `category_slug`, and its difficulty by `points`
-- (100/300/500, as authored) or `level` (1/2/3, as stored). Points win
-- when both are present, because that is what a spreadsheet contains.

create or replace function public.admin_import_questions(p_rows jsonb)
returns table (
  row_index     integer,
  category_slug text,
  outcome       text,   -- inserted | updated | unchanged | error
  detail        text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_points    integer;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_ans   text;
  v_old_level smallint;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_index     := i;
    category_slug := r ->> 'category_slug';
    outcome       := 'error';
    detail        := null;
    v_cat         := null;
    v_level       := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    -- Category by id, else by slug.
    begin
      if nullif(r ->> 'category_id', '') is not null then
        select c.id, c.slug into v_cat, category_slug
          from public.categories c where c.id = (r ->> 'category_id')::uuid;
      elsif category_slug is not null then
        select c.id into v_cat from public.categories c where c.slug = category_slug;
      end if;
    exception when others then
      v_cat := null;
    end;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    -- Difficulty by points, else by level.
    begin
      v_points := nullif(r ->> 'points', '')::integer;
    exception when others then
      v_points := null;
    end;

    if v_points is not null then
      v_level := public.points_level(v_points);
      if v_level is null then
        detail := 'points must be 100, 300 or 500';
        return next;
        continue;
      end if;
    else
      begin
        v_level := nullif(r ->> 'level', '')::smallint;
      exception when others then
        v_level := null;
      end;
      -- Reported in the caller's own terms: a spreadsheet row that gave
      -- `level` should not be told its `points` are wrong.
      if v_level is null or v_level not between 1 and 3 then
        detail := 'level must be 1, 2 or 3';
        return next;
        continue;
      end if;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    select q.id, q.answer_ar, q.level
      into v_existing, v_old_ans, v_old_level
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar)
      values (v_cat, v_level, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer or v_old_level is distinct from v_level then
      update public.questions
         set answer_ar = v_answer, level = v_level, is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

-- ── Admin content listing ───────────────────────────────────
-- Every class with its categories and their coverage, including
-- unpublished ones, which list_categories() hides from players.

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

-- ── Players never see an unpublished class ──────────────────

create or replace function public.list_categories()
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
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
    c.id, c.slug, c.name_ar, c.letter_ar, c.section_id, s.title_ar, c.sort_order,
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

revoke all on function public.points_level(integer)                          from public, anon;
revoke all on function public.admin_create_section(text, boolean)            from public, anon;
revoke all on function public.admin_create_category(text, text, text, boolean) from public, anon;
revoke all on function public.admin_list_content()                           from public, anon;

grant execute on function public.points_level(integer)                       to authenticated;
grant execute on function public.admin_create_section(text, boolean)         to authenticated;
grant execute on function public.admin_create_category(text, text, text, boolean) to authenticated;
grant execute on function public.admin_list_content()                        to authenticated;
grant execute on function public.list_categories()                           to authenticated;
