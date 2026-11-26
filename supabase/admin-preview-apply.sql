-- ═══════════════════════════════════════════════════════════════
-- الأدمن يشوف القسم غير المنشور
--
-- شغّل هذا في Supabase → SQL Editor.
-- القسم «غير منشور» يبقى مخفي عن كل اللاعبين، بس حساب الأدمن يشوف فئاته
-- في صفحة اختيار الفئات (وعليه علامة «غير منشور — تشوفه انت بس») ويقدر
-- يلعبها ويراجع الأسئلة قبل النشر. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- The admin sees an unpublished section.
--
-- «غير منشور» on a section hid its categories from everybody, the admin
-- included — so the only way to play through new questions and check
-- them was to publish the section to every player first.
--
-- Now the three calls behind the category picker show an unpublished
-- section to an admin account, and to nobody else:
--   list_categories   — the picker
--   category_briefs   — the «i» on each card
--   category_preview  — «تجربة الفئة»
-- Starting a game never looked at the section (build_board checks the
-- category only), so an admin who can pick the category can play it.
--
-- list_categories also says which sections those are (section_published),
-- so the picker can mark them: an admin must be able to tell at a glance
-- what the players do NOT see.
--
-- A category switched off on its own (is_active = false) stays hidden
-- from everyone: build_board refuses it, so showing it would offer a
-- board that cannot be dealt.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- The return type gains a column, which «create or replace» cannot do.
drop function if exists public.list_categories(boolean);

create function public.list_categories(p_free boolean default false)
returns table (
  id                uuid,
  slug              text,
  name_ar           text,
  letter_ar         text,
  image_url         text,
  section_id        text,
  section_title     text,
  sort_order        smallint,
  total_count       integer,
  unseen_count      integer,
  is_playable       boolean,
  section_published boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.slug, c.name_ar, c.letter_ar, c.image_url, c.section_id, s.title_ar, c.sort_order,
    stats.total_count, stats.unseen_count, stats.is_playable,
    (s.id is null or s.is_published)
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer as total_count,
      -- The demo is meant to repeat, so nothing in it is ever "seen".
      case
        when p_free then count(*)::integer
        else count(*) filter (where sq.question_id is null)::integer
      end as unseen_count,
      (
        -- In free mode playability is measured against the samples.
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id
            and q2.is_active
            and q2.is_sample = p_free
          group by q2.level
          having count(*) >= 2
        ) ok
      ) as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id
      and q.is_active
      and q.is_sample = p_free
  ) stats
  where c.is_active
    and (s.id is null or s.is_published or (select public.is_admin()))
  order by c.sort_order, c.name_ar;
$$;

revoke all on function public.list_categories(boolean) from public, anon;
grant execute on function public.list_categories(boolean) to anon, authenticated;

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
     and (s.id is null or s.is_published or (select public.is_admin()));
$$;

revoke all on function public.category_briefs() from public;
grant execute on function public.category_briefs() to anon, authenticated;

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
     and (s.id is null or s.is_published or (select public.is_admin()));
$$;

revoke all on function public.category_preview(uuid) from public;
grant execute on function public.category_preview(uuid) to anon, authenticated;

commit;
