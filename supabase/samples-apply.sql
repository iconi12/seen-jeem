-- ============================================================
-- فطنة — العيّنات والنسخة المجانية.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ⚠️ الترتيب: طبّق ملفات apply المتأخرة قبل هذا الملف
--    (huroof-fix-apply.sql و rename-apply.sql وغيرها). هذا الملف
--    يعيد تعريف نفس الدوال، فلو جا قبلها راح ترجّعه خطوة للوراء
--    بصمت لما تطبّقها بعده.
--
-- ── وش يسوي ──
--
-- يضيف عمود is_sample على الأسئلة. اللعبة المجانية ما تشوف غيره،
-- واللعبة المدفوعة ما تشوفه أبداً — مهما اشترى.
--
-- ── قاعدة القدرة ──
--
-- build_board يشترط سؤالين نشطين في كل مستوى لكل فئة. الفئة اللي
-- فيها ٦ بالضبط (٢/٢/٢) مقبولة اليوم وتقول «تكفي ١ مباراة» — ولو
-- سحبنا منها سؤالين من كل مستوى للعيّنة، ما بقي للمدفوع ولا سؤال.
-- وما تنكسر وقت الرفع، تنكسر بعد شهور قدام زبون دافع.
--
-- فالفئة تاخذ عيّنة بشرط: ٤ أسئلة نشطة في كل مستوى. اثنين يطلعون
-- واثنين يبقون. واللي ما تتحمّل ما تنرفض — بس ما تظهر في المجاني.
--
-- وحروف نفس الفكرة بحساب ثاني: التوزيعة تبي ١٠ مرشحين للحرف، فالعيّنة
-- min(10, total − 10) والمدفوع دايماً يحتفظ بقائمة كاملة.
--
-- ── لعبة مجانية وحدة لكل حساب ──
--
-- محجوزة في نفس الـ trigger اللي يخصم اللعب المدفوع، عشان تغطي كل
-- الطرق الأربع اللي تنخلق منها لعبة. ولأن games_insert_own يسمح
-- للمستخدم يدخل صف لعبة بنفسه، الـ trigger يحجز الخانة بنفسه بدل
-- ما يصدّق العلم اللي وصله.
--
-- ── نفس اللوحة لكل حساب ──
--
-- في الوضع المجاني الترتيب md5 بدل random، فاللي يسوي حساب ثاني
-- يلقى نفس الأسئلة بالضبط — وإلا النسخة المجانية اشتراك مفتوح لأي
-- أحد عنده إيميل زيادة.
-- ============================================================

-- ── ١) العمود والفهارس ودوال الختم ──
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

-- ── ٢) اللعبة المجانية والعزل ──
-- النسخة المجانية: one free game per account, played out of the samples.
--
-- ── One code path, not two ──────────────────────────────────
--
-- Every selection here is `q.is_sample = p_free`. One expression serves both
-- modes, which is the point: a copied `build_board_free` would drift the
-- first time a bug is fixed in one and not the other, and six months later
-- they would be two different games nobody remembers diverging.
--
-- ── Why the old signatures are dropped ──────────────────────
--
-- Adding a parameter with a default does NOT replace a function in Postgres,
-- it overloads it. `list_categories()` would go on resolving to the old
-- zero-argument version and the free mode would never be reached — silently,
-- with no error anywhere. So each one is dropped by its exact signature
-- first, and the grants are re-issued afterwards because privileges do not
-- survive a drop.
--
-- ── Where the entitlement is enforced ───────────────────────
--
-- In the games_spend trigger, beside the rule it is the exception to.
--
-- `games_spend` already fires BEFORE INSERT on every game row precisely
-- because there are four ways to create one — create_game, huroof_start and
-- two replay paths — and "a rule enforced in three of four places is not a
-- rule". A free game is the one row that must NOT spend a purchased credit,
-- so the skip belongs in the same trigger; anywhere else and the fourth path
-- is the one that gets it wrong.
--
-- It also closes a hole. `games_insert_own` lets any authenticated user
-- INSERT a game row of their own through PostgREST. If the trigger merely
-- read `is_free` and skipped the charge, a client could set the flag itself
-- and never pay. Instead the trigger CLAIMS the account's one free slot in
-- the same statement: the first row to reach it takes the slot, every later
-- one is refused, and a hand-rolled insert is no different from the app's.
--
-- ── Why the game row carries the flag ───────────────────────
--
-- The host's phone calls huroof_host_cell with a room token and nothing
-- else. Threading a mode flag through the main screen, the host phone and
-- every player phone would be three places to get it wrong; `games.is_free`
-- is one place that is already loaded.
--
-- Idempotent — safe to run more than once.

