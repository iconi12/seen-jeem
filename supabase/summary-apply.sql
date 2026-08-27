-- ============================================================
-- فطنة — ملخّص ألعاب الحساب.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ملاحظة: ما فيه عمود جديد في profiles، وعمداً.
-- الرصيد موجود أصلاً في entitlements.games_remaining،
-- و mark_order_paid يزيده و spend_game ينقّصه.
-- نسخة ثانية من نفس الرقم في جدول ثاني = رقمين يختلفون يوم ما.
-- و«كم لعبة اشترى» مشتق من الطلبات المدفوعة، فما يقدر يخالفها.
-- ============================================================

-- What the account page says about a customer's games.
--
-- Deliberately NOT a new column on `profiles`.
--
-- The balance already exists, on `entitlements.games_remaining`:
-- `mark_order_paid` adds to it when money lands, `spend_game` takes one
-- when a match starts, and `can_play` reads it. A second copy of the same
-- number on `profiles` would be a duplicate of a figure that is already
-- being written by two code paths — and two places holding one number is
-- how they end up disagreeing. The day they differ, nobody can say which
-- is right, and the wrong answer is either a customer who paid and cannot
-- play or a customer playing for free.
--
-- The one thing genuinely missing was the LIFETIME total: how many games
-- somebody has bought altogether, as opposed to how many are left. That
-- is not stored either, because it does not need to be — it is the sum of
-- their paid orders, and a stored copy could drift from the orders it
-- claims to summarise. Derived, it cannot.

begin;

create or replace function public.my_games_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_balance integer;
  v_bought  integer;
  v_played  integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select coalesce(games_remaining, 0) into v_balance
  from public.entitlements where user_id = v_user;

  -- Only PAID orders. An order awaiting payment is not a purchase, and
  -- counting one would show a customer games they have not bought.
  select coalesce(sum(games_total), 0)::integer into v_bought
  from public.orders where user_id = v_user and status = 'paid';

  select count(*)::integer into v_played
  from public.games where host_id = v_user;

  return jsonb_build_object(
    'balance', coalesce(v_balance, 0),
    'bought',  coalesce(v_bought, 0),
    'played',  coalesce(v_played, 0)
  );
end;
$$;

comment on function public.my_games_summary() is
  'Balance, lifetime bought, and matches played, for the signed-in customer. '
  'Bought is derived from paid orders rather than stored, so it cannot drift '
  'from the orders it summarises.';

revoke all on function public.my_games_summary() from public, anon;
grant execute on function public.my_games_summary() to authenticated;

commit;
