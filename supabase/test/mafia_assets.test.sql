-- ============================================================
-- مافيا: lines and role cards set from the admin panel.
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
values ('aaaa5555-0000-0000-0000-00000000000a', 'mafia@test.local')
on conflict do nothing;

do $$
declare
  v_user uuid := 'aaaa5555-0000-0000-0000-00000000000a';
begin
  delete from public.mafia_assets;
  perform set_config('test.user_id', v_user::text, false);

  begin
    perform public.admin_set_mafia_asset('line:nightFall', 'نص');
    raise exception 'FAIL  a player changed a line';
  exception when sqlstate '42501' then
    raise notice '  PASS  only an admin can change a line';
  end;

  update public.profiles set is_admin = true where id = v_user;

  perform public.admin_set_mafia_asset('line:nightFall', 'الليل جاء', 'https://x.test/a.mp3');
  perform public.admin_set_mafia_asset('role:mafia', null, 'https://x.test/m.png');
  perform test_assert(
    (select count(*) from public.mafia_assets()) = 2, 'lines and cards are stored');
  perform test_assert(
    (select text_ar from public.mafia_assets() where key = 'line:nightFall') = 'الليل جاء',
    'and read back');

  perform public.admin_set_mafia_asset('line:nightFall', 'تغيّر', 'https://x.test/a.mp3');
  perform test_assert(
    (select text_ar from public.mafia_assets() where key = 'line:nightFall') = 'تغيّر',
    'saving again updates it');

  perform public.admin_set_mafia_asset('role:mafia', null, null);
  perform test_assert(
    not exists (select 1 from public.mafia_assets() where key = 'role:mafia'),
    'clearing both falls back to built-in');

  begin
    perform public.admin_set_mafia_asset('role:king', null, 'https://x.test/k.png');
    raise exception 'FAIL  an unknown key was stored';
  exception when check_violation then
    raise notice '  PASS  an unknown key is refused';
  end;

  update public.profiles set is_admin = false where id = v_user;
  delete from public.mafia_assets;
end $$;
