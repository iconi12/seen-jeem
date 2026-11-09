-- ═══════════════════════════════════════════════════════════════
-- التصفّح بدون تسجيل دخول
--
-- شغّل هذا في Supabase → SQL Editor.
-- يخلّي الزائر يشوف صفحة الألعاب وصفحة اختيار الفئات (والـ «i» و«تجربة
-- الفئة») بدون حساب. تسجيل الدخول يُطلب لما يضغط «ابدأ». بدء اللعبة
-- نفسه ما تغيّر — لازم حساب. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- Browsing without an account.
--
-- A visitor can now open the games page and a game's setup screen —
-- pick categories, read a category's «i», try its sample question —
-- without signing in. Signing in is asked for when they press start,
-- and starting (create_game, huroof_start) still requires it.
--
-- So the three read-only calls the setup screen makes are opened to
-- signed-out visitors:
--   list_categories      — the picker (unseen counts are simply «all»)
--   category_briefs      — the «i» on each card
--   category_preview     — «تجربة الفئة», one chosen question per category
-- The last two dropped their «signed in» condition.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

grant execute on function public.list_categories(boolean) to anon;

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
     and (s.id is null or s.is_published);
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
     and (s.id is null or s.is_published);
$$;

revoke all on function public.category_preview(uuid) from public;
grant execute on function public.category_preview(uuid) to anon, authenticated;

commit;
