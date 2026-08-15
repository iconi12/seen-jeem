-- ============================================================
-- Tests for the admin authoring surface: classes, categories,
-- publishing, and CSV import by points.
-- ============================================================

\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

\echo ''
\echo '── admin gate on the new functions ─────────────────────'

do $$
begin
  update public.profiles set is_admin = false
   where id = '11111111-1111-1111-1111-111111111111';

  begin
    perform public.admin_create_section('قسم', true);
    raise exception 'FAIL  non-admin created a class';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin cannot create a class';
  end;

  begin
    perform public.admin_create_category('فئة', null, null, true);
    raise exception 'FAIL  non-admin created a category';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin cannot create a category';
  end;

  perform test_assert(public.admin_list_content() is null,
    'admin_list_content returns nothing to a non-admin');

  update public.profiles set is_admin = true
   where id = '11111111-1111-1111-1111-111111111111';
end
$$;

\echo ''
\echo '── creating a class ────────────────────────────────────'

do $$
declare a jsonb; b jsonb;
begin
  a := public.admin_create_section('ثقافة عامة', true);
  perform test_assert((a ->> 'id') is not null, 'a class gets an id');
  perform test_assert((a ->> 'title_ar') = 'ثقافة عامة', 'the title is stored');
  perform test_assert((a ->> 'is_published')::boolean, 'published as requested');

  -- Arabic has no useful ASCII slug, so ids must not collide on empty.
  b := public.admin_create_section('ثقافة عامة', false);
  perform test_assert((b ->> 'id') <> (a ->> 'id'),
    'a second class with the same Arabic name gets a distinct id');
  perform test_assert(not (b ->> 'is_published')::boolean, 'can be created unpublished');
end
$$;

do $$
begin
  begin
    perform public.admin_create_section('   ', true);
    raise exception 'FAIL  a blank title should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  blank class title rejected';
  end;
end
$$;

\echo ''
\echo '── creating a category ─────────────────────────────────'

do $$
declare v_sec text; v_cat jsonb; v_cat2 jsonb;
begin
  select id into v_sec from public.category_sections where title_ar = 'ثقافة عامة' limit 1;

  v_cat := public.admin_create_category('مطبخ', v_sec, null, true);
  perform test_assert((v_cat ->> 'id') is not null, 'a category gets an id');
  perform test_assert((v_cat ->> 'letter_ar') = 'م',
    'the monogram defaults to the first letter of the name');
  perform test_assert(
    (select section_id from public.categories where id = (v_cat ->> 'id')::uuid) = v_sec,
    'the category is filed under the class');

  v_cat2 := public.admin_create_category('مطبخ', v_sec, 'ط', true);
  perform test_assert((v_cat2 ->> 'slug') <> (v_cat ->> 'slug'),
    'a duplicate name still gets a unique slug');
  perform test_assert((v_cat2 ->> 'letter_ar') = 'ط', 'an explicit monogram is kept');
end
$$;

do $$
begin
  begin
    perform public.admin_create_category('فئة', 'no-such-class', null, true);
    raise exception 'FAIL  unknown class should be rejected';
  exception when sqlstate '22023' then
    raise notice '  PASS  unknown class rejected';
  end;
end
$$;

\echo ''
\echo '── importing questions by POINTS ───────────────────────'

do $$
declare v_cat uuid; v_res jsonb;
begin
  select (public.admin_create_category('اختبار الاستيراد', null, 'خ', true) ->> 'id')::uuid
    into v_cat;
  perform set_config('test.import_cat', v_cat::text, false);

  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 100, 'text_ar', 'سؤال مئة',  'answer_ar', 'ج١'),
    jsonb_build_object('category_id', v_cat, 'points', 300, 'text_ar', 'سؤال ثلاثمئة','answer_ar', 'ج٢'),
    jsonb_build_object('category_id', v_cat, 'points', 500, 'text_ar', 'سؤال خمسمئة', 'answer_ar', 'ج٣')
  )) t;

  perform test_assert(
    (select bool_and(x ->> 'outcome' = 'inserted') from jsonb_array_elements(v_res) x),
    'all three point values import');

  perform test_assert(
    (select level from public.questions where category_id = v_cat and text_ar = 'سؤال مئة') = 1,
    '100 points maps to level 1');
  perform test_assert(
    (select level from public.questions where category_id = v_cat and text_ar = 'سؤال ثلاثمئة') = 2,
    '300 points maps to level 2');
  perform test_assert(
    (select level from public.questions where category_id = v_cat and text_ar = 'سؤال خمسمئة') = 3,
    '500 points maps to level 3');

  -- The board derives points back from the level; the round trip must hold.
  perform test_assert(
    (select bool_and(public.level_points(level) = v.points)
       from public.questions q
       join (values ('سؤال مئة', 100::smallint), ('سؤال ثلاثمئة', 300::smallint),
                    ('سؤال خمسمئة', 500::smallint)) as v(t, points) on v.t = q.text_ar
      where q.category_id = v_cat),
    'points survive the round trip through level');
