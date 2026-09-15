-- ============================================================
-- فطنة — full rollback.
--
-- Removes everything db-setup.sql creates. Use this to clean a
-- project the schema was applied to by mistake, or to reset a
-- project back to empty before re-applying.
--
-- ⚠ DESTRUCTIVE: drops all questions, games and player history.
--   It does NOT delete auth.users — accounts survive.
--
-- The trigger on auth.users is dropped FIRST and deliberately: left
-- behind, it fires on every signup and tries to insert into
-- public.profiles, which no longer exists — silently breaking signup
-- on that project long after the tables are gone.
-- ============================================================

-- 1. Detach from auth before anything it references disappears.
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user() cascade;

-- 2. Views.
drop view if exists public.category_coverage;

-- 3. RPCs and helpers.
drop function if exists public.replay_game(uuid)                              cascade;
drop function if exists public.create_game(uuid[], text, text, jsonb)         cascade;
drop function if exists public.board_from_ids(uuid[])                         cascade;
drop function if exists public.list_games(integer)                            cascade;
drop function if exists public.admin_import_questions(jsonb)                  cascade;
drop function if exists public.is_admin(uuid)                                 cascade;
drop function if exists public.finish_game(uuid, integer, integer, text)      cascade;
drop function if exists public.mark_question_seen(uuid, uuid)                 cascade;
drop function if exists public.build_board(uuid[])                            cascade;
drop function if exists public.list_categories()                              cascade;
drop function if exists public.can_play(uuid)                                 cascade;
drop function if exists public.level_points(smallint)                         cascade;
drop function if exists public.touch_updated_at()                             cascade;
-- Superseded by create_game in migration 4, but drop it in case this is
-- being run against a project that only received the earlier migrations.
drop function if exists public.start_game(uuid[], text, text, jsonb)          cascade;

-- 4. Tables, children first.
drop table if exists public.seen_questions    cascade;
drop table if exists public.shown_questions   cascade;
drop table if exists public.games             cascade;
drop table if exists public.entitlements      cascade;
drop table if exists public.questions         cascade;
drop table if exists public.categories        cascade;
drop table if exists public.category_sections cascade;
drop table if exists public.profiles          cascade;

-- 5. Forget the migrations so a later `supabase db push` re-applies
--    them cleanly instead of thinking they already ran.
delete from supabase_migrations.schema_migrations
 where version in ('20260815000100', '20260815000200', '20260815000300', '20260815000400');

-- Note: the pgcrypto extension is left installed. It is harmless, and
-- other things in the project may rely on it.
