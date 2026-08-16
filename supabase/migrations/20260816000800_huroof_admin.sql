-- ============================================================
-- حروف — getting questions in, and seeing what is still missing.
--
-- The importer takes two columns and nothing else: the question and the
-- answer. There is no letter column and there deliberately never will be
-- one — `answer_letter` is a generated column, so the board letter is the
-- database's conclusion about the answer, not a claim a spreadsheet made
-- about it. A typo in an answer moves the question to a different hexagon
-- automatically; a typo in a letter column would have quietly filed a ب
-- word under م forever.
-- ============================================================

create or replace function public.admin_import_huroof(p_rows jsonb)
returns table (
  row_index integer,
  letter    text,
  outcome   text,   -- inserted | updated | unchanged | error
  detail    text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  r          jsonb;
  i          integer := 0;
  v_text     text;
  v_answer   text;
  v_letter   text;
  v_existing uuid;
  v_old_ans  text;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i         := i + 1;
    row_index := i;
    letter    := null;
    outcome   := 'error';
    detail    := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    v_letter := public.huroof_letter(v_answer);
    letter   := v_letter;

    -- Said in full, because "row 214 failed" sends someone hunting through a
    -- spreadsheet: ث ذ ظ are off the board, and a Latin or numeric answer
    -- has no hexagon at all.
    if v_letter is null then
      detail := format('«%s» cannot be filed: its first letter is not one of the 25', v_answer);
      return next;
      continue;
    end if;

    -- Matched on the question text alone, which is exactly what
    -- questions_huroof_unique_text_idx enforces. Matching on the letter too
    -- would look like a tighter key but is the opposite: correcting an answer
    -- from الرباط to مراكش would find nothing under م and insert a second
    -- copy of the question, leaving the stale one on the ر hexagon.
    select q.id, q.answer_ar
      into v_existing, v_old_ans
      from public.questions q
     where q.game = 'huroof'
       and md5(btrim(q.text_ar)) = md5(v_text);

    if v_existing is null then
      insert into public.questions (game, category_id, level, text_ar, answer_ar)
      values ('huroof', null, null, v_text, v_answer);
      outcome := 'inserted';
    elsif v_old_ans is distinct from v_answer then
      update public.questions
         set answer_ar = v_answer, is_active = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$$;

-- ── What is still missing ───────────────────────────────────
-- The board needs all 25 letters. One empty letter and there is no game,
-- so the admin screen shows the whole grid rather than a total.

create or replace function public.admin_huroof_overview()
returns table (
  letter   text,
  total    integer,   -- every حروف question filed under this letter
  active   integer,   -- the ones a board may actually draw
  in_games integer    -- how many boards have already used one
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- Raised, not silently empty: a non-admin seeing an all-zero grid would
  -- read it as "the bank is empty" and go looking for a bug that is not there.
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  return query
  select l.letter,
         count(q.id)::integer,
         count(q.id) filter (where q.is_active)::integer,
         count(distinct sq.game_id)::integer
  from unnest(public.huroof_letters()) as l(letter)
  left join public.questions q
    on q.game = 'huroof' and q.answer_letter = l.letter
  left join public.seen_questions sq
    on sq.question_id = q.id
  group by l.letter
  order by l.letter;
end;
$$;

revoke all on function public.admin_import_huroof(jsonb)   from public, anon;
revoke all on function public.admin_huroof_overview()      from public, anon;
grant execute on function public.admin_import_huroof(jsonb) to authenticated;
grant execute on function public.admin_huroof_overview()    to authenticated;
