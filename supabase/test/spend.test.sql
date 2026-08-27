-- Does a purchased game actually get spent?
--
-- Before this migration the answer was no, three times over, and each of
-- the three had to be closed separately. The assertions below are written
-- so that reverting any one of them fails here.

\set ON_ERROR_STOP on
\pset pager off

set client_min_messages = notice;

create or replace function pg_temp.ck(p_ok boolean, p_label text, p_extra text default null)
returns void language plpgsql as $$
begin
  if p_ok then
    raise notice '  PASS  %', p_label || coalesce(' — ' || p_extra, '');
  else
    raise exception '  FAIL  %', p_label || coalesce(' — ' || p_extra, '');
  end if;
end $$;

-- ── Fixtures ────────────────────────────────────────────────

do $$
declare
  v_buyer uuid := '22222222-2222-2222-2222-222222222222';
begin
  insert into auth.users (id, email) values (v_buyer, 'buyer@test.local')
  on conflict (id) do nothing;
  insert into public.profiles (id, display_name) values (v_buyer, 'مشتري')
  on conflict (id) do nothing;
  delete from public.entitlements where user_id = v_buyer;
  -- A rerun must start from nothing. Section 5 counts this account's
  -- game rows, and a leftover row from a previous run makes that count
  -- lie about what this run did.
  delete from public.games where host_id = v_buyer;
end $$;

-- ── 1. Free play, the switch ────────────────────────────────

\echo '-- the free play switch ---------------------------------'

do $$
begin
  perform pg_temp.ck(public.free_play_enabled(),
    'free play is on by default, so an existing site keeps working');

  -- Through the admin function, as an admin.
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  update public.profiles set is_admin = true
   where id = '11111111-1111-1111-1111-111111111111';

  perform public.admin_set_free_play(false);
  perform pg_temp.ck(not public.free_play_enabled(), 'an admin can switch it off');
  perform public.admin_set_free_play(true);
  perform pg_temp.ck(public.free_play_enabled(), 'and back on');
end $$;

do $$
declare
  v_ok boolean := false;
begin
  -- A non-admin must not be able to turn free play on and play for nothing.
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  begin
    perform public.admin_set_free_play(true);
  exception when others then
    v_ok := (sqlerrm like '%admin_required%');
  end;
  perform pg_temp.ck(v_ok, 'a non-admin cannot touch the switch');
end $$;

-- ── 2. can_play, with free play OFF ─────────────────────────

\echo '-- who may start a game --------------------------------'

do $$
declare
  v_buyer uuid := '22222222-2222-2222-2222-222222222222';
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_set_free_play(false);

  perform pg_temp.ck(not public.can_play(v_buyer),
    'with free play off, an account with no entitlement cannot play');

  -- And with free play ON, a missing row is still a refusal: free play
  -- relaxes an existing entitlement, it is not a way in without one.
  perform public.admin_set_free_play(true);
  perform pg_temp.ck(not public.can_play(v_buyer),
    'a missing entitlement row is refused even with free play on');
  perform public.admin_set_free_play(false);

  -- THE BUG. This is exactly the row mark_order_paid writes: active,
  -- paid, and no period end. It must not be a blanket yes.
  insert into public.entitlements (user_id, plan, status, games_remaining,
                                   current_period_end)
  values (v_buyer, 'paid', 'active', 0, null)
  on conflict (user_id) do update
    set plan = 'paid', status = 'active', games_remaining = 0,
        current_period_end = null;

  perform pg_temp.ck(not public.can_play(v_buyer),
    'an active row with no period end and no balance is NOT a free pass',
    'this is the branch that made one purchase unlimited');

  update public.entitlements set games_remaining = 1 where user_id = v_buyer;
  perform pg_temp.ck(public.can_play(v_buyer), 'a balance of one lets them play');

  -- A real subscription, with an end date in the future.
  update public.entitlements
     set games_remaining = 0, current_period_end = now() + interval '30 days'
   where user_id = v_buyer;
  perform pg_temp.ck(public.can_play(v_buyer), 'so does a live subscription');

  update public.entitlements
     set current_period_end = now() - interval '1 day' where user_id = v_buyer;
  perform pg_temp.ck(not public.can_play(v_buyer), 'an expired one does not');
end $$;

-- ── 3. spend_game, the count actually going down ────────────

\echo '-- spending -------------------------------------------'

do $$
declare
  v_buyer uuid := '22222222-2222-2222-2222-222222222222';
  v_left  integer;
  v_how   text;
  v_ok    boolean := false;
