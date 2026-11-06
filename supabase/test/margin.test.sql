-- ============================================================
-- A margin on number answers.
--
-- What has to hold: the importer stores a margin and refuses a bad one;
-- an empty margin on a re-upload keeps the one that is there; both board
-- functions hand it to the screen; the admin list shows it; and only an
-- admin can set or clear it.
-- ============================================================

\set ON_ERROR_STOP on
\pset footer off

create or replace function test_assert(p_condition boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_condition then raise notice '  PASS  %', p_label;
  else raise exception 'FAIL  %', p_label;
  end if;
end $$;

delete from public.questions where text_ar like 'هامش اختبار%';
delete from public.categories where slug like 'margin-%';

insert into auth.users (id, email)
values ('ffff0000-0000-0000-0000-00000000000f', 'margin@test.local')
on conflict do nothing;
update public.profiles set is_admin = true
 where id = 'ffff0000-0000-0000-0000-00000000000f';
select set_config('test.user_id', 'ffff0000-0000-0000-0000-00000000000f', false);

\echo
\echo '-- the importer -------------------------------------------'

do $$
declare
  v_cat uuid;
  v_q   uuid;
  v_out text[];
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('margin-a', 'هوامش', 'ه', true) returning id into v_cat;

  select array_agg(outcome order by row_index) into v_out
    from public.admin_import_questions(jsonb_build_array(
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ١', 'answer_ar', '1953',
                         'points', 300, 'answer_margin', 2),
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ٢', 'answer_ar', '9.58',
                         'points', 500, 'answer_margin', '0.05'),
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ٣', 'answer_ar', '28',
                         'points', 100),
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ٤', 'answer_ar', '5',
                         'points', 300, 'answer_margin', 0),
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ٥', 'answer_ar', '5',
                         'points', 300, 'answer_margin', 'كثير')));

  perform test_assert(v_out = array['inserted', 'inserted', 'inserted', 'error', 'error'],
    'margins import; zero and text are refused per row');
  perform test_assert(
    (select answer_margin from public.questions where text_ar = 'هامش اختبار ١') = 2,
    'a year margin is stored');
  perform test_assert(
    (select answer_margin from public.questions where text_ar = 'هامش اختبار ٢') = 0.05,
    'a decimal margin is stored exactly');
  perform test_assert(
    (select answer_margin from public.questions where text_ar = 'هامش اختبار ٣') is null,
    'no margin means exact');

  -- Re-upload with an empty margin: keeps it. With a new one: replaces it.
  select array_agg(outcome) into v_out
    from public.admin_import_questions(jsonb_build_array(
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ١', 'answer_ar', '1953',
                         'points', 300)));
  perform test_assert(v_out = array['unchanged'], 'an empty margin cell is not a change');
  perform test_assert(
    (select answer_margin from public.questions where text_ar = 'هامش اختبار ١') = 2,
    'and the margin stays');

  select array_agg(outcome) into v_out
    from public.admin_import_questions(jsonb_build_array(
      jsonb_build_object('category_id', v_cat, 'text_ar', 'هامش اختبار ١', 'answer_ar', '1953',
                         'points', 300, 'answer_margin', 1)));
  perform test_assert(v_out = array['updated'], 'a different margin is an update');
  perform test_assert(
    (select answer_margin from public.questions where text_ar = 'هامش اختبار ١') = 1,
    'and replaces the old one');

  -- The board.
  select id into v_q from public.questions where text_ar = 'هامش اختبار ١';
  perform test_assert(
    (select answer_margin from public.board_from_ids(array[v_q])) = 1,
    'board_from_ids hands the margin to the screen');

  -- The admin list.
  perform test_assert(
    (select answer_margin from public.admin_list_questions(v_cat) where id = v_q) = 1,
    'the admin list shows it');

  -- Set and clear.
  perform public.admin_set_question_margin(v_q, 3);
  perform test_assert((select answer_margin from public.questions where id = v_q) = 3,
    'admin_set_question_margin sets it');
  perform public.admin_set_question_margin(v_q, null);
  perform test_assert((select answer_margin from public.questions where id = v_q) is null,
    'and null clears it');

  begin
    perform public.admin_set_question_margin(v_q, -1);
    raise exception 'FAIL  a negative margin was stored';
  exception when sqlstate '22023' then
    raise notice '  PASS  a negative margin is refused';
  end;

  begin
    perform public.admin_set_question_margin(gen_random_uuid(), 2);
    raise exception 'FAIL  a missing question was not reported';
  exception when sqlstate 'P0002' then
    raise notice '  PASS  a missing question is reported';
  end;

  update public.profiles set is_admin = false
   where id = 'ffff0000-0000-0000-0000-00000000000f';
  begin
    perform public.admin_set_question_margin(v_q, 2);
    raise exception 'FAIL  a non-admin set a margin';
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot set a margin';
  end;
  update public.profiles set is_admin = true
   where id = 'ffff0000-0000-0000-0000-00000000000f';

  delete from public.questions where category_id = v_cat;
  delete from public.categories where id = v_cat;
end $$;

select test_assert(
  not has_function_privilege('authenticated', 'public.build_board(uuid[], boolean)', 'execute'),
  'players still cannot call build_board directly');
select test_assert(
  not has_function_privilege('authenticated', 'public.board_from_ids(uuid[])', 'execute'),
  'nor board_from_ids');
select test_assert(
  not has_function_privilege('anon', 'public.admin_set_question_margin(uuid, numeric)', 'execute'),
  'anon cannot call admin_set_question_margin');

\echo
\echo 'MARGIN CHECKS PASSED'
