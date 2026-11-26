-- ============================================================
-- العيّنات — the free demo, carved out of the paid content.
--
--   supabase/test/run.sh
--
-- Two properties carry the whole feature and everything else here is
-- scaffolding for them:
--
--   1. A paid board never contains a sample, no matter how many times the
--      game is bought — and a category that gave a sample can still build
--      one.
--   2. Two different accounts get the IDENTICAL free game. If they do not,
--      the free tier is an unmetered subscription for anyone willing to
--      sign up twice.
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

create table if not exists sm_ctx (k text primary key, v text);
truncate sm_ctx;

-- ── A known state ───────────────────────────────────────────

-- حروف is cleared wholesale, exactly as huroof.test.sql does: the sample
-- formula is counted per letter, and a seed question left behind under ا
-- turns "a letter with eight" into "a letter with twenty-three" and makes
-- the arithmetic look wrong when it is the fixture that is wrong.
delete from public.seen_questions
 where question_id in (select id from public.questions where game = 'huroof');
delete from public.free_plays;
delete from public.huroof_rooms;
delete from public.games where game = 'huroof';
delete from public.questions where game = 'huroof';

delete from public.seen_questions
 where question_id in (select id from public.questions where text_ar like 'عيّنة%');
delete from public.questions where text_ar like 'عيّنة%';
delete from public.categories where slug like 'sm-%';

-- Seed categories may have been sealed by an earlier run of this file.
-- Re-sealing is a no-op by design, so the counts below have to start from
-- a table where nothing is marked.
update public.questions set is_sample = false where is_sample;

-- Two accounts. The second one is the whole point of test 2.
insert into auth.users (id, email)
values ('22222222-2222-2222-2222-222222222222', 'two@test.local')
on conflict (id) do nothing;

insert into public.profiles (id, display_name, is_admin)
values ('22222222-2222-2222-2222-222222222222', 'الثاني', false)
on conflict (id) do nothing;

insert into public.entitlements (user_id, plan, status)
values ('22222222-2222-2222-2222-222222222222', 'free', 'active')
on conflict (user_id) do update set plan = 'free';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true
 where id = '11111111-1111-1111-1111-111111111111';

\echo
\echo '-- a category has to be able to afford a sample ----------'

-- Six questions, 2/2/2: exactly one board and not one to spare. This is the
-- shape the admin panel accepts today and reports «تكفي ١ مباراة» for.
-- Taking two per level out of it would leave the paid game with nothing —
-- and it would not fail at upload, it would fail months later in front of
-- somebody who had paid.
do $$
declare
  v_cat uuid;
  v_n   integer;
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('sm-thin', 'عيّنة ضيّقة', 'ض', true) returning id into v_cat;

  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, lv, format('عيّنة ضيّقة %s-%s', lv, k), format('جواب %s-%s', lv, k)
  from generate_series(1, 3) lv, generate_series(1, 2) k;

  v_n := public.admin_seal_samples(v_cat);
  perform test_assert(v_n = 0, 'a 2/2/2 category is left alone — it cannot spare two');
  perform test_assert(
    (select count(*) from public.questions
      where category_id = v_cat and is_sample) = 0,
    'and carries no sample at all');
  insert into sm_ctx values ('thin', v_cat::text);
end $$;

-- One level short is the whole category short: a board needs all three.
do $$
declare v_cat uuid; v_n integer;
begin
  insert into public.categories (slug, name_ar, letter_ar, is_active)
  values ('sm-lop', 'عيّنة مائلة', 'م', true) returning id into v_cat;

  -- 4 / 4 / 2 — the 500s cannot spare a pair.
  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, 1, format('عيّنة مائلة 1-%s', k), format('ج %s', k) from generate_series(1,4) k;
  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, 2, format('عيّنة مائلة 2-%s', k), format('ج %s', k) from generate_series(1,4) k;
  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, 3, format('عيّنة مائلة 3-%s', k), format('ج %s', k) from generate_series(1,2) k;

  v_n := public.admin_seal_samples(v_cat);
  perform test_assert(v_n = 0, 'one thin level is enough to refuse the whole category');
end $$;

\echo
\echo '-- a category that can afford one gives exactly six ------'

do $$
declare
  v_cat uuid;
  v_n   integer;
  v_lv  integer;
