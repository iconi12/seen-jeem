-- ═══════════════════════════════════════════════════════════════
-- نبذة الفئة و«تجربة الفئة»
--
-- شغّل هذا في Supabase → SQL Editor *بعد* margin-apply.sql.
-- يضيف لكل فئة نبذة (تظهر لما اللاعب يضغط «i» على بطاقة الفئة)،
-- وسؤال تجربة واحد ينختار تلقائياً من المستوى اللي فيه أكثر أسئلة.
-- الفئات الموجودة ينختار لها سؤال التجربة الحين. ما يغيّر أي سؤال.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- ============================================================
-- A category's brief, and one sample question to try it with.
--
-- The «i» on a category card opens a one-line brief («يحتوي على أسئلة
-- تتعلق بـ...») and «تجربة الفئة»: one real question from the category,
-- with its answer, so a player can judge it before spending a game on it.
--
--   categories.description_ar       the brief (set from info.csv or the
--                                   admin panel; null = no brief)
--   categories.preview_question_id  the sample, chosen automatically when
--                                   the category's questions are uploaded
--
-- The sample comes from the level holding the most questions — taking one
-- from a thin level would be the most noticeable gap. It prefers a
-- question that is not one of the free-tier samples, so the demo and the
-- preview show different things. It stays in the normal question pool.
--
-- Needs answer-margin (20261106003700) applied first: the preview hands
-- the margin to the screen like the board does.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.categories
  add column if not exists description_ar text,
  add column if not exists preview_question_id uuid
    references public.questions (id) on delete set null;

do $$
begin
  alter table public.categories
    add constraint categories_description_length
    check (description_ar is null or char_length(description_ar) between 1 and 300);
exception when duplicate_object then null;
end $$;

comment on column public.categories.description_ar is
  $$The brief behind the «i» on the category card. One or two short lines.$$;
comment on column public.categories.preview_question_id is
  $$«تجربة الفئة»: the one question anyone can see before playing.$$;

-- ── Choosing the sample (internal) ──────────────────────────
-- Keeps a sample that is still a live question of this category, unless
-- p_force asks for a different one.

create or replace function public.pick_category_preview(
  p_category_id uuid,
  p_force       boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cur   uuid;
  v_level smallint;
  v_pick  uuid;
begin
  select c.preview_question_id into v_cur
    from public.categories c where c.id = p_category_id for update;
  if not found then
    return null;
  end if;

  if not p_force and v_cur is not null and exists (
    select 1 from public.questions q
     where q.id = v_cur and q.category_id = p_category_id and q.is_active
  ) then
    return v_cur;
  end if;

  -- The level with the most questions; a tie goes to the easier level.
  select q.level into v_level
    from public.questions q
   where q.category_id = p_category_id and q.is_active and q.game = 'seen-jeem'
   group by q.level
   order by count(*) desc, q.level
   limit 1;

  if v_level is not null then
    select q.id into v_pick
      from public.questions q
     where q.category_id = p_category_id and q.is_active
       and q.game = 'seen-jeem' and q.level = v_level
     order by (q.id = v_cur) nulls first, q.is_sample, random()
     limit 1;
  end if;

  update public.categories set preview_question_id = v_pick where id = p_category_id;
  return v_pick;
end;
$$;

revoke all on function public.pick_category_preview(uuid, boolean) from public, anon, authenticated;

-- ── Admin ───────────────────────────────────────────────────

create or replace function public.admin_pick_preview(
  p_category_id uuid,
  p_force       boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return public.pick_category_preview(p_category_id, p_force);
end;
$$;

revoke all on function public.admin_pick_preview(uuid, boolean) from public, anon;
grant execute on function public.admin_pick_preview(uuid, boolean) to authenticated;

-- Blank clears it.
create or replace function public.admin_set_category_brief(
  p_category_id uuid,
  p_brief       text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brief text := nullif(regexp_replace(btrim(coalesce(p_brief, '')), '\s+', ' ', 'g'), '');
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_brief is not null and char_length(v_brief) > 300 then
    raise exception 'brief_too_long' using errcode = '22023';
  end if;

  update public.categories set description_ar = v_brief where id = p_category_id;
  if not found then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_set_category_brief(uuid, text) from public, anon;
grant execute on function public.admin_set_category_brief(uuid, text) to authenticated;

-- The brief and the sample, for the category editor.
create or replace function public.admin_category_info(p_category_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'description_ar', c.description_ar,
           'preview', case when q.id is null then null else jsonb_build_object(
             'id', q.id, 'text_ar', q.text_ar, 'answer_ar', q.answer_ar,
             'points', public.level_points(q.level)) end)
    into v
    from public.categories c
    left join public.questions q on q.id = c.preview_question_id
   where c.id = p_category_id;
  return v;
end;
$$;

revoke all on function public.admin_category_info(uuid) from public, anon;
grant execute on function public.admin_category_info(uuid) to authenticated;

-- ── Players ─────────────────────────────────────────────────
-- Only what the picker shows: the categories a player can see.

create or replace function public.category_briefs()
returns table (
  category_id    uuid,
  description_ar text,
  has_preview    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.description_ar, c.preview_question_id is not null
    from public.categories c
    left join public.category_sections s on s.id = c.section_id
   where c.is_active
     and (s.id is null or s.is_published)
     and (select auth.uid()) is not null;
$$;

revoke all on function public.category_briefs() from public, anon;
grant execute on function public.category_briefs() to authenticated;

-- The one question «تجربة الفئة» shows. Nothing else of the category is
-- reachable this way.
create or replace function public.category_preview(p_category_id uuid)
returns table (
  text_ar                 text,
  answer_ar               text,
  points                  smallint,
  image_url               text,
  answer_image_url        text,
  video_url               text,
  video_poster_url        text,
  answer_video_url        text,
  answer_video_poster_url text,
  answer_margin           numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select q.text_ar, q.answer_ar, public.level_points(q.level),
         q.image_url, q.answer_image_url,
         q.video_url, q.video_poster_url,
         q.answer_video_url, q.answer_video_poster_url,
         q.answer_margin
    from public.categories c
    join public.questions q on q.id = c.preview_question_id and q.is_active
    left join public.category_sections s on s.id = c.section_id
   where c.id = p_category_id
     and c.is_active
     and (s.id is null or s.is_published)
     and (select auth.uid()) is not null;
$$;

revoke all on function public.category_preview(uuid) from public, anon;
grant execute on function public.category_preview(uuid) to authenticated;

-- ── Every category already uploaded gets its sample now ─────
select public.pick_category_preview(c.id) from public.categories c;

commit;
