-- ============================================================
-- حروف — behaviour tests, run against a real Postgres.
--
--   supabase/test/run.sh
--
-- The room's ids are kept in a table rather than psql variables:
-- psql does not interpolate :vars inside dollar-quoted blocks, so a
-- DO block has to read them back out of SQL.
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

create table if not exists hf_ctx (k text primary key, v text);

-- Start from a known state so the file can be re-run against the same
-- database. Deleting the questions cascades their history rows.
delete from public.seen_questions
 where question_id in (select id from public.questions where game = 'huroof');
delete from public.huroof_rooms;
delete from public.games where game = 'huroof';
delete from public.questions where game = 'huroof';

\echo
\echo '-- the letter rule --------------------------------------'

do $$
declare
  cases text[][] := array[
    ['مراكش','م'], ['الرباط','ر'], ['الفلك','ف'],
    ['الف','ا'],   ['الله','ا'],   ['الذي','ا'],
    ['أسد','ا'],   ['إيران','ا'],  ['آدم','ا'], ['ءامن','ا'],
    ['الأردن','ا'],['ىسار','ي'],   ['ؤلئك','و'],
    ['الْقَاهِرَة','ق'], ['مـــصر','م'],
    ['المملكة العربية السعودية','م']
  ];
  i int;
begin
  for i in 1 .. array_length(cases, 1) loop
    perform test_assert(
      public.huroof_letter(cases[i][1]) = cases[i][2],
      format('%s -> %s', cases[i][1], cases[i][2]));
  end loop;
end $$;

-- ث ذ ظ are letters like any other. An earlier version left them off the
-- board, which made these answers impossible to store at all.
do $$
declare
  cases text[][] := array[
    ['ثعلب','ث'], ['الثلج','ث'], ['ذئب','ذ'], ['الذهب','ذ'],
    ['ظبي','ظ'],  ['الظلام','ظ']
  ];
  i int;
begin
  for i in 1 .. array_length(cases, 1) loop
    perform test_assert(
      public.huroof_letter(cases[i][1]) = cases[i][2],
      format('%s -> %s', cases[i][1], cases[i][2]));
  end loop;

  perform test_assert(
    array_length(public.huroof_letters(), 1) = 28,
    'the alphabet is 28 letters, none excluded');
  perform test_assert(
    public.huroof_hex_count() < array_length(public.huroof_letters(), 1),
    'and the board is smaller than it, so a few empty letters are survivable');
end $$;

do $$
declare bad text;
begin
  foreach bad in array array['Paris','12','','   ']
  loop
    perform test_assert(
      public.huroof_letter(bad) is null,
      format('refused: %s', coalesce(nullif(btrim(bad), ''), '(empty)')));
  end loop;
  perform test_assert(public.huroof_letter(null) is null, 'refused: null');
end $$;

\echo
\echo '-- the generated column ---------------------------------'

do $$
declare v_id uuid; v_letter text;
begin
  insert into public.questions (game, text_ar, answer_ar)
  values ('huroof', 'ما عاصمة المغرب؟', 'الرباط')
  returning id into v_id;

  select answer_letter into v_letter from public.questions where id = v_id;
  perform test_assert(v_letter = 'ر', 'the letter is derived, not supplied');

  update public.questions set answer_ar = 'مراكش' where id = v_id;
  select answer_letter into v_letter from public.questions where id = v_id;
  perform test_assert(v_letter = 'م', 'the letter follows a corrected answer');

  begin
    insert into public.questions (game, text_ar, answer_ar) values ('huroof', 'س', 'Paris');
    perform test_assert(false, 'a non-Arabic answer is refused');
  exception when check_violation then
    perform test_assert(true, 'a non-Arabic answer is refused');
  end;

  -- The regression, stated as a row that must survive.
  insert into public.questions (game, text_ar, answer_ar)
  values ('huroof', 'حيوان ماكر', 'ثعلب');
  perform test_assert(
    (select answer_letter from public.questions where text_ar = 'حيوان ماكر') = 'ث',
    'a ث answer is storable and lands on ث');
  delete from public.questions where text_ar = 'حيوان ماكر';

  begin
    insert into public.questions (game, text_ar, answer_ar, level)
    values ('huroof', 'س', 'مصر', 1);
    perform test_assert(false, 'a حروف row cannot carry a level');
  exception when check_violation then
    perform test_assert(true, 'a حروف row cannot carry a level');
  end;

  perform test_assert(
    (select count(*) from public.questions
      where game = 'seen-jeem' and answer_letter is not null) = 0,
    'سين جيم rows keep a null letter');

  delete from public.questions where id = v_id;
