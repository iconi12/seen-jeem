-- ═══════════════════════════════════════════════════════════════
-- الفئات اللي بدون قسم، ونقل فئة من قسم لقسم
--
-- شغّل هذا في Supabase → SQL Editor.
-- يخلّي الفئات اللي بدون قسم تظهر في لوحة الأدمن تحت «بدون قسم»،
-- ويضيف إمكانية نقل أي فئة لقسم ثاني. ما يغيّر أي بيانات. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- ============================================================
-- Categories with no section, and moving a category between sections.
--
-- A category created with «بدون قسم» was saved, questions and all, and
-- then appeared nowhere in the admin panel: admin_list_content only
-- walked sections, and listed the categories inside each one. Players
-- did see it (list_categories puts it under «أخرى»), so the admin had
-- a live category they could neither find nor edit.
--
-- admin_list_content now ends with one extra entry, id null, holding
-- every category that has no section. It is only there when there is
-- at least one such category, so the shape is unchanged otherwise.
--
-- admin_set_category_section moves a category into a section, or out
-- of every section with null.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create or replace function public.admin_list_content()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with cats as (
    select
      c.section_id,
      c.sort_order,
      c.name_ar,
      jsonb_build_object(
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
        'games',     cov.games_supported,
        -- Questions carrying a picture on the QUESTION side. An answer
        -- picture alone is a finished question, so it is not counted.
        'pictured',  (select count(*) from public.questions q
                       where q.category_id = c.id
                         and q.is_active
                         and q.image_url is not null)
      ) as cat
    from public.categories c
    join public.category_coverage cov on cov.id = c.id
  ),
  secs as (
    select
      0 as grp,
      s.sort_order,
      s.title_ar,
      jsonb_build_object(
        'id',           s.id,
        'title_ar',     s.title_ar,
        'is_published', s.is_published,
        'sort_order',   s.sort_order,
        'categories',   coalesce((
          select jsonb_agg(x.cat order by x.sort_order, x.name_ar)
          from cats x where x.section_id = s.id
        ), '[]'::jsonb)
      ) as sec
    from public.category_sections s
    union all
    -- The categories that belong to no section, last.
    select
      1, 0, '',
      jsonb_build_object(
        'id',           null,
        'title_ar',     null,
        'is_published', true,
        'sort_order',   0,
        'categories',   jsonb_agg(x.cat order by x.sort_order, x.name_ar)
      )
    from cats x
    where x.section_id is null
    having count(*) > 0
  )
  select case when not public.is_admin() then null else coalesce(
    jsonb_agg(sec order by grp, sort_order, title_ar),
    '[]'::jsonb
  ) end
  from secs;
$$;

revoke all on function public.admin_list_content() from public, anon;
grant execute on function public.admin_list_content() to authenticated;

create or replace function public.admin_set_category_section(
  p_category_id uuid,
  p_section_id  text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if p_section_id is not null
     and not exists (select 1 from public.category_sections s where s.id = p_section_id) then
    raise exception 'unknown_section' using errcode = '22023';
  end if;

  update public.categories set section_id = p_section_id where id = p_category_id;
  if not found then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_set_category_section(uuid, text) from public, anon;
grant execute on function public.admin_set_category_section(uuid, text) to authenticated;

commit;
