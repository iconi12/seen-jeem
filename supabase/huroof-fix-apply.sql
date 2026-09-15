-- ============================================================
-- فطنة — إصلاح تكرار أسئلة حروف + زر «التالي».
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ── ليش الأسئلة كانت تتكرر ──
-- كل خلية توزّع عشرة أسئلة مرشّحة، وجوال المضيف يعرضها كلها. بس
-- اللي كان ينحفظ منها هو السؤال اللي تكشفه فقط. التسعة الباقية —
-- اللي قريتها بعينك على الجوال — عند القاعدة «ما شافهم أحد»، فترجع
-- في اللعبة الجاية. مع بنك ٢٠٠ سؤال للحرف، احتمال إن واحد منهم يرجع
-- في اللعبة اللي بعدها مباشرة ٤١٪.
--
-- الحل مو إننا نحسبهم كلهم «مكشوفين» — كذا اللعبة الوحدة تحرق ٢٥٠
-- سؤال بدل ٢٥، وبنك يكفي عشرين لعبة يصير يكفي لعبتين. صار فيه ثلاث
-- طبقات بدل طبقتين:
--
--   ٠) ما انعرض على هذا المضيف أبداً        ← يجي أول
--   ١) انعرض في قائمة ولا انكشف            ← بعد ما تخلص الطبقة صفر
--   ٢) انكشف في غرفة                       ← آخر شي
--
-- ما فيه سؤال ينحذف من الدورة أبداً — البنك محدود ولازم يلف — بس
-- يلف بالترتيب اللي يخلّي التكرار أقل ما يمكن.
--
-- ── زر «التالي» ──
-- huroof_host_more يضيف عشرة أسئلة جديدة للخلية المفتوحة، ويكتبها
-- على اللوحة مو يرجّعها بس — عشان لو المضيف حدّث جواله ما تروح.
-- وفيه سقف ٥٠ سؤال للخلية عشان ضغطة متكررة ما تستنزف الحرف.
--
-- ── لو لسا ما شغّلت huroof-ten-apply.sql ──
-- هذا الملف يحدّث huroof_start كامل ويحط الافتراضي على عشرة، فما
-- تحتاج تشغّل ذاك بعده.
-- ============================================================

-- حروف: stop repeating questions, and let the host ask for more.
--
-- ── The repeat ──────────────────────────────────────────────
--
-- `huroof_start` deals ten candidates per hexagon and the host's phone shows
-- all ten. Only the ONE the host reveals was ever recorded, so the other
-- nine — which the host read off their screen — stayed "never served" as far
-- as the next deal was concerned. With a two-hundred-question letter the
-- chance that at least one of them comes back in the very next game is 41%.
-- That is the repeat people notice: not the answer they gave out, but the
-- question they read a minute ago.
--
-- Recording all ten as *seen* would fix it and cost too much: a game would
-- burn 250 questions instead of 25, and a bank that lasts twenty games would
-- last two. So there are three tiers instead of two:
--
--   0. never put in front of this host          ← dealt first
--   1. shown in a shortlist, never revealed     ← dealt once tier 0 is dry
--   2. revealed to a room                       ← dealt last
--
-- Nothing is ever excluded — a finite bank has to wrap around eventually —
-- but it wraps in the order that makes the repeat least noticeable.
--
-- ── The «التالي» button ─────────────────────────────────────
--
-- `huroof_host_more` appends a fresh shortlist to one hexagon when the ten
-- on offer do not suit the room. It APPENDS TO THE BOARD rather than just
-- returning rows, because `huroof_host_cell` reads the board — a host phone
-- that reloads must not lose the questions it just asked for.
--
-- Idempotent — safe to run more than once.

begin;

-- ── Tier 1: shown, not revealed ─────────────────────────────

create table if not exists public.shown_questions (
  user_id     uuid not null references auth.users (id)     on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  shown_at    timestamptz not null default now(),
  primary key (user_id, question_id)
);

comment on table public.shown_questions is
  $$A question that was put in front of a host and not revealed. Weaker than
    seen_questions: it pushes a question to the back of the queue without
    spending it. Written by huroof_host_cell and huroof_host_more.$$;

create index if not exists shown_questions_user_shown_at_idx
  on public.shown_questions (user_id, shown_at);

alter table public.shown_questions enable row level security;

-- Nobody reads or writes this directly. The host's phone is anonymous and
-- reaches it only through the security-definer functions below, exactly as
-- it reaches seen_questions.
drop policy if exists shown_select_own on public.shown_questions;
create policy shown_select_own on public.shown_questions
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ── The ordering, in one place ──────────────────────────────
--
-- Both the deal and «التالي» rank candidates the same way, and a rule
-- written twice is a rule that drifts. `random()` is VOLATILE, so this
-- function has to be too, or Postgres is free to evaluate it once and hand
-- every row the same tie-break.