end $$;

\echo
\echo '-- a full bank -----------------------------------------'

do $$
declare l text; i int;
begin
  foreach l in array public.huroof_letters() loop
    for i in 1 .. 3 loop
      insert into public.questions (game, text_ar, answer_ar)
      values ('huroof', format('سؤال %s رقم %s', l, i), l || format('كلمة%s', i))
      on conflict do nothing;
    end loop;
  end loop;
  perform test_assert(
    (select count(*) from public.huroof_coverage()) = 28,
    'the coverage grid has a row for all 28 letters');
  perform test_assert(
    (select count(*) from public.huroof_coverage() where question_count = 0) = 0,
    'and the test bank covers every one of them');
end $$;

\echo
\echo '-- huroof_start ----------------------------------------'

-- Each psql file is its own session, so this file cannot rely on rows
-- another test created; it makes its own host.
insert into auth.users (id, email)
values ('11111111-1111-1111-1111-111111111111', 'a@test.local')
on conflict do nothing;

-- The host needs an entitlement, exactly as سين جيم does: حروف costs a
-- credit too, and goes through the same can_play() gate.
insert into public.entitlements (user_id, plan)
values ('11111111-1111-1111-1111-111111111111', 'free')
on conflict (user_id) do update set plan = 'free';

select set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

do $$
begin
  perform test_assert(
    public.can_play('11111111-1111-1111-1111-111111111111'),
    'حروف uses the same can_play() gate as سين جيم');
end $$;

