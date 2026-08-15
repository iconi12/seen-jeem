-- ============================================================
-- Replayable games
--
-- "Re-open a past game and play it again with the same categories
-- and the same questions" requires knowing which 36 questions were on
-- that board. seen_questions.game_id only records questions that were
-- actually revealed, so an abandoned game could not be reconstructed
-- from it. The board is therefore stored on the game row itself.
-- ============================================================

alter table public.games
  add column if not exists board_question_ids uuid[];

comment on column public.games.board_question_ids is
  $$The 36 questions of this board, in build_board() order: ordered by
    column, then level, then pick. Because each column contributes
    exactly 6 consecutive entries, position determines the grid slot —
    column_index = (ord-1)/6 and row_index = (ord-1)%6 — so no separate
    coordinates need storing. replay_game() relies on this invariant.$$;

-- ── Shared projection ───────────────────────────────────────
-- Turns an ordered array of question ids back into board rows. Joining
-- to questions (rather than storing the text) means a later correction
-- to a question or its answer shows up in replays too.

create or replace function public.board_from_ids(p_ids uuid[])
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
language sql
stable
security definer
set search_path = public
as $$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$$;

-- ── Create a game ───────────────────────────────────────────
--
-- Replaces the old build_board + start_game pair. Doing both in one
-- function means the stored board can never drift from the board the
-- player was actually dealt, and it is one round trip instead of two.

create or replace function public.create_game(
  p_category_ids uuid[],
  p_team_a       text  default 'الفريق الأول',
  p_team_b       text  default 'الفريق الثاني',
  p_settings     jsonb default '{}'::jsonb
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
  from public.build_board(p_category_ids) b;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids)
  values (v_user, p_category_ids, p_team_a, p_team_b, p_settings, v_ids)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells);
end;
$$;

-- ── Replay a past game ──────────────────────────────────────
--
-- Deals the identical board again and records it as a NEW match, so the
-- original's score and history stay intact. Entitlement is deliberately
-- NOT re-checked: the player already paid for these questions.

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
     and host_id = v_user;   -- ownership, not just RLS

  if not found then
    raise exception 'game_not_found' using errcode = '42704';
  end if;

  if v_src.board_question_ids is null or cardinality(v_src.board_question_ids) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  select jsonb_agg(to_jsonb(b) order by b.column_index, b.row_index)
    into v_cells
  from public.board_from_ids(v_src.board_question_ids) b;

  -- A question retired since the original match would leave a short board.
  if v_cells is null or jsonb_array_length(v_cells) <> 36 then
    raise exception 'game_not_replayable' using errcode = '22023';
  end if;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name,
                            settings, board_question_ids)
  values (v_user, v_src.category_ids, v_src.team_a_name, v_src.team_b_name,
          v_src.settings, v_src.board_question_ids)
  returning id into v_id;

  return jsonb_build_object('game_id', v_id, 'cells', v_cells);
end;
$$;

-- ── History for the account dashboard ───────────────────────

create or replace function public.list_games(p_limit integer default 30)
returns table (
  id              uuid,
  created_at      timestamptz,
  finished_at     timestamptz,
  status          text,
  team_a_name     text,
  team_b_name     text,
  team_a_score    integer,
  team_b_score    integer,
  category_names  text[],
  is_replayable   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    g.id,
    g.created_at,
    g.finished_at,
    g.status,
    g.team_a_name,
    g.team_b_name,
    g.team_a_score,
    g.team_b_score,
    coalesce(
      (select array_agg(c.name_ar order by x.ord)
         from unnest(g.category_ids) with ordinality as x(cid, ord)
         join public.categories c on c.id = x.cid),
      '{}'::text[]
    ) as category_names,
    (g.board_question_ids is not null
      and cardinality(g.board_question_ids) = 36) as is_replayable
  from public.games g
  where g.host_id = (select auth.uid())
  order by g.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

-- ── Grants ──────────────────────────────────────────────────

-- start_game is superseded by create_game, which cannot desynchronise
-- the stored board from the dealt board.
drop function if exists public.start_game(uuid[], text, text, jsonb);

revoke all on function public.board_from_ids(uuid[])                     from public, anon;
revoke all on function public.create_game(uuid[], text, text, jsonb)     from public, anon;
revoke all on function public.replay_game(uuid)                          from public, anon;
revoke all on function public.list_games(integer)                        from public, anon;

grant execute on function public.board_from_ids(uuid[])                 to authenticated;
grant execute on function public.create_game(uuid[], text, text, jsonb) to authenticated;
grant execute on function public.replay_game(uuid)                      to authenticated;
grant execute on function public.list_games(integer)                    to authenticated;