begin
  for v_lv in 1 .. 6 loop
    insert into public.categories (slug, name_ar, letter_ar, is_active)
    values (format('sm-rich%s', v_lv), format('عيّنة وافرة %s', v_lv), 'و', true)
    returning id into v_cat;

    -- Twelve: four at every level, which is the affordability floor.
    insert into public.questions (category_id, level, text_ar, answer_ar)
    select v_cat, lv, format('عيّنة وافرة %s-%s-%s', v_lv, lv, k), format('جواب %s-%s-%s', v_lv, lv, k)
    from generate_series(1, 3) lv, generate_series(1, 4) k;

    insert into sm_ctx values (format('rich%s', v_lv), v_cat::text);
  end loop;

  -- Sealed in one sweep, as the nightly/backfill call would do. The seed
  -- categories get sealed alongside them, so the count that proves the rule
  -- is the one over these six.
  perform public.admin_seal_samples();

  select count(*) into v_n
    from public.questions q
    join public.categories c on c.id = q.category_id
   where c.slug like 'sm-rich%' and q.is_sample;
  perform test_assert(v_n = 36, format('six affordable categories yield 36 samples (got %s)', v_n));
end $$;

do $$
declare v_bad integer;
begin
  select count(*) into v_bad
  from (
    select category_id, level, count(*) n
    from public.questions
    where is_sample and game = 'seen-jeem'
    group by 1, 2
  ) x where x.n <> 2;
  perform test_assert(v_bad = 0, 'every sealed level holds exactly two — never three, never one');

  -- The property the affordability rule exists to protect.
  select count(*) into v_bad
  from (
    select q.category_id, q.level, count(*) n
    from public.questions q
    where q.is_active and q.game = 'seen-jeem' and not q.is_sample
      and exists (select 1 from public.questions s
                   where s.category_id = q.category_id and s.is_sample)
    group by 1, 2
  ) x where x.n < 2;
  perform test_assert(v_bad = 0,
    'and every sealed category still has two spare per level for the paid board');
end $$;

\echo
\echo '-- sealing twice does not re-roll ------------------------'

-- The admin panel uploads in batches of two hundred and the seal is called
-- after the last one. A second call — a re-upload to fix a typo, or the same
-- apply file run twice — must not hand a different demo to players who have
-- already seen one.
do $$
declare
  v_before text;
  v_after  text;
  v_n      integer;
begin
  select string_agg(id::text, ',' order by id) into v_before
    from public.questions where is_sample and game = 'seen-jeem';

  v_n := public.admin_seal_samples();
  perform test_assert(v_n = 0, 'a second seal marks nothing');

  select string_agg(id::text, ',' order by id) into v_after
    from public.questions where is_sample and game = 'seen-jeem';
  perform test_assert(v_before = v_after, 'and the sample is the same one, question for question');
end $$;

-- Adding questions later must not move a demo that is already out there.
do $$
declare v_cat uuid; v_before text; v_after text;
begin
  v_cat := (select v::uuid from sm_ctx where k = 'rich1');
  select string_agg(id::text, ',' order by id) into v_before
    from public.questions where category_id = v_cat and is_sample;

  insert into public.questions (category_id, level, text_ar, answer_ar)
  select v_cat, lv, format('عيّنة وافرة لاحقة %s-%s', lv, k), format('جواب لاحق %s-%s', lv, k)
  from generate_series(1, 3) lv, generate_series(1, 5) k;
  perform public.admin_seal_samples(v_cat);

  select string_agg(id::text, ',' order by id) into v_after
    from public.questions where category_id = v_cat and is_sample;
  perform test_assert(v_before = v_after,
    'topping a category up months later leaves its sample exactly where it was');
end $$;

\echo
\echo '-- the paid board never sees a sample --------------------'

do $$
declare
  v_ids   uuid[];
  v_cells integer;
  v_leak  integer;
  i       integer;
begin
  select array_agg(v::uuid order by k) into v_ids from sm_ctx where k like 'rich%';

  -- Bought many times over: the entitlement is irrelevant to the filter, and
  -- this is the "حتى لو شراء اللعبه الف مره" case stated plainly.
  insert into public.entitlements (user_id, plan, status, games_remaining)
  values ('11111111-1111-1111-1111-111111111111', 'free', 'active', 1000)
  on conflict (user_id) do update set games_remaining = 1000;

  for i in 1 .. 5 loop
    select count(*), count(*) filter (where b.question_id in
             (select id from public.questions where is_sample))
      into v_cells, v_leak
    from public.build_board(v_ids) b;

    perform test_assert(v_cells = 36, format('paid deal %s is a full board', i));
    perform test_assert(v_leak = 0, format('paid deal %s contains no sample', i));
  end loop;
end $$;

\echo
\echo '-- the free board is nothing but samples -----------------'

do $$
declare
  v_ids  uuid[];
  v_n    integer;
  v_paid integer;
