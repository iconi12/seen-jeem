-- ============================================================
-- A mobile number on the account.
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

select test_assert(public.clean_phone('0501234567')      = '+966501234567', '05… becomes +9665…');
select test_assert(public.clean_phone('501234567')       = '+966501234567', '5… too');
select test_assert(public.clean_phone('00966501234567')  = '+966501234567', 'and 009665…');
select test_assert(public.clean_phone('٠٥٠ ١٢٣-٤٥٦٧')    = '+966501234567', 'Arabic digits, spaces and dashes are tolerated');
select test_assert(public.clean_phone('+971501234567')   = '+971501234567', 'a UAE number is kept');
select test_assert(
  public.clean_phone('+96550123456') = '+96550123456'
    and public.clean_phone('0097433123456') = '+97433123456'
    and public.clean_phone('+97336123456') = '+97336123456'
    and public.clean_phone('+96892123456') = '+96892123456',
  'and Kuwait, Qatar, Bahrain and Oman');
select test_assert(
  public.clean_phone('+201001234567') = '+201001234567'
    and public.clean_phone('001 415 555 0123') = '+14155550123',
  'a country outside the Gulf is kept when written in full');
select test_assert(
  public.clean_phone('+12') is null and public.clean_phone('+1234567890123456') is null
    and public.clean_phone('+0123456789') is null,
  'but not something too short, too long, or with no country');
select test_assert(public.clean_phone('+96522123456') is null, 'a Gulf landline is refused');
select test_assert(public.clean_phone('0112345678') is null, 'a landline is refused');
select test_assert(public.clean_phone('05012345') is null, 'a short number is refused');
select test_assert(public.clean_phone('hello') is null and public.clean_phone(null) is null,
  'and so is anything that is not a number');

delete from auth.users where email like 'phone-%@test.local';

insert into auth.users (id, email, raw_user_meta_data) values
  ('ffff7777-0000-0000-0000-00000000000a', 'phone-a@test.local',
   '{"display_name":"أ","phone":"050 123 4567","phone_marketing":true}'),
  ('ffff7777-0000-0000-0000-00000000000b', 'phone-b@test.local',
   '{"display_name":"ب","phone":"0551234567"}'),
  ('ffff7777-0000-0000-0000-00000000000c', 'phone-c@test.local',
   '{"display_name":"ج","phone":"not a number","phone_marketing":true}'),
  ('ffff7777-0000-0000-0000-00000000000d', 'phone-d@test.local',
   '{"display_name":"د"}');

do $$
declare
  v_a uuid := 'ffff7777-0000-0000-0000-00000000000a';
  v_b uuid := 'ffff7777-0000-0000-0000-00000000000b';
  v_c uuid := 'ffff7777-0000-0000-0000-00000000000c';
  v_d uuid := 'ffff7777-0000-0000-0000-00000000000d';
  v_at timestamptz;
  v_ok boolean;
begin
  perform test_assert(
    (select phone = '+966501234567' and phone_marketing_ok and phone_marketing_at is not null
       from public.profiles where id = v_a),
    'sign-up with a number and the box ticked stores both, with the time');
  perform test_assert(
    (select phone = '+966551234567' and not phone_marketing_ok and phone_marketing_at is null
       from public.profiles where id = v_b),
    'a number without the box is stored without agreement');
  perform test_assert(
    (select phone is null and not phone_marketing_ok from public.profiles where id = v_c),
    'a bad number is dropped — and the sign-up still goes through');
  perform test_assert(
    (select phone is null from public.profiles where id = v_d)
      and exists (select 1 from public.entitlements where user_id = v_d),
    'no number at all is an ordinary sign-up');

  -- ── From «حسابي» ──
  perform set_config('test.user_id', v_d::text, false);

  perform public.set_my_phone('0561234567', true);
  select phone_marketing_at into v_at from public.profiles where id = v_d;
  perform test_assert(
    (select phone = '+966561234567' and phone_marketing_ok from public.profiles where id = v_d)
      and v_at is not null,
    'an account adds its number and agrees');

  perform public.set_my_phone('056 123 4567', true);
  perform test_assert(
    (select phone_marketing_at = v_at from public.profiles where id = v_d),
    'saving the same number again keeps the original time of agreement');

  perform public.set_my_phone('0561234567', false);
  perform test_assert(
    (select phone = '+966561234567' and not phone_marketing_ok and phone_marketing_at is null
       from public.profiles where id = v_d),
    'the agreement can be withdrawn and the number kept');

  v_ok := false;
  begin
    perform public.set_my_phone('12345', true);
  exception when others then
    v_ok := sqlerrm like '%bad_phone%';
  end;
  perform test_assert(v_ok, 'a bad number is refused here, not silently dropped');
  perform test_assert(
    (select phone = '+966561234567' from public.profiles where id = v_d),
    'and leaves the stored one alone');

  perform public.set_my_phone('', true);
  perform test_assert(
    (select phone is null and not phone_marketing_ok from public.profiles where id = v_d),
    'blank removes the number, and the agreement with it');

  perform test_assert(
    (select phone = '+966501234567' from public.profiles where id = v_a),
    'none of this touched another account');

  -- ── Signed out ──
  perform set_config('test.user_id', '', false);
  v_ok := false;
  begin
    perform public.set_my_phone('0501234567', true);
  exception when others then
    v_ok := sqlerrm like '%not_authenticated%';
  end;
  perform test_assert(v_ok, 'a visitor cannot set a number');

  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
end $$;

-- The column is not writable directly: only the name and locale are.
select test_assert(
  not has_column_privilege('authenticated', 'public.profiles', 'phone', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.profiles', 'phone_marketing_ok', 'UPDATE'),
  'an account cannot write the number or the agreement directly');

\echo
\echo 'PROFILE PHONE CHECKS PASSED'