begin;

-- ── The entitlement ─────────────────────────────────────────

create table if not exists public.free_plays (
  user_id  uuid not null references auth.users (id) on delete cascade,
  game     text not null check (game in ('seen-jeem', 'huroof')),
  game_id  uuid references public.games (id) on delete set null,
  used_at  timestamptz not null default now(),
  primary key (user_id, game)
);

comment on table public.free_plays is
  $$One row per (account, game): the free game that account is entitled to.
    The composite primary key is not decoration — it is what stops two
    devices claiming at the same instant and coming away with two games.
    game_id is filled by the games_spend trigger when the row is actually
    created, so re-entering that same game is free and only a SECOND game
    is refused.$$;

alter table public.free_plays enable row level security;

-- Read-only to its owner. Every write goes through the trigger or the
-- security-definer functions below; a client that could UPDATE this table
-- could hand itself unlimited free games.
drop policy if exists free_plays_select_own on public.free_plays;
create policy free_plays_select_own on public.free_plays
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ── Spend, or claim the free one ────────────────────────────

create or replace function public.games_spend_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_free then
    -- The slot is taken by the FIRST row to reach this line and by no other.
    -- `where f.game_id is null` is the whole race guard, and it is inside
    -- the insert's own transaction, so a start that fails a later check
    -- cannot have consumed the free game either.
    insert into public.free_plays as f (user_id, game, game_id)
    values (new.host_id, new.game, new.id)
    on conflict (user_id, game) do update
       set game_id = excluded.game_id
     where f.game_id is null;

    if not found then
      raise exception 'free_play_used' using errcode = '42501';
    end if;

    return new;
  end if;

  perform public.spend_game(new.host_id);
  return new;
end;
$$;

-- AFTER, not BEFORE as it was. free_plays.game_id is a foreign key into
-- games, and a BEFORE INSERT trigger runs while the row it is pointing at
-- does not exist yet — the claim failed on the key rather than on the rule.
-- The guarantee is unchanged: an AFTER trigger is still inside the insert's
-- own transaction, so a raise here rolls the game row back out with it and
-- a start that fails can still never have cost a game.
drop trigger if exists games_spend on public.games;
create trigger games_spend
  after insert on public.games
  for each row
  execute function public.games_spend_trigger();

comment on function public.games_spend_trigger() is
  $$Takes one purchased game, OR claims the account's single free one. Both
    rules live here because all four game-creation paths pass through it.$$;

-- ── Asking before starting ──────────────────────────────────
--
-- The landing screen needs to know whether to draw «جرّب مجاناً» or
-- «ارجع للعبتك» before it creates anything.

