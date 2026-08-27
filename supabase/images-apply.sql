-- ============================================================
-- فطنة — صور الأسئلة والإجابات.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
-- ============================================================

-- ============================================================
-- Pictures on questions and answers.
--
-- Two nullable URL columns on the shared questions table. They are
-- URLs, not uploads: the image lives wherever the author already put
-- it, and this stores the address.
--
-- Everything that projects a question row has to carry them, or the
-- picture reaches the database and never reaches the screen — so
-- build_board and board_from_ids are both widened here, in the same
-- migration as the columns, rather than left to be noticed later.
--
-- حروف shares this table and these columns are simply null for its
-- rows today; wiring its host phone to show them is a separate step.
-- ============================================================

-- ── The columns ─────────────────────────────────────────────

alter table public.questions
  add column if not exists image_url        text,
  add column if not exists answer_image_url text;

comment on column public.questions.image_url is
  $$Optional picture shown with the question. An https URL to an image
    the author hosts elsewhere; nothing is uploaded here.$$;

comment on column public.questions.answer_image_url is
  $$Optional picture shown with the revealed answer.$$;

-- https only, and no whitespace. Two reasons this is a constraint and
-- not a UI check: the page is served over https, so an http image is
-- blocked as mixed content and silently shows nothing; and a CHECK
-- catches a bad row from the importer as well as from the form.
alter table public.questions
  drop constraint if exists questions_image_urls;

alter table public.questions
  add constraint questions_image_urls check (
    (image_url is null or image_url ~ '^https://[^[:space:]]+$')
    and
    (answer_image_url is null or answer_image_url ~ '^https://[^[:space:]]+$')
  );

-- ── Every projection of a question row ──────────────────────
--
-- Dropped first, not just replaced: `create or replace` cannot widen the
-- return type of a set-returning function, and the error it gives instead
-- ("cannot change return type") is easy to skim past in a migration log.
-- create_game and replay_game project these with to_jsonb(b) over the whole
-- row, so both pick the new columns up without being touched.

drop function if exists public.build_board(uuid[]);
drop function if exists public.board_from_ids(uuid[]);

