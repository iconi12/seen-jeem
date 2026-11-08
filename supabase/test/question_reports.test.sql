-- ============================================================
-- Player reports on a question.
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
values ('eeee3333-0000-0000-0000-00000000000e', 'qrep@test.local'),
       ('eeee3333-0000-0000-0000-00000000000f', 'qrep2@test.local')
on conflict do nothing;
update public.profiles set is_admin = false
 where id in ('eeee3333-0000-0000-0000-00000000000e', 'eeee3333-0000-0000-0000-00000000000f');

do $$
declare
  v_q   uuid;
  v_n   integer;
  v_row record;
begin
  select id into v_q from public.questions where game = 'seen-jeem' and is_active limit 1;
  delete from public.question_reports where question_id = v_q;

  -- Not signed in.
  perform set_config('test.user_id', '', false);
  begin
    perform public.report_question(v_q, 'wrong');
    raise exception 'FAIL  an anonymous visitor filed a report';
  exception when sqlstate '28000' then
    raise notice '  PASS  a report needs a signed-in player';
  end;

  perform set_config('test.user_id', 'eeee3333-0000-0000-0000-00000000000e', false);

  -- Bad kind, and «other» without a note.
  begin
    perform public.report_question(v_q, 'nonsense');
    raise exception 'FAIL  an unknown kind was accepted';
  exception when sqlstate '22023' then
    raise notice '  PASS  an unknown kind is refused';
  end;
  begin
    perform public.report_question(v_q, 'other', '   ');
    raise exception 'FAIL  «other» was accepted with no note';
  exception when sqlstate '22023' then
    raise notice '  PASS  «other» needs a note';
  end;

  -- Filing, then filing the same kind again only updates the note.
  perform public.report_question(v_q, 'wrong', 'الجواب غلط');
  perform public.report_question(v_q, 'wrong', 'الجواب الصحيح ١٩٩٠');
  perform public.report_question(v_q, 'media');
  perform test_assert(
    (select count(*) from public.question_reports where question_id = v_q) = 2,
    'the same kind twice is one report');
  perform test_assert(
    (select note from public.question_reports where question_id = v_q and kind = 'wrong')
      = 'الجواب الصحيح ١٩٩٠',
    'and keeps the newest note');

  -- A second player adds to the count.
  perform set_config('test.user_id', 'eeee3333-0000-0000-0000-00000000000f', false);
  perform public.report_question(v_q, 'wrong');

  -- Only an admin can read them.
  begin
    perform * from public.admin_question_reports('open');
    raise exception 'FAIL  a player read the reports';
  exception when sqlstate '42501' then
    raise notice '  PASS  a player cannot read the reports';
  end;

  update public.profiles set is_admin = true
   where id = 'eeee3333-0000-0000-0000-00000000000f';

  select * into v_row from public.admin_question_reports('open') where question_id = v_q;
  perform test_assert(v_row.n_wrong = 2 and v_row.n_media = 1, 'the admin list counts per kind');
  perform test_assert(jsonb_array_length(v_row.notes) = 1, 'and lists the notes');
  perform test_assert(public.admin_open_report_count() >= 1, 'the badge counts the question');

  -- Taking the question out of play.
  perform public.admin_set_question_active(v_q, false);
  perform test_assert(not (select is_active from public.questions where id = v_q),
    'a reported question can be taken out of play');
  perform public.admin_set_question_active(v_q, true);

  -- Closing.
  v_n := public.admin_close_reports(v_q, 'fixed');
  perform test_assert(v_n = 3, 'closing marks every open report');
  perform test_assert(
    not exists (select 1 from public.admin_question_reports('open') where question_id = v_q),
    'and the question leaves the open list');
  perform test_assert(
    exists (select 1 from public.admin_question_reports('fixed') where question_id = v_q),
    'and shows under fixed');

  -- A fresh report after closing opens a new one.
  perform public.report_question(v_q, 'wrong');
  perform test_assert(
    (select count(*) from public.question_reports where question_id = v_q and status = 'open') = 1,
    'a closed question can be reported again');

  -- The hourly limit.
  -- (Closed rows still count, so they stand in for 30 recent reports.)
  perform set_config('test.user_id', 'eeee3333-0000-0000-0000-00000000000e', false);
  insert into public.question_reports (question_id, user_id, kind, status)
  select v_q, 'eeee3333-0000-0000-0000-00000000000e', 'media', 'dismissed'
    from generate_series(1, 30);
  begin
    perform public.report_question(v_q, 'category');
    raise exception 'FAIL  no limit on reports';
  exception when sqlstate '54000' then
    raise notice '  PASS  a player is limited to 30 reports an hour';
  end;

  delete from public.question_reports
   where user_id in ('eeee3333-0000-0000-0000-00000000000e', 'eeee3333-0000-0000-0000-00000000000f');
  update public.profiles set is_admin = false
   where id = 'eeee3333-0000-0000-0000-00000000000f';
end $$;
