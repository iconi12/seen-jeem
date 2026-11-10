-- ═══════════════════════════════════════════════════════════════
-- حسابات اللعب المجاني (للأهل والأصدقاء)
--
-- شغّل هذا في Supabase → SQL Editor. يضيف نوع حساب ثالث: يلعب كل
-- الألعاب بلا حد، وما ينقص من رصيده شي. ما يتفعّل إلا من هنا — لا من
-- لوحة التحكم ولا من اللاعب نفسه.
--
-- تفعيله لحساب:
--   update public.profiles set is_free_player = true
--    where id = (select id from auth.users where email = 'friend@example.com');
--
-- إلغاؤه: نفس الأمر مع false بدل true.
--
-- عرض كل الحسابات المجانية:
--   select u.email from public.profiles p join auth.users u on u.id = p.id
--    where p.is_free_player;
--
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- Free players — accounts that play without limit.
--
-- A third kind of account, beside players and admins: friends and family
-- who play every game for nothing, forever. Starting a game needs no
-- balance, and nothing is ever taken off theirs.
--
-- It is switched on ONLY from the database (Supabase → SQL Editor),
-- never from the admin panel, and never by the player:
--
--   update public.profiles set is_free_player = true
--    where id = (select id from auth.users where email = 'friend@example.com');
--
-- and off again with `= false`. Players can update only their own
-- display_name and locale (20260925003300_hardening.sql), so this column
-- cannot be set from a browser; no function here changes it either.
--
-- Where it takes effect: can_play (every «may this account start a
-- game?» check goes through it) and spend_game (the one place a game is
-- taken off a balance). Both are copied from 20260825001700_spend_games
-- with the free-player check added first.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.profiles
  add column if not exists is_free_player boolean not null default false;

comment on column public.profiles.is_free_player is
  'Plays every game without limit or charge. Set from the SQL editor only; never from the app.';

-- ── May this account start a game ───────────────────────────

create or replace function public.can_play(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    -- A free player, before anything else.
    coalesce((select p.is_free_player from public.profiles p where p.id = p_user), false)
    or coalesce(
      (
        select
          case
            when e.status = 'active'
                 and e.current_period_end is not null
                 and e.current_period_end > now()
              then true
            when coalesce(e.games_remaining, 0) > 0
              then true
            when public.free_play_enabled()
              then true
            else false
          end
        from public.entitlements e
        where e.user_id = p_user
      ),
      false
    );
$$;

comment on function public.can_play(uuid) is
  'May this account start a game at all. Free players always may. Does NOT take anything — spend_game() does that.';

revoke all on function public.can_play(uuid) from public, anon;
grant execute on function public.can_play(uuid) to authenticated;

-- ── Taking a game ───────────────────────────────────────────

create or replace function public.spend_game(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_e public.entitlements%rowtype;
begin
  -- A free player plays without spending anything — even with no
  -- entitlement row at all.
  if coalesce((select p.is_free_player from public.profiles p where p.id = p_user), false) then
    return 'free_player';
  end if;

  select * into v_e from public.entitlements where user_id = p_user for update;

  if v_e.user_id is null then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if v_e.status = 'active'
     and v_e.current_period_end is not null
     and v_e.current_period_end > now() then
    return 'subscription';
  end if;

  if public.free_play_enabled() then
    return 'free';
  end if;

  if coalesce(v_e.games_remaining, 0) > 0 then
    update public.entitlements
       set games_remaining = games_remaining - 1,
           updated_at = now()
     where user_id = p_user;
    return 'balance';
  end if;

  raise exception 'entitlement_required' using errcode = '42501';
end;
$$;

comment on function public.spend_game(uuid) is
  'Takes one game, or raises entitlement_required. Free players are never charged.';

revoke all on function public.spend_game(uuid) from public, anon, authenticated;

commit;
