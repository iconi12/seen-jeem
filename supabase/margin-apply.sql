-- ═══════════════════════════════════════════════════════════════
-- الهامش المقبول للأجوبة الرقمية («± 2»)
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف للأسئلة خانة «الهامش»، ويخلّي الرفع يقرأ عمود margin من الملف،
-- واللوحة تعرضه للاعبين تحت اسم الفئة. ما يغيّر أي سؤال موجود —
-- إلا سؤال سبيستون اللي تحت (هامش ± 10) عشان تشوف الشكل.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- ============================================================
-- A margin on number answers.
--
-- «في أي عام ...؟» — a team one year off argues with the host. A
-- question can now carry how close counts as right, shown to the
-- players under the category name: «الهامش المقبول ± 2».
--
-- Set per question (the `margin` column of the question sheet, or the
-- admin panel). Null means the exact answer is required, which is
-- every question until someone decides otherwise.
--
-- The importer reads it, both board functions hand it to the screen,
-- the admin list shows it, and admin_set_question_margin edits one.
-- An empty margin cell on a re-upload keeps the margin that is there.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.questions
  add column if not exists answer_margin numeric;

do $$
begin
  alter table public.questions
    add constraint questions_answer_margin_positive
    check (answer_margin is null or answer_margin > 0);
exception when duplicate_object then null;
end $$;

comment on column public.questions.answer_margin is
  $$How far off a number answer may be and still count, in the answer's
    own unit (2 for a year, 10 for «130 مليون»). Null = exact.$$;

-- ── The importer ────────────────────────────────────────────

create or replace function public.admin_import_questions(p_rows jsonb)
returns table(row_index integer, category_slug text, outcome text, detail text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_points    integer;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_level smallint;
  v_img       text;
  v_ans_img   text;
  v_old_img   text;
  v_old_aimg  text;
  v_vid       text;
  v_vposter   text;
  v_ans_vid   text;
  v_ans_vpost text;
  v_old_vid   text;
  v_old_vpost text;
  v_old_avid  text;
  v_old_avpst text;
  v_margin    numeric;
  v_old_margin numeric;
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

    -- Optional. Blank means "no media", never an empty string, which would
    -- satisfy a NOT NULL check and then render as a broken element.
    v_img       := nullif(btrim(coalesce(r ->> 'image_url', '')), '');
    v_ans_img   := nullif(btrim(coalesce(r ->> 'answer_image_url', '')), '');
    v_vid       := nullif(btrim(coalesce(r ->> 'video_url', '')), '');
    v_vposter   := nullif(btrim(coalesce(r ->> 'video_poster_url', '')), '');
    v_ans_vid   := nullif(btrim(coalesce(r ->> 'answer_video_url', '')), '');
    v_ans_vpost := nullif(btrim(coalesce(r ->> 'answer_video_poster_url', '')), '');

    -- Optional: how far off a number answer may be. Read in its own
    -- block so a typo in one row is that row's error, not the batch's.
    v_margin := null;
    begin
      v_margin := nullif(btrim(coalesce(r ->> 'answer_margin', '')), '')::numeric;
    exception when others then
      v_margin := -1;
    end;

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

    -- Said separately from the picture check so the message names the thing
    -- that is actually wrong. «رابط الصورة غلط» about a video sends the
    -- author hunting through the wrong column.
    if (v_vid is not null and v_vid !~ '^https://[^[:space:]]+$')
       or (v_vposter is not null and v_vposter !~ '^https://[^[:space:]]+$')
       or (v_ans_vid is not null and v_ans_vid !~ '^https://[^[:space:]]+$')
       or (v_ans_vpost is not null and v_ans_vpost !~ '^https://[^[:space:]]+$') then
      detail := 'video URLs must start with https:// and contain no spaces';
      return next;
      continue;
    end if;

    if v_margin is not null and v_margin <= 0 then
      detail := 'margin must be a number above 0';
      return next;
      continue;
    end if;

    -- A poster with no clip behind it is a still picture pretending to be a
    -- video: the screen would show a play control that plays nothing.
    if (v_vposter is not null and v_vid is null)
       or (v_ans_vpost is not null and v_ans_vid is null) then
      detail := 'a poster image needs a video beside it';
      return next;
      continue;
    end if;

    -- Text AND answer. A category can hold several questions that read the
    -- same -- "ما هو اسم هذي الشخصية؟" over four different pictures -- and
    -- matching on the text alone made rows 2, 3 and 4 overwrite row 1
    -- instead of joining it.
    select q.id, q.level, q.image_url, q.answer_image_url,
           q.video_url, q.video_poster_url,
           q.answer_video_url, q.answer_video_poster_url, q.answer_margin
      into v_existing, v_old_level, v_old_img, v_old_aimg,
           v_old_vid, v_old_vpost, v_old_avid, v_old_avpst, v_old_margin
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar))   = md5(v_text)
       and md5(btrim(q.answer_ar)) = md5(v_answer);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar,
                                   image_url, answer_image_url,
                                   video_url, video_poster_url,
                                   answer_video_url, answer_video_poster_url,
                                   answer_margin)
      values (v_cat, v_level, v_text, v_answer, v_img, v_ans_img,
              v_vid, v_vposter, v_ans_vid, v_ans_vpost, v_margin);
      outcome := 'inserted';
    elsif v_old_level is distinct from v_level
       -- A row whose only change is a picture is still a change. Leaving
       -- media out of this comparison would report "unchanged" and then
       -- not write it.
       or v_old_img is distinct from v_img
       or v_old_aimg is distinct from v_ans_img
       or v_old_vid is distinct from v_vid
       or v_old_vpost is distinct from v_vposter
       or v_old_avid is distinct from v_ans_vid
       or v_old_avpst is distinct from v_ans_vpost
       -- An empty margin cell keeps the margin that is there.
       or (v_margin is not null and v_old_margin is distinct from v_margin) then
      update public.questions
         set level                   = v_level,
             image_url               = v_img,
             answer_image_url        = v_ans_img,
             video_url               = v_vid,
             video_poster_url        = v_vposter,
             answer_video_url        = v_ans_vid,
             answer_video_poster_url = v_ans_vpost,
             answer_margin           = coalesce(v_margin, v_old_margin),
             is_active               = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$function$;