begin
  update public.entitlements
     set games_remaining = 2, current_period_end = null, status = 'active'
   where user_id = v_buyer;

  v_how := public.spend_game(v_buyer);
  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  perform pg_temp.ck(v_how = 'balance' and v_left = 1,
    'spending takes exactly one', format('%s, %s left', v_how, v_left));

  perform public.spend_game(v_buyer);
  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  perform pg_temp.ck(v_left = 0, 'and again', v_left::text);

  begin
    perform public.spend_game(v_buyer);
  exception when others then
    v_ok := (sqlerrm like '%entitlement_required%');
  end;
  perform pg_temp.ck(v_ok, 'and the third time it refuses');

  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  perform pg_temp.ck(v_left = 0, 'a refusal does not go negative', v_left::text);

  -- A live subscription spends nothing.
  update public.entitlements
     set games_remaining = 0, current_period_end = now() + interval '30 days'
   where user_id = v_buyer;
  v_how := public.spend_game(v_buyer);
  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  perform pg_temp.ck(v_how = 'subscription' and v_left = 0,
    'a subscription plays without spending a balance', v_how);
end $$;

-- ── 4. Free play still spends a paid balance ────────────────

do $$
declare
  v_buyer uuid := '22222222-2222-2222-2222-222222222222';
  v_left  integer;
  v_how   text;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_set_free_play(true);

  update public.entitlements
     set games_remaining = 3, current_period_end = null, plan = 'free'
   where user_id = v_buyer;

  v_how := public.spend_game(v_buyer);
  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  -- The reverse of what an earlier version of this asserted. While free
  -- play is on the customer would have played for nothing anyway, so
  -- deducting from what they PAID for charges them for a free game and
  -- leaves them holding less than they bought.
  perform pg_temp.ck(v_how = 'free' and v_left = 3,
    'free play does not eat a balance the customer paid for',
    format('%s, %s left', v_how, v_left));

  -- Somebody with nothing still plays while it is on.
  update public.entitlements set games_remaining = 0 where user_id = v_buyer;
  v_how := public.spend_game(v_buyer);
  perform pg_temp.ck(v_how = 'free', 'and an empty account plays for free', v_how);
end $$;

-- ── 4b. Buying must not make you worse off ──────────────────
--
-- The regression this catches: free play was keyed on `plan = 'free'`,
-- and `mark_order_paid` rewrites the plan to 'paid'. So while free play
-- was ON, a customer who BOUGHT a game and used it up was locked out —
-- while everyone who never paid a riyal kept playing. Paying has to
-- leave somebody better off than not paying, never worse.

\echo '-- paying must not lock you out ------------------------'

do $$
declare
  v_buyer  uuid := '22222222-2222-2222-2222-222222222222';
  v_never  uuid := '11111111-1111-1111-1111-111111111111';
  v_how    text;
begin
  perform set_config('test.user_id', v_never::text, false);
  perform public.admin_set_free_play(true);

  -- Exactly the row mark_order_paid leaves behind once the games are gone.
  insert into public.entitlements (user_id, plan, status, games_remaining,
                                   current_period_end)
  values (v_buyer, 'paid', 'active', 0, null)
  on conflict (user_id) do update
    set plan = 'paid', status = 'active', games_remaining = 0,
        current_period_end = null;

  perform pg_temp.ck(public.can_play(v_never),
    'someone who never paid can play while free play is on');
  perform pg_temp.ck(public.can_play(v_buyer),
    'and so can someone who paid and used it up',
    'paying must never leave an account worse off than not paying');

  v_how := public.spend_game(v_buyer);
  perform pg_temp.ck(v_how = 'free', 'their game comes from free play, not a balance', v_how);

  -- And with free play off, the same account is correctly refused.
  perform set_config('test.user_id', v_never::text, false);
  perform public.admin_set_free_play(false);
  perform pg_temp.ck(not public.can_play(v_buyer),
    'and once free play is off, an empty paid account is refused again');
end $$;

-- ── 5. The trigger: every way a game is created ─────────────

\echo '-- the trigger ----------------------------------------'

do $$
declare
  v_buyer uuid := '22222222-2222-2222-2222-222222222222';
  v_cats  uuid[];
  v_left  integer;
  v_ok    boolean := false;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_set_free_play(false);

  select array_agg(id) into v_cats from (
    select id from public.categories where is_active order by sort_order limit 6
  ) c;

  update public.entitlements
     set games_remaining = 1, current_period_end = null where user_id = v_buyer;

  insert into public.games (host_id, category_ids, team_a_name, team_b_name)
  values (v_buyer, v_cats, 'أ', 'ب');

  select games_remaining into v_left from public.entitlements where user_id = v_buyer;
  perform pg_temp.ck(v_left = 0, 'creating a game spends one', v_left::text);

  -- And with nothing left, the insert itself must fail.
  begin
    insert into public.games (host_id, category_ids, team_a_name, team_b_name)
    values (v_buyer, v_cats, 'أ', 'ب');
  exception when others then
    v_ok := (sqlerrm like '%entitlement_required%');
  end;
  perform pg_temp.ck(v_ok, 'and with none left the game is not created');

  perform pg_temp.ck(
    (select count(*) from public.games where host_id = v_buyer) = 1,
    'exactly one game row exists, not two',
    (select count(*)::text from public.games where host_id = v_buyer));
