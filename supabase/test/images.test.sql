-- ============================================================
-- Pictures on questions and answers.
--
-- The failure this file is really guarding against is a silent one: a URL
-- that reaches the database and then never reaches the screen because one
-- projection in the middle forgot to carry the column. So every step of
-- the chain is checked separately — the column, build_board, board_from_ids,
-- create_game, replay_game, the importer, and the admin editor.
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
values ('33333333-3333-3333-3333-333333333333', 'img@test.local')
on conflict do nothing;

insert into public.entitlements (user_id, plan)
values ('33333333-3333-3333-3333-333333333333', 'free')
on conflict (user_id) do update set plan = 'free';

update public.profiles set is_admin = true
 where id = '33333333-3333-3333-3333-333333333333';

select set_config('test.user_id', '33333333-3333-3333-3333-333333333333', false);

\echo
\echo '-- the columns ------------------------------------------'

do $$
declare v_cat uuid; v_id uuid;
begin
  select id into v_cat from public.list_categories() where is_playable order by slug limit 1;

  insert into public.questions (category_id, level, text_ar, answer_ar,
                                image_url, answer_image_url)
  values (v_cat, 1, 'سؤال بصورة', 'إجابة بصورة',
          'https://example.com/q.png', 'https://example.com/a.png')
  returning id into v_id;

  perform test_assert(
    (select image_url from public.questions where id = v_id) = 'https://example.com/q.png',
    'a question keeps its picture');
  perform test_assert(
    (select answer_image_url from public.questions where id = v_id) = 'https://example.com/a.png',
    'and the answer keeps its own');

  -- Pictures are optional, and that has to stay true or every existing
  -- question in the bank becomes invalid.
  perform test_assert(
    (select count(*) from public.questions where image_url is null) > 0,
    'questions without a picture are still valid');

  begin
    update public.questions set image_url = 'http://example.com/q.png' where id = v_id;
    perform test_assert(false, 'an http URL is refused');
  exception when check_violation then
    perform test_assert(true, 'an http URL is refused — it would be blocked as mixed content');
  end;

  begin
    update public.questions set image_url = 'javascript:alert(1)' where id = v_id;
    perform test_assert(false, 'a non-https scheme is refused');
  exception when check_violation then
    perform test_assert(true, 'a non-https scheme is refused');
  end;

  begin
    update public.questions set image_url = 'https://example.com/a b.png' where id = v_id;
    perform test_assert(false, 'a URL with a space is refused');
  exception when check_violation then
    perform test_assert(true, 'a URL with a space is refused');
  end;

  delete from public.questions where id = v_id;
end $$;

\echo
\echo '-- the whole chain, board to replay ---------------------'

-- Give one category a picture on every question, so whichever two rows
-- build_board happens to deal are both carrying one.
do $$
declare v_cat uuid;
begin
  select id into v_cat from public.list_categories() where is_playable order by slug limit 1;
  update public.questions
     set image_url        = 'https://example.com/q-' || id || '.png',
         answer_image_url = 'https://example.com/a-' || id || '.png'
   where category_id = v_cat;
end $$;

do $$
declare
  v_cats uuid[];
  v_seen int;
  v_game jsonb;
  v_id   uuid;
  v_rep  jsonb;
begin
  -- Six *playable* categories: the seed keeps a few deliberately thin ones
  -- that build_board refuses, and by slug they sort first.
  select array_agg(id) into v_cats from (
    select id from public.list_categories() where is_playable order by slug limit 6
  ) t;

  -- build_board
  select count(*) into v_seen
  from public.build_board(v_cats)
  where image_url is not null and answer_image_url is not null;
  perform test_assert(v_seen = 6, 'build_board carries both pictures through');

  -- create_game → the jsonb the browser actually receives
  v_game := public.create_game(v_cats, 'أ', 'ب');
  v_id := (v_game ->> 'game_id')::uuid;
  perform test_assert(
    (select count(*) from jsonb_array_elements(v_game -> 'cells') c
      where c ->> 'image_url' is not null) = 6,
    'create_game hands the picture to the browser');
  perform test_assert(
    (select count(*) from jsonb_array_elements(v_game -> 'cells') c
      where c ->> 'answer_image_url' is not null) = 6,
    'and the answer picture with it');

  -- replay_game goes through board_from_ids, a different projection
  update public.games set status = 'finished', finished_at = now() where id = v_id;
  v_rep := public.replay_game(v_id);
  perform test_assert(
    (select count(*) from jsonb_array_elements(v_rep -> 'cells') c
      where c ->> 'image_url' is not null) = 6,
    'a replay carries the pictures too');

  -- A correction to the picture shows up in a replay, because the board
  -- stores ids and joins the question rather than copying its text.
  update public.questions
     set image_url = 'https://example.com/corrected.png'
   where id = ((v_rep -> 'cells' -> 0) ->> 'question_id')::uuid;
  v_rep := public.replay_game(v_id);
  perform test_assert(
    (select count(*) from jsonb_array_elements(v_rep -> 'cells') c
      where c ->> 'image_url' = 'https://example.com/corrected.png') = 1,
    'and a corrected picture reaches an old game');