create or replace function public.huroof_rank(
  p_seen_at  timestamptz,
  p_shown_at timestamptz
)
returns record
language sql
volatile
as $$
  select
    case
      when p_seen_at  is not null then 2
      when p_shown_at is not null then 1
      else 0
    end,
    coalesce(p_seen_at, p_shown_at),
    random();
$$;

comment on function public.huroof_rank(timestamptz, timestamptz) is
  $$Documentation of the three tiers. The queries below inline the same
    expression: a SQL function returning `record` cannot be expanded into an
    ORDER BY list, and splitting the rule across a function call and an
    inlined copy would be worse than one honest copy in each query.$$;

-- ── The deal ────────────────────────────────────────────────
--
-- Regenerated from 20260829002100 with the ORDER BY changed and the shown
-- join added. Nothing else moved.

create or replace function public.huroof_start(
  p_code           text,
  p_host_token     text,
  p_team_a         text default 'الأخضر',
  p_team_b         text default 'البرتقالي',
  p_candidates     smallint default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_missing text[];
  v_board   jsonb;
  v_game    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_code is null or p_code !~ '^[A-Z2-9]{6}$' then
    raise exception 'bad_room_code' using errcode = '22023';
  end if;

  if p_host_token is null or p_host_token !~ '^[A-Z2-9]{22,64}$' then
    raise exception 'bad_host_token' using errcode = '22023';
  end if;

  select array_agg(c.letter order by c.letter)
    into v_missing
  from public.huroof_coverage() c
  where c.question_count = 0;

  if coalesce(array_length(public.huroof_letters(), 1), 0)
     - coalesce(array_length(v_missing, 1), 0) < public.huroof_hex_count()
  then
    raise exception 'not_enough_letters: % of % covered, empty: %',
      coalesce(array_length(public.huroof_letters(), 1), 0)
        - coalesce(array_length(v_missing, 1), 0),
      public.huroof_hex_count(),
      array_to_string(v_missing, '، ')
      using errcode = 'P0002';
  end if;

  -- Three tiers, then oldest first inside a tier, then random among equals.
  -- The old rule was `sq.seen_at nulls first, random()`, which put a
  -- question the host had read last week in the same bucket as one nobody
  -- has ever opened.
  with ranked as (
    select
      q.id,
      q.answer_letter,
      row_number() over (
        partition by q.answer_letter
        order by
          case
            when sq.seen_at  is not null then 2
            when sh.shown_at is not null then 1
            else 0
          end,
          coalesce(sq.seen_at, sh.shown_at),
          random()
      ) as pick
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
    left join public.shown_questions sh
      on sh.question_id = q.id and sh.user_id = v_user
    where q.game = 'huroof' and q.is_active
  ),
  per_letter as (
    select r.answer_letter as letter,
           jsonb_agg(r.id order by r.pick) as question_ids
    from ranked r
    where r.pick <= greatest(p_candidates, 1)
    group by r.answer_letter
  ),
  shuffled as (
    select p.letter, p.question_ids, row_number() over (order by random()) as ord
    from per_letter p
  )
  select jsonb_agg(jsonb_build_object('letter', s.letter, 'question_ids', s.question_ids)
                   order by s.ord)
    into v_board
  from shuffled s
  where s.ord <= public.huroof_hex_count();

  insert into public.games (host_id, game, category_ids, board, team_a_name, team_b_name)
  values (v_user, 'huroof', null, v_board, p_team_a, p_team_b)
  returning id into v_game;

  begin
    insert into public.huroof_rooms (game_id, owner_id, code, host_token)
    values (v_game, v_user, p_code, p_host_token);
  exception when unique_violation then
    raise exception 'room_code_taken' using errcode = '23505';
  end;

  return jsonb_build_object(
    'game_id',    v_game,
    'code',       p_code,
    'host_token', p_host_token,
    'letters',    (select jsonb_agg(e -> 'letter') from jsonb_array_elements(v_board) e)
  );
end;
$$;

-- ── Reading a hexagon now records what it showed ────────────
--
-- Was `stable`. It writes now, so it cannot be — a stable function is not
-- allowed to modify the database, and Postgres would reject the insert at
-- run time rather than at creation.
--
-- The recording is what closes the loop: the nine candidates the host
-- scrolled past are marked tier 1 the moment they are handed over, so the
-- next deal prefers questions nobody has laid eyes on.

create or replace function public.huroof_host_cell(
  p_host_token text,
  p_hex        smallint
)
returns table (question_id uuid, text_ar text, answer_ar text, is_repeat boolean)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_room public.huroof_rooms;
  v_ids  uuid[];
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  if p_hex < 0 or p_hex >= public.huroof_hex_count() then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  select array_agg((value #>> '{}')::uuid)
    into v_ids
  from public.games g,
       jsonb_array_elements(g.board -> p_hex -> 'question_ids')
  where g.id = v_room.game_id;

  -- `do nothing`, not `do update`: a question that has been REVEALED must
  -- keep its seen_at as the stronger signal, and re-opening the same hexagon
  -- twice in one game should not keep pushing its shortlist further back.
  -- The conflict target is named by its CONSTRAINT, not by its columns.
  -- This function RETURNS TABLE (question_id …), so `question_id` in a
  -- column list resolves to that OUT parameter and Postgres rejects the
  -- statement as ambiguous.
  insert into public.shown_questions (user_id, question_id)
  select v_room.owner_id, u.qid from unnest(v_ids) as u(qid)
  on conflict on constraint shown_questions_pkey do nothing;

  return query
  select q.id,
         q.text_ar,
         q.answer_ar,
         (sq.seen_at is not null)
  from unnest(v_ids) with ordinality as u(qid, ord)
  join public.questions q on q.id = u.qid
  left join public.seen_questions sq
    on sq.question_id = q.id and sq.user_id = v_room.owner_id
  order by u.ord;
end;
$$;

-- ── «التالي»: another shortlist for the same hexagon ────────

create or replace function public.huroof_host_more(
  p_host_token text,
  p_hex        smallint,
  p_count      smallint default 10
)
returns table (question_id uuid, text_ar text, answer_ar text, is_repeat boolean)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_room   public.huroof_rooms;
  v_letter text;
  v_have   uuid[];
  v_new    uuid[];
  -- A ceiling per hexagon. Without one, a host leaning on the button drains
  -- the letter for every future game in a few seconds, and the phone ends up
  -- rendering a list nobody can scroll.
  v_cap    constant int := 50;
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  if p_hex < 0 or p_hex >= public.huroof_hex_count() then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  select g.board -> p_hex ->> 'letter',
         array_agg((e.value #>> '{}')::uuid)
    into v_letter, v_have
  from public.games g,
       jsonb_array_elements(g.board -> p_hex -> 'question_ids') e
  where g.id = v_room.game_id
  group by 1;

  if v_letter is null then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  if coalesce(array_length(v_have, 1), 0) >= v_cap then
    raise exception 'hex_question_cap' using errcode = '54000';
  end if;

  -- Same three tiers as the deal, over this letter only, skipping whatever
  -- is already on the hexagon.
  select array_agg(x.id order by x.pick)
    into v_new
  from (
    select q.id,
           row_number() over (
             order by
               case
                 when sq.seen_at  is not null then 2
                 when sh.shown_at is not null then 1
                 else 0
               end,
               coalesce(sq.seen_at, sh.shown_at),
               random()
           ) as pick
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_room.owner_id
    left join public.shown_questions sh
      on sh.question_id = q.id and sh.user_id = v_room.owner_id
    where q.game = 'huroof'
      and q.is_active
      and q.answer_letter = v_letter
      and not (q.id = any (v_have))
  ) x
  where x.pick <= least(greatest(p_count, 1), v_cap - coalesce(array_length(v_have, 1), 0));

  -- A letter with nothing left is not an error — the host asked, the answer
  -- is "that is all of them". The phone keeps the list it already has.
  if v_new is null then
    return;
  end if;

  update public.games g
     set board = jsonb_set(
           g.board,
           array[p_hex::text, 'question_ids'],
           (g.board -> p_hex -> 'question_ids')
             || (select jsonb_agg(to_jsonb(n::text)) from unnest(v_new) as n)
         )
   where g.id = v_room.game_id;

  insert into public.shown_questions (user_id, question_id)
  select v_room.owner_id, n from unnest(v_new) as n
  on conflict on constraint shown_questions_pkey do nothing;

  return query
  select q.id, q.text_ar, q.answer_ar, (sq.seen_at is not null)
  from unnest(v_new) with ordinality as u(qid, ord)
  join public.questions q on q.id = u.qid
  left join public.seen_questions sq
    on sq.question_id = q.id and sq.user_id = v_room.owner_id
  order by u.ord;
end;
$$;

revoke all on function public.huroof_rank(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.huroof_host_more(text, smallint, smallint) from public;
grant execute on function public.huroof_host_more(text, smallint, smallint) to anon, authenticated;

commit;
