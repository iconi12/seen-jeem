-- ═══════════════════════════════════════════════════════════════
-- حذف الحساب
--
-- شغّل هذا في Supabase → SQL Editor.
-- يخلّي المستخدم يحذف حسابه بنفسه من «حسابي». ينحذف الحساب وكل بياناته،
-- ما عدا الطلبات المدفوعة: تبقى كسجل محاسبي بدون ربطها بصاحبها.
-- حساب الأدمن ما ينحذف من هنا. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- «حذف الحساب» — an account deletes itself, from «حسابي».
--
-- delete_my_account() removes the signed-in account and everything that
-- hangs from it: the profile (name, mobile number, the agreement to
-- offers), the balance, the matches played and what was seen in them,
-- the free game, open baskets and unpaid orders. It cannot be undone,
-- and games left in the balance are gone with it.
--
-- ONE thing is kept: PAID orders. They are the record of money received,
-- and the privacy page says so («بيانات الشراء: المدة التي تفرضها
-- الأنظمة المحاسبية والضريبية، حتى بعد حذف الحساب»). They used to be
-- deleted along with the account (orders.user_id … on delete cascade),
-- which would have erased revenue from the sales reports. Now the order
-- stays and only its link to the account is cleared: amounts, dates and
-- the payment reference remain; who it was does not.
--
-- Question reports and contact messages already kept their rows with
-- the account link cleared (on delete set null).
--
-- An admin account cannot delete itself here: removing the only admin
-- would leave the site with nobody able to manage it.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- ── Paid orders outlive the account ─────────────────────────

alter table public.orders alter column user_id drop not null;

do $$
declare
  v_name text;
begin
  -- Whatever the constraint is called on this database.
  for v_name in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.orders'::regclass
       and c.contype = 'f'
       and c.confrelid = 'auth.users'::regclass
  loop
    execute format('alter table public.orders drop constraint %I', v_name);
  end loop;

  alter table public.orders
    add constraint orders_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete set null;
end $$;

comment on column public.orders.user_id is
  'The account that ordered. Null once that account has been deleted: the paid order is kept as an accounting record.';

-- The admin's order list joined the account to show its email, which
-- would have hidden every order of a deleted account.
create or replace function public.admin_list_orders(p_limit integer default 50)
returns table (
  id          uuid,
  status      text,
  total       numeric,
  currency    text,
  games_total integer,
  coupon_code text,
  email       text,
  created_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.status, o.total, o.currency, o.games_total, o.coupon_code,
         coalesce(u.email::text, 'حساب محذوف'), o.created_at
    from public.orders o
    left join auth.users u on u.id = o.user_id
   where public.is_admin()
   order by o.created_at desc
   limit greatest(1, least(200, coalesce(p_limit, 50)));
$$;

-- ── The deletion ────────────────────────────────────────────

create or replace function public.delete_my_account()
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

  if public.is_admin(v_user) then
    raise exception 'admin_cannot_delete' using errcode = '42501';
  end if;

  -- An order that was never paid is not a record of anything.
  delete from public.orders
   where user_id = v_user and status <> 'paid';

  -- Everything else follows the account: profile, balance, matches, seen
  -- questions, rooms, the free game (on delete cascade). Paid orders stay,
  -- with their link to the account cleared (on delete set null, above).
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

comment on function public.delete_my_account() is
  'Deletes the signed-in account and its data for good. Paid orders are kept, unlinked. Refused for an admin.';

commit;