create or replace function public.free_play_status()
returns table (game text, game_id uuid, used_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select f.game, f.game_id, f.used_at
  from public.free_plays f
  where f.user_id = (select auth.uid());
$$;

-- ── The picker ──────────────────────────────────────────────

drop function if exists public.list_categories();
drop function if exists public.list_categories(boolean);

create function public.list_categories(p_free boolean default false)
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
  image_url     text,
  section_id    text,
  section_title text,
  sort_order    smallint,
  total_count   integer,
  unseen_count  integer,
  is_playable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id, c.slug, c.name_ar, c.letter_ar, c.image_url, c.section_id, s.title_ar, c.sort_order,
    stats.total_count, stats.unseen_count, stats.is_playable
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer as total_count,
      -- The demo is meant to repeat, so nothing in it is ever "seen".
      -- A shrinking unseen count would make the picker warn that a fixed
      -- set of six questions is running low.
      case
        when p_free then count(*)::integer
        else count(*) filter (where sq.question_id is null)::integer
      end as unseen_count,
      (
        -- THE TRAP: in free mode playability has to be measured against the
        -- samples. Measured against everything, the picker offers a category
        -- with no sample and build_board then fails on a board the player
        -- has already chosen.
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id
            and q2.is_active
            and q2.is_sample = p_free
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
  ) stats
  where c.is_active
    and (s.id is null or s.is_published)
  order by c.sort_order, c.name_ar;
$$;

-- ── The board ───────────────────────────────────────────────

drop function if exists public.build_board(uuid[]);
drop function if exists public.build_board(uuid[], boolean);

create function public.build_board(
  p_category_ids uuid[],
  p_free         boolean default false
)
returns table (
  question_id        uuid,
  category_id        uuid,
  category_slug      text,
  category_name_ar   text,
  category_image_url text,
  level              smallint,
  points             smallint,
  text_ar            text,
  answer_ar          text,
  image_url          text,
  answer_image_url   text,
  column_index       smallint,
  row_index          smallint,
  is_repeat          boolean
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

  -- Free mode is not gated here. The samples are the free content — there
  -- is nothing to protect in handing them to a signed-in account — and the
  -- one-game limit is enforced where a game is actually created, which is
  -- the only place it can be enforced atomically.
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

  -- Every category must fill all three levels — counted in the SAME pool the
  -- pick will draw from. Counting the whole category here and then drawing
  -- from the samples would pass the check and return a short board.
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
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        -- The demo is fixed. md5 of the id is stable for the life of the
        -- question, so two different accounts picking the same category get
        -- the same two cells in the same order. `random()` here would hand a
        -- second account a different game, which is the one thing the free
        -- tier must not do.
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
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

-- ── Creating the game ───────────────────────────────────────
--
-- create_game, not start_game: start_game was dropped in replay.sql because
-- dealing the board and storing it in two calls let the two drift apart.

drop function if exists public.create_game(uuid[], text, text, jsonb);
drop function if exists public.create_game(uuid[], text, text, jsonb, boolean);

create function public.create_game(
  p_category_ids uuid[],
  p_team_a       text    default 'الفريق الأول',
  p_team_b       text    default 'الفريق الثاني',
  p_settings     jsonb   default '{}'::jsonb,
  p_free         boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_cells jsonb;
  v_ids   uuid[];
  v_id    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- build_board() re-checks entitlement and validates the categories.
  select jsonb_agg(to_jsonb(b) order by b.column_index, b.row_index),
         array_agg(b.question_id order by b.column_index, b.row_index)
    into v_cells, v_ids
  from public.build_board(p_category_ids, p_free) b;

  -- The games_spend trigger either takes a purchased game or claims the
  -- account's free one, and raises free_play_used if it is already gone.
  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids, is_free)
  values (v_user, p_category_ids, p_team_a, p_team_b, p_settings, v_ids, p_free)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells, 'is_free', p_free);
end;
$$;

-- A replay carries the source game's mode with it. Replaying a demo is
-- therefore refused by the trigger with free_play_used rather than silently
-- costing a purchased game — or, worse, handing out unlimited rematches of
-- the free board.
create or replace function public.replay_game(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_src   public.games%rowtype;
  v_cells jsonb;
  v_id    uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_src
    from public.games
   where id = p_game_id
     and host_id = v_user;

  if not found then
    raise exception 'game_not_found' using errcode = '42704';
  end if;

  if v_src.board_question_ids is null or cardinality(v_src.board_question_ids) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  select jsonb_agg(to_jsonb(b) order by b.column_index, b.row_index)
    into v_cells
  from public.board_from_ids(v_src.board_question_ids) b;

  if v_cells is null or jsonb_array_length(v_cells) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids, is_free)
  values (v_user, v_src.category_ids, v_src.team_a_name, v_src.team_b_name,
          v_src.settings, v_src.board_question_ids, v_src.is_free)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells);
end;
$$;

-- ── Recording play ──────────────────────────────────────────

