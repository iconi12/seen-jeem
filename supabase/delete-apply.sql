-- ═══════════════════════════════════════════════════════════════
-- حذف الفئات والأقسام من لوحة الأدمن
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف دالتين: حذف فئة مع أسئلتها، وحذف قسم مع كل فئاته وأسئلتها.
-- ما يحذف شي بنفسه — بس يجهّز الأزرار. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- ============================================================
-- Deleting a category, or a whole section, from the admin panel.
--
-- Everything hanging off a category already goes with it: questions
-- cascade from categories, and both play histories (seen questions,
-- حروف shown questions) cascade from questions. A section does NOT
-- take its categories with it on its own — categories.section_id is
-- ON DELETE SET NULL, which would leave them orphaned and invisible
-- in the panel — so admin_delete_section removes them explicitly.
--
-- Old games keep their row. replay_game already refuses a board that
-- has lost a question (game_not_replayable), and list_games simply
-- drops the missing category's name.
--
-- The uploaded clips are files in Storage, which a row delete cannot
-- reach (Supabase blocks direct deletes from storage.objects). So each
-- function RETURNS the media URLs that only the deleted questions used,
-- and the panel removes those files through the Storage API. A URL
-- still used by a question or category elsewhere is left out, so
-- deleting one category can never break a picture in another.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- ── Media that only these categories use ────────────────────
-- Internal helper: not callable by any client role.

create or replace function public.admin_media_only_in(p_category_ids uuid[])
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select unnest(array[q.image_url, q.answer_image_url,
                        q.video_url, q.video_poster_url,
                        q.answer_video_url, q.answer_video_poster_url]) as url
      from public.questions q
     where q.category_id = any(p_category_ids)
    union
    select c.image_url
      from public.categories c
     where c.id = any(p_category_ids)
  )
  select coalesce(array_agg(m.url order by m.url), '{}'::text[])
    from mine m
   where m.url is not null
     and not exists (
       select 1 from public.questions q
        where (q.category_id is null or q.category_id <> all(p_category_ids))
          and m.url in (q.image_url, q.answer_image_url,
                        q.video_url, q.video_poster_url,
                        q.answer_video_url, q.answer_video_poster_url))
     and not exists (
       select 1 from public.categories c
        where c.id <> all(p_category_ids)
          and c.image_url = m.url);
$$;

revoke all on function public.admin_media_only_in(uuid[]) from public, anon, authenticated;

-- ── One category ────────────────────────────────────────────

create or replace function public.admin_delete_category(p_category_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name      text;
  v_questions integer;
  v_media     text[];
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  select c.name_ar into v_name
    from public.categories c
   where c.id = p_category_id
   for update;

  if not found then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;

  select count(*) into v_questions
    from public.questions q where q.category_id = p_category_id;

  v_media := public.admin_media_only_in(array[p_category_id]);

  delete from public.categories c where c.id = p_category_id;

  return jsonb_build_object(
    'name_ar',    v_name,
    'categories', 1,
    'questions',  v_questions,
    'media',      to_jsonb(v_media)
  );
end;
$$;

revoke all on function public.admin_delete_category(uuid) from public, anon;
grant execute on function public.admin_delete_category(uuid) to authenticated;

-- ── A whole section, with every category in it ──────────────

create or replace function public.admin_delete_section(p_section_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title     text;
  v_cats      uuid[];
  v_questions integer;
  v_media     text[];
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  select s.title_ar into v_title
    from public.category_sections s
   where s.id = p_section_id
   for update;

  if not found then
    raise exception 'section_not_found' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(c.id), '{}'::uuid[]) into v_cats
    from public.categories c where c.section_id = p_section_id;

  select count(*) into v_questions
    from public.questions q where q.category_id = any(v_cats);

  v_media := public.admin_media_only_in(v_cats);

  delete from public.categories c where c.id = any(v_cats);
  delete from public.category_sections s where s.id = p_section_id;

  return jsonb_build_object(
    'name_ar',    v_title,
    'categories', cardinality(v_cats),
    'questions',  v_questions,
    'media',      to_jsonb(v_media)
  );
end;
$$;

revoke all on function public.admin_delete_section(text) from public, anon;
grant execute on function public.admin_delete_section(text) to authenticated;

commit;
