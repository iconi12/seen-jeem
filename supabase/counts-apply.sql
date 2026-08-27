-- ============================================================
-- فطنة — أعداد الصور في لوحة التحكّم.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
-- ============================================================

-- ============================================================
-- Picture counts in the admin listing.
--
-- The سين جيم tab lists every category with its question counts per
-- level. Now that a question can carry a picture and a category can
-- carry a cover, the listing has to say so — otherwise the only way
-- to find out which categories still need pictures is to open all
-- twelve of them and count by eye.
--
-- Counted inline rather than by widening category_coverage: that view
-- is also read by list_categories() and the board builder, and adding
-- a column there to serve one admin screen is how the unpublished-
-- section filter got silently reverted once already.
--
-- Idempotent — safe to run more than once.
-- ============================================================

create index if not exists questions_pictured_idx
  on public.questions (category_id)
  where is_active and image_url is not null;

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
          'games',     cov.games_supported,
          -- Questions carrying a picture on the QUESTION side. The answer
          -- picture is deliberately not counted with it: an answer picture
          -- with no question picture is a normal, finished question, and
          -- folding the two together would report progress that is not there.
          'pictured',  (select count(*) from public.questions q
                         where q.category_id = c.id
                           and q.is_active
                           and q.image_url is not null)
        ) order by c.sort_order, c.name_ar)
        from public.categories c
        join public.category_coverage cov on cov.id = c.id
        where c.section_id = s.id
      ), '[]'::jsonb)
    ) as sec
    from public.category_sections s
  ) t;
$$;

-- ── Stable ordering for repeated prompts ────────────────────
-- Several questions may now share a prompt and differ only by answer and
-- picture. Ordering by text alone left their relative order up to the
-- planner, so the list could reshuffle between two loads of the same
-- screen — which looks like the save moved something.

create or replace function public.admin_list_questions(p_category_id uuid)
returns table (
  id               uuid,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  is_active        boolean
)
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
  select q.id, q.level, public.level_points(q.level), q.text_ar, q.answer_ar,
         q.image_url, q.answer_image_url, q.is_active
  from public.questions q
  where q.category_id = p_category_id and q.game = 'seen-jeem'
  order by q.level, q.text_ar, q.answer_ar;
end;
$$;
