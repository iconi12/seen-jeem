-- ============================================================
-- حروف — the four calls the app makes.
--
--   huroof_start()       authenticated · main screen builds a board
--   huroof_host_cell()   anon + token  · host phone reads one hexagon
--   huroof_host_seen()   anon + token  · host phone records a question
--   huroof_finish()      authenticated · main screen closes the game
--
-- Only huroof_host_cell() ever returns an answer, and only to a caller
-- holding the room's host token. That is what stops the answers from
-- reaching the main screen or a player's phone.
-- ============================================================

create or replace function public.huroof_coverage()
returns table (letter text, question_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select l.letter,
         count(q.id)::integer
  from unnest(public.huroof_letters()) as l(letter)
  left join public.questions q
    on q.game = 'huroof' and q.is_active and q.answer_letter = l.letter
  group by l.letter
  order by l.letter;
$$;

-- ── Starting a game ─────────────────────────────────────────
--
-- The room code and host token are minted by the browser and handed in,
-- not generated here. That is deliberate: the QR codes have to be on
-- screen while the teams are still typing their names, and a game — with
-- its board, its row in `games` and its credit — should only exist once
-- somebody presses ابدأوا. Letting the client mint the ids keeps that as
-- one call instead of an empty-room-then-fill-it dance.
--
-- Both are checked for shape below, so a client bug cannot create a
-- one-character "token", and both are unique in the table.

drop function if exists public.huroof_start(text, text, smallint);

create or replace function public.huroof_start(
  p_code           text,
  p_host_token     text,
  p_team_a         text default 'الأخضر',
  p_team_b         text default 'البرتقالي',
  p_candidates     smallint default 5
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

  -- The alphabet the browser mints from: no 0/O or 1/I to mistype.
  if p_code is null or p_code !~ '^[A-Z2-9]{6}$' then
    raise exception 'bad_room_code' using errcode = '22023';
  end if;

  -- 22 characters of that alphabet is about 110 bits. The token is the
  -- host phone's only credential, so a short one is a real hole.
  if p_host_token is null or p_host_token !~ '^[A-Z2-9]{22,64}$' then
    raise exception 'bad_host_token' using errcode = '22023';
  end if;

  -- The alphabet has 28 letters and the board shows 25, so three may be
  -- empty without stopping a game. Fewer than 25 covered and there is no
  -- board at all — say how short, and name the empty ones, because "not
  -- enough letters" on its own sends someone hunting.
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

  -- Least-recently-seen first, random among equals — the same rule
  -- سين جيم uses, so a player does not meet the same question twice
  -- until the bank has been exhausted.
  with ranked as (
    select
      q.id,
      q.answer_letter,
      row_number() over (
        partition by q.answer_letter
        order by sq.seen_at nulls first, random()
      ) as pick
    from public.questions q
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
    where q.game = 'huroof' and q.is_active
  ),
  per_letter as (
    select r.answer_letter as letter,
           jsonb_agg(r.id order by r.pick) as question_ids
    from ranked r
    where r.pick <= greatest(p_candidates, 1)
    group by r.answer_letter
  ),
  -- One shuffle does two jobs: it chooses WHICH 25 of the covered letters
  -- play, and it decides where each lands. A letter with no questions never
  -- reaches here, so an empty ث simply sits the game out instead of being
  -- banned from the alphabet.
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
    -- One code in 32^6 already live. The browser mints another and retries.
    raise exception 'room_code_taken' using errcode = '23505';
  end;

  -- Deliberately returns letters only. The main screen is on a wall.
  return jsonb_build_object(
    'game_id',    v_game,
    'code',       p_code,
    'host_token', p_host_token,
    'letters',    (select jsonb_agg(e -> 'letter') from jsonb_array_elements(v_board) e)
  );
end;
$$;

-- ── The host's phone ────────────────────────────────────────

create or replace function public.huroof_room_for_token(p_host_token text)
returns public.huroof_rooms
language sql
stable
security definer
set search_path = public
as $$
  select r.* from public.huroof_rooms r
  where r.host_token = p_host_token and r.expires_at > now()
  limit 1;
$$;

create or replace function public.huroof_host_cell(
  p_host_token text,
  p_hex        smallint
)
returns table (question_id uuid, text_ar text, answer_ar text, is_repeat boolean)
language plpgsql
stable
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

create or replace function public.huroof_host_seen(
  p_host_token  text,
  p_question_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.huroof_rooms;
begin
  v_room := public.huroof_room_for_token(p_host_token);
  if v_room.id is null then
    raise exception 'bad_or_expired_token' using errcode = '28000';
  end if;

  -- Recorded against the account that owns the room, because the people
  -- holding buzzers are anonymous. The never-repeat guarantee is
  -- therefore per host account.
  --
  -- On conflict the timestamp is refreshed, exactly as mark_question_seen
  -- does — not `do nothing`. huroof_start orders candidates by seen_at with
  -- nulls first, so a question left at its original timestamp would stay
  -- permanently near the front of the queue and come back every game once
  -- the bank had wrapped around. Refreshing sends it to the back instead.
  insert into public.seen_questions (user_id, question_id, game_id, seen_at)
  values (v_room.owner_id, p_question_id, v_room.game_id, now())
  on conflict (user_id, question_id)
  do update set seen_at = now(), game_id = excluded.game_id;
end;
$$;

-- ── Closing a game ──────────────────────────────────────────

create or replace function public.huroof_finish(
  p_game_id uuid,
  p_winner  text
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

  update public.games
     set status      = 'finished',
         finished_at = now(),
         settings    = coalesce(settings, '{}'::jsonb) || jsonb_build_object('winner', p_winner)
   where id = p_game_id and host_id = v_user and game = 'huroof';

  -- The room dies with the game so a photographed QR code stops working.
  update public.huroof_rooms
     set expires_at = now()
   where game_id = p_game_id and owner_id = v_user;
end;
$$;

-- ── Grants ──────────────────────────────────────────────────
-- The two host functions are the only ones anon may call, and both
-- demand the room's host token.

revoke all on function public.huroof_letters()                          from public, anon;
revoke all on function public.huroof_hex_count()                        from public, anon;
revoke all on function public.huroof_letter(text)                       from public, anon;
revoke all on function public.huroof_coverage()                         from public, anon;
revoke all on function public.huroof_start(text, text, text, text, smallint) from public, anon;
revoke all on function public.huroof_room_for_token(text)               from public, anon, authenticated;
revoke all on function public.huroof_host_cell(text, smallint)          from public;
revoke all on function public.huroof_host_seen(text, uuid)              from public;
revoke all on function public.huroof_finish(uuid, text)                 from public, anon;

grant execute on function public.huroof_letters()                    to authenticated;
grant execute on function public.huroof_hex_count()                  to authenticated;
grant execute on function public.huroof_letter(text)                 to authenticated;
grant execute on function public.huroof_coverage()                   to authenticated;
grant execute on function public.huroof_start(text, text, text, text, smallint) to authenticated;
grant execute on function public.huroof_finish(uuid, text)           to authenticated;

grant execute on function public.huroof_host_cell(text, smallint)    to anon, authenticated;
grant execute on function public.huroof_host_seen(text, uuid)        to anon, authenticated;
