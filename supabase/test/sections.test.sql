-- ============================================================
-- Categories with no section, and moving a category between sections.
--
-- What has to hold: a category created with no section shows up in the
-- admin listing (in one extra entry with id null, last); that entry is
-- absent when every category has a section; moving works both ways;
-- and only an admin can move anything.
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
values ('eeee0000-0000-0000-0000-00000000000e', 'sections@test.local')
on conflict do nothing;

update public.profiles set is_admin = true
 where id = 'eeee0000-0000-0000-0000-00000000000e';

select set_config('test.user_id', 'eeee0000-0000-0000-0000-00000000000e', false);

-- How many listing entries have no id, and which categories they hold.
create or replace function test_loose_entries()
returns integer language sql as $fn$
  select count(*)::integer
    from jsonb_array_elements(public.admin_list_content()) s
   where s -> 'id' = 'null'::jsonb;
$fn$;

create or replace function test_loose_has(p_cat uuid)
returns boolean language sql as $fn$
  select exists (
    select 1
      from jsonb_array_elements(public.admin_list_content()) s,
           lateral jsonb_array_elements(s -> 'categories') c
     where s -> 'id' = 'null'::jsonb
       and c ->> 'id' = p_cat::text);
$fn$;

create or replace function test_section_has(p_section text, p_cat uuid)
returns boolean language sql as $fn$
  select exists (
    select 1
      from jsonb_array_elements(public.admin_list_content()) s,
           lateral jsonb_array_elements(s -> 'categories') c
     where s ->> 'id' = p_section
       and c ->> 'id' = p_cat::text);
$fn$;

\echo
\echo '-- categories with no section are listed ----------------'

do $$
declare v_cat uuid; v_sec text; v_last jsonb;
begin
  -- Start from a state where every category has a section.
  update public.categories set section_id = (select id from public.category_sections order by id limit 1)
   where section_id is null;
  perform test_assert(test_loose_entries() = 0,
    'no extra entry while every category has a section');

  v_cat := (public.admin_create_category('بلا قسم', null) ->> 'id')::uuid;

  perform test_assert(test_loose_entries() = 1,
    'one extra entry once a category has no section');
  perform test_assert(test_loose_has(v_cat),
    'and it holds the new category');

  select s into v_last
    from jsonb_array_elements(public.admin_list_content()) with ordinality t(s, n)
   order by n desc limit 1;
  perform test_assert(v_last -> 'id' = 'null'::jsonb,
    'and it comes after the real sections');
  perform test_assert(
    (v_last -> 'categories' -> 0 ->> 'games') is not null,
    'its categories carry the same counts as any other');

  -- Into a section.
  select id into v_sec from public.category_sections order by id limit 1;
  perform public.admin_set_category_section(v_cat, v_sec);
  perform test_assert(test_section_has(v_sec, v_cat),
    'moving it into a section lists it there');
  perform test_assert(test_loose_entries() = 0,
    'and the extra entry is gone');

  -- And back out.
  perform public.admin_set_category_section(v_cat, null);
  perform test_assert(test_loose_has(v_cat) and not test_section_has(v_sec, v_cat),
    'moving it out puts it back under no section');

  begin
    perform public.admin_set_category_section(v_cat, 'no-such-section');
    raise exception 'FAIL  moved into a section that does not exist';
  exception when sqlstate '22023' then
    raise notice '  PASS  an unknown section is refused';
  end;

  begin
    perform public.admin_set_category_section(gen_random_uuid(), v_sec);
    raise exception 'FAIL  moved a category that does not exist';
  exception when sqlstate 'P0002' then
    raise notice '  PASS  a missing category is reported';
  end;

  -- Only an admin.
  update public.profiles set is_admin = false
   where id = 'eeee0000-0000-0000-0000-00000000000e';
  begin
    perform public.admin_set_category_section(v_cat, v_sec);
    raise exception 'FAIL  non-admin moved a category';
  exception when sqlstate '42501' then
    raise notice '  PASS  non-admin cannot move a category';
  end;
  perform test_assert(
    (select section_id from public.categories where id = v_cat) is null,
    'and it stays where it was');
  update public.profiles set is_admin = true
   where id = 'eeee0000-0000-0000-0000-00000000000e';

  -- Leave nothing behind.
  delete from public.categories where id = v_cat;
end
$$;

select test_assert(
  not has_function_privilege('anon', 'public.admin_set_category_section(uuid, text)', 'execute'),
  'anon cannot call admin_set_category_section');
select test_assert(
  has_function_privilege('authenticated', 'public.admin_set_category_section(uuid, text)', 'execute'),
  'signed-in users can call it (the function checks for an admin)');

drop function test_loose_entries();
drop function test_loose_has(uuid);
drop function test_section_has(text, uuid);

\echo
\echo 'SECTION CHECKS PASSED'
