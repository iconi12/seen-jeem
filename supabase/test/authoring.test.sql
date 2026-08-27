-- ============================================================
-- Tests for the question authoring pipeline.
-- Runs after board.test.sql against the same scratch database.
-- ============================================================

\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\echo ''
\echo '── admin gate ──────────────────────────────────────────'

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

select test_assert(not public.is_admin(), 'a new account is not an admin');

do $$
begin
  begin
    perform public.admin_import_questions('[]'::jsonb);
    raise exception 'FAIL  non-admin should not be able to import';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin import rejected';
  end;
end
$$;

-- A player must not be able to write questions directly either.
begin;
set local role authenticated;
do $$
begin
  insert into public.questions (category_id, level, text_ar, answer_ar)
  values ((select id from public.categories limit 1), 1, 'سؤال مهرَّب', 'إجابة');
  raise exception 'FAIL  a non-admin inserted a question';
exception
  when insufficient_privilege then
    raise notice '  PASS  a non-admin cannot insert questions directly';
end
$$;
commit;

update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

select test_assert(public.is_admin(), 'the flag grants admin rights');

\echo ''
\echo '── bulk import ─────────────────────────────────────────'

do $$
declare v_before int; v_after int; v_res jsonb;
begin
  select count(*) into v_before from public.questions;

  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions('[
    {"category_slug":"his","level":1,"text_ar":"سؤال مستورد أول","answer_ar":"إجابة أ"},
    {"category_slug":"his","level":2,"text_ar":"سؤال مستورد ثانٍ","answer_ar":"إجابة ب"}
  ]'::jsonb) t;

  select count(*) into v_after from public.questions;

  perform test_assert(v_after = v_before + 2, 'two new questions inserted');
  perform test_assert(
    (select bool_and(x ->> 'outcome' = 'inserted') from jsonb_array_elements(v_res) x),
    'both rows report as inserted');
end
$$;

-- Re-importing the identical file must be a no-op, not a duplicate.
do $$
declare v_before int; v_after int; v_res jsonb;
begin
  select count(*) into v_before from public.questions;

  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions('[
    {"category_slug":"his","level":1,"text_ar":"سؤال مستورد أول","answer_ar":"إجابة أ"}
  ]'::jsonb) t;

  select count(*) into v_after from public.questions;
  perform test_assert(v_after = v_before, 're-importing the same row adds nothing');
  perform test_assert(
    (select v_res -> 0 ->> 'outcome') = 'unchanged', 'identical row reports as unchanged');
end
$$;

-- A corrected answer arrives as a NEW question.
--
-- This reverses what this test used to assert, deliberately. The answer is
-- part of a question's identity now, so that a picture category can ask one
-- prompt over many pictures; the price is that a re-import cannot tell
-- "I fixed a typo in the answer" apart from "here is another question with
-- the same prompt", and it has to assume the second. Fixing an answer is a
-- job for the admin panel. Asserted here so the price stays visible.
do $$
declare v_res jsonb; v_before integer; v_after integer;
begin
  select count(*) into v_before from public.questions;

  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions('[
    {"category_slug":"his","level":1,"text_ar":"سؤال مستورد أول","answer_ar":"إجابة مصحّحة"}
  ]'::jsonb) t;

  select count(*) into v_after from public.questions;

  perform test_assert((select v_res -> 0 ->> 'outcome') = 'inserted',
    'a changed answer inserts rather than updates');
  perform test_assert(v_after = v_before + 1, 'and adds exactly one row');
  perform test_assert(
    (select count(*) from public.questions where btrim(text_ar) = 'سؤال مستورد أول') = 2,
    'both answers now sit under the same prompt');
  perform test_assert(
    exists (select 1 from public.questions
             where btrim(text_ar) = 'سؤال مستورد أول' and answer_ar = 'إجابة أ'),
    'and the original is still there to be deleted by hand');
end
$$;

-- Leading/trailing whitespace must not create a near-duplicate.
do $$
declare v_res jsonb;
begin
  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions('[
    {"category_slug":"his","level":1,"text_ar":"  سؤال مستورد أول  ","answer_ar":"إجابة مصحّحة"}
  ]'::jsonb) t;
  perform test_assert((select v_res -> 0 ->> 'outcome') = 'unchanged',
    'whitespace-only differences are not new questions');
end
$$;

\echo ''
\echo '── import validation ───────────────────────────────────'

do $$
declare v_res jsonb;
begin
  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions('[
    {"category_slug":"nope","level":1,"text_ar":"س","answer_ar":"ج"},
    {"category_slug":"his","level":9,"text_ar":"س","answer_ar":"ج"},
    {"category_slug":"his","level":1,"text_ar":"   ","answer_ar":"ج"},
    {"category_slug":"his","level":1,"text_ar":"س صحيح","answer_ar":""}
  ]'::jsonb) t;

  perform test_assert(
    (select count(*) from jsonb_array_elements(v_res) x where x ->> 'outcome' = 'error') = 4,
    'all four malformed rows are reported as errors');
  perform test_assert(
    (select v_res -> 0 ->> 'detail') = 'unknown category', 'unknown category is named');
  perform test_assert(
    (select v_res -> 1 ->> 'detail') like 'level must be%', 'bad level is named');
  perform test_assert(
    (select v_res -> 2 ->> 'detail') like '%required%', 'blank question is named');
end
$$;

do $$
begin
  begin
    perform public.admin_import_questions('{"not":"an array"}'::jsonb);
    raise exception 'FAIL  a non-array payload should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  non-array payload rejected';
  end;
end
$$;

\echo ''
\echo '── coverage view ───────────────────────────────────────'

-- 'tec' is deliberately chosen: board.test.sql deepens the six categories
-- it plays with, so only the untouched ones still hold the seeded 2 per level.
select test_assert(
  (select games_supported from public.category_coverage where slug = 'tec') = 1,
  'a category with 2 per level supports exactly 1 game');

select test_assert(
  (select games_supported from public.category_coverage where slug = 'his') = 3,
  'a category deepened to 6 per level supports 3 games');

select test_assert(
  (select is_playable from public.category_coverage where slug = 'thin') = false,
  'the under-stocked category is not playable');

select test_assert(
  (select games_supported from public.category_coverage where slug = 'thin') = 0,
  'an under-stocked category supports 0 games');

-- Coverage is bounded by the weakest level, not the total.
do $$
declare v_rows jsonb := '[]'::jsonb; i int;
begin
  -- Pile 10 extra questions onto level 1 of 'lit' only.
  for i in 1..10 loop
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'category_slug', 'lit', 'level', 1,
      'text_ar', format('سؤال وفير %s', i), 'answer_ar', 'إجابة'));
  end loop;
  perform public.admin_import_questions(v_rows);

  perform test_assert(
    (select level_1 from public.category_coverage where slug = 'lit') = 12,
    'level 1 now holds 12 questions');
  perform test_assert(
    (select total from public.category_coverage where slug = 'lit') = 16,
    'the category holds 16 questions in total');
  perform test_assert(
    (select games_supported from public.category_coverage where slug = 'lit') = 1,
    'games_supported is still 1 — the weakest level binds, not the total');
end
$$;

\echo ''
\echo 'AUTHORING CHECKS PASSED'