-- ── The board hands the margin to the screen ────────────────
-- Same columns as before plus answer_margin. Recreating a function resets
-- its grants, so the hardening rule (players reach these only through
-- create_game / replay_game, which charge) is applied again below.

drop function if exists public.build_board(uuid[], boolean);

create function public.build_board(
  p_category_ids uuid[],
  p_free         boolean default false
)
returns table (
  question_id             uuid,
  category_id             uuid,
  category_slug           text,
  category_name_ar        text,
  category_image_url      text,
  level                   smallint,
  points                  smallint,
  text_ar                 text,
  answer_ar               text,
  image_url               text,
  answer_image_url        text,
  video_url               text,
  video_poster_url        text,
  answer_video_url        text,
  answer_video_poster_url text,
  answer_margin           numeric,
  column_index            smallint,
  row_index               smallint,
  is_repeat               boolean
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

  if not p_free and not public.can_play(v_user) then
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

  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id
      and q.level = lv.level
      and q.is_active
      and q.is_sample = p_free
  ) < 2;
  if v_problem is not null then
    if p_free then
      raise exception 'category_has_no_sample: %', v_problem using errcode = '22023';
    end if;
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
      c.image_url,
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
      c.image_url     as category_image_url,
      q.level,
      q.text_ar,
      q.answer_ar,
      q.image_url,
      q.answer_image_url,
      q.video_url,
      q.video_poster_url,
      q.answer_video_url,
      q.answer_video_poster_url,
      q.answer_margin,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by
          case when p_free then md5(q.id::text) end,
          sq.seen_at nulls first,
          random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active and q.is_sample = p_free
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.category_image_url,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.image_url,
    r.answer_image_url,
    r.video_url,
    r.video_poster_url,
    r.answer_video_url,
    r.answer_video_poster_url,
    r.answer_margin,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

-- A replay deals the identical board again, through its own function. Left
-- out, a rematch of a video question would silently lose its clip — the one
-- place the omission would look like the video feature being broken rather
-- than absent.

drop function if exists public.board_from_ids(uuid[]);

create function public.board_from_ids(p_ids uuid[])
returns table (
  question_id             uuid,
  category_id             uuid,
  category_slug           text,
  category_name_ar        text,
  category_image_url      text,
  level                   smallint,
  points                  smallint,
  text_ar                 text,
  answer_ar               text,
  image_url               text,
  answer_image_url        text,
  video_url               text,
  video_poster_url        text,
  answer_video_url        text,
  answer_video_poster_url text,
  answer_margin           numeric,
  column_index            smallint,
  row_index               smallint,
  is_repeat               boolean
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    c.image_url,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    q.image_url,
    q.answer_image_url,
    q.video_url,
    q.video_poster_url,
    q.answer_video_url,
    q.answer_video_poster_url,
    q.answer_margin,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$function$;

revoke all on function public.build_board(uuid[], boolean) from public, anon, authenticated;
revoke all on function public.board_from_ids(uuid[])       from public, anon, authenticated;

-- ── Admin: list and edit ────────────────────────────────────

drop function if exists public.admin_list_questions(uuid);

create function public.admin_list_questions(p_category_id uuid)
returns table (
  id               uuid,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  image_url        text,
  answer_image_url text,
  answer_margin    numeric,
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
         q.image_url, q.answer_image_url, q.answer_margin, q.is_active
  from public.questions q
  where q.category_id = p_category_id and q.game = 'seen-jeem'
  order by q.level, q.text_ar, q.answer_ar;
end;
$$;

revoke all on function public.admin_list_questions(uuid) from public, anon;
grant execute on function public.admin_list_questions(uuid) to authenticated;

-- Null clears it: the answer must be exact again.
create or replace function public.admin_set_question_margin(
  p_question_id uuid,
  p_margin      numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if p_margin is not null and p_margin <= 0 then
    raise exception 'margin_must_be_positive' using errcode = '22023';
  end if;

  update public.questions set answer_margin = p_margin, updated_at = now()
   where id = p_question_id;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_set_question_margin(uuid, numeric) from public, anon;
grant execute on function public.admin_set_question_margin(uuid, numeric) to authenticated;

commit;

-- ── عيّنة: سؤال سبيستون بهامش ± 10 (مليون) ──────────────────
-- عشان تشوف شكل الهامش في اللعبة. تقدر تغيّره أو تشيله من لوحة الأدمن.
update public.questions
   set answer_margin = 10
 where regexp_replace(btrim(text_ar), '\s+', ' ', 'g')
       = 'كم مليون مشاهد ذكرت سبيستون أنها تصل إليهم في العالم العربي حوالي عام 2016؟';
