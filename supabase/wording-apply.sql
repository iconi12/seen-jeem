-- ═══════════════════════════════════════════════════════════════
-- كلمات الواجهة الجديدة
--
-- شغّل هذا في Supabase → SQL Editor.
-- «السؤال وجوابه» ← «سؤال و جواب»، وسطر حروف ما عاد يذكر الألوان،
-- وميزة الباقة اللي تذكر اللعبتين تتعدّل معها.
-- يغيّر بس النصوص اللي ما عدّلها الأدمن. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- The new UI's wording.
--
-- «السؤال وجوابه» becomes «سؤال و جواب», and the حروف fact line stops
-- naming the team colours (the default team names are now «الفريق الأول»
-- and «الفريق الثاني»). The package perk that names both games follows.
--
-- Same rules as the earlier rename: the id stays 'seen-jeem', and only rows
-- still carrying the OLD text are touched, so anything an admin has since
-- edited in the panel keeps its wording. Idempotent — safe to run again.

begin;

update public.game_config
   set name_ar = 'سؤال و جواب'
 where id = 'seen-jeem'
   and name_ar in ('السؤال وجوابه', 'سين جيم');

update public.game_config
   set facts_ar = array_replace(facts_ar,
         'الأخضر يوصل أعلى بأسفل، والبرتقالي يمين بيسار',
         'فريق يوصل أعلى بأسفل، والثاني يمين بيسار')
 where id = 'huroof';

update public.packages
   set perks = array_replace(array_replace(perks,
         'السؤال وجوابه أو حروف', 'سؤال و جواب أو حروف'),
         'سين جيم أو حروف', 'سؤال و جواب أو حروف');

commit;