create or replace function public.build_board(p_category_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_problem text;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  if (select count(distinct x) from unnest(p_category_ids) x) <> 6 then
    raise exception 'duplicate_categories' using errcode = '22023';
  end if;

  select string_agg(x::text, ', ')
    into v_problem
  from unnest(p_category_ids) x
  where not exists (
    select 1 from public.categories c where c.id = x and c.is_active
  );
  if v_problem is not null then
    raise exception 'unknown_or_inactive_category: %', v_problem using errcode = '22023';
  end if;

  -- Every category must be able to fill all three levels.
  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id and q.level = lv.level and q.is_active
  ) < 2;
  if v_problem is not null then
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
      (u.ord - 1)::smallint as column_index
    from unnest(p_category_ids) with ordinality as u(cid, ord)
    join public.categories c on c.id = u.cid
  ),
  ranked as (
    select
      q.id            as question_id,
      q.category_id,
      c.slug          as category_slug,
      c.name_ar       as category_name_ar,
      q.level,
      q.text_ar,
      q.answer_ar,
      q.image_url,
      q.answer_image_url,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by sq.seen_at nulls first, random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.image_url,
    r.answer_image_url,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

create or replace function public.board_from_ids(p_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    q.image_url,
    q.answer_image_url,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$$;

revoke all on function public.build_board(uuid[])    from public, anon;
revoke all on function public.board_from_ids(uuid[]) from public, anon;
grant execute on function public.build_board(uuid[])    to authenticated;
grant execute on function public.board_from_ids(uuid[]) to authenticated;

-- ── The admin's per-question editor ─────────────────────────
--
-- The first read/write pair that reaches an individual question. Until now
-- سين جيم content could only arrive as a whole CSV, so correcting one
-- picture meant re-uploading the file.

create or replace function public.admin_list_questions(p_category_id uuid)
returns table (
  id               uuid,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  is_active        boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  return query
  select q.id, q.level, public.level_points(q.level), q.text_ar, q.answer_ar,
         q.image_url, q.answer_image_url, q.is_active
  from public.questions q
  where q.category_id = p_category_id and q.game = 'seen-jeem'
  order by q.level, q.text_ar;
end;
$$;

create or replace function public.admin_set_question_images(
  p_question_id      uuid,
  p_image_url        text,
  p_answer_image_url text
)
returns table (id uuid, image_url text, answer_image_url text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_a text := nullif(btrim(coalesce(p_answer_image_url, '')), '');
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  -- Blank means "remove the picture", not "store an empty string" — an
  -- empty string would pass a NOT NULL check and render as a broken image.
  -- The shape is checked here as well as by the CHECK so the message names
  -- the problem instead of surfacing a constraint name.
  if v_q is not null and v_q !~ '^https://[^[:space:]]+$' then
    raise exception 'bad_image_url: %', v_q using errcode = '22023';
  end if;
  if v_a is not null and v_a !~ '^https://[^[:space:]]+$' then
    raise exception 'bad_image_url: %', v_a using errcode = '22023';
  end if;

  return query
  update public.questions q
     set image_url        = v_q,
         answer_image_url = v_a,
         updated_at       = now()
   where q.id = p_question_id
  returning q.id, q.image_url, q.answer_image_url;
end;
$$;

revoke all on function public.admin_list_questions(uuid)                  from public, anon;
revoke all on function public.admin_set_question_images(uuid, text, text) from public, anon;
grant execute on function public.admin_list_questions(uuid)                  to authenticated;
grant execute on function public.admin_set_question_images(uuid, text, text) to authenticated;

-- ── The importer carries pictures too ───────────────────────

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
  v_points    integer;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_ans   text;
  v_old_level smallint;
  v_img       text;
  v_ans_img   text;
  v_old_img   text;
  v_old_aimg  text;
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
    v_cat         := null;
    v_level       := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    -- Optional. Blank means "no picture", never an empty string, which
    -- would satisfy a NOT NULL check and then render as a broken image.
    v_img     := nullif(btrim(coalesce(r ->> 'image_url', '')), '');
    v_ans_img := nullif(btrim(coalesce(r ->> 'answer_image_url', '')), '');

    -- Category by id, else by slug.
    begin
      if nullif(r ->> 'category_id', '') is not null then
        select c.id, c.slug into v_cat, category_slug
          from public.categories c where c.id = (r ->> 'category_id')::uuid;
      elsif category_slug is not null then
        select c.id into v_cat from public.categories c where c.slug = category_slug;
      end if;
    exception when others then
      v_cat := null;
    end;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    -- Difficulty by points, else by level.
    begin
      v_points := nullif(r ->> 'points', '')::integer;
    exception when others then
      v_points := null;
    end;

    if v_points is not null then
      v_level := public.points_level(v_points);
      if v_level is null then
        detail := 'points must be 100, 300 or 500';
        return next;
        continue;
      end if;
    else
      begin
        v_level := nullif(r ->> 'level', '')::smallint;
      exception when others then
        v_level := null;
      end;
      -- Reported in the caller's own terms: a spreadsheet row that gave
      -- `level` should not be told its `points` are wrong.
      if v_level is null or v_level not between 1 and 3 then
        detail := 'level must be 1, 2 or 3';
        return next;
        continue;
      end if;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    -- Reported per row rather than left to the CHECK, so one bad URL names
    -- itself instead of aborting the batch with a constraint name.
    if (v_img is not null and v_img !~ '^https://[^[:space:]]+$')
       or (v_ans_img is not null and v_ans_img !~ '^https://[^[:space:]]+$') then
      detail := 'image URLs must start with https:// and contain no spaces';
      return next;
      continue;
    end if;

    select q.id, q.answer_ar, q.level, q.image_url, q.answer_image_url
      into v_existing, v_old_ans, v_old_level, v_old_img, v_old_aimg
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar,
                                   image_url, answer_image_url)
      values (v_cat, v_level, v_text, v_answer, v_img, v_ans_img);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer
       or v_old_level is distinct from v_level
       -- A row whose only change is a picture is still a change. Leaving
       -- images out of this comparison would report "unchanged" and then
       -- not write them.
       or v_old_img is distinct from v_img
       or v_old_aimg is distinct from v_ans_img then
      update public.questions
         set answer_ar        = v_answer,
             level            = v_level,
             image_url        = v_img,
             answer_image_url = v_ans_img,
             is_active        = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;