-- A question revealed in the demo is not spent. Recording it would mean a
-- player who later buys the game finds their very first board already
-- "seen" — and the demo is supposed to repeat anyway.
create or replace function public.mark_question_seen(
  p_question_id uuid,
  p_game_id     uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_game_id is not null and exists (
    select 1 from public.games g where g.id = p_game_id and g.is_free
  ) then
    return;
  end if;

  insert into public.seen_questions (user_id, question_id, game_id, seen_at)
  values (v_user, p_question_id, p_game_id, now())
  on conflict (user_id, question_id)
  do update set seen_at = now(), game_id = excluded.game_id;
end;
$$;

-- The resurrected start_game from an earlier draft of this migration: it was
-- dropped in replay.sql on purpose and must not come back.
drop function if exists public.start_game(uuid[], text, text, jsonb, boolean);

revoke all on function public.free_play_status()                              from public, anon;
revoke all on function public.list_categories(boolean)                        from public, anon;
revoke all on function public.build_board(uuid[], boolean)                    from public, anon;
revoke all on function public.create_game(uuid[], text, text, jsonb, boolean) from public, anon;
revoke all on function public.mark_question_seen(uuid, uuid)                  from public, anon;

grant execute on function public.free_play_status()                              to authenticated;
grant execute on function public.list_categories(boolean)                        to authenticated;
grant execute on function public.build_board(uuid[], boolean)                    to authenticated;
grant execute on function public.create_game(uuid[], text, text, jsonb, boolean) to authenticated;
grant execute on function public.mark_question_seen(uuid, uuid)                  to authenticated;

commit;

-- ── ٣) حروف المجانية ──
-- حروف: the free demo.
--
-- ── The same board for everybody ────────────────────────────
--
-- `huroof_start` deals with `random()` twice: once to order the candidates
-- inside a letter, once to choose which 25 of the 28 letters make the board
-- and in what order. That is right for a paid game and wrong for a demo —
-- a second account would get a different board, and the free tier would be
-- an unmetered subscription for anyone willing to sign up twice.
--
-- In free mode both become md5 of a value that never changes, so the board
-- is a fact about the content rather than about the moment it was dealt.
--
-- ── The demo does not remember ──────────────────────────────
--
-- The three-tier ordering and the shown/seen writes exist to stop a question
-- coming back. The demo is SUPPOSED to come back — it is the same ten
-- questions per letter every time. So free mode reads neither table and
-- writes to neither: a host who plays the demo and then buys حروف must not
-- find their first paid board already half-spent.
--
-- ── «التالي» ────────────────────────────────────────────────
--
-- There is no more. Saying so out loud beats returning an empty list that
-- the phone renders as a button that does nothing.
--
-- Idempotent — safe to run more than once.

begin;

drop function if exists public.huroof_start(text, text, text, text, smallint);
drop function if exists public.huroof_start(text, text, text, text, smallint, boolean);

create function public.huroof_start(
  p_code           text,
  p_host_token     text,
  p_team_a         text default 'الأخضر',
  p_team_b         text default 'البرتقالي',
  p_candidates     smallint default 10,
  p_free           boolean default false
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

  -- Free mode is not gated here — the games_spend trigger claims the single
  -- free slot when the row below is inserted, which is the only place it can
  -- be done atomically.
  if not p_free and not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_code is null or p_code !~ '^[A-Z2-9]{6}$' then
    raise exception 'bad_room_code' using errcode = '22023';
  end if;

  if p_host_token is null or p_host_token !~ '^[A-Z2-9]{22,64}$' then
    raise exception 'bad_host_token' using errcode = '22023';
  end if;

  -- Coverage is counted in the pool the deal will draw from. In free mode a
  -- letter with fifty questions and no sample is an empty letter.
  select array_agg(q.letter order by q.letter)
    into v_missing
  from (
    select l.letter,
           (select count(*)
              from public.questions q
             where q.game = 'huroof'
               and q.is_active
               and q.is_sample = p_free
               and q.answer_letter = l.letter) as n
    from unnest(public.huroof_letters()) as l(letter)
  ) q
  where q.n = 0;

  if coalesce(array_length(public.huroof_letters(), 1), 0)
     - coalesce(array_length(v_missing, 1), 0) < public.huroof_hex_count()
  then
    if p_free then
      raise exception 'not_enough_sample_letters: % of % covered, empty: %',
        coalesce(array_length(public.huroof_letters(), 1), 0)
          - coalesce(array_length(v_missing, 1), 0),
        public.huroof_hex_count(),
        array_to_string(v_missing, '، ')
        using errcode = 'P0002';
    end if;
    raise exception 'not_enough_letters: % of % covered, empty: %',
      coalesce(array_length(public.huroof_letters(), 1), 0)
        - coalesce(array_length(v_missing, 1), 0),
      public.huroof_hex_count(),
      array_to_string(v_missing, '، ')
      using errcode = 'P0002';
  end if;

  -- Three tiers, then oldest first inside a tier, then random among equals.
  -- In free mode all of that collapses to md5(id): no history is consulted,
  -- and every account gets the identical order.
  with ranked as (
    select
      q.id,
      q.answer_letter,
      row_number() over (
        partition by q.answer_letter
        order by
          case when p_free then md5(q.id::text) end,
          case
            when p_free                  then 0
            when sq.seen_at  is not null then 2
            when sh.shown_at is not null then 1
            else 0
          end,
          case when p_free then null else coalesce(sq.seen_at, sh.shown_at) end,
          case when p_free then 0 else random() end
      ) as pick
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user and not p_free
    left join public.shown_questions sh
      on sh.question_id = q.id and sh.user_id = v_user and not p_free
    where q.game = 'huroof'
      and q.is_active
      and q.is_sample = p_free
  ),
  per_letter as (
    select r.answer_letter as letter,
           jsonb_agg(r.id order by r.pick) as question_ids
    from ranked r
    where r.pick <= greatest(p_candidates, 1)
    group by r.answer_letter
  ),
  shuffled as (
    select p.letter,
           p.question_ids,
           row_number() over (
             order by case when p_free then md5(p.letter) end, random()
           ) as ord
    from per_letter p
  )
  select jsonb_agg(jsonb_build_object('letter', s.letter, 'question_ids', s.question_ids)
                   order by s.ord)
    into v_board
  from shuffled s
  where s.ord <= public.huroof_hex_count();

  insert into public.games (host_id, game, category_ids, board,
                            team_a_name, team_b_name, is_free)
  values (v_user, 'huroof', null, v_board, p_team_a, p_team_b, p_free)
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
    'is_free',    p_free,
    'letters',    (select jsonb_agg(e -> 'letter') from jsonb_array_elements(v_board) e)
  );
