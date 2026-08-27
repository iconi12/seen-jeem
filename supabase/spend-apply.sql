-- ============================================================
-- فطنة — صرف الألعاب المدفوعة.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- وش يصلّح هذا الملف: كانت اللعبة المدفوعة ما تنصرف أبداً.
-- ثلاث ثغرات مع بعض:
--
--   ١. games_remaining ما كان ينقص، ولا سطر واحد يقرأه وينقّصه.
--   ٢. can_play كانت ترجّع true لأي صف status='active' مع
--      current_period_end فاضي — وهذا بالضبط الصف اللي يكتبه
--      mark_order_paid. يعني اللي يشتري لعبة وحدة يلعب للأبد.
--   ٣. plan='free' يخلي أي حساب يلعب مجاناً.
--
-- بعد هذا الملف: اللعب المجاني صار مفتاح في جدول app_settings
-- تقدر تطفيه من لوحة التحكّم — مو سطر SQL لازم تحذفه وتنشر من جديد.
-- وكل مرة تنفتح لعبة، تنصرف لعبة، عبر trigger على جدول games
-- عشان الأربع أماكن اللي تنشئ لعبة كلها تمرّ من نفس القاعدة.
-- ============================================================

-- Making a paid game actually cost a game.
--
-- Three separate reasons nobody ever had to pay, all live at once:
--
--   1. `games_remaining` was never decremented by anything. Buying one
--      game granted a number that no code ever read down.
--   2. can_play()'s first branch returned true for any row with
--      status = 'active' and a null current_period_end — which is exactly
--      what mark_order_paid writes. So a customer who bought one game was
--      unconditionally allowed to play forever, and the count below was
--      never even consulted.
--   3. The `plan = 'free'` branch let every account through regardless.
--
-- Fixed here by separating two questions that were tangled into one:
--
--   can_play()   — may this account start a game AT ALL (a subscription,
--                  a balance, or free play being on)?
--   spend_game() — take one, and fail if there is not one to take.
--
-- Free play stays, but as a row in a settings table an admin can switch
-- off, not as a line of SQL that has to be deleted at launch. Deleting
-- code to change a business decision means the decision cannot be
-- reversed without another deploy.

begin;

-- ── The switch ──────────────────────────────────────────────

create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb       not null,
  updated_at  timestamptz not null default now()
);

comment on table public.app_settings is
  'Business switches that must be changeable without a deploy. Read through '
  'helpers, never joined against directly.';

insert into public.app_settings (key, value)
values ('free_play', 'true'::jsonb)
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

-- Readable by anyone signed in — the checkout screen has to know whether
-- free play is on to say anything honest. Writable by nobody through the
-- API; admin_set_free_play below is the only door.
drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings
  for select to authenticated using (true);

create or replace function public.free_play_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (value)::text::boolean from public.app_settings where key = 'free_play'),
    -- Missing row means the switch was never installed. Defaulting to
    -- FALSE would lock everyone out of a working site on a half-applied
    -- migration; defaulting to true fails toward the status quo.
    true
  );
$$;

grant execute on function public.free_play_enabled() to authenticated;

-- ── Who may start a game ────────────────────────────────────

create or replace function public.can_play(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Note the shape: still driven by the account's own entitlement row, so
  -- an account with NO row is refused exactly as before. Free play relaxes
  -- an existing entitlement; it is not a way in without one.
  select coalesce(
    (
      select
        case
          -- A real subscription: active AND with an end date still in
          -- the future. The null-period-end case is deliberately NOT
          -- here any more — that is what made a one-game purchase
          -- unlimited, because it is exactly the row mark_order_paid
          -- writes.
          when e.status = 'active'
               and e.current_period_end is not null
               and e.current_period_end > now()
            then true
          when coalesce(e.games_remaining, 0) > 0
            then true
          -- Free play, checked last. NOT restricted to plan = 'free':
          -- mark_order_paid rewrites the plan to 'paid', so keying on it
          -- meant a customer who BOUGHT a game and used it up was locked
          -- out while everyone who never paid played for nothing. Buying
          -- must not leave someone worse off than not buying.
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
  'May this account start a game at all. Does NOT take anything — '
  'spend_game() does that, and is what start_game and huroof_start call.';

revoke all on function public.can_play(uuid) from public, anon;
grant execute on function public.can_play(uuid) to authenticated;

-- ── Taking one ──────────────────────────────────────────────

create or replace function public.spend_game(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_e public.entitlements%rowtype;
begin
  -- `for update` because two phones starting a game at the same moment
  -- on one account must not both read "1 remaining" and both spend it.
  select * into v_e from public.entitlements where user_id = p_user for update;

  -- No row is not "free" — it is an account whose entitlement never got
  -- created, and letting it play hides that.
  if v_e.user_id is null then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  -- A live subscription plays without spending anything.
  if v_e.status = 'active'
     and v_e.current_period_end is not null
     and v_e.current_period_end > now() then
    return 'subscription';
  end if;

  -- Free play is checked BEFORE the balance, on purpose.
  --
  -- An earlier version of this had it the other way round, reasoning that
  -- a game should always cost a game. That reasoning served nobody: while
  -- free play is on the customer would have played for nothing anyway, so
  -- taking one off their balance charges them for something that was free
  -- and leaves them with less than they paid for. Consistency is not worth
  -- a customer's money.
  --
  -- So a paid balance is untouched until games actually cost something.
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
  'Takes one game, or raises entitlement_required. Called inside the same '
  'transaction as the insert into games, so a failed start never costs one.';

revoke all on function public.spend_game(uuid) from public, anon, authenticated;

-- ── Where it is taken ───────────────────────────────────────
--
-- A trigger rather than a line added to each start function. There are
-- FOUR places a game row is created — start_game, huroof_start, and two
-- replay paths — and a rule enforced in three of four places is not a
-- rule. A trigger also runs inside the insert's own transaction, so a
-- start that fails on a later check cannot have cost a game.
--
-- Replays spend one too, on purpose: a replay is a match being played,
-- and the alternative is one purchase and unlimited rematches.

create or replace function public.games_spend_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.spend_game(new.host_id);
  return new;
end;
$$;

drop trigger if exists games_spend on public.games;
create trigger games_spend
  before insert on public.games
  for each row
  execute function public.games_spend_trigger();

-- ── The admin switch ────────────────────────────────────────

create or replace function public.admin_set_free_play(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean;
begin
  select coalesce(is_admin, false) into v_admin
  from public.profiles where id = (select auth.uid());

  if not coalesce(v_admin, false) then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  insert into public.app_settings (key, value, updated_at)
  values ('free_play', to_jsonb(p_on), now())
  on conflict (key) do update
    set value = to_jsonb(p_on), updated_at = now();

  return p_on;
end;
$$;

revoke all on function public.admin_set_free_play(boolean) from public, anon;
grant execute on function public.admin_set_free_play(boolean) to authenticated;

commit;
