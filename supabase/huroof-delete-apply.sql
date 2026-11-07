-- ═══════════════════════════════════════════════════════════════
-- حذف أسئلة حروف من لوحة الأدمن
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف دوال تعرض أسئلة كل حرف، وتحذف سؤال، أو كل أسئلة حرف، أو كل
-- أسئلة حروف. ما يحذف شي بنفسه — بس يجهّز الأزرار. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════
-- ============================================================
-- Listing and deleting حروف questions from the admin panel.
--
-- حروف questions have no category: they are filed by the first letter of
-- their answer (answer_letter). So the panel lists them per letter, and
-- deletes one question, a whole letter, or the entire bank.
--
-- Everything hanging off a question goes with it (seen and shown history
-- cascade). A live حروف game keeps its board as a list of question ids per
-- hexagon; a deleted id simply drops out of that hexagon's list.
--
-- Every function touches حروف rows only — a سين جيم id passed in by
-- mistake is ignored, never deleted.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create or replace function public.admin_huroof_questions(p_letter text)
returns table (
  id        uuid,
  text_ar   text,
  answer_ar text,
  is_active boolean,
  is_sample boolean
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
  select q.id, q.text_ar, q.answer_ar, q.is_active, q.is_sample
    from public.questions q
   where q.game = 'huroof' and q.answer_letter = p_letter
   order by q.answer_ar, q.text_ar;
end;
$$;

revoke all on function public.admin_huroof_questions(text) from public, anon;
grant execute on function public.admin_huroof_questions(text) to authenticated;

-- Some questions, by id. Returns how many went.
create or replace function public.admin_delete_huroof(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  delete from public.questions q
   where q.game = 'huroof' and q.id = any (coalesce(p_ids, '{}'));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.admin_delete_huroof(uuid[]) from public, anon;
grant execute on function public.admin_delete_huroof(uuid[]) to authenticated;

-- Every question of one letter.
create or replace function public.admin_delete_huroof_letter(p_letter text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  delete from public.questions q
   where q.game = 'huroof' and q.answer_letter = p_letter;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.admin_delete_huroof_letter(text) from public, anon;
grant execute on function public.admin_delete_huroof_letter(text) to authenticated;

-- The whole حروف bank.
create or replace function public.admin_delete_huroof_all()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  delete from public.questions q where q.game = 'huroof';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.admin_delete_huroof_all() from public, anon;
grant execute on function public.admin_delete_huroof_all() to authenticated;

commit;
