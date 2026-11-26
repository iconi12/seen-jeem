-- ═══════════════════════════════════════════════════════════════
-- حروف: خمسة أسئلة تجريبية لكل حرف بدل عشرة
--
-- شغّل هذا في Supabase → SQL Editor.
-- كل حرف يبقى له خمسة أسئلة عيّنة، والباقي يرجع للأسئلة المدفوعة.
-- وبعد أي رفع جديد لأسئلة حروف، التعبئة التلقائية توقف عند خمسة.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- حروف: five sample questions per letter, not ten.
--
-- The free game is dealt from the samples, so ten samples per letter
-- meant ten free questions per letter. Five is enough to try the game.
--
--   1. Every letter that has more than five samples keeps five and the
--      rest go back to the paid questions. The five kept are the first
--      five in the order the free game already deals them (md5 of the
--      id), so a free board that has been seen keeps the same opening
--      questions.
--   2. admin_seal_huroof_samples() — which runs after every حروف upload
--      and tops each letter up — now tops up to five. Without this the
--      next upload would mark them back up to ten.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- ── 1. Trim what is there ───────────────────────────────────

with ranked as (
  select q.id,
         row_number() over (
           partition by q.answer_letter
           -- Active ones first, so a switched-off question never takes one
           -- of the five places.
           order by (not q.is_active), md5(q.id::text)
         ) as rn
    from public.questions q
   where q.game = 'huroof' and q.is_sample
)
update public.questions q
   set is_sample = false, updated_at = now()
  from ranked r
 where r.id = q.id and r.rn > 5;

-- ── 2. Top up to five from now on ───────────────────────────

create or replace function public.admin_seal_huroof_samples()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_marked integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  with stock as (
    select
      q.answer_letter as letter,
      count(*)                                  as total,
      count(*) filter (where q.is_sample)       as have
    from public.questions q
    where q.game = 'huroof' and q.is_active and q.answer_letter is not null
    group by q.answer_letter
  ),
  target as (
    -- Five for the free game, but never at the cost of the paid deal's ten.
    select letter,
           have,
           greatest(0, least(5, total - 10)) as want
    from stock
  ),
  short as (
    select letter, want - have as need from target where want > have
  ),
  picked as (
    select x.id
    from (
      select q.id,
             q.answer_letter as letter,
             row_number() over (
               partition by q.answer_letter order by random()
             ) as rn
      from public.questions q
      join short s on s.letter = q.answer_letter
      where q.game = 'huroof' and q.is_active and not q.is_sample
    ) x
    join short s on s.letter = x.letter
    where x.rn <= s.need
  ),
  done as (
    update public.questions
       set is_sample = true, updated_at = now()
     where id in (select id from picked)
    returning 1
  )
  select count(*)::integer into v_marked from done;

  return v_marked;
end;
$$;

comment on function public.admin_seal_huroof_samples() is
  $$Tops every حروف letter's sample up to min(5, total − 10), leaving the
    paid side a full ten-candidate deal. Adds only; never re-rolls.$$;

commit;

-- للتأكد: كم عيّنة لكل حرف بعد التغيير (المفروض ولا حرف فوق خمسة).
select answer_letter as "الحرف",
       count(*) filter (where is_sample)     as "عيّنات",
       count(*) filter (where not is_sample) as "مدفوعة"
  from public.questions
 where game = 'huroof' and is_active
 group by answer_letter
 order by answer_letter;