do $$
declare r jsonb; v_game uuid;
begin
  r := public.huroof_start('ABCDEF', 'AAAAAAAAAAAAAAAAAAAAAA', 'النمور', 'الصقور');

  perform test_assert((r ->> 'game_id') is not null,      'returns a game id');
  perform test_assert(length(r ->> 'code') = 6,           'returns a 6-character room code');
  perform test_assert(length(r ->> 'host_token') >= 20,   'returns a long host token');
  perform test_assert(jsonb_array_length(r -> 'letters') = 25, 'returns 25 letters');
  perform test_assert(
    (select bool_and((e #>> '{}') = any (public.huroof_letters()))
       from jsonb_array_elements(r -> 'letters') e),
    'all drawn from the 28-letter alphabet');
  perform test_assert(
    (select count(distinct e #>> '{}') from jsonb_array_elements(r -> 'letters') e) = 25,
    'every letter appears exactly once');

  -- The main screen is on a wall. Nothing it receives may carry an answer.
  perform test_assert(r::text not like '%سؤال%', 'no question text reaches the main screen');
  perform test_assert(r::text not like '%كلمة%', 'no answer reaches the main screen');

  v_game := (r ->> 'game_id')::uuid;
  perform test_assert(
    (select jsonb_array_length(board) from public.games where id = v_game) = 25,
    'the board is stored for later');
  perform test_assert(
    (select bool_and(jsonb_array_length(e -> 'question_ids') between 1 and 10)
       from public.games g, jsonb_array_elements(g.board) e where g.id = v_game),
    'each hexagon carries its candidates');
end $$;

\echo
\echo '-- the ids the browser mints are checked ----------------'

do $$
begin
  -- Shape. The browser mints these, so the database does not trust them.
  begin
    perform public.huroof_start('abc', 'AAAAAAAAAAAAAAAAAAAAAB');
    perform test_assert(false, 'a malformed room code is refused');
  exception when others then
    perform test_assert(sqlerrm like '%bad_room_code%', 'a malformed room code is refused');
  end;

  begin
    perform public.huroof_start('ZZZZZZ', 'SHORT');
    perform test_assert(false, 'a short host token is refused');
  exception when others then
    perform test_assert(sqlerrm like '%bad_host_token%', 'a short host token is refused');
  end;

  -- Uniqueness. Two rooms on one code would send a host phone to the
  -- wrong game, so the browser is told to mint again.
  begin
    perform public.huroof_start('ABCDEF', 'EEEEEEEEEEEEEEEEEEEEEE');
    perform test_assert(false, 'a code already in use is refused');
  exception when others then
    perform test_assert(sqlerrm like '%room_code_taken%', 'a code already in use is refused');
  end;

  -- A refused start must leave nothing behind: no half-made game.
  perform test_assert(
    (select count(*) from public.games where game = 'huroof') = 1,
    'a refused start creates no game');
end $$;

\echo
\echo '-- the host token is the only way to an answer ----------'

insert into hf_ctx (k, v)
select 'started', public.huroof_start('BCDEFG', 'BBBBBBBBBBBBBBBBBBBBBB',
                                       'النمور', 'الصقور')::text
on conflict (k) do update set v = excluded.v;

do $$
declare
  v_token text := (select (v::jsonb ->> 'host_token') from hf_ctx where k = 'started');
  n int;
begin
  select count(*) into n from public.huroof_host_cell(v_token, 0::smallint);
  perform test_assert(n between 1 and 5, 'the right token gets its questions');

  perform test_assert(
    (select bool_and(answer_ar is not null and answer_ar <> '')
       from public.huroof_host_cell(v_token, 0::smallint)),
    'and they carry real answers');

  begin
    perform public.huroof_host_cell('WRONGTOKENWRONGTOKENWR', 0::smallint);
    perform test_assert(false, 'a wrong token gets nothing');
  exception when others then
    perform test_assert(sqlerrm like '%bad_or_expired%', 'a wrong token gets nothing');
  end;

  begin
    perform public.huroof_host_cell(v_token, 99::smallint);
    perform test_assert(false, 'a hexagon off the board is refused');
  exception when others then
    perform test_assert(sqlerrm like '%out_of_range%', 'a hexagon off the board is refused');
  end;
end $$;

\echo
\echo '-- hexagon i really is letter i -------------------------'

-- The main screen sends the host phone one number and nothing else. The
-- phone turns that number back into questions. If the two ever disagreed
-- about what board index i means, the room would be asked for a ب word
-- under م — and nobody would notice until somebody argued about it.
do $$
declare
  v_token  text := (select (v::jsonb ->> 'host_token') from hf_ctx where k = 'started');
  v_board  jsonb;
  v_letter text;
  i        int;
  n        int;
  wrong    int := 0;
  empty    int := 0;
begin
  select g.board into v_board
    from public.huroof_rooms r
    join public.games g on g.id = r.game_id
   where r.host_token = v_token;

  for i in 0 .. 24 loop
    v_letter := v_board -> i ->> 'letter';

    select count(*) into n
      from public.huroof_host_cell(v_token, i::smallint) hc
      join public.questions hq on hq.id = hc.question_id
     where hq.answer_letter is distinct from v_letter;
    if n > 0 then wrong := wrong + 1; end if;

    select count(*) into n from public.huroof_host_cell(v_token, i::smallint);
    if n = 0 then empty := empty + 1; end if;
  end loop;

  perform test_assert(wrong = 0,
    'every hexagon serves only questions whose answer starts with its own letter');
  perform test_assert(empty = 0,
    'no hexagon is left with nothing to ask');
end $$;

\echo
\echo '-- never-repeat ----------------------------------------'

do $$
declare
  v_token text := (select (v::jsonb ->> 'host_token') from hf_ctx where k = 'started');
  v_owner uuid := '11111111-1111-1111-1111-111111111111';
  q record;
begin
  for q in select question_id from public.huroof_host_cell(v_token, 0::smallint) limit 2 loop
    perform public.huroof_host_seen(v_token, q.question_id);
  end loop;

  -- Count only حروف history: this user already has سين جيم rows from the
  -- board tests, and counting everything would measure the wrong thing.
  -- The alias is hq, not q: q is the record variable declared above, and
  -- plpgsql resolves a bare q.id against the variable, not the table.
  perform test_assert(
    (select count(*) from public.seen_questions sq
       join public.questions hq on hq.id = sq.question_id
      where sq.user_id = v_owner and hq.game = 'huroof') = 2,
    'the host records what was played');

  for q in select question_id from public.huroof_host_cell(v_token, 0::smallint) limit 1 loop
    perform public.huroof_host_seen(v_token, q.question_id);
    insert into hf_ctx (k, v) values ('replayed', q.question_id::text)
      on conflict (k) do update set v = excluded.v;
  end loop;
  perform test_assert(
    (select count(*) from public.seen_questions sq
       join public.questions hq on hq.id = sq.question_id
      where sq.user_id = v_owner and hq.game = 'huroof') = 2,
    'recording the same question twice adds no second row');

  insert into hf_ctx (k, v)
  select 'replayed_at', seen_at::text from public.seen_questions
   where user_id = v_owner and question_id = (select v from hf_ctx where k = 'replayed')::uuid
  on conflict (k) do update set v = excluded.v;
end $$;

-- A separate statement, and therefore a separate transaction: now() is
-- frozen for the whole of a DO block, so a re-record inside the block above
-- could not have been seen to move.
do $$
declare
  v_token text := (select (v::jsonb ->> 'host_token') from hf_ctx where k = 'started');
  v_owner uuid := '11111111-1111-1111-1111-111111111111';
  v_q     uuid := (select v from hf_ctx where k = 'replayed')::uuid;
  v_was   timestamptz := (select v from hf_ctx where k = 'replayed_at')::timestamptz;
begin
  perform public.huroof_host_seen(v_token, v_q);

  -- The whole never-repeat guarantee rests on this. huroof_start orders by
  -- seen_at nulls first, so a question whose timestamp never moved would sit
  -- at the front of the queue for ever and come back every single game once
  -- the bank had wrapped around. `on conflict do nothing` would do exactly
  -- that, silently, and nothing else in the suite would have noticed.
  perform test_assert(
    (select seen_at from public.seen_questions
      where user_id = v_owner and question_id = v_q) > v_was,
    'a repeated question is pushed back to the end of the rotation');
end $$;

do $$
declare
  r2 jsonb;
  v_owner uuid := '11111111-1111-1111-1111-111111111111';
  seen_on_board int;
  first_slot int;
begin
  r2 := public.huroof_start('CDEFGH', 'CCCCCCCCCCCCCCCCCCCCCC', 'النمور', 'الصقور');

  -- Of the questions already played, how many did the new board put
  -- first in their hexagon? Least-recently-seen ordering should push
  -- them to the back, so: none.
  select count(*) into first_slot
  from public.games g,
       jsonb_array_elements(g.board) e
  where g.id = (r2 ->> 'game_id')::uuid
    and ((e -> 'question_ids' -> 0) #>> '{}')::uuid
        in (select sq.question_id from public.seen_questions sq
                    join public.questions hq on hq.id = sq.question_id
                   where sq.user_id = v_owner and hq.game = 'huroof');

  perform test_assert(first_slot = 0,
    'a seen question is never the first candidate on the next board');

  select count(*) into seen_on_board
  from public.games g,
       jsonb_array_elements(g.board) e,
       jsonb_array_elements(e -> 'question_ids') qid
  where g.id = (r2 ->> 'game_id')::uuid
    and (qid #>> '{}')::uuid
        in (select sq.question_id from public.seen_questions sq
                    join public.questions hq on hq.id = sq.question_id
                   where sq.user_id = v_owner and hq.game = 'huroof');

  perform test_assert(seen_on_board <= 2,
    'the bank is small, so seen questions can reappear — but only behind the fresh ones');
end $$;

\echo
\echo '-- a starved bank fails by name ------------------------'

-- Three empty letters is survivable: the board deals 25 of 28.
begin;
delete from public.questions
 where game = 'huroof' and answer_letter in ('ث', 'ذ', 'ظ');

do $$
declare r jsonb;
begin
  r := public.huroof_start('EFGHJK', 'FFFFFFFFFFFFFFFFFFFFFF');
  perform test_assert(jsonb_array_length(r -> 'letters') = 25,
    'three empty letters do not stop a game — the board still deals 25');
  perform test_assert(
    not exists (select 1 from jsonb_array_elements(r -> 'letters') e
                 where (e #>> '{}') in ('ث', 'ذ', 'ظ')),
    'and the empty ones simply sit it out');
end $$;
rollback;

-- A fourth one does stop it, and the message says how short.
begin;
delete from public.questions
 where game = 'huroof' and answer_letter in ('ث', 'ذ', 'ظ', 'ض');

do $$
begin
  begin
    perform public.huroof_start('DEFGHJ', 'DDDDDDDDDDDDDDDDDDDDDD');
    perform test_assert(false, 'a fourth empty letter stops the game');
  exception when others then
    perform test_assert(
      sqlerrm like '%not_enough_letters%' and sqlerrm like '%24 of 25%',
      'a fourth empty letter stops the game, and says 24 of 25');
    perform test_assert(sqlerrm like '%ض%', 'and names the empty letters');
  end;
end $$;
rollback;

\echo
\echo '-- the importer ----------------------------------------'

do $$
begin
  update public.profiles set is_admin = false
   where id = '11111111-1111-1111-1111-111111111111';

  begin
    perform public.admin_import_huroof('[]'::jsonb);
    perform test_assert(false, 'a non-admin cannot import');
  exception when sqlstate '42501' then
    perform test_assert(true, 'a non-admin cannot import');
  end;

  begin
    perform public.admin_huroof_overview();
    perform test_assert(false, 'a non-admin cannot read the coverage grid');
  exception when sqlstate '42501' then
    perform test_assert(true, 'a non-admin cannot read the coverage grid');
  end;

  update public.profiles set is_admin = true
   where id = '11111111-1111-1111-1111-111111111111';
end $$;

do $$
declare
  rows jsonb := jsonb_build_array(
    jsonb_build_object('text_ar', 'ما عاصمة المغرب؟',   'answer_ar', 'الرباط'),
    jsonb_build_object('text_ar', 'أطول نهر في العالم', 'answer_ar', 'النيل'),
    jsonb_build_object('text_ar', 'حيوان ينام شتاءً',   'answer_ar', 'ثعلب'),
    jsonb_build_object('text_ar', '',                    'answer_ar', 'مصر'),
    jsonb_build_object('text_ar', 'عاصمة فرنسا',        'answer_ar', 'Paris')
  );
  r record;
  got jsonb := '{}'::jsonb;
begin
  for r in select * from public.admin_import_huroof(rows) loop
    got := got || jsonb_build_object(r.row_index::text,
                    jsonb_build_array(r.outcome, r.letter, r.detail));
  end loop;

  perform test_assert(got #>> '{1,0}' = 'inserted', 'a good row is inserted');
  -- ال is stripped, so الرباط lives under ر. The importer never sees a
  -- letter column; this is the database's own reading of the answer.
  perform test_assert(got #>> '{1,1}' = 'ر',        'and filed under the derived letter');
  perform test_assert(got #>> '{2,1}' = 'ن',        'النيل is filed under ن');

  -- ثعلب imports like anything else now. This row is the regression guard:
  -- it used to come back as an error because ث was not on the board.
  perform test_assert(got #>> '{3,0}' = 'inserted', 'a ث answer imports');
  perform test_assert(got #>> '{3,1}' = 'ث',        'and lands on ث');

  perform test_assert(got #>> '{4,0}' = 'error',    'a blank question is refused');
  perform test_assert(got #>> '{5,0}' = 'error',    'a Latin answer is refused');
  perform test_assert(got #>> '{5,2}' like '%Paris%','and the refusal names the answer');

  -- A bad row must not take its neighbours down with it.
  perform test_assert(
    (select count(*) from public.questions
      where game = 'huroof'
        and text_ar in ('ما عاصمة المغرب؟', 'أطول نهر في العالم', 'حيوان ينام شتاءً')) = 3,
    'the good rows survive the bad ones');
end $$;

do $$
declare r record; n int := 0;
begin
  -- Re-importing the same spreadsheet is how a correction actually reaches
  -- production, so it has to be safe and it has to be quiet.
  for r in select * from public.admin_import_huroof(jsonb_build_array(
             jsonb_build_object('text_ar', 'ما عاصمة المغرب؟', 'answer_ar', 'الرباط')))
  loop
    perform test_assert(r.outcome = 'unchanged', 'importing the same row twice changes nothing');
  end loop;

  for r in select * from public.admin_import_huroof(jsonb_build_array(
             jsonb_build_object('text_ar', 'ما عاصمة المغرب؟', 'answer_ar', 'مراكش')))
  loop
    perform test_assert(r.outcome = 'updated', 'a corrected answer updates in place');
  end loop;

  perform test_assert(
    (select answer_letter from public.questions
      where game = 'huroof' and text_ar = 'ما عاصمة المغرب؟') = 'م',
    'and the hexagon follows the correction, from ر to م');

  select count(*) into n from public.admin_huroof_overview();
  perform test_assert(n = 28, 'the admin grid has a row for every letter of the alphabet');

  perform test_assert(
    (select bool_and(total >= active) from public.admin_huroof_overview()),
    'the grid never reports more playable questions than it holds');
end $$;

drop table if exists hf_ctx;

\echo

-- ── The host's shortlist is ten, not five ───────────────────
--
-- The seed carries three questions per letter, so the length of a
-- shortlist there is decided by the BANK, not by the limit — every
-- assertion about it passes at any limit, including the old five. The
-- only way to test the limit is a letter with more questions than the
-- limit, so this makes one.

\echo
\echo '-- ten candidates per hexagon ---------------------------'

do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_len   integer;
  r       jsonb;
  v_game  uuid;
begin
  perform set_config('test.user_id', v_user::text, false);

  -- Twelve whose answers begin with ا — comfortably more than the
  -- shortlist, so what comes back is the limit rather than the supply.
  -- `answer_letter` is generated from the answer, so it is not written.
  insert into public.questions (game, text_ar, answer_ar, is_active)
  select 'huroof', 'سؤال وفير رقم ' || i, 'اختبار' || i, true
  from generate_series(1, 12) i;

  r := public.huroof_start('ZZTEST', 'ABCDEFGHJKLMNPQRSTUVWX', 'أ', 'ب');
  v_game := (r ->> 'game_id')::uuid;

  select jsonb_array_length(e -> 'question_ids') into v_len
  from public.games g, jsonb_array_elements(g.board) e
  where g.id = v_game and e ->> 'letter' = 'ا';

  perform test_assert(v_len = 10,
    'a letter with twelve questions yields a shortlist of ten');

  -- And the shortlist is capped, not merely large: twelve available must
  -- not become twelve offered.
  perform test_assert(v_len < 12, 'the shortlist is still capped');
end $$;


-- ── قريباً, through the ordinary entry point ────────────────
--
-- packages.test.sql proves the trigger refuses a direct insert. This is
-- the path a player actually takes, and it only works here because this
-- file has a stocked bank — without one huroof_start fails on
-- not_enough_letters long before the rule under test is reached, which is
-- exactly how the first version of this passed for the wrong reason.

\echo
\echo '-- a game marked قريباً cannot be started ----------------'

do $$
declare v_ok boolean := false;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  update public.profiles set is_admin = true
   where id = '11111111-1111-1111-1111-111111111111';

  -- It starts fine before the switch, so a later refusal is the switch and
  -- not a bank that ran dry.
  begin
    perform public.huroof_start('ZZOPEN', 'ABCDEFGHJKLMNPQRSTUVW6', 'أ', 'ب');
    v_ok := true;
  exception when others then
    raise notice '  (could not start even before the switch: %)', sqlerrm;
  end;
  perform test_assert(v_ok, 'حروف starts normally to begin with');

  perform public.admin_save_game('huroof', 'حروف', 'وصف', array['سطر'], 2, true, true);

  v_ok := false;
  begin
    perform public.huroof_start('ZZSHUT', 'ABCDEFGHJKLMNPQRSTUVW7', 'أ', 'ب');
  exception when others then
    v_ok := (sqlerrm like '%game_coming_soon%');
  end;
  perform test_assert(v_ok, 'and is refused once it is marked قريباً');

  perform public.admin_save_game('huroof', 'حروف', 'وصف', array['سطر'], 2, true, false);
  update public.profiles set is_admin = false
   where id = '11111111-1111-1111-1111-111111111111';
end $$;


-- ── The repeat ─────────────────────────────────────────────
--
-- The bug people actually hit: a question the host READ off the shortlist
-- and never revealed came back in the next game. Only the revealed one was
-- recorded, so the other nine were still "never served".
--
-- Written against outcomes, not against the tier column. The tiers are an
-- implementation detail; "it does not come back while fresh ones exist" is
-- the promise.
--
-- A NOTE ON THE RETRY LOOPS BELOW. The board deals 25 of the 28 letters and
-- picks WHICH 25 at random, so a given letter sits out roughly one game in
-- ten. A test that starts one game and expects its letter to be there is a
-- test that fails one run in ten for a reason that has nothing to do with
-- what it is checking. Dealing until the letter turns up is not papering
-- over that — the letter being absent is not a result, it is the test not
-- having run yet.

\echo
\echo '-- a shown question is not dealt again while fresh ones exist --'

do $$
declare
  v_user   uuid := '11111111-1111-1111-1111-111111111111';
  v_letter text := 'ب';
  v_hex    smallint;
  -- The loop variable does not survive the loop, so the token that actually
  -- started the game is carried out in a declared variable.
  v_tok    text;
  v_first  uuid[];
  v_second uuid[];
  v_overlap int;
  v_shown  int;
  v_game   uuid;
  r jsonb;
begin
  perform set_config('test.user_id', v_user::text, false);
  -- Earlier blocks in this file have already opened hexagons, so start from
  -- a clean slate rather than asserting against whatever they left behind.
  delete from public.shown_questions where user_id = v_user;

  -- A pool comfortably bigger than two shortlists, so "no overlap" is a
  -- real result rather than an arithmetic certainty.
  insert into public.questions (game, text_ar, answer_ar, is_active)
  select 'huroof', 'سؤال تكرار رقم ' || g, v_letter || 'يت' || g, true
  from generate_series(1, 60) g;

  for i in 1..12 loop
    v_tok := 'REPEAT' || chr(65 + i) || 'AAAAAAAAAAAAAAA';
    r := public.huroof_start('ZZRP' || chr(65 + i) || 'A', v_tok, 'أ', 'ب');
    select (e.ord - 1)::smallint into v_hex
      from jsonb_array_elements(r -> 'letters') with ordinality e(val, ord)
     where e.val #>> '{}' = v_letter;
    exit when v_hex is not null;
  end loop;
  perform test_assert(v_hex is not null, 'the stocked letter is dealt onto a board');

  -- Nothing is recorded by dealing alone; the host has to OPEN the hexagon.
  select count(*) into v_shown from public.shown_questions where user_id = v_user;
  perform test_assert(v_shown = 0, 'dealing a board records nothing on its own');

  select array_agg(question_id) into v_first
    from public.huroof_host_cell(v_tok, v_hex);
  perform test_assert(coalesce(array_length(v_first, 1), 0) = 10,
    'the host phone is handed ten candidates');

  select count(*) into v_shown from public.shown_questions where user_id = v_user;
  perform test_assert(v_shown = 10,
    'and opening the hexagon records all ten as shown — not just the revealed one');

  -- A second game, same account, same letter.
  v_hex := null;
  for j in 1..12 loop
    r := public.huroof_start('ZZRQ' || chr(65 + j) || 'A',
                             'REPEATQ' || chr(65 + j) || 'AAAAAAAAAAAAAA', 'أ', 'ب');
    v_game := (r ->> 'game_id')::uuid;
    select (e.ord - 1)::smallint into v_hex
      from jsonb_array_elements(r -> 'letters') with ordinality e(val, ord)
     where e.val #>> '{}' = v_letter;
    exit when v_hex is not null;
  end loop;
  perform test_assert(v_hex is not null, 'and dealt again in a later game');

  select array_agg((value #>> '{}')::uuid) into v_second
    from jsonb_array_elements(
      (select board -> v_hex -> 'question_ids' from public.games where id = v_game));

  select count(*) into v_overlap
    from unnest(v_second) n where n = any (v_first);

  perform test_assert(v_overlap = 0,
    'and none of those ten come back in the next game');

  delete from public.shown_questions where user_id = v_user;
end $$;

\echo
\echo '-- the bank wraps rather than running out ----------------'

-- The promise is ordering, NOT exclusion. A letter whose questions have all
-- been shown must still deal a full board — a game that cannot start
-- because the host has been thorough is a far worse bug than a repeat.

do $$
declare
  v_user uuid := '11111111-1111-1111-1111-111111111111';
  v_len  int;
  r jsonb;
begin
  perform set_config('test.user_id', v_user::text, false);

  -- Mark every حروف question as both shown and seen: the worst case.
  insert into public.shown_questions (user_id, question_id)
  select v_user, q.id from public.questions q where q.game = 'huroof'
  on conflict on constraint shown_questions_pkey do nothing;

  insert into public.seen_questions (user_id, question_id)
  select v_user, q.id from public.questions q where q.game = 'huroof'
  on conflict (user_id, question_id) do nothing;

  r := public.huroof_start('ZZWRAP', 'WRAPAAAAAAAAAAAAAAAAAA', 'أ', 'ب');
  perform test_assert(jsonb_array_length(r -> 'letters') = public.huroof_hex_count(),
    'a fully exhausted bank still deals a whole board');

  select jsonb_array_length(e -> 'question_ids') into v_len
    from public.games g, jsonb_array_elements(g.board) e
   where g.id = (r ->> 'game_id')::uuid and e ->> 'letter' = 'ب';
  perform test_assert(coalesce(v_len, 10) = 10,
    'and still ten candidates on a stocked letter');

  delete from public.shown_questions where user_id = v_user;
  delete from public.seen_questions where user_id = v_user;
end $$;


-- ── «التالي» ───────────────────────────────────────────────

\echo
\echo '-- the host can ask for another shortlist ----------------'

do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_tok   text;
  v_hex   smallint;
  v_have  uuid[];
  v_more  uuid[];
  v_board int;
  v_game  uuid;
  v_ok    boolean;
  r jsonb;
begin
  perform set_config('test.user_id', v_user::text, false);

  for i in 1..12 loop
    v_tok := 'MORE' || chr(65 + i) || 'AAAAAAAAAAAAAAAAA';
    r := public.huroof_start('ZZMR' || chr(65 + i) || 'A', v_tok, 'أ', 'ب');
    v_game := (r ->> 'game_id')::uuid;
    select (e.ord - 1)::smallint into v_hex
      from jsonb_array_elements(r -> 'letters') with ordinality e(val, ord)
     where e.val #>> '{}' = 'ب';
    exit when v_hex is not null;
  end loop;
  perform test_assert(v_hex is not null, 'the stocked letter is on the board');

  select array_agg(question_id) into v_have
    from public.huroof_host_cell(v_tok, v_hex);

  select array_agg(question_id) into v_more
    from public.huroof_host_more(v_tok, v_hex);

  perform test_assert(coalesce(array_length(v_more, 1), 0) = 10,
    'التالي hands over ten more');
  perform test_assert(not exists (select 1 from unnest(v_more) n where n = any (v_have)),
    'and not one of them was already on the hexagon');

  -- The point of appending to the board: a host phone that reloads calls
  -- huroof_host_cell again and must still see them.
  select jsonb_array_length(board -> v_hex -> 'question_ids') into v_board
    from public.games where id = v_game;
  perform test_assert(v_board = 20,
    'the new questions are written onto the board, so a reload keeps them');

  select array_agg(question_id) into v_have
    from public.huroof_host_cell(v_tok, v_hex);
  perform test_assert(coalesce(array_length(v_have, 1), 0) = 20,
    'and the phone gets all twenty back');

  -- A bad token must not reveal a single question.
  v_ok := false;
  begin
    perform public.huroof_host_more('NOTATOKENAAAAAAAAAAAAA', v_hex);
  exception when others then
    v_ok := (sqlerrm like '%bad_or_expired_token%');
  end;
  perform test_assert(v_ok, 'and a wrong token gets nothing');

  v_ok := false;
  begin
    perform public.huroof_host_more(v_tok, 99::smallint);
  exception when others then
    v_ok := (sqlerrm like '%hex_out_of_range%');
  end;
  perform test_assert(v_ok, 'nor does a hexagon that is not on the board');

  -- Lean on the button. The cap is 50, so ten more presses would be 220.
  v_ok := false;
  for i in 1..10 loop
    begin
      perform public.huroof_host_more(v_tok, v_hex);
    exception when others then
      v_ok := v_ok or (sqlerrm like '%hex_question_cap%');
    end;
  end loop;

  select jsonb_array_length(board -> v_hex -> 'question_ids') into v_board
    from public.games where id = v_game;
  perform test_assert(v_board <= 50, 'a hexagon never grows past fifty questions');
  perform test_assert(v_ok, 'and the button says so instead of silently doing nothing');

  delete from public.shown_questions where user_id = v_user;
end $$;

\echo 'HUROOF CHECKS PASSED'