end $$;

-- ── Put the switch back ─────────────────────────────────────

do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  perform public.admin_set_free_play(true);
end $$;


-- ── The account summary ─────────────────────────────────────
--
-- Derived, not stored. The point of these assertions is that the figures
-- follow the orders and the balance automatically — a stored copy is what
-- would need keeping in step, and would eventually not be.

\echo '-- the games summary -----------------------------------'

do $$
declare
  v_user   uuid := '11111111-1111-1111-1111-111111111111';
  v_pkg    uuid;
  v_games  integer;
  v_before jsonb;
  v_after  jsonb;
  v_order  uuid;
begin
  perform set_config('test.user_id', v_user::text, false);
  v_before := public.my_games_summary();

  perform pg_temp.ck((v_before ? 'balance') and (v_before ? 'bought') and (v_before ? 'played'),
    'the summary reports balance, bought and played', v_before::text);

  select id, games into v_pkg, v_games
    from public.packages where is_published order by games limit 1;

  -- An order that is NOT paid must not count as bought.
  v_order := (public.create_order(
    jsonb_build_array(jsonb_build_object('package_id', v_pkg, 'quantity', 1)),
    null) ->> 'order_id')::uuid;
  v_after := public.my_games_summary();
  perform pg_temp.ck(
    (v_after ->> 'bought')::int = (v_before ->> 'bought')::int,
    'an unpaid order does not count as bought',
    format('%s -> %s', v_before ->> 'bought', v_after ->> 'bought'));

  -- Paying it counts, and adds to the balance in the same step.
  perform public.mark_order_paid(v_order, 'moyasar', 'pay_summary_1');
  v_after := public.my_games_summary();
  perform pg_temp.ck(
    (v_after ->> 'bought')::int = (v_before ->> 'bought')::int + v_games,
    'paying counts it as bought',
    format('%s -> %s (+%s)', v_before ->> 'bought', v_after ->> 'bought', v_games));
  perform pg_temp.ck(
    (v_after ->> 'balance')::int = (v_before ->> 'balance')::int + v_games,
    'and the balance follows the same purchase',
    format('%s -> %s', v_before ->> 'balance', v_after ->> 'balance'));
end $$;

-- Spending changes the balance and NOT the lifetime total. That split is
-- the whole reason there are two numbers.
do $$
declare
  v_user  uuid := '11111111-1111-1111-1111-111111111111';
  v_a     jsonb;
  v_b     jsonb;
  v_cats  uuid[];
begin
  perform set_config('test.user_id', v_user::text, false);
  update public.profiles set is_admin = true where id = v_user;
  perform public.admin_set_free_play(false);

  select array_agg(id) into v_cats from (
    select id from public.categories where is_active order by sort_order limit 6) c;

  v_a := public.my_games_summary();
  insert into public.games (host_id, category_ids, team_a_name, team_b_name)
  values (v_user, v_cats, 'أ', 'ب');
  v_b := public.my_games_summary();

  perform pg_temp.ck((v_b ->> 'balance')::int = (v_a ->> 'balance')::int - 1,
    'playing takes one off the balance',
    format('%s -> %s', v_a ->> 'balance', v_b ->> 'balance'));
  perform pg_temp.ck((v_b ->> 'bought')::int = (v_a ->> 'bought')::int,
    'and leaves the lifetime bought total alone',
    format('%s -> %s', v_a ->> 'bought', v_b ->> 'bought'));
  perform pg_temp.ck((v_b ->> 'played')::int = (v_a ->> 'played')::int + 1,
    'and counts the match as played',
    format('%s -> %s', v_a ->> 'played', v_b ->> 'played'));

  perform public.admin_set_free_play(true);
  update public.profiles set is_admin = false where id = v_user;
end $$;

-- Nobody may ask about anybody else: the function takes no argument.
do $$
declare v_ok boolean := false;
begin
  perform set_config('test.user_id', '', false);
  begin
    perform public.my_games_summary();
  exception when others then
    v_ok := (sqlerrm like '%not_authenticated%');
  end;
  perform pg_temp.ck(v_ok, 'a signed-out caller is refused');
end $$;

\echo 'SPEND CHECKS PASSED'
