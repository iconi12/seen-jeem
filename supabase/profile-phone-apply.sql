-- ═══════════════════════════════════════════════════════════════
-- رقم الجوال في الحساب
--
-- شغّل هذا في Supabase → SQL Editor (حتى لو شغّلت النسخة اللي قبل).
-- يضيف لكل حساب رقم جوال اختياري (بدون تحقق) لأي دولة، وخانة «أوافق
-- على استقبال العروض والتذكيرات». ما يرسل أي رسالة — بس يحفظ الرقم.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- ============================================================
-- A mobile number on the account — optional, and not verified.
--
-- Collected now so that reminders and offers can be sent later (a
-- basket left unpaid, a coupon). Nothing is sent by this migration.
--
--   profiles.phone               +9665XXXXXXXX (E.164), or null. Any
--                                country; a Gulf number (السعودية،
--                                الإمارات، الكويت، قطر، البحرين، عُمان)
--                                must be a mobile one
--   profiles.phone_marketing_ok  the person ticked «أوافق على استقبال
--                                العروض والتذكيرات» — without it the
--                                number must not be used for marketing
--   profiles.phone_marketing_at  when they ticked it (the record of consent)
--
-- NOT verified: nothing proves the person owns the number. It is not
-- unique either — a unique number nobody proved is theirs would let one
-- person block another's.
--
-- Written two ways, both through clean_phone():
--   • at sign-up, from the form (handle_new_user). A number that is not
--     shaped like one is dropped, never an error: a typo must not cost a
--     sign-up.
--   • later, from «حسابي» (set_my_phone). The column itself stays
--     read-only to the account, like every profile column but the name.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.profiles
  add column if not exists phone              text,
  add column if not exists phone_marketing_ok boolean not null default false,
  add column if not exists phone_marketing_at timestamptz;

comment on column public.profiles.phone is
  'Mobile number in E.164 (+9665XXXXXXXX). Optional and NOT verified.';
comment on column public.profiles.phone_marketing_ok is
  'The account agreed to offers and reminders on this number. Required before any marketing message.';
comment on column public.profiles.phone_marketing_at is
  'When that agreement was given.';

-- ── One stored form ─────────────────────────────────────────
-- The same rules as src/platform/lib/phone.ts. The site sends the full
-- number (+971…) built from its country picker; a number with no country
-- is read as Saudi.

create or replace function public.clean_phone(p_raw text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v text := translate(coalesce(p_raw, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
begin
  v := regexp_replace(v, '[\s\-().]', '', 'g');
  if v ~ '^00' then
    v := '+' || substr(v, 3);
  end if;

  if v ~ '^05[0-9]{8}$'     then return '+966' || substr(v, 2); end if;
  if v ~ '^5[0-9]{8}$'      then return '+966' || v;            end if;
  if v ~ '^9665[0-9]{8}$'   then return '+' || v;               end if;
  if v ~ '^\+9665[0-9]{8}$' then return v;                      end if;
  -- The other Gulf countries, written in full.
  if v ~ '^\+9715[0-9]{8}$'                  then return v;     end if;  -- الإمارات
  if v ~ '^\+(965|974|973|968)[3-9][0-9]{7}$' then return v;     end if;  -- الكويت، قطر، البحرين، عُمان
  -- A Gulf number that is none of those is a landline: it cannot take a message.
  if v ~ '^\+(966|971|965|974|973|968)'     then return null;  end if;
  -- Any other country, written in full. The site has already checked its
  -- length against that country; here it only has to be shaped like one.
  if v ~ '^\+[1-9][0-9]{6,14}$'             then return v;     end if;
  return null;
end;
$$;

revoke all on function public.clean_phone(text) from public;
grant execute on function public.clean_phone(text) to anon, authenticated;

-- ── At sign-up ──────────────────────────────────────────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := public.clean_phone(new.raw_user_meta_data ->> 'phone');
  v_ok    boolean := v_phone is not null
                     and coalesce(new.raw_user_meta_data ->> 'phone_marketing', '') = 'true';
begin
  insert into public.profiles (id, display_name, phone, phone_marketing_ok, phone_marketing_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    v_phone,
    v_ok,
    case when v_ok then now() end
  )
  on conflict (id) do nothing;

  insert into public.entitlements (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- ── From «حسابي» ────────────────────────────────────────────
-- Blank removes the number, and the agreement with it.

create or replace function public.set_my_phone(
  p_phone     text,
  p_marketing boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_raw   text := btrim(coalesce(p_phone, ''));
  v_phone text;
  v_ok    boolean;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if v_raw <> '' then
    v_phone := public.clean_phone(v_raw);
    if v_phone is null then
      raise exception 'bad_phone' using errcode = '22023';
    end if;
  end if;

  v_ok := v_phone is not null and coalesce(p_marketing, false);

  update public.profiles p
     set phone              = v_phone,
         phone_marketing_ok = v_ok,
         -- The moment of agreeing: kept while it stands, for the same
         -- number; set anew when given again or for a new number.
         phone_marketing_at = case
           when not v_ok then null
           when p.phone_marketing_ok and p.phone is not distinct from v_phone
             then coalesce(p.phone_marketing_at, now())
           else now()
         end
   where p.id = v_user;

  return jsonb_build_object('phone', v_phone, 'phone_marketing_ok', v_ok);
end;
$$;

revoke all on function public.set_my_phone(text, boolean) from public, anon;
grant execute on function public.set_my_phone(text, boolean) to authenticated;

commit;
