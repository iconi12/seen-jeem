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