end $$;

\echo
\echo '-- the importer ----------------------------------------'

do $$
declare
  v_slug text;
  rows   jsonb;
  r      record;
  got    jsonb := '{}'::jsonb;
begin
  select slug into v_slug from public.list_categories() where is_playable order by slug limit 1;

  rows := jsonb_build_array(
    jsonb_build_object('category_slug', v_slug, 'points', '100',
      'text_ar', 'سؤال مصوّر واحد', 'answer_ar', 'إجابة',
      'image_url', 'https://example.com/one.png',
      'answer_image_url', 'https://example.com/one-a.png'),
    jsonb_build_object('category_slug', v_slug, 'points', '100',
      'text_ar', 'سؤال بلا صورة', 'answer_ar', 'إجابة'),
    jsonb_build_object('category_slug', v_slug, 'points', '100',
      'text_ar', 'سؤال برابط خاطئ', 'answer_ar', 'إجابة',
      'image_url', 'http://example.com/bad.png')
  );

  for r in select * from public.admin_import_questions(rows) loop
    got := got || jsonb_build_object(r.row_index::text,
                    jsonb_build_array(r.outcome, r.detail));
  end loop;

  perform test_assert(got #>> '{1,0}' = 'inserted', 'a row with pictures imports');
  perform test_assert(
    (select image_url from public.questions where text_ar = 'سؤال مصوّر واحد')
      = 'https://example.com/one.png',
    'and the picture lands on the row');
  perform test_assert(got #>> '{2,0}' = 'inserted', 'a row without pictures still imports');
  perform test_assert(
    (select image_url from public.questions where text_ar = 'سؤال بلا صورة') is null,
    'and stores null rather than an empty string');
  perform test_assert(got #>> '{3,0}' = 'error', 'an http URL is refused by name');
  perform test_assert(got #>> '{3,1}' like '%https%', 'and the message says why');
end $$;

-- Re-importing the same question with a different picture must count as a
-- change. If images were left out of the comparison it would report
-- "unchanged" and quietly not write them.
do $$
declare v_slug text; r record;
begin
  select slug into v_slug from public.list_categories() where is_playable order by slug limit 1;

  for r in select * from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_slug', v_slug, 'points', '100',
      'text_ar', 'سؤال مصوّر واحد', 'answer_ar', 'إجابة',
      'image_url', 'https://example.com/changed.png',
      'answer_image_url', 'https://example.com/one-a.png')))
  loop
    perform test_assert(r.outcome = 'updated', 'changing only the picture counts as a change');
  end loop;

  perform test_assert(
    (select image_url from public.questions where text_ar = 'سؤال مصوّر واحد')
      = 'https://example.com/changed.png',
    'and the new picture is actually written');
end $$;

\echo
\echo '-- the admin editor ------------------------------------'

do $$
declare v_cat uuid; v_q uuid; n int;
begin
  select id into v_cat from public.list_categories() where is_playable order by slug limit 1;

  select count(*) into n from public.admin_list_questions(v_cat);
  perform test_assert(n > 0, 'the editor lists a category''s questions');

  perform test_assert(
    (select count(*) from public.admin_list_questions(v_cat)
      where image_url is not null) > 0,
    'and shows which of them already have a picture');

  select id into v_q from public.admin_list_questions(v_cat) limit 1;

  perform public.admin_set_question_images(
    v_q, 'https://example.com/set.png', 'https://example.com/set-a.png');
  perform test_assert(
    (select image_url from public.questions where id = v_q) = 'https://example.com/set.png',
    'setting a picture from the editor writes it');

  -- Clearing is a blank field, and must store null, not ''.
  perform public.admin_set_question_images(v_q, '', '   ');
  perform test_assert(
    (select image_url from public.questions where id = v_q) is null
      and (select answer_image_url from public.questions where id = v_q) is null,
    'and clearing it stores null, not an empty string');

  begin
    perform public.admin_set_question_images(v_q, 'not-a-url', null);
    perform test_assert(false, 'a bad URL is refused by name');
  exception when others then
    perform test_assert(sqlerrm like '%bad_image_url%', 'a bad URL is refused by name');
  end;
end $$;

do $$
begin
  update public.profiles set is_admin = false
   where id = '33333333-3333-3333-3333-333333333333';

  begin
    perform public.admin_list_questions(gen_random_uuid());
    perform test_assert(false, 'a non-admin cannot list questions');
  exception when sqlstate '42501' then
    perform test_assert(true, 'a non-admin cannot list questions');
  end;

  begin
    perform public.admin_set_question_images(gen_random_uuid(), null, null);
    perform test_assert(false, 'a non-admin cannot set pictures');
  exception when sqlstate '42501' then
    perform test_assert(true, 'a non-admin cannot set pictures');
  end;

  update public.profiles set is_admin = true
   where id = '33333333-3333-3333-3333-333333333333';
end $$;

\echo
\echo '-- the picture on the category itself -------------------'

do $$
declare v_cat uuid; v_slug text; v_cats uuid[]; v_game jsonb; v_id uuid;
begin
  select id, slug into v_cat, v_slug
  from public.list_categories() where is_playable order by slug limit 1;

  perform public.admin_set_category_image(v_cat, 'https://example.com/cat.png');

  -- The picker.
  perform test_assert(
    (select image_url from public.list_categories() where id = v_cat)
      = 'https://example.com/cat.png',
    'the picker gets the category picture');

  -- The board's own header, through both projections.
  select array_agg(id) into v_cats from (
    select id from public.list_categories() where is_playable order by slug limit 6
  ) t;

  perform test_assert(
    (select count(*) from public.build_board(v_cats)
      where category_id = v_cat and category_image_url = 'https://example.com/cat.png') = 6,
    'build_board carries it onto every cell of that category');

  v_game := public.create_game(v_cats, 'أ', 'ب');
  v_id := (v_game ->> 'game_id')::uuid;
  perform test_assert(
    (select count(*) from jsonb_array_elements(v_game -> 'cells') c
      where c ->> 'category_image_url' = 'https://example.com/cat.png') = 6,
    'and create_game hands it to the browser');

  update public.games set status = 'finished', finished_at = now() where id = v_id;
  perform test_assert(
    (select count(*) from jsonb_array_elements(public.replay_game(v_id) -> 'cells') c
      where c ->> 'category_image_url' = 'https://example.com/cat.png') = 6,
    'and a replay carries it too');

  -- The admin panel's own listing.
  perform test_assert(
    (select count(*) from jsonb_array_elements(public.admin_list_content()) sec,
            jsonb_array_elements(sec -> 'categories') cat
      where cat ->> 'id' = v_cat::text
        and cat ->> 'image_url' = 'https://example.com/cat.png') = 1,
    'and the admin listing shows it');

  -- Clearing.
  perform public.admin_set_category_image(v_cat, '   ');
  perform test_assert(
    (select image_url from public.categories where id = v_cat) is null,
    'clearing stores null, not an empty string');

  begin
    perform public.admin_set_category_image(v_cat, 'http://example.com/x.png');
    perform test_assert(false, 'an http category picture is refused');
  exception when others then
    perform test_assert(sqlerrm like '%bad_image_url%', 'an http category picture is refused');
  end;

  begin
    update public.categories set image_url = 'nope' where id = v_cat;
    perform test_assert(false, 'and the constraint catches a bad one written directly');
  exception when check_violation then
    perform test_assert(true, 'and the constraint catches a bad one written directly');
  end;
end $$;

do $$
declare v_cat uuid;
begin
  select id into v_cat from public.list_categories() where is_playable order by slug limit 1;
  update public.profiles set is_admin = false
   where id = '33333333-3333-3333-3333-333333333333';
  begin
    perform public.admin_set_category_image(v_cat, 'https://example.com/x.png');
    perform test_assert(false, 'a non-admin cannot set a category picture');
  exception when sqlstate '42501' then
    perform test_assert(true, 'a non-admin cannot set a category picture');
  end;
  update public.profiles set is_admin = true
   where id = '33333333-3333-3333-3333-333333333333';
end $$;

\echo
\echo '-- what the admin listing reports -----------------------'

-- One helper, because pulling a category row out of the nested listing
-- three times inline is how a copy-paste error becomes a passing test.
create or replace function test_admin_cat(p_section text, p_cat uuid)
returns jsonb language sql as $fn$
  select x
    from jsonb_array_elements(public.admin_list_content()) e(sec),
         lateral jsonb_array_elements(sec -> 'categories') c(x)
   where sec ->> 'id' = p_section
     and x ->> 'id' = p_cat::text;
$fn$;

do $$
declare v_cat uuid; v_sec text; v_row jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  v_sec := (public.admin_create_section('قسم الصور', true) ->> 'id');
  v_cat := (public.admin_create_category('فئة الصور', v_sec, 'ص', true) ->> 'id')::uuid;

  perform public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 100,
      'text_ar', 'س١', 'answer_ar', 'ج١', 'image_url', 'https://pics.test/1.png'),
    jsonb_build_object('category_id', v_cat, 'points', 100,
      'text_ar', 'س٢', 'answer_ar', 'ج٢'),
    -- An ANSWER picture with no question picture is a finished question,
    -- not half a job: it must not be counted as "pictured".
    jsonb_build_object('category_id', v_cat, 'points', 300,
      'text_ar', 'س٣', 'answer_ar', 'ج٣',
      'answer_image_url', 'https://pics.test/a.png')));

  v_row := test_admin_cat(v_sec, v_cat);

  perform test_assert(v_row is not null, 'the new category appears in the listing');
  perform test_assert((v_row ->> 'total')::int = 3, 'with all three questions counted');
  perform test_assert((v_row ->> 'pictured')::int = 1,
    'and exactly one of them counted as pictured');

  perform public.admin_set_question_images(
    (select id from public.questions where category_id = v_cat and text_ar = 'س٢'),
    'https://pics.test/2.png', '');

  v_row := test_admin_cat(v_sec, v_cat);
  perform test_assert((v_row ->> 'pictured')::int = 2,
    'adding a picture moves the count the admin table shows');
  perform test_assert(v_row ->> 'image_url' is null,
    'and the category cover is still empty');

  -- The category's own cover is a separate thing from its questions'.
  perform public.admin_set_category_image(v_cat, 'https://pics.test/cover.png');
  v_row := test_admin_cat(v_sec, v_cat);
  perform test_assert((v_row ->> 'image_url') = 'https://pics.test/cover.png',
    'setting the cover shows up in the same listing');
  perform test_assert((v_row ->> 'pictured')::int = 2,
    'without changing the question count');
end
$$;

-- Repeated prompts must come back in a stable order, or the list appears
-- to reshuffle itself every time a row is saved.
do $$
declare v_cat uuid; v_a text[]; v_b text[];
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  select id into v_cat from public.categories where name_ar = 'فئة الصور';

  perform public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 500, 'text_ar', 'من هذا؟', 'answer_ar', 'ب'),
    jsonb_build_object('category_id', v_cat, 'points', 500, 'text_ar', 'من هذا؟', 'answer_ar', 'أ'),
    jsonb_build_object('category_id', v_cat, 'points', 500, 'text_ar', 'من هذا؟', 'answer_ar', 'ت')));

  select array_agg(answer_ar) into v_a from (
    select answer_ar from public.admin_list_questions(v_cat) where text_ar = 'من هذا؟') s;
  select array_agg(answer_ar) into v_b from (
    select answer_ar from public.admin_list_questions(v_cat) where text_ar = 'من هذا؟') s;

  perform test_assert(v_a = v_b, 'the same prompt comes back in the same order twice');
  perform test_assert(v_a = array['أ', 'ب', 'ت'],
    'ordered by the answer, which is what tells them apart');
end
$$;

\echo
\echo 'IMAGE CHECKS PASSED'