end
$$;

do $$
declare v_cat uuid; v_res jsonb;
begin
  v_cat := current_setting('test.import_cat')::uuid;

  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_id', v_cat, 'points', 250, 'text_ar', 'س', 'answer_ar', 'ج'),
    jsonb_build_object('category_id', v_cat, 'points', 'abc', 'text_ar', 'س', 'answer_ar', 'ج'),
    jsonb_build_object('category_id', '00000000-0000-0000-0000-000000000000',
                       'points', 100, 'text_ar', 'س', 'answer_ar', 'ج'),
    jsonb_build_object('category_id', v_cat, 'points', 100, 'text_ar', '  ', 'answer_ar', 'ج')
  )) t;

  perform test_assert(
    (select count(*) from jsonb_array_elements(v_res) x where x ->> 'outcome' = 'error') = 4,
    'malformed rows are all reported as errors');
  perform test_assert(
    (select v_res -> 0 ->> 'detail') like 'points must be%', 'an off-scale point value is named');
  perform test_assert(
    (select v_res -> 2 ->> 'detail') = 'unknown category', 'an unknown category id is named');
end
$$;

-- The CLI still imports by slug and level; both paths must keep working.
do $$
declare v_res jsonb;
begin
  select jsonb_agg(to_jsonb(t)) into v_res
  from public.admin_import_questions(jsonb_build_array(
    jsonb_build_object('category_slug', 'his', 'level', 2,
                       'text_ar', 'سؤال بالمستوى', 'answer_ar', 'ج')
  )) t;
  perform test_assert((v_res -> 0 ->> 'outcome') = 'inserted',
    'importing by slug and level still works');
  perform test_assert(
    (select level from public.questions where text_ar = 'سؤال بالمستوى') = 2,
    'the level is honoured when no points are given');
end
$$;

\echo ''
\echo '── publishing hides a class from players ───────────────'

do $$
declare v_sec text; v_cat jsonb; v_slug text;
begin
  v_sec := (public.admin_create_section('قسم مخفي', true) ->> 'id');
  v_cat := public.admin_create_category('فئة مخفية', v_sec, 'ف', true);
  v_slug := v_cat ->> 'slug';

  -- Stock it so it would otherwise be playable and listed.
  perform public.admin_import_questions((
    select jsonb_agg(jsonb_build_object(
      'category_id', (v_cat ->> 'id')::uuid,
      'points', p.points,
      'text_ar', format('سؤال %s-%s', p.points, n.i),
      'answer_ar', 'ج'))
    from (values (100), (300), (500)) as p(points)
    cross join generate_series(1, 2) as n(i)
  ));

  perform test_assert(
    exists (select 1 from public.list_categories() where slug = v_slug),
    'a published class shows its categories to players');

  update public.category_sections set is_published = false where id = v_sec;

  perform test_assert(
    not exists (select 1 from public.list_categories() where slug = v_slug),
    'unpublishing the class hides its categories from players');

  perform test_assert(
    (select count(*) from jsonb_array_elements(public.admin_list_content()) s
      where s ->> 'id' = v_sec) = 1,
    'but an admin still sees the class');
end
$$;

-- list_categories reports playability rather than filtering on it: the
-- setup screen needs to know a category exists but is under-stocked.
select test_assert(
  exists (select 1 from public.list_categories()
           where slug like 'cat-%' and not is_playable),
  'an under-stocked new category is listed but flagged unplayable');

\echo ''
\echo '── admin_list_content shape ────────────────────────────'

select test_assert(
  jsonb_typeof(public.admin_list_content()) = 'array',
  'admin_list_content returns an array of classes');

select test_assert(
  (select bool_and((s -> 'categories') is not null)
     from jsonb_array_elements(public.admin_list_content()) s),
  'every class carries its categories');

select test_assert(
  (select bool_and((c ->> 'games') is not null)
     from jsonb_array_elements(public.admin_list_content()) s
     cross join lateral jsonb_array_elements(s -> 'categories') c),
  'every category reports how many games it can serve');

\echo ''
\echo 'ADMIN CHECKS PASSED'
