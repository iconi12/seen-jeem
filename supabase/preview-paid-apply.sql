-- ═══════════════════════════════════════════════════════════════
-- سؤال «تجربة الفئة» ما يطلع في الألعاب المدفوعة
--
-- شغّل هذا في Supabase → SQL Editor.
-- السؤال اللي يشوفه أي أحد في «تجربة الفئة» مع جوابه ما عاد ينسحب في
-- لوحة لعبة مدفوعة، وما ينحسب في عدد أسئلة الفئة.
-- (الأسئلة المعلّمة كعيّنة is_sample كانت أصلاً ما تطلع في المدفوعة.)
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- The «تجربة الفئة» question does not come up in a paid game.
--
-- A category's preview question is shown, with its answer, to anyone who
-- opens the «i» on the card — before playing, and without an account.
-- It was also left in the normal pool, so a group that paid for a game
-- could be dealt a question whose answer they had just read.
--
-- A paid board now never draws it:
--   • build_board — both where it checks a category can fill its three
--     levels and where it picks the questions;
--   • list_categories — the counts and «is this category playable», so
--     the picker never offers a category the board would then refuse.
--
-- The free sample game is unchanged: it is dealt from the samples, and a
-- preview question that is also a sample may still be part of it.
--
-- (Questions marked is_sample were already kept out of paid games.)
--
-- build_board is long and was already edited in place once
-- (20261109004200_free_games.sql); the same is done here rather than
-- copying it whole, and the migration stops if the two lines it expects
-- are not there.
--
-- Needs 20261126000100_admin_sees_unpublished.sql applied first
-- (list_categories.section_published).
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- ── The board ───────────────────────────────────────────────

do $$
declare
  v_fn   regprocedure := to_regprocedure('public.build_board(uuid[], boolean)');
  v_def  text;
  v_new  text;
  v_old  constant text := 'q.is_sample = p_free';
  v_add  constant text :=
    'q.is_sample = p_free'
    || ' and (p_free or not exists (select 1 from public.categories pc'
    || ' where pc.preview_question_id = q.id))';
begin
  if v_fn is null then
    raise exception 'preview_not_in_paid_games: build_board is missing';
  end if;

  v_def := pg_get_functiondef(v_fn);
  if v_def like '%preview_question_id%' then
    return; -- already done
  end if;

  -- Exactly two: the «two per level» check and the pick itself.
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'preview_not_in_paid_games: build_board is not as expected';
  end if;

  v_new := replace(v_def, v_old, v_add);
  -- CREATE OR REPLACE with the same signature keeps the grants.
  execute v_new;
end $$;

-- ── The picker ──────────────────────────────────────────────
-- As in 20261126000100_admin_sees_unpublished.sql, counting the same
-- pool the board draws from.

create or replace function public.list_categories(p_free boolean default false)
returns table (
  id                uuid,
  slug              text,
  name_ar           text,
  letter_ar         text,
  image_url         text,
  section_id        text,
  section_title     text,
  sort_order        smallint,
  total_count       integer,
  unseen_count      integer,
  is_playable       boolean,
  section_published boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.slug, c.name_ar, c.letter_ar, c.image_url, c.section_id, s.title_ar, c.sort_order,
    stats.total_count, stats.unseen_count, stats.is_playable,
    (s.id is null or s.is_published)
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer as total_count,
      -- The demo is meant to repeat, so nothing in it is ever "seen".
      case
        when p_free then count(*)::integer
        else count(*) filter (where sq.question_id is null)::integer
      end as unseen_count,
      (
        -- In free mode playability is measured against the samples.
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id
            and q2.is_active
            and q2.is_sample = p_free
            -- A paid game never deals the «تجربة الفئة» question.
            and (p_free or q2.id is distinct from c.preview_question_id)
          group by q2.level
          having count(*) >= 2
        ) ok
      ) as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id
      and q.is_active
      and q.is_sample = p_free
      and (p_free or q.id is distinct from c.preview_question_id)
  ) stats
  where c.is_active
    and (s.id is null or s.is_published or (select public.is_admin()))
  order by c.sort_order, c.name_ar;
$$;

commit;

-- للتأكد: فئات صارت ما تكفي للعبة مدفوعة بعد استبعاد سؤال التجربة
-- (المفروض ما يطلع ولا صف).
select c.name_ar as "الفئة"
  from public.categories c
 where c.is_active
   and c.preview_question_id is not null
   and exists (
     select 1
       from (values (1), (2), (3)) as lv(level)
      where (select count(*) from public.questions q
              where q.category_id = c.id and q.is_active and not q.is_sample
                and q.level = lv.level) >= 2
        and (select count(*) from public.questions q
              where q.category_id = c.id and q.is_active and not q.is_sample
                and q.level = lv.level
                and q.id <> c.preview_question_id) < 2
   )
 order by c.name_ar;
