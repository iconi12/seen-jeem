-- ============================================================
-- أسئلة الفيديو — سين جيم.
--
--   supabase/test/run.sh
--
-- The clip lives in a bucket and the database holds its address. So what
-- is worth testing here is not playback — it is that the address survives
-- every hop between the spreadsheet and the screen, and that a bad one is
-- refused loudly rather than stored and discovered on a television.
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

create table if not exists vid_ctx (k text primary key, v text);
truncate vid_ctx;

delete from public.seen_questions
 where question_id in (select id from public.questions where text_ar like 'مقطع اختبار%');
delete from public.questions where text_ar like 'مقطع اختبار%';
delete from public.categories where slug like 'vid-%';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

\echo
\echo '-- the columns take a URL and refuse a non-URL -----------'

do $$
declare
  v_cat uuid;
  v_ok  boolean;
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('vid-a', 'مقاطع الاختبار', 'م', true) returning id into v_cat;
  insert into vid_ctx values ('cat', v_cat::text);

  insert into public.questions (category_id, level, text_ar, answer_ar,
                                video_url, video_poster_url)
  values (v_cat, 1, 'مقطع اختبار ١', 'جواب ١',
          'https://cdn.test/a.mp4', 'https://cdn.test/a.jpg');
  perform test_assert(true, 'an https clip and poster are stored');

  -- http, not https: the app is served over https, so the browser blocks
  -- the clip as mixed content and plays NOTHING — silently, with no error
  -- anyone in the room can see. Better refused at the door.
  v_ok := false;
  begin
    insert into public.questions (category_id, level, text_ar, answer_ar, video_url)
    values (v_cat, 1, 'مقطع اختبار http', 'جواب', 'http://cdn.test/b.mp4');
  exception when check_violation then
    v_ok := true;
  end;
  perform test_assert(v_ok, 'an http clip is refused by the constraint');

  v_ok := false;
  begin
    insert into public.questions (category_id, level, text_ar, answer_ar, video_url)
    values (v_cat, 1, 'مقطع اختبار مسافة', 'جواب', 'https://cdn.test/a b.mp4');
  exception when check_violation then
    v_ok := true;
  end;
  perform test_assert(v_ok, 'and so is one with a space in it');

  -- حروف has no video at all. Its rows must be able to exist without one.
  perform test_assert(
    (select count(*) from public.questions
      where game = 'huroof' and video_url is not null) = 0,
    'no حروف question carries a clip');
end $$;

\echo
\echo '-- the importer carries clips through -------------------'

do $$
declare
  v_cat  uuid := (select v::uuid from vid_ctx where k = 'cat');
  v_out  text;
begin
  select string_agg(outcome, ',') into v_out
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object(
      'category_id', v_cat, 'points', 300,
      'text_ar', 'مقطع اختبار مستورد', 'answer_ar', 'جواب مستورد',
      'video_url', 'https://cdn.test/imported.mp4',
      'video_poster_url', 'https://cdn.test/imported.jpg',
      'answer_video_url', 'https://cdn.test/imported-a.mp4',
      'answer_video_poster_url', 'https://cdn.test/imported-a.jpg')));

  perform test_assert(v_out = 'inserted', format('the row imports (%s)', v_out));
  perform test_assert(
    (select video_url from public.questions where text_ar = 'مقطع اختبار مستورد')
      = 'https://cdn.test/imported.mp4',
    'with its question clip');
  perform test_assert(
    (select answer_video_poster_url from public.questions
      where text_ar = 'مقطع اختبار مستورد') = 'https://cdn.test/imported-a.jpg',
    'and its answer poster');
end $$;

-- A bad URL must name ITSELF. Left to the CHECK it would abort the whole
-- batch with a constraint name and no row number, and a file of two
-- hundred questions would report one unreadable failure.
do $$
declare
  v_cat uuid := (select v::uuid from vid_ctx where k = 'cat');
  v_det text;
begin
  select detail into v_det
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 100,
      'text_ar', 'مقطع اختبار رابط سيئ', 'answer_ar', 'جواب',
      'video_url', 'ftp://cdn.test/x.mp4')));
  perform test_assert(v_det like '%video%',
    format('a bad clip URL is reported per row, naming video (%s)', v_det));

  -- And it says VIDEO, not image: «رابط الصورة غلط» about a clip sends the
  -- author hunting through the wrong column of a 200-row sheet.
  perform test_assert(v_det not like '%image%',
    'and does not blame the picture columns');
end $$;

-- A poster with nothing behind it is a still picture pretending to be a
-- video: the screen would draw a play control over something that cannot
-- play.
do $$
declare
  v_cat uuid := (select v::uuid from vid_ctx where k = 'cat');
  v_det text;
begin
  select detail into v_det
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 100,
      'text_ar', 'مقطع اختبار واجهة يتيمة', 'answer_ar', 'جواب',
      'video_poster_url', 'https://cdn.test/orphan.jpg')));
  perform test_assert(v_det like '%poster%',
    format('a poster with no clip is refused (%s)', v_det));
end $$;

