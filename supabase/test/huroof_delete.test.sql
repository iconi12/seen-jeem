-- ============================================================
-- Listing and deleting حروف questions.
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

insert into auth.users (id, email)
values ('dddd2222-0000-0000-0000-00000000000d', 'hdel@test.local')
on conflict do nothing;
update public.profiles set is_admin = true
 where id = 'dddd2222-0000-0000-0000-00000000000d';
select set_config('test.user_id', 'dddd2222-0000-0000-0000-00000000000d', false);

do $$
declare
  v_ids     uuid[];
  v_n       integer;
  v_sj      uuid;
  v_sj_cat  uuid;
begin
  delete from public.questions where game = 'huroof' and text_ar like 'حذف حروف%';

  perform public.admin_import_huroof(jsonb_build_array(
    jsonb_build_object('text_ar', 'حذف حروف ١', 'answer_ar', 'بحر'),
    jsonb_build_object('text_ar', 'حذف حروف ٢', 'answer_ar', 'بيت'),
    jsonb_build_object('text_ar', 'حذف حروف ٣', 'answer_ar', 'باب'),
    jsonb_build_object('text_ar', 'حذف حروف ٤', 'answer_ar', 'تمر')));

  perform test_assert(
    (select count(*) from public.admin_huroof_questions('ب') where text_ar like 'حذف حروف%') = 3,
    'a letter lists its questions');

  -- One question, plus a سين جيم id that must be ignored.
  select id, category_id into v_sj, v_sj_cat
    from public.questions where game = 'seen-jeem' limit 1;
  select array_agg(id) into v_ids from public.questions where text_ar = 'حذف حروف ١';
  v_n := public.admin_delete_huroof(v_ids || v_sj);
  perform test_assert(v_n = 1, 'deleting by id removes that question only');
  perform test_assert(v_sj is null or exists (select 1 from public.questions where id = v_sj),
    'and never a سين جيم question passed in by mistake');

  -- A whole letter.
  v_n := public.admin_delete_huroof_letter('ب');
  perform test_assert(v_n >= 2, 'deleting a letter removes all its questions');
  perform test_assert(
    not exists (select 1 from public.questions where game = 'huroof' and answer_letter = 'ب'),
    'and the letter is empty');
  perform test_assert(
    exists (select 1 from public.questions where text_ar = 'حذف حروف ٤'),
    'other letters are untouched');

  -- Everything.
  v_n := public.admin_delete_huroof_all();
  perform test_assert(not exists (select 1 from public.questions where game = 'huroof'),
    'deleting all empties the حروف bank');
  perform test_assert(exists (select 1 from public.questions where game = 'seen-jeem'),
    'and leaves سين جيم alone');

  -- Only an admin.
  update public.profiles set is_admin = false
   where id = 'dddd2222-0000-0000-0000-00000000000d';
  begin
    perform public.admin_delete_huroof_all();
    raise exception 'FAIL  a non-admin emptied the bank';
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot delete حروف questions';
  end;
  update public.profiles set is_admin = true
   where id = 'dddd2222-0000-0000-0000-00000000000d';
end $$;

select test_assert(
  not has_function_privilege('anon', 'public.admin_delete_huroof_all()', 'execute'),
  'anon cannot call admin_delete_huroof_all');

\echo
\echo 'HUROOF DELETE CHECKS PASSED'
