-- ============================================================
-- فطنة — عشرة أسئلة لكل خلية بدل خمسة.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- huroof_start يخزّن قائمة أسئلة مرشّحة على كل خلية، وجوال المضيف
-- يعرضها له عشان يتخطّى سؤال ما يناسب الجلسة. خمسة كانت قليلة —
-- بنك الأسئلة يعيد نفسه، فيرجع منها اثنين بعلامة ↻ ويقعد يختار
-- بين اثنين بس.
--
-- التغيير الوحيد: القيمة الافتراضية ٥ صارت ١٠. لا شي غيره تحرّك.
-- وحرف عنده أقل من عشرة أسئلة ما يتأثر — القائمة pick <= p_candidates،
-- فحرف فيه ثلاثة يعطي ثلاثة. رفع الرقم ما يقدر يمنع لعبة من البدء.
-- ============================================================

-- Ten candidate questions per hexagon, not five.
--
-- `huroof_start` stores a shortlist of questions on each hexagon, and the
-- host's phone shows that list so they can skip one that does not suit the
-- room. Five was often too few.
--
-- This is the function AS IT WAS, with one token changed — generated from
-- the original text rather than retyped. Rewriting it by hand quietly
-- changed the return type, dropped the `room_code_taken` handler and moved
-- two error codes before a diff caught it, which is exactly why this is
-- produced mechanically.
--
-- A letter with fewer than ten questions is unaffected: the shortlist is
-- `pick <= p_candidates`, so a letter holding three still yields three.
-- Raising this cannot make a game unstartable.

begin;

create or replace function public.huroof_start(
  p_code           text,
  p_host_token     text,
  p_team_a         text default 'الأخضر',
  p_team_b         text default 'البرتقالي',
  -- Was 5. Ten candidates give the host a real choice: the bank
  -- recycles, so with five a couple come back marked ↻ and they end up
  -- picking between two.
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

revoke all on function public.huroof_start(text, text, text, text, smallint) from public, anon;
grant execute on function public.huroof_start(text, text, text, text, smallint) to authenticated;

commit;
