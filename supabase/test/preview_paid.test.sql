-- ============================================================
-- The «تجربة الفئة» question does not come up in a paid game.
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
values ('ffff6666-0000-0000-0000-00000000000a', 'preview-paid@test.local')
on conflict do nothing;

do $$
declare
  v_user   uuid := 'ffff6666-0000-0000-0000-00000000000a';
  v_cats   uuid[];
  v_cat    uuid;
  v_out    jsonb;
  v_before integer;
  v_leak   integer := 0;
  v_free   integer;
  i        integer;
begin
  -- Six fresh categories, four questions per level: enough to give one
  -- up as the preview and still fill a board.
  for i in 1 .. 6 loop
    insert into public.categories (slug, name_ar, letter_ar, is_active)
    values (format('pvpaid-%s', i), format('تجربة مدفوعة %s', i), 'ت', true)
    on conflict (slug) do update set is_active = true
    returning id into v_cat;
    v_cats := v_cats || v_cat;

    delete from public.questions where category_id = v_cat;
    insert into public.questions (category_id, level, text_ar, answer_ar)
    select v_cat, lv, format('سؤال %s-%s-%s', i, lv, k), format('جواب %s', k)
      from generate_series(1, 3) lv, generate_series(1, 4) k;
    update public.categories set preview_question_id = null where id = v_cat;
  end loop;

  update public.app_settings set value = 'false'::jsonb where key = 'free_play';
  update public.game_config set is_free = false;
  update public.entitlements set games_remaining = 100, status = 'active', plan = 'paid'
   where user_id = v_user;
  perform set_config('test.user_id', v_user::text, false);

  select total_count into v_before
    from public.list_categories(false) where id = v_cats[1];
  perform test_assert(v_before = 12, 'with no preview chosen, all twelve questions count');

  for i in 1 .. 6 loop
    perform public.pick_category_preview(v_cats[i], true);
  end loop;
  perform test_assert(
    (select count(*) from public.categories
      where id = any (v_cats) and preview_question_id is not null) = 6,
    'every category has a preview question');

  perform test_assert(
    (select total_count from public.list_categories(false) where id = v_cats[1]) = 11,
    'the preview question is no longer counted in the paid picker');
  perform test_assert(
    (select bool_and(is_playable) from public.list_categories(false) where id = any (v_cats)),
    'and the categories are still playable without it');

  -- Dealt over and over: with four per level and two drawn, a question
  -- left in the pool would turn up within a few games.
  for i in 1 .. 12 loop
    v_out := public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb, false);
    select v_leak + count(*) into v_leak
      from jsonb_array_elements(v_out -> 'cells') c
      join public.categories pc on pc.preview_question_id = (c ->> 'question_id')::uuid;
  end loop;
  perform test_assert(v_leak = 0, 'twelve paid games never deal a preview question');
  perform test_assert(jsonb_array_length(v_out -> 'cells') = 36, 'and each board is full');

  -- A level left with one question besides the preview cannot fill its row.
  delete from public.questions q
   where q.category_id = v_cats[1]
     and q.level = (select level from public.questions
                     where id = (select preview_question_id from public.categories
                                  where id = v_cats[1]))
     and q.id not in (
       select id from public.questions x
        where x.category_id = v_cats[1] and x.level = q.level
          and x.id <> (select preview_question_id from public.categories where id = v_cats[1])
        order by x.id limit 1)
     and q.id <> (select preview_question_id from public.categories where id = v_cats[1]);
  perform test_assert(
    (select not is_playable from public.list_categories(false) where id = v_cats[1]),
    'a level with only the preview and one more is not offered as playable');

  -- The free picker is untouched by the preview.
  select total_count into v_free from public.list_categories(true) where id = v_cats[2];
  update public.questions set is_sample = true
   where id = (select preview_question_id from public.categories where id = v_cats[2]);
  perform test_assert(
    (select total_count from public.list_categories(true) where id = v_cats[2]) = v_free + 1,
    'a preview question that is a sample still counts in the free picker');

  -- Leave things as the other tests expect them.
  delete from public.games where host_id = v_user;
  delete from public.questions where category_id = any (v_cats);
  delete from public.categories where id = any (v_cats);
  update public.app_settings set value = 'true'::jsonb where key = 'free_play';
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

\echo
\echo 'PREVIEW-NOT-IN-PAID CHECKS PASSED'
