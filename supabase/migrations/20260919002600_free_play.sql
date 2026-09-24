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
