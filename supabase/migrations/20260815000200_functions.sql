-- ============================================================
-- Seen Jeem — RPC surface
--
-- The client calls exactly four functions:
--   list_categories()  → picker data + how much of each is unseen
--   build_board()      → the 36 cells for a match
--   start_game() / finish_game()
--   mark_question_seen()
--
-- All of them derive the player from auth.uid(); none of them take
-- a user id, so a client cannot act on another account.
-- ============================================================

-- ── Points are derived from level, never stored ─────────────

create or replace function public.level_points(p_level smallint)
returns smallint
language sql
immutable
parallel safe
as $$
  select (case p_level when 1 then 100 when 2 then 300 when 3 then 500 end)::smallint;
$$;

-- ── Billing seam ────────────────────────────────────────────
-- The ONLY place entitlement is decided. When the pricing model
-- lands, change this function and nothing else.
--
-- NOTE: the `plan = 'free'` branch is what currently lets everyone
-- play. Delete that one line to close the gate at launch.

create or replace function public.can_play(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select
        case
          when e.status = 'active'
               and (e.current_period_end is null or e.current_period_end > now())
            then true
          when coalesce(e.games_remaining, 0) > 0
            then true
          when e.plan = 'free'
            then true          -- ← remove at launch to require payment
          else false
        end
      from public.entitlements e
      where e.user_id = p_user
    ),
    false
  );
$$;

-- ── Category picker ─────────────────────────────────────────
-- Returns every playable category plus how many questions the
-- caller has not yet seen, so the UI can warn before a category
-- starts recycling.

create or replace function public.list_categories()
returns table (
  id            uuid,
  slug          text,
  name_ar       text,
  letter_ar     text,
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
    c.id,
    c.slug,
    c.name_ar,
    c.letter_ar,
    c.section_id,
    s.title_ar,
    c.sort_order,
    stats.total_count,
    stats.unseen_count,
    stats.is_playable
  from public.categories c
  left join public.category_sections s on s.id = c.section_id
  cross join lateral (
    select
      count(*)::integer                                          as total_count,
      count(*) filter (where sq.question_id is null)::integer     as unseen_count,
      -- Playable means all three levels have at least 2 questions.
      -- Counting the levels that qualify handles a missing level
      -- correctly, where min() over the present levels would not.
      (
        select count(*) = 3
        from (
          select 1
          from public.questions q2
          where q2.category_id = c.id and q2.is_active
          group by q2.level
          having count(*) >= 2
        ) ok
      )                                                          as is_playable
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = (select auth.uid())
    where q.category_id = c.id and q.is_active
  ) stats
  where c.is_active
  order by c.sort_order, c.name_ar;
$$;

-- ── The board builder ───────────────────────────────────────
--
-- For each of the 6 categories and each of the 3 levels, take the
-- 2 questions the player has seen least recently. Unseen questions
-- sort first (seen_at IS NULL → `nulls first`), so in the normal
-- case this is exactly "never repeat a question". Once a category
-- runs dry it degrades to recycling the oldest instead of failing
-- to build a board.
--
-- `is_repeat` tells the caller which cells are recycled, so the UI
-- can flag them and so we can measure how often it happens.

create or replace function public.build_board(p_category_ids uuid[])
returns table (
  question_id      uuid,
  category_id      uuid,
  category_slug    text,
  category_name_ar text,
  level            smallint,
  points           smallint,
  text_ar          text,
  answer_ar        text,
  column_index     smallint,
  row_index        smallint,
  is_repeat        boolean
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

  if not public.can_play(v_user) then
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

  -- Every category must be able to fill all three levels.
  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id and q.level = lv.level and q.is_active
  ) < 2;
  if v_problem is not null then
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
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
      q.level,
      q.text_ar,
      q.answer_ar,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by sq.seen_at nulls first, random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

-- ── Recording play ──────────────────────────────────────────

create or replace function public.start_game(
  p_category_ids uuid[],
  p_team_a       text default 'الفريق الأول',
  p_team_b       text default 'الفريق الثاني',
  p_settings     jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
  v_id   uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;
  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name, settings)
  values (v_user, p_category_ids, p_team_a, p_team_b, p_settings)
  returning id into v_id;

  return v_id;
end;
$$;

-- Called when the answer is revealed — NOT when the board is built,
-- so abandoning a game does not burn 36 questions.
--
-- On conflict we refresh seen_at: a recycled question moves back to
-- the end of the rotation instead of staying permanently "oldest".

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

  insert into public.seen_questions (user_id, question_id, game_id, seen_at)
  values (v_user, p_question_id, p_game_id, now())
  on conflict (user_id, question_id)
  do update set seen_at = now(), game_id = excluded.game_id;
end;
$$;

create or replace function public.finish_game(
  p_game_id uuid,
  p_score_a integer,
  p_score_b integer,
  p_status  text default 'finished'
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
  if p_status not in ('finished', 'abandoned') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.games
     set team_a_score = p_score_a,
         team_b_score = p_score_b,
         status       = p_status,
         finished_at  = now()
   where id = p_game_id
     and host_id = v_user;   -- ownership enforced here, not just by RLS
end;
$$;

-- ── Grants ──────────────────────────────────────────────────
-- SECURITY DEFINER functions must not be callable by anon.

revoke all on function public.can_play(uuid)                    from public, anon;
revoke all on function public.list_categories()                 from public, anon;
revoke all on function public.build_board(uuid[])               from public, anon;
revoke all on function public.start_game(uuid[], text, text, jsonb) from public, anon;
revoke all on function public.mark_question_seen(uuid, uuid)    from public, anon;
revoke all on function public.finish_game(uuid, integer, integer, text) from public, anon;

grant execute on function public.level_points(smallint)         to authenticated;
grant execute on function public.list_categories()              to authenticated;
grant execute on function public.build_board(uuid[])            to authenticated;
grant execute on function public.start_game(uuid[], text, text, jsonb) to authenticated;
grant execute on function public.mark_question_seen(uuid, uuid) to authenticated;
grant execute on function public.finish_game(uuid, integer, integer, text) to authenticated;
