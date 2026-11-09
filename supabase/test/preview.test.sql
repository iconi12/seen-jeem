-- ============================================================
-- A category's brief and its «تجربة الفئة» sample.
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

delete from public.categories where slug like 'preview-%';

insert into auth.users (id, email)
values ('eeee1111-0000-0000-0000-00000000000e', 'preview@test.local')
on conflict do nothing;
update public.profiles set is_admin = true
 where id = 'eeee1111-0000-0000-0000-00000000000e';
select set_config('test.user_id', 'eeee1111-0000-0000-0000-00000000000e', false);

\echo
\echo '-- choosing the sample ------------------------------------'

do $$
declare
  v_cat  uuid;
  v_pick uuid;
  v_again uuid;
  v_info jsonb;
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('preview-a', 'تجربة', 'ت', true) returning id into v_cat;

  -- 2 at 100, 4 at 300, 3 at 500: the sample must come from 300.
  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, l, 'تجربة سؤال ' || l || '-' || n, 'جواب ' || l || '-' || n
    from (values (1, 2), (2, 4), (3, 3)) as t(l, k), generate_series(1, k) n;

  v_pick := public.admin_pick_preview(v_cat);
  perform test_assert(
    (select level from public.questions where id = v_pick) = 2,
    'the sample comes from the level with the most questions');
  perform test_assert(
    (select preview_question_id from public.categories where id = v_cat) = v_pick,
    'and is stored on the category');

  v_again := public.admin_pick_preview(v_cat);
  perform test_assert(v_again = v_pick, 'picking again keeps the same sample');

  v_again := public.admin_pick_preview(v_cat, true);
  perform test_assert(v_again <> v_pick, 'a forced pick chooses a different one');
  perform test_assert(
    (select level from public.questions where id = v_again) = 2,
    'from the same level');

  -- The sample question is deleted: the category forgets it, and the next
  -- pick (an upload) chooses a new one.
  delete from public.questions where id = v_again;
  perform test_assert(
    (select preview_question_id from public.categories where id = v_cat) is null,
    'deleting the sample question clears it');
  perform test_assert(public.admin_pick_preview(v_cat) is not null,
    'and the next pick finds another');

  -- Brief.
  perform public.admin_set_category_brief(v_cat, '  يحتوي على   أسئلة تجريبية  ');
  perform test_assert(
    (select description_ar from public.categories where id = v_cat) = 'يحتوي على أسئلة تجريبية',
    'the brief is stored with its spacing tidied');
  begin
    perform public.admin_set_category_brief(v_cat, repeat('ا', 301));
    raise exception 'FAIL  an over-long brief was stored';
  exception when sqlstate '22023' then
    raise notice '  PASS  an over-long brief is refused';
  end;

  v_info := public.admin_category_info(v_cat);
  perform test_assert(v_info ->> 'description_ar' = 'يحتوي على أسئلة تجريبية'
                      and (v_info -> 'preview' ->> 'points')::int = 300,
    'the admin editor sees the brief and the sample');

  -- Players.
  perform test_assert(
    (select has_preview from public.category_briefs() where category_id = v_cat),
    'players see that the category has a sample');
  perform test_assert(
    (select count(*) from public.category_preview(v_cat)) = 1,
    'and can open exactly that one question');

  perform public.admin_set_category_brief(v_cat, '   ');
  perform test_assert(
    (select description_ar from public.categories where id = v_cat) is null,
    'a blank brief clears it');

  -- An empty category has no sample.
  delete from public.questions where category_id = v_cat;
  perform test_assert(public.admin_pick_preview(v_cat) is null, 'no questions, no sample');

  -- Deleting a category with a sample works (the two point at each other).
  insert into public.questions (category_id, level, text_ar, answer_ar)
  values (v_cat, 1, 'تجربة حذف', 'جواب');
  perform public.admin_pick_preview(v_cat);
  perform public.admin_delete_category(v_cat);
  perform test_assert(not exists (select 1 from public.categories where id = v_cat),
    'a category with a sample can be deleted');

  -- Only an admin.
  update public.profiles set is_admin = false
   where id = 'eeee1111-0000-0000-0000-00000000000e';
  begin
    perform public.admin_set_category_brief(gen_random_uuid(), 'x');
    raise exception 'FAIL  a non-admin set a brief';
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot set a brief';
  end;
  update public.profiles set is_admin = true
   where id = 'eeee1111-0000-0000-0000-00000000000e';
end $$;

select test_assert(
  not has_function_privilege('authenticated', 'public.pick_category_preview(uuid, boolean)', 'execute'),
  'the internal picker is not callable from the browser');
-- Since 20261109004400: the setup screen can be browsed signed out, sample
-- included. Starting a game is what needs an account.
select test_assert(
  has_function_privilege('anon', 'public.category_preview(uuid)', 'execute'),
  'signed-out visitors can open a sample while browsing');
select test_assert(
  not has_function_privilege('anon', 'public.create_game(uuid[], text, text, jsonb, boolean)', 'execute'),
  'but cannot start a game');

\echo
\echo 'PREVIEW CHECKS PASSED'