begin
  select array_agg(v::uuid order by k) into v_ids from sm_ctx where k like 'rich%';

  select count(*), count(*) filter (where b.question_id in
           (select id from public.questions where not is_sample))
    into v_n, v_paid
  from public.build_board(v_ids, true) b;

  perform test_assert(v_n = 36, 'the free board is a full 36 cells');
  perform test_assert(v_paid = 0, 'and not one of them is paid content');
end $$;

-- A category with no sample must be refused BY NAME, and it must never have
-- been offered in the first place.
do $$
declare
  v_ids uuid[];
  v_ok  boolean := false;
begin
  select array_agg(v::uuid) into v_ids
  from (select v from sm_ctx where k like 'rich%' order by k limit 5) x;
  v_ids := v_ids || (select v::uuid from sm_ctx where k = 'thin');

  begin
    perform count(*) from public.build_board(v_ids, true);
  exception when others then
    v_ok := sqlerrm like 'category_has_no_sample%';
  end;
  perform test_assert(v_ok, 'a category with no sample is refused by name, not by a short board');

  perform test_assert(
    not exists (
      select 1 from public.list_categories(true) lc
      where lc.id = (select v::uuid from sm_ctx where k = 'thin') and lc.is_playable),
    'and the free picker never offered it');
  perform test_assert(
    (select lc.is_playable from public.list_categories(false) lc
      where lc.id = (select v::uuid from sm_ctx where k = 'thin')),
    'while the paid picker still offers it — it is a perfectly good paid category');
end $$;

\echo
\echo '-- one free game, and the same one for everybody ---------'

do $$
declare
  v_ids uuid[];
  v_out jsonb;
  v_ok  boolean := false;
  v_rem integer;
begin
  select array_agg(v::uuid order by k) into v_ids from sm_ctx where k like 'rich%';

  update public.entitlements set games_remaining = 7
   where user_id = '11111111-1111-1111-1111-111111111111';

  v_out := public.create_game(v_ids, 'أ', 'ب', '{}'::jsonb, true);
  perform test_assert(v_out ? 'game_id', 'the free game starts');

  -- The trigger charges every game row. A demo that quietly ate a purchased
  -- credit would be worse than no demo.
  select games_remaining into v_rem from public.entitlements
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform test_assert(v_rem = 7, format('and costs no purchased game (%s left)', v_rem));

  perform test_assert(
    (select is_free from public.games where id = (v_out ->> 'game_id')::uuid),
    'the game row remembers it was the free one');

  insert into sm_ctx values ('freegame', v_out ->> 'game_id');

  begin
    perform public.create_game(v_ids, 'أ', 'ب', '{}'::jsonb, true);
  exception when others then
    v_ok := sqlerrm like 'free_play_used%';
  end;
  perform test_assert(v_ok, 'a second free game is refused');

  select games_remaining into v_rem from public.entitlements
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform test_assert(v_rem = 7,
    'and the refusal did not cost a purchased game on its way out');
end $$;

-- The hole this closes: games_insert_own lets a client insert its own game
-- row straight through PostgREST. If the trigger only READ is_free, setting
-- the flag by hand would be free games forever.
do $$
declare
  v_ok  boolean := false;
  v_ids uuid[];
begin
  select array_agg(v::uuid order by k) into v_ids from sm_ctx where k like 'rich%';
  begin
    -- Shaped exactly like the one create_game writes, so it clears the
    -- table's own CHECK constraints and actually reaches the trigger.
    insert into public.games (host_id, category_ids, is_free)
    values ('11111111-1111-1111-1111-111111111111', v_ids, true);
  exception when others then
    v_ok := sqlerrm like 'free_play_used%';
  end;
  perform test_assert(v_ok,
    'and a hand-rolled insert claiming to be free is refused the same way');
end $$;

-- THE ONE THAT MATTERS. A new account must get the same game, or the free
-- tier is worth exactly as much as a second email address.
do $$
declare
  v_ids  uuid[];
  v_one  text;
  v_two  text;
begin
  select array_agg(v::uuid order by k) into v_ids from sm_ctx where k like 'rich%';

  select string_agg(b.question_id::text, ',' order by b.column_index, b.row_index)
    into v_one
  from public.build_board(v_ids, true) b;

  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  select string_agg(b.question_id::text, ',' order by b.column_index, b.row_index)
    into v_two
  from public.build_board(v_ids, true) b;

  perform test_assert(v_one = v_two,
    'a brand-new account gets the identical free board, cell for cell');

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

\echo
\echo '-- the demo does not spend the player''s history ----------'

do $$
declare
  v_q    uuid;
  v_game uuid;
