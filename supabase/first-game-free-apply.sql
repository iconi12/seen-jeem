-- ═══════════════════════════════════════════════════════════════
-- اللعبة الأولى مجانية — لعبة وحدة للحساب
--
-- شغّل هذا في Supabase → SQL Editor (حتى لو شغّلت النسخة اللي قبل).
-- الحساب الجديد يبدأ بلعبة مجانية وحدة، يلعبها في «السوال و جوابة» أو في
-- «حروف» — وحدة منهم بس — من الأسئلة المعلّمة كعيّنة (is_sample) فقط.
-- بعدها أي لعبة تحتاج باقة. اللي عنده رصيد يلعب بالأسئلة الكاملة كالعادة.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- The first game is free — out of the samples.
--
-- A new account starts with one free game of السوال و جوابة and one of
-- حروف. Each is played from the questions marked as samples (is_sample)
-- and from nothing else, and each is one game: the second is refused.
--
-- The machinery already existed (20260919002600_free_play.sql and
-- 20260919002700_huroof_free.sql): create_game(…, p_free => true) and
-- huroof_start(…, p_free => true) deal from the samples, and the
-- games_spend trigger claims the account's single free slot per game in
-- public.free_plays. The site simply never asked for it.
--
-- What was missing is the question the site asks before it draws a
-- setup screen: free_games_available() — which of the two free games
-- this account can start right now. A game is listed only when it could
-- actually start:
--   • signed in, with nothing to pay with;
--   • that game's free slot not used yet;
--   • enough samples to deal it — six categories with a full set for
--     السوال و جوابة, enough covered letters to fill the board for حروف.
--
-- An account that has games to spend is not offered a free game: it
-- plays the full questions it paid for, and the free ones are still
-- there, unused, if its balance ever reaches zero.
--
-- Nothing else changes: the rules themselves are enforced where they
-- always were, in the trigger.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create or replace function public.free_games_available()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(g.game order by g.game), '{}')
    from (
      select 'seen-jeem'::text as game,
             -- A board needs six categories; offering the game with fewer
             -- would show a picker that can never reach «ابدأ».
             (select count(*) from public.list_categories(true) c where c.is_playable) >= 6
               as dealable
      union all
      select 'huroof',
             -- The same count huroof_start makes before it deals.
             (select count(*)
                from unnest(public.huroof_letters()) as l(letter)
               where exists (
                 select 1 from public.questions q
                  where q.game = 'huroof' and q.is_active and q.is_sample
                    and q.answer_letter = l.letter
               )) >= public.huroof_hex_count()
    ) g
   where (select auth.uid()) is not null
     and g.dealable
     -- Nothing to pay with. (A game switched to «مجانًا» for everyone, or
     -- site-wide free play, already lets the account in with full questions.)
     and not public.can_play_game((select auth.uid()), g.game)
     and not exists (
       select 1 from public.free_plays f
        where f.user_id = (select auth.uid())
          and f.game = g.game
          and f.game_id is not null
     );
$$;

revoke all on function public.free_games_available() from public, anon;
grant execute on function public.free_games_available() to authenticated;

comment on function public.free_games_available() is
  'Which free sample games (seen-jeem, huroof) this account still has and could start now.';

commit;
-- ============================================================
-- One free game per account — not one per game.
--
-- 20261126000200_first_game_free.sql offered a new account a free
-- sample game of السوال و جوابة AND one of حروف, because the free slot
-- in public.free_plays is keyed per (account, game). The offer is one
-- game: the account spends it on whichever of the two it likes, and the
-- other is then closed as well.
--
--   • games_spend_trigger refuses a free game when the account has
--     already used its free game on ANY game. A per-account lock makes
--     two free starts at the same instant (one of each game) queue up,
--     so the second one sees the first.
--   • free_games_available() lists nothing once the free game is used.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create or replace function public.games_spend_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A game that is free for everyone costs nothing — not a purchased
  -- game, and not the account's free sample game either.
  if public.game_is_free(new.game) then
    return new;
  end if;

  if new.is_free then
    -- One at a time per account, until this transaction ends.
    perform pg_advisory_xact_lock(hashtextextended('free_play:' || new.host_id::text, 0));

    -- The free game is ONE game, whichever game it was spent on.
    if exists (
      select 1 from public.free_plays f
       where f.user_id = new.host_id
         and f.game_id is not null
    ) then
      raise exception 'free_play_used' using errcode = '42501';
    end if;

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

comment on function public.games_spend_trigger() is
  $$Takes one purchased game, OR claims the account's single free sample
    game — one per account across all games. Both rules live here because
    every game-creation path passes through it.$$;

create or replace function public.free_games_available()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(g.game order by g.game), '{}')
    from (
      select 'seen-jeem'::text as game,
             -- A board needs six categories; offering the game with fewer
             -- would show a picker that can never reach «ابدأ».
             (select count(*) from public.list_categories(true) c where c.is_playable) >= 6
               as dealable
      union all
      select 'huroof',
             -- The same count huroof_start makes before it deals.
             (select count(*)
                from unnest(public.huroof_letters()) as l(letter)
               where exists (
                 select 1 from public.questions q
                  where q.game = 'huroof' and q.is_active and q.is_sample
                    and q.answer_letter = l.letter
               )) >= public.huroof_hex_count()
    ) g
   where (select auth.uid()) is not null
     and g.dealable
     -- Nothing to pay with. (A game switched to «مجانًا» for everyone, or
     -- site-wide free play, already lets the account in with full questions.)
     and not public.can_play_game((select auth.uid()), g.game)
     -- One free game per account: used on either game, it is used.
     and not exists (
       select 1 from public.free_plays f
        where f.user_id = (select auth.uid())
          and f.game_id is not null
     );
$$;

comment on function public.free_games_available() is
  'Which games this account could spend its ONE free sample game on right now; empty once it is used.';

commit;
