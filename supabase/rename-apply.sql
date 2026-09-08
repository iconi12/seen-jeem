-- ═══════════════════════════════════════════════════════════════
-- «سين جيم» ← «السؤال وجوابه»
--
-- شغّل هذا في Supabase → SQL Editor.
-- الاسم فقط هو اللي يتغيّر؛ المعرّف 'seen-jeem' والمسار /qa ما تغيّروا،
-- لأنهم اللي ترتبط فيهم كل الألعاب المحفوظة والأسئلة والروابط المشتركة.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- «سين جيم» becomes «السؤال وجوابه».
--
-- The NAME changes; the id does not. `game_config.id` is 'seen-jeem' and
-- stays 'seen-jeem' — it is the key `games.game`, `questions.game` and the
-- whole admin panel join on, and the public route is still /qa. Renaming an
-- id to match a display name is how you break every saved game and every
-- link somebody has already shared.
--
-- Only rows still carrying the old name are touched, so an admin who has
-- since renamed it in the panel keeps their name and running this again
-- changes nothing.
--
-- Idempotent — safe to run more than once.

begin;

update public.game_config
   set name_ar = 'السؤال وجوابه'
 where id = 'seen-jeem'
   and name_ar = 'سين جيم';

commit;