begin
  v_game := (select v::uuid from sm_ctx where k = 'freegame');
  v_q    := (select id from public.questions where is_sample and game = 'seen-jeem' limit 1);

  perform public.mark_question_seen(v_q, v_game);
  perform test_assert(
    not exists (select 1 from public.seen_questions
                 where question_id = v_q
                   and user_id = '11111111-1111-1111-1111-111111111111'),
    'revealing a demo question records nothing — a buyer''s first board is still fresh');
end $$;

\echo
\echo '-- حروف: the sample formula -----------------------------'

-- min(10, total − 10): the paid deal always keeps a full ten-candidate
-- shortlist, and a thin letter gives a partial sample rather than none.
do $$
declare
  v_n     integer;
  v_cases integer[] := array[8, 10, 15, 20, 30];
  v_want  integer[] := array[0,  0,  5, 10, 10];
  i       integer;
  v_let   text[] := array['ا', 'ب', 'ت', 'ج', 'ح'];
begin
  for i in 1 .. array_length(v_cases, 1) loop
    insert into public.questions (game, text_ar, answer_ar, is_active)
    select 'huroof',
           format('حرف عيّنة %s رقم %s', v_let[i], k),
           v_let[i] || format('جواب%s', k),
           true
    from generate_series(1, v_cases[i]) k;
  end loop;

  v_n := public.admin_seal_huroof_samples();

  for i in 1 .. array_length(v_cases, 1) loop
    select count(*) filter (where is_sample) into v_n
      from public.questions
     where game = 'huroof' and is_active and answer_letter = v_let[i];
    perform test_assert(v_n = v_want[i],
      format('%s letter with %s questions gives %s samples (got %s)',
             v_let[i], v_cases[i], v_want[i], v_n));
  end loop;
end $$;

do $$
declare v_bad integer;
begin
  select count(*) into v_bad
  from (
    select answer_letter, count(*) filter (where not is_sample) n
    from public.questions
    where game = 'huroof' and is_active
    group by 1
    having count(*) >= 10
  ) x where x.n < 10;
  perform test_assert(v_bad = 0,
    'no letter was left with fewer than ten for the paid deal');
end $$;

-- Top-up, never re-roll: letters accumulate questions across uploads.
do $$
declare v_before uuid[]; v_lost integer; v_n integer;
begin
  select array_agg(id) into v_before
    from public.questions where game = 'huroof' and is_sample and answer_letter = 'ت';

  insert into public.questions (game, text_ar, answer_ar, is_active)
  select 'huroof', format('حرف عيّنة ت لاحق %s', k), format('تجواب لاحق%s', k), true
  from generate_series(1, 20) k;

  v_n := public.admin_seal_huroof_samples();

  -- Containment, not equality: the set GREW, and what matters is that not
  -- one of the five a player may already have seen was dropped from it.
  select count(*) into v_lost
    from unnest(v_before) as u(id)
   where not exists (select 1 from public.questions q
                      where q.id = u.id and q.is_sample);

  perform test_assert(v_lost = 0,
    'a later upload adds to the letter''s sample and never moves what was there');
  perform test_assert(
    (select count(*) from public.questions
      where game = 'huroof' and is_sample and answer_letter = 'ت') = 10,
    'and tops it up to the full ten now that the letter can afford it');
end $$;

\echo
\echo '-- حروف: the free deal ----------------------------------'

do $$
declare
  v_n integer;
begin
  -- Every letter, stocked well enough to give a full sample, so the free
  -- board has 25 hexagons to fill.
  insert into public.questions (game, text_ar, answer_ar, is_active)
  select 'huroof',
         format('حرف عيّنة %s شامل %s', l.letter, k),
         l.letter || format('شامل%s', k),
         true
  from unnest(public.huroof_letters()) as l(letter), generate_series(1, 22) k
  where not exists (
    select 1 from public.questions q
    where q.game = 'huroof' and q.is_active and q.answer_letter = l.letter
    group by q.answer_letter having count(*) >= 20);

  v_n := public.admin_seal_huroof_samples();
  perform test_assert(
    (select count(distinct answer_letter) from public.questions
      where game = 'huroof' and is_active and is_sample) >= public.huroof_hex_count(),
    'enough letters carry a sample to fill a board');
end $$;

do $$
declare
  v_one jsonb;
  v_two jsonb;
  v_leak integer;
