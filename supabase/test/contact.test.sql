-- ============================================================
-- The contact page.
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
values ('cccc6666-0000-0000-0000-00000000000c', 'fahad@test.local')
on conflict do nothing;
update public.profiles set display_name = 'فهد'
 where id = 'cccc6666-0000-0000-0000-00000000000c';

do $$
declare
  v_user uuid := 'cccc6666-0000-0000-0000-00000000000c';
begin
  delete from public.contact_messages;

  -- Signed out: refused.
  perform set_config('test.user_id', '', false);
  begin
    perform public.send_contact_message('game', 'سؤال');
    raise exception 'FAIL  a signed-out visitor sent a message';
  exception when sqlstate '28000' then
    raise notice '  PASS  sending needs an account';
  end;

  -- Signed in: name and email come from the account.
  perform set_config('test.user_id', v_user::text, false);
  perform public.send_contact_message('payment', 'ما وصلني الرصيد');
  perform test_assert(
    (select name = 'فهد' and email = 'fahad@test.local' from public.contact_messages limit 1),
    'the name and email are taken from the account');

  -- The hidden field.
  perform public.send_contact_message('other', 'spam', 'http://spam');
  perform test_assert((select count(*) from public.contact_messages) = 1,
    'a filled hidden field stores nothing');

  -- Bad input.
  begin
    perform public.send_contact_message('game', '   ');
    raise exception 'FAIL  an empty message was accepted';
  exception when sqlstate '22023' then
    raise notice '  PASS  an empty message is refused';
  end;
  begin
    perform public.send_contact_message('nonsense', 'x');
    raise exception 'FAIL  an unknown topic was accepted';
  exception when sqlstate '22023' then
    raise notice '  PASS  an unknown topic is refused';
  end;

  -- The hourly limit: one sent above, four more, then refused.
  for i in 1..4 loop
    perform public.send_contact_message('suggestion', 'فكرة ' || i);
  end loop;
  begin
    perform public.send_contact_message('suggestion', 'السادسة');
    raise exception 'FAIL  no hourly limit';
  exception when sqlstate '54000' then
    raise notice '  PASS  five messages an hour per account';
  end;

  -- Only an admin reads them.
  begin
    perform * from public.admin_contact_messages('new');
    raise exception 'FAIL  a player read the messages';
  exception when sqlstate '42501' then
    raise notice '  PASS  a player cannot read the messages';
  end;

  update public.profiles set is_admin = true where id = v_user;
  perform test_assert(public.admin_new_contact_count() = 5, 'the admin sees five new messages');
  perform public.admin_set_contact_status(
    (select id from public.contact_messages where topic = 'payment'), 'done');
  perform test_assert(public.admin_new_contact_count() = 4, 'marking one done takes it off the count');
  perform test_assert(
    (select count(*) from public.admin_contact_messages('done')) = 1, 'and it shows under done');

  update public.profiles set is_admin = false where id = v_user;
  delete from public.contact_messages;
end $$;
