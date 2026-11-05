-- ============================================================
-- Deleting a category, or a whole section, from the admin panel.
--
-- What has to hold: only an admin can do it; everything under the
-- deleted thing goes (questions, play history, the categories of a
-- section); nothing else is touched; and the media list handed back
-- for Storage cleanup never names a file another category still uses.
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
values ('dddd0000-0000-0000-0000-00000000000d', 'delete@test.local')
on conflict do nothing;

update public.profiles set is_admin = false
 where id = 'dddd0000-0000-0000-0000-00000000000d';

select set_config('test.user_id', 'dddd0000-0000-0000-0000-00000000000d', false);

\echo
\echo '-- admin only -------------------------------------------'

do $$
declare v_cat uuid;
begin
  select id into v_cat from public.categories order by slug limit 1;

  begin
    perform public.admin_delete_category(v_cat);
    raise exception 'FAIL  non-admin deleted a category';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin cannot delete a category';
  end;

  begin
    perform public.admin_delete_section((select id from public.category_sections limit 1));
    raise exception 'FAIL  non-admin deleted a section';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin cannot delete a section';
  end;

  perform test_assert(exists (select 1 from public.categories where id = v_cat),
    'and the category is still there');
end
$$;

update public.profiles set is_admin = true
 where id = 'dddd0000-0000-0000-0000-00000000000d';

\echo
\echo '-- deleting one category --------------------------------'

do $$
declare
  v_sec     text;
  v_keep    uuid;
  v_gone    uuid;
  v_q       uuid;
  v_others  integer;
  r         jsonb;
begin
  v_sec  := public.admin_create_section('قسم للحذف', true) ->> 'id';
  v_keep := (public.admin_create_category('فئة باقية', v_sec, null, true) ->> 'id')::uuid;
  v_gone := (public.admin_create_category('فئة محذوفة', v_sec, null, true) ->> 'id')::uuid;

  insert into public.questions (category_id, level, text_ar, answer_ar,
                                image_url, video_url, video_poster_url)
  values (v_gone, 1, 'سؤال يروح', 'جواب',
          'https://cdn.test/only-mine.jpg',
          'https://cdn.test/storage/v1/object/public/question-media/x/clip.mp4',
          'https://cdn.test/shared.jpg')
  returning id into v_q;
  insert into public.questions (category_id, level, text_ar, answer_ar)
  values (v_gone, 2, 'سؤال ثاني يروح', 'جواب');

  -- The same picture on a question that stays: it must not be cleaned up.
  insert into public.questions (category_id, level, text_ar, answer_ar, image_url)
  values (v_keep, 1, 'سؤال يبقى', 'جواب', 'https://cdn.test/shared.jpg');

  insert into public.seen_questions (user_id, question_id)
  values ('dddd0000-0000-0000-0000-00000000000d', v_q);

  select count(*) into v_others from public.questions where category_id <> v_gone;

  r := public.admin_delete_category(v_gone);

  perform test_assert(r ->> 'name_ar' = 'فئة محذوفة', 'returns the deleted name');
  perform test_assert((r ->> 'questions')::int = 2, 'reports its question count');
  perform test_assert(not exists (select 1 from public.categories where id = v_gone),
    'the category is gone');
  perform test_assert(not exists (select 1 from public.questions where category_id = v_gone),
    'its questions are gone');
  perform test_assert(not exists (select 1 from public.seen_questions where question_id = v_q),
    'their play history is gone');
  perform test_assert(
    (select count(*) from public.questions where category_id <> v_gone) = v_others,
    'no other question was touched');
  perform test_assert(exists (select 1 from public.categories where id = v_keep),
    'its sibling category stays');

  perform test_assert(r -> 'media' ? 'https://cdn.test/only-mine.jpg',
    'media used only here is handed back for cleanup');
  perform test_assert(
    r -> 'media' ? 'https://cdn.test/storage/v1/object/public/question-media/x/clip.mp4',
    'the clip too');
  perform test_assert(not (r -> 'media' ? 'https://cdn.test/shared.jpg'),
    'media another category still uses is NOT handed back');

  begin
    perform public.admin_delete_category(v_gone);
    raise exception 'FAIL  deleted a missing category without complaint';
  exception when sqlstate 'P0002' then
    raise notice '  PASS  a missing category is reported, not ignored';
  end;
end
$$;

\echo
\echo '-- deleting a whole section -----------------------------'

do $$
declare
  v_sec    text;
  v_other  text;
  v_a      uuid;
  v_b      uuid;
  v_safe   uuid;
  r        jsonb;
begin
  v_sec   := public.admin_create_section('قسم كامل', true) ->> 'id';
  v_other := public.admin_create_section('قسم ثاني', true) ->> 'id';
  v_a     := (public.admin_create_category('أ', v_sec, null, true) ->> 'id')::uuid;
  v_b     := (public.admin_create_category('ب', v_sec, null, true) ->> 'id')::uuid;
  v_safe  := (public.admin_create_category('ج', v_other, null, true) ->> 'id')::uuid;

  insert into public.questions (category_id, level, text_ar, answer_ar, image_url)
  values (v_a, 1, 'س١', 'ج', 'https://cdn.test/a.jpg'),
         (v_b, 1, 'س٢', 'ج', 'https://cdn.test/b.jpg'),
         (v_b, 3, 'س٣', 'ج', null),
         (v_safe, 1, 'س٤', 'ج', 'https://cdn.test/c.jpg');

  r := public.admin_delete_section(v_sec);

  perform test_assert(r ->> 'name_ar' = 'قسم كامل', 'returns the section title');
  perform test_assert((r ->> 'categories')::int = 2, 'reports two categories');
  perform test_assert((r ->> 'questions')::int = 3, 'reports three questions');
  perform test_assert(not exists (select 1 from public.category_sections where id = v_sec),
    'the section is gone');
  perform test_assert(not exists (select 1 from public.categories where id in (v_a, v_b)),
    'its categories are gone, not left orphaned');
  perform test_assert(exists (select 1 from public.categories where id = v_safe),
    'a category in another section stays');
  perform test_assert(exists (select 1 from public.questions where category_id = v_safe),
    'with its questions');
  perform test_assert(jsonb_array_length(r -> 'media') = 2
                      and not (r -> 'media' ? 'https://cdn.test/c.jpg'),
    'media list names only the deleted section''s files');

  -- An empty section deletes cleanly too.
  r := public.admin_delete_section(public.admin_create_section('فاضي', true) ->> 'id');
  perform test_assert((r ->> 'categories')::int = 0 and (r ->> 'questions')::int = 0,
    'an empty section deletes with nothing to report');
end
$$;

\echo
\echo '-- the helper stays internal ----------------------------'

do $$
begin
  perform test_assert(
    not has_function_privilege('authenticated', 'public.admin_media_only_in(uuid[])', 'execute'),
    'clients cannot call the media helper directly');
  perform test_assert(
    has_function_privilege('authenticated', 'public.admin_delete_category(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.admin_delete_category(uuid)', 'execute'),
    'signed-in users may call delete (it checks admin itself); anon may not');
end
$$;
