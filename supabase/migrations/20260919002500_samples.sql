-- العيّنات: the free demo, carved out of the paid content.
--
-- A handful of questions per category (and per حروف letter) are marked
-- `is_sample`. The free game sees ONLY those; the paid game NEVER sees them,
-- no matter how many times it is bought.
--
-- ── Why a flag and not a separate table ─────────────────────
--
-- The demo has to be the SAME for everybody — someone who makes a second
-- account must get the identical game, or the free tier is just an unpaid
-- subscription. A column on the question is the only place that property
-- lives for free: the selection happens once, at upload, and is then a fact
-- about the question rather than something recomputed per player.
--
-- ── The affordability rule ──────────────────────────────────
--
-- `build_board` demands two active questions at EVERY level, per category.
-- A category holding exactly six (2/2/2) is accepted by the admin panel
-- today and reports «تكفي ١ مباراة». Take two per level out of it for the
-- demo and the paid game is left with nothing — and it does not fail at
-- upload, it fails months later in front of a paying customer.
--
-- So a category is sampled only if it can afford it: four active questions
-- at every level. Two leave, two stay, and the board still builds. A
-- category that cannot afford it is not rejected — it simply never appears
-- in the free tier.
--
-- حروف is the same idea with different arithmetic: a deal wants ten
-- candidates per letter, so the sample is `min(10, total - 10)` and the paid
-- side always keeps a full shortlist. Thin letters give a partial sample
-- rather than none; a hexagon with four questions on it still plays.
--
-- Idempotent — safe to run more than once.

begin;

-- ── The flag ────────────────────────────────────────────────

alter table public.questions
  add column if not exists is_sample boolean not null default false;

comment on column public.questions.is_sample is
  $$The free demo. Chosen once at upload and then frozen: the paid game
    filters these out, the free game sees nothing else, and every account
    gets the same ones. Never recomputed per player.$$;

-- Partial, because samples are a small fraction of the table and the free
-- path is the one that needs to find them quickly. The paid path keeps
-- using questions_category_level_idx.
create index if not exists questions_sample_sj_idx
  on public.questions (category_id, level)
  where is_active and is_sample and game = 'seen-jeem';

create index if not exists questions_sample_hf_idx
  on public.questions (answer_letter)
  where is_active and is_sample and game = 'huroof';

-- ── A game knows whether it is the free one ─────────────────
--
-- The host's phone calls huroof_host_cell with a room token and nothing
-- else — it has no idea which mode the room is in, and threading a flag
-- through every call from three different screens would mean three places
-- to get it wrong. The game row is the single source of truth instead.

alter table public.games
  add column if not exists is_free boolean not null default false;

comment on column public.games.is_free is
  $$This game was dealt from the samples. Read by the host-phone functions
    so they know not to record shown/seen, and by «التالي» so it can say
    there is no more rather than return an empty list.$$;

-- ── سين جيم: seal a category's sample ───────────────────────
--
-- Called AFTER the whole upload, not inside the importer: the client sends
-- a large file in batches of two hundred, so an importer that sealed on its
-- way out would draw the sample from the first batch and then find the
-- guard satisfied for every batch after it.
--
-- Returns how many questions it marked, so the admin screen can say so.

create or replace function public.admin_seal_samples(p_category_id uuid default null)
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

  with candidate as (
    -- A category that already has a sample is left alone. Re-uploading a
    -- category to fix a typo or add pictures must not re-roll a demo that
    -- players have already seen.
    select c.id
    from public.categories c
    where (p_category_id is null or c.id = p_category_id)
      and not exists (
        select 1 from public.questions s
        where s.category_id = c.id and s.is_sample
      )
  ),
  by_level as (
    select q.category_id, q.level, count(*) as n
    from public.questions q
    join candidate cd on cd.id = q.category_id
    where q.is_active and q.game = 'seen-jeem'
    group by q.category_id, q.level
  ),
  affordable as (
    -- All three levels, four or more at each. A level missing from by_level
    -- has no questions at all and fails this by not being counted.
    select category_id
    from by_level
    where n >= 4
    group by category_id
    having count(*) = 3
  ),
  picked as (
    select x.id
    from (
      select q.id,
             row_number() over (
               partition by q.category_id, q.level order by random()
             ) as rn
      from public.questions q
      join affordable a on a.category_id = q.category_id
      where q.is_active and q.game = 'seen-jeem'
    ) x
    where x.rn <= 2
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

comment on function public.admin_seal_samples(uuid) is
  $$Marks two random questions per level as the category's free sample, once
    and only once, and only if every level can spare them. Call it after the
    last batch of an upload. Null seals every category that qualifies.$$;

-- ── حروف: top a letter's sample up to its target ────────────
--
-- Unlike a سين جيم category, a letter is never uploaded as a unit — rows
-- accumulate across files over months. So this is a top-up rather than a
-- one-shot seal: it adds what is missing and never moves what is there.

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
    -- Ten for the demo, but never at the cost of the paid deal's own ten.
    select letter,
           have,
           greatest(0, least(10, total - 10)) as want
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
  $$Tops every حروف letter's sample up to min(10, total − 10), leaving the
    paid side a full ten-candidate deal. Adds only; never re-rolls.$$;

-- ── What the admin screen needs to see ──────────────────────
--
-- Without this the free tier is a black box: it is thin, and there is no way
-- to tell whether that is six categories short or one letter short.

create or replace function public.admin_sample_readiness()
returns table (
  sj_ready      integer,   -- categories with a full 2-per-level sample
  sj_needed     integer,   -- how many a free board takes
  sj_short      integer,   -- categories that cannot afford one
  hf_letters    integer,   -- letters carrying any sample
  hf_needed     integer,   -- hexagons on a board
  hf_questions  integer    -- حروف sample questions in total
)
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      -- A category is ready only when ALL THREE of its levels carry two
      -- samples. Two levels out of three builds nothing.
      select count(*)::integer
      from (
        select lv.category_id
        from (
          select q.category_id, q.level
          from public.questions q
          where q.game = 'seen-jeem' and q.is_active and q.is_sample
          group by q.category_id, q.level
          having count(*) >= 2
        ) lv
        group by lv.category_id
        having count(*) = 3
      ) ok
    ),
    6,
    (
      -- Cannot afford one: some level holds fewer than four active
      -- questions, so taking two would starve the paid board.
      select count(*)::integer
      from public.categories c
      where c.is_active
        and not exists (
          select 1
          from (
            select q.level
            from public.questions q
            where q.category_id = c.id and q.is_active and q.game = 'seen-jeem'
            group by q.level
            having count(*) >= 4
          ) lv
          having count(*) = 3
        )
    ),
    (
      select count(distinct q.answer_letter)::integer
      from public.questions q
      where q.game = 'huroof' and q.is_active and q.is_sample
    ),
    public.huroof_hex_count(),
    (
      select count(*)::integer
      from public.questions q
      where q.game = 'huroof' and q.is_active and q.is_sample
    );
$$;

revoke all on function public.admin_seal_samples(uuid)        from public, anon;
revoke all on function public.admin_seal_huroof_samples()     from public, anon;
revoke all on function public.admin_sample_readiness()        from public, anon;

grant execute on function public.admin_seal_samples(uuid)     to authenticated;
grant execute on function public.admin_seal_huroof_samples()  to authenticated;
grant execute on function public.admin_sample_readiness()     to authenticated;

commit;