begin
  -- All of them: the free game is one per account across both games.
  delete from public.free_plays;

  v_one := public.huroof_start('AAAAA2', 'TOKENTOKENTOKENTOKEN22', 'أ', 'ب', 10::smallint, true);
  perform test_assert(v_one ? 'game_id', 'the free حروف game starts');
  perform test_assert((v_one ->> 'is_free')::boolean, 'and says so in its answer');

  select count(*) into v_leak
  from public.games g,
       jsonb_array_elements(g.board) hex,
       jsonb_array_elements_text(hex -> 'question_ids') qid
  join public.questions q on q.id = qid::uuid
  where g.id = (v_one ->> 'game_id')::uuid and not q.is_sample;
  perform test_assert(v_leak = 0, 'every question on the free board is a sample');

  -- Same account, second free حروف game: refused.
  declare v_ok boolean := false;
  begin
    begin
      perform public.huroof_start('AAAAA3', 'TOKENTOKENTOKENTOKEN33', 'أ', 'ب', 10::smallint, true);
    exception when others then
      v_ok := sqlerrm like 'free_play_used%';
    end;
    perform test_assert(v_ok, 'a second free حروف game is refused');
  end;

  -- A different account: the SAME board, hexagon for hexagon.
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  v_two := public.huroof_start('BBBBB2', 'TOKENTOKENTOKENTOKEN44', 'أ', 'ب', 10::smallint, true);

  perform test_assert(
    (select g1.board = g2.board
       from public.games g1, public.games g2
      where g1.id = (v_one ->> 'game_id')::uuid
        and g2.id = (v_two ->> 'game_id')::uuid),
    'and a second account gets the identical board — letters, order and questions');

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

-- The paid deal, over and over, must never touch a sample.
do $$
declare
  v_out  jsonb;
  v_leak integer;
  i      integer;
  v_sfx  text[] := array['AB', 'CD', 'EF', 'GH', 'JK'];
begin
  delete from public.free_plays;
  update public.entitlements set games_remaining = 1000
   where user_id = '11111111-1111-1111-1111-111111111111';

  for i in 1 .. 5 loop
    -- Codes are [A-Z2-9]: no 0 and no 1, so the loop index cannot be
    -- spliced in as a digit.
    v_out := public.huroof_start(
      'PAID' || v_sfx[i], 'PAIDTOKENPAIDTOKENPAI' || v_sfx[i], 'أ', 'ب', 10::smallint, false);

    select count(*) into v_leak
    from public.games g,
         jsonb_array_elements(g.board) hex,
         jsonb_array_elements_text(hex -> 'question_ids') qid
    join public.questions q on q.id = qid::uuid
    where g.id = (v_out ->> 'game_id')::uuid and q.is_sample;

    perform test_assert(v_leak = 0, format('paid حروف deal %s contains no sample', i));
  end loop;
end $$;

\echo
\echo '-- حروف: the demo does not remember, and has no «التالي» --'

do $$
declare
  v_out  jsonb;
  v_tok  text := 'FREETOKENFREETOKENFREE9';
  v_ok   boolean := false;
  v_hex  smallint := 0;
begin
  delete from public.free_plays;
  delete from public.shown_questions
   where user_id = '11111111-1111-1111-1111-111111111111';

  v_out := public.huroof_start('CCCCC2', v_tok, 'أ', 'ب', 10::smallint, true);
  perform count(*) from public.huroof_host_cell(v_tok, v_hex);

  perform test_assert(
    not exists (select 1 from public.shown_questions
                 where user_id = '11111111-1111-1111-1111-111111111111'),
    'opening a hexagon in the demo records nothing as shown');

  begin
    perform count(*) from public.huroof_host_more(v_tok, v_hex, 10::smallint);
  exception when others then
    v_ok := sqlerrm like 'free_no_more_questions%';
  end;
  perform test_assert(v_ok,
    '«التالي» says there is no more rather than returning an empty list');
end $$;

-- And the paid path still records, which is what stops repeats.
do $$
declare
  v_out jsonb;
  v_tok text := 'PAIDTOKENPAIDTOKENPAIDX';
begin
  delete from public.shown_questions
   where user_id = '11111111-1111-1111-1111-111111111111';
  update public.entitlements set games_remaining = 1000
   where user_id = '11111111-1111-1111-1111-111111111111';

  v_out := public.huroof_start('DDDDD2', v_tok, 'أ', 'ب', 10::smallint, false);
  perform count(*) from public.huroof_host_cell(v_tok, 0::smallint);

  perform test_assert(
    (select count(*) from public.shown_questions
      where user_id = '11111111-1111-1111-1111-111111111111') = 10,
    'while a paid hexagon still records all ten — the repeat fix is untouched');
end $$;

\echo
\echo 'SAMPLE CHECKS PASSED'
