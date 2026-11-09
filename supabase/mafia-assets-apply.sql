-- ═══════════════════════════════════════════════════════════════
-- مافيا: جمل الراوي وصور بطاقات الأدوار من لوحة التحكم
--
-- شغّل هذا في Supabase → SQL Editor.
-- يخلّيك ترفع من لوحة التحكم ← الألعاب ← مافيا: نص وصوت لكل جملة
-- من جمل الراوي، وصورة لكل بطاقة دور (وظهر البطاقة). اللعبة تشتغل
-- بالجمل والبطاقات الحالية لين ترفع شي. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- مافيا: the narrator's lines and the role cards, from the admin panel.
--
-- One row per thing the admin can set:
--   line:<id>   — a narrator line: its text, and a recording (url)
--   role:<role> — the picture on a role's card (mafia, doctor,
--                 detective, citizen), and role:back for the card's back
--
-- A missing row, or a null field, means «use the built-in one»: the game
-- works before anything is uploaded.
--
-- The files themselves go in the existing public bucket
-- «question-media», under mafia/, which now also takes audio.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

-- Audio, next to the images and video the bucket already takes.
update storage.buckets
   set allowed_mime_types = array(
     select distinct m from unnest(
       coalesce(allowed_mime_types, '{}') ||
       array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac',
             'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm']
     ) as m)
 where id = 'question-media';

create table if not exists public.mafia_assets (
  key         text primary key
                check (key ~ '^(line:[A-Za-z]{1,40}|role:(mafia|doctor|detective|citizen|back))$'),
  text_ar     text check (text_ar is null or length(text_ar) <= 300),
  url         text check (url is null or url ~ '^https?://'),
  updated_at  timestamptz not null default now()
);

comment on table public.mafia_assets is
  'Narrator lines (line:<id>) and role-card pictures (role:<role>) for مافيا. Null = built-in.';

alter table public.mafia_assets enable row level security;

-- Everything here is shown to players anyway, so it is readable by anyone.
create or replace function public.mafia_assets()
returns table (key text, text_ar text, url text)
language sql
stable
security definer
set search_path = public
as $$
  select a.key, a.text_ar, a.url from public.mafia_assets a order by a.key;
$$;

revoke all on function public.mafia_assets() from public;
grant execute on function public.mafia_assets() to anon, authenticated;

-- Sets one entry. Blank text and a null url both fall back to built-in.
create or replace function public.admin_set_mafia_asset(
  p_key  text,
  p_text text default null,
  p_url  text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_url  text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if v_text is null and v_url is null then
    delete from public.mafia_assets where key = p_key;
    return;
  end if;

  insert into public.mafia_assets (key, text_ar, url, updated_at)
  values (p_key, v_text, v_url, now())
  on conflict (key) do update
    set text_ar = excluded.text_ar, url = excluded.url, updated_at = now();
end;
$$;

revoke all on function public.admin_set_mafia_asset(text, text, text) from public, anon;
grant execute on function public.admin_set_mafia_asset(text, text, text) to authenticated;

commit;