end;
$$;

-- ── The host's phone ────────────────────────────────────────
--
-- Takes a room token and nothing else, so the mode is read off the game row
-- rather than passed in from a screen that might not know it.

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
  v_free boolean;
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  if p_hex < 0 or p_hex >= public.huroof_hex_count() then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  select array_agg((value #>> '{}')::uuid), bool_or(g.is_free)
    into v_ids, v_free
  from public.games g,
       jsonb_array_elements(g.board -> p_hex -> 'question_ids')
  where g.id = v_room.game_id;

  -- The demo repeats by design, so nothing it shows is recorded. Writing
  -- here would push the sample questions to the back of a queue they are
  -- never drawn from anyway, and would cost a host their fresh questions
  -- the first time they tried the free game.
  if not coalesce(v_free, false) then
    insert into public.shown_questions (user_id, question_id)
    select v_room.owner_id, u.qid from unnest(v_ids) as u(qid)
    on conflict on constraint shown_questions_pkey do nothing;
  end if;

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

-- ── «التالي» ────────────────────────────────────────────────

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
  v_free   boolean;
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
         array_agg((e.value #>> '{}')::uuid),
         bool_or(g.is_free)
    into v_letter, v_have, v_free
  from public.games g,
       jsonb_array_elements(g.board -> p_hex -> 'question_ids') e
  where g.id = v_room.game_id
  group by 1;

  if v_letter is null then
    raise exception 'hex_out_of_range' using errcode = '22003';
  end if;

  -- The demo is exactly its ten. A silent empty return would leave the host
  -- pressing a button that appears to do nothing.
  if coalesce(v_free, false) then
    raise exception 'free_no_more_questions' using errcode = '54000';
  end if;

  if coalesce(array_length(v_have, 1), 0) >= v_cap then
    raise exception 'hex_question_cap' using errcode = '54000';
  end if;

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
      and not q.is_sample
      and q.answer_letter = v_letter
      and not (q.id = any (v_have))
  ) x
  where x.pick <= least(greatest(p_count, 1), v_cap - coalesce(array_length(v_have, 1), 0));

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

revoke all on function public.huroof_start(text, text, text, text, smallint, boolean) from public, anon;
grant execute on function public.huroof_start(text, text, text, text, smallint, boolean) to authenticated;

revoke all on function public.huroof_host_cell(text, smallint) from public;
grant execute on function public.huroof_host_cell(text, smallint) to anon, authenticated;

revoke all on function public.huroof_host_more(text, smallint, smallint) from public;
grant execute on function public.huroof_host_more(text, smallint, smallint) to anon, authenticated;

commit;
