-- ============================================================
-- Question authoring pipeline
--
-- Content volume is the real constraint on "never repeat a question":
-- one game consumes 6 questions per category, so a category needs ~60
-- to survive 10 plays. This migration adds the machinery to get there:
--
--   profiles.is_admin        who may write questions
--   admin_import_questions() bulk upsert, keyed on normalised text
--   category_coverage        how many games each category can support
-- ============================================================

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

comment on column public.profiles.is_admin is
  'Grants question-authoring rights. Set manually via the service role; never self-assignable.';

-- ── Who is an admin? ────────────────────────────────────────
-- SECURITY DEFINER so the check itself is not subject to the RLS
-- policies it is used by, which would otherwise recurse.

create or replace function public.is_admin(p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_admin
       from public.profiles p
      where p.id = coalesce(p_user, (select auth.uid()))),
    false
  );
$$;

-- ── Admin write access to content ───────────────────────────
-- Regular players keep read-only access from the init migration.

create policy questions_admin_write on public.questions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy categories_admin_write on public.categories
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy sections_admin_write on public.category_sections
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Admins need to see inactive/retired content too, which the
-- read policies in the init migration filter out.
create policy questions_admin_read_all on public.questions
  for select to authenticated using (public.is_admin());
create policy categories_admin_read_all on public.categories
  for select to authenticated using (public.is_admin());

grant insert, update, delete on public.questions        to authenticated;
grant insert, update, delete on public.categories       to authenticated;
grant insert, update, delete on public.category_sections to authenticated;

-- A player still cannot write: the RLS policies above require is_admin(),
-- and a non-admin fails the WITH CHECK.

-- ── Bulk import ─────────────────────────────────────────────
--
-- Takes a JSON array of {category_slug, level, text_ar, answer_ar} and
-- upserts on the (category_id, md5(btrim(text_ar))) unique index, so
-- re-importing a corrected spreadsheet updates answers in place rather
-- than creating duplicates.
--
-- Returns a per-row outcome so the CLI can report exactly what changed.

create or replace function public.admin_import_questions(p_rows jsonb)
returns table (
  row_index     integer,
  category_slug text,
  outcome       text,   -- inserted | updated | unchanged | error
  detail        text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_ans   text;
  v_old_level smallint;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_index     := i;
    category_slug := r ->> 'category_slug';
    outcome       := 'error';
    detail        := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    begin
      v_level := (r ->> 'level')::smallint;
    exception when others then
      v_level := null;
    end;

    select c.id into v_cat
      from public.categories c
     where c.slug = category_slug;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    if v_level is null or v_level not between 1 and 3 then
      detail := 'level must be 1, 2 or 3';
      return next;
      continue;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    select q.id, q.answer_ar, q.level
      into v_existing, v_old_ans, v_old_level
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar)
      values (v_cat, v_level, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer or v_old_level is distinct from v_level then
      update public.questions
         set answer_ar = v_answer,
             level     = v_level,
             is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

revoke all on function public.is_admin(uuid)             from public, anon;
revoke all on function public.admin_import_questions(jsonb) from public, anon;
grant execute on function public.is_admin(uuid)             to authenticated;
grant execute on function public.admin_import_questions(jsonb) to authenticated;

-- ── Coverage ────────────────────────────────────────────────
--
-- The number that actually matters: a game takes 2 questions per level,
-- so a category supports floor(min(per-level count) / 2) games before it
-- starts recycling.

create or replace view public.category_coverage as
  select
    c.id,
    c.slug,
    c.name_ar,
    c.is_active,
    coalesce(l.lvl1, 0)                             as level_1,
    coalesce(l.lvl2, 0)                             as level_2,
    coalesce(l.lvl3, 0)                             as level_3,
    coalesce(l.lvl1, 0) + coalesce(l.lvl2, 0) + coalesce(l.lvl3, 0) as total,
    floor(least(coalesce(l.lvl1, 0), coalesce(l.lvl2, 0), coalesce(l.lvl3, 0)) / 2.0)::integer
                                                    as games_supported,
    (least(coalesce(l.lvl1, 0), coalesce(l.lvl2, 0), coalesce(l.lvl3, 0)) >= 2)
                                                    as is_playable
  from public.categories c
  left join lateral (
    select
      count(*) filter (where q.level = 1) as lvl1,
      count(*) filter (where q.level = 2) as lvl2,
      count(*) filter (where q.level = 3) as lvl3
    from public.questions q
    where q.category_id = c.id and q.is_active
  ) l on true;

comment on view public.category_coverage is
  'games_supported = how many matches a category can serve before questions start repeating.';

grant select on public.category_coverage to authenticated;