-- Re-importing must UPDATE the clip, not report "unchanged" and keep the
-- old one. Swapping a clip is the most likely reason to re-upload at all.
do $$
declare
  v_cat uuid := (select v::uuid from vid_ctx where k = 'cat');
  v_out text;
begin
  select string_agg(outcome, ',') into v_out
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 300,
      'text_ar', 'مقطع اختبار مستورد', 'answer_ar', 'جواب مستورد',
      'video_url', 'https://cdn.test/replaced.mp4')));
  perform test_assert(v_out = 'updated', format('a swapped clip is an update (%s)', v_out));
  perform test_assert(
    (select video_url from public.questions where text_ar = 'مقطع اختبار مستورد')
      = 'https://cdn.test/replaced.mp4',
    'and the new address is what is stored');
  -- The columns it no longer mentions are cleared, matching how the
  -- pictures already behave: the sheet is the whole truth for a row.
  perform test_assert(
    (select video_poster_url from public.questions
      where text_ar = 'مقطع اختبار مستورد') is null,
    'and a column the sheet dropped is cleared, not left stale');
end $$;

\echo
\echo '-- the board hands the clip to the screen ----------------'

-- The whole point. A clip in the database that build_board does not return
-- is a video question that plays nothing, and nothing about the row looks
-- wrong.
do $$
declare
  v_ids   uuid[];
  v_cat   uuid;
  v_found integer;
  i       integer;
begin
  -- Six categories that can fill a board, with a clip on the first
  -- question of each.
  for i in 1 .. 6 loop
    insert into public.categories (slug, name_ar, letter_ar, is_active)
    values (format('vid-b%s', i), format('مقاطع %s', i), 'م', true)
    returning id into v_cat;

    insert into public.questions (category_id, level, text_ar, answer_ar)
    select v_cat, lv, format('مقطع اختبار %s-%s-%s', i, lv, k), format('جواب %s-%s-%s', i, lv, k)
    from generate_series(1, 3) lv, generate_series(1, 2) k;

    update public.questions
       set video_url        = format('https://cdn.test/board-%s.mp4', i),
           video_poster_url = format('https://cdn.test/board-%s.jpg', i),
           answer_video_url = format('https://cdn.test/board-%s-a.mp4', i)
     where category_id = v_cat and level = 1
       and text_ar = format('مقطع اختبار %s-1-1', i);

    v_ids := v_ids || v_cat;
  end loop;

  insert into public.entitlements (user_id, plan, status, games_remaining)
  values ('11111111-1111-1111-1111-111111111111', 'free', 'active', 100)
  on conflict (user_id) do update set games_remaining = 100;

  select count(*) into v_found
  from public.build_board(v_ids) b
  where b.video_url is not null;
  perform test_assert(v_found = 6,
    format('every clip on the board comes back with it (%s of 6)', v_found));

  select count(*) into v_found
  from public.build_board(v_ids) b
  where b.video_poster_url is not null and b.answer_video_url is not null;
  perform test_assert(v_found = 6, 'posters and answer clips too');

  -- The cells with no clip must come back with NULL, not with somebody
  -- else's — a join written slightly wrong would smear one clip over the
  -- whole column.
  select count(*) into v_found
  from public.build_board(v_ids) b
  where b.video_url is null;
  perform test_assert(v_found = 30, format('and the other 30 cells carry none (%s)', v_found));

  insert into vid_ctx values ('board', array_to_string(v_ids, ','));
end $$;

-- A replay deals the identical board through a DIFFERENT function. Left
-- out there, a rematch would quietly lose every clip.
do $$
declare
  v_ids   uuid[];
  v_out   jsonb;
  v_found integer;
begin
  select array_agg(x::uuid) into v_ids
  from unnest(string_to_array((select v from vid_ctx where k = 'board'), ',')) x;

  v_out := public.create_game(v_ids, 'أ', 'ب', '{}'::jsonb, false);

  select count(*) into v_found
  from public.board_from_ids(
    (select board_question_ids from public.games where id = (v_out ->> 'game_id')::uuid)) b
  where b.video_url is not null;
  perform test_assert(v_found = 6,
    format('a replayed board still carries its clips (%s of 6)', v_found));
end $$;

\echo
\echo '-- the free demo can carry a clip too -------------------'

-- Sample questions are the ones the most people ever see, so a video
-- sample is the shop window. It must work, and it must still be a sample.
do $$
declare
  v_cat uuid;
  v_n   integer;
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('vid-free', 'مقاطع مجانية', 'م', true) returning id into v_cat;

  insert into public.questions (category_id, level, text_ar, answer_ar, video_url)
  select v_cat, lv, format('مقطع اختبار مجاني %s-%s', lv, k), format('جواب %s-%s', lv, k),
         format('https://cdn.test/free-%s-%s.mp4', lv, k)
  from generate_series(1, 3) lv, generate_series(1, 4) k;

  perform public.admin_seal_samples(v_cat);

  select count(*) into v_n
    from public.questions
   where category_id = v_cat and is_sample and video_url is not null;
  perform test_assert(v_n = 6, format('a video category seals a normal sample (%s)', v_n));
end $$;

\echo
\echo 'VIDEO CHECKS PASSED'
