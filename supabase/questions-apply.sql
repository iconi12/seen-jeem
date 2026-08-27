-- ============================================================
-- فطنة — سؤال واحد بعدة صور.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
--
-- بعد تشغيله: أعد رفع ملف CSV نفسه من لوحة التحكّم — الصفوف التي
-- ابتلعها الاستيراد السابق ستُضاف، والصف الباقي لن يتكرّر.
-- ============================================================

-- ============================================================
-- A question is its text AND its answer.
--
-- The original guard, questions_no_duplicate_text_idx, keyed a question
-- on (category, text). That reads as "don't paste the same question
-- twice", and for a written question it is right.
--
-- Picture questions break it. A category of characters, flags or logos
-- asks one prompt over and over — «ما هو اسم هذي الشخصية؟» — and the
-- picture is what changes. Four such rows in a CSV are four different
-- questions, but under the old key they were one: the first row
-- inserted and the next three each UPDATED it, so the import reported
-- three cheerful "updated" rows and the category ended up holding a
-- single question carrying the last row's answer and picture. Silent,
-- and only visible by counting.
--
-- Widening the key to the answer separates them. The cost is stated
-- plainly because it is real: correcting an answer in the CSV and
-- re-importing now INSERTS a corrected copy instead of fixing the
-- original in place, and the original stays in the pool until it is
-- deleted. Correcting an answer is a job for the admin panel, not for
-- a re-import.
--
-- حروف is untouched: its rows have a NULL category_id, so this index
-- never applied to them; they have their own, on text alone.
--
-- Idempotent — safe to run more than once.
-- ============================================================

drop index if exists public.questions_no_duplicate_text_idx;

create unique index if not exists questions_no_duplicate_idx
  on public.questions (category_id, md5(btrim(text_ar)), md5(btrim(answer_ar)));

comment on index public.questions_no_duplicate_idx is
  'One question per (category, text, answer). The answer is in the key so '
  'that a category can ask the same prompt over several pictures.';

-- ── The importer matches on the same key ────────────────────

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

    -- Text AND answer. A category can hold several questions that read the
    -- same -- "ما هو اسم هذي الشخصية؟" over four different pictures -- and
    -- matching on the text alone made rows 2, 3 and 4 overwrite row 1
    -- instead of joining it.
    select q.id, q.level, q.image_url, q.answer_image_url
      into v_existing, v_old_level, v_old_img, v_old_aimg
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar))   = md5(v_text)
       and md5(btrim(q.answer_ar)) = md5(v_answer);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar,
                                   image_url, answer_image_url)
      values (v_cat, v_level, v_text, v_answer, v_img, v_ans_img);
      outcome := 'inserted';
    elsif v_old_level is distinct from v_level
       -- A row whose only change is a picture is still a change. Leaving
       -- images out of this comparison would report "unchanged" and then
       -- not write them.
       or v_old_img is distinct from v_img
       or v_old_aimg is distinct from v_ans_img then
      update public.questions
         set level            = v_level,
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
