-- ═══════════════════════════════════════════════════════════════
-- لعبة مافيا في صفحة الألعاب
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف «مافيا» لصفحة الألعاب والصفحة الرئيسية. بعدها تقدر تعدّل
-- اسمها ووصفها من لوحة التحكم ← صفحة الألعاب. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- مافيا on the games page.
--
-- The games page lists only the games that have a row here (see
-- 20260823001500_games_config.sql), so a new game in the code seeds its
-- own row. Copy can be edited afterwards from the admin panel
-- («صفحة الألعاب»).
--
-- The game itself needs no tables: the room runs over Realtime, like
-- حروف, and players never touch the database.
--
-- Idempotent — safe to run more than once. Never resets a row that was
-- already edited.
-- ============================================================

begin;

insert into public.game_config (id, name_ar, description_ar, facts_ar, sort_order)
values
  ('mafia', 'مافيا',
   'كل واحد يعرف دوره من جواله، والشاشة هي الراوي. اكشفوا المافيا قبل لا تخلص المدينة.',
   array['مافيا، طبيب، محقق، ومواطنين',
         'الاختيار والتصويت كله من الجوال',
         'من ٤ إلى ٢٠ لاعب'], 3)
on conflict (id) do nothing;

commit;
