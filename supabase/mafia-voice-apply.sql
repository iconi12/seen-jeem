-- فطنة — مافيا: الراوي ينطق اسم اللاعب بالصوت.
--
-- الصق هذا الملف كله في Supabase → SQL Editor واضغط Run. مرة وحدة تكفي،
-- وتشغيله مرة ثانية ما يضر.
--
-- ============================================================
-- مافيا: the narrator says a player's name (ElevenLabs).
--
-- Three narrator lines carry a name. The mafia-voice Edge Function
-- generates each one in the cloned voice, and keeps it: the file in the
-- public bucket «question-media» under mafia/voice/, and one row here.
--
-- The table does two jobs:
--   • the cache — the same sentence in the same voice is generated once;
--   • the meter — characters generated this month, and clips per account
--     in the last 24 hours, which the function checks before it spends.
--
-- Nobody but the function (service role) reads or writes it: there are no
-- policies, and the usage function is granted to service_role only.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create table if not exists public.mafia_voice_clips (
  -- sha256 of voice + model + settings + the spoken sentence.
  key         text primary key check (key ~ '^[0-9a-f]{64}$'),
  line        text not null check (line in ('morningKilled', 'morningSaved', 'voteOut')),
  name        text not null check (length(name) between 1 and 24),
  spoken      text not null check (length(spoken) <= 400),
  url         text not null check (url ~ '^https?://'),
  chars       integer not null check (chars > 0),
  user_id     uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

comment on table public.mafia_voice_clips is
  'Generated narrator clips that carry a player name (mafia-voice function): cache and usage meter.';

create index if not exists mafia_voice_clips_created_idx
  on public.mafia_voice_clips (created_at);
create index if not exists mafia_voice_clips_user_idx
  on public.mafia_voice_clips (user_id, created_at);

alter table public.mafia_voice_clips enable row level security;

-- What the function checks before generating: characters this calendar
-- month across everyone, and this account's clips in the last 24 hours.
create or replace function public.mafia_voice_usage(p_user uuid)
returns table (month_chars bigint, user_today bigint)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((select sum(c.chars) from public.mafia_voice_clips c
               where c.created_at >= date_trunc('month', now())), 0)::bigint,
    (select count(*) from public.mafia_voice_clips c
      where c.user_id = p_user
        and c.created_at >= now() - interval '24 hours')::bigint;
$$;

revoke all on function public.mafia_voice_usage(uuid) from public, anon, authenticated;
grant execute on function public.mafia_voice_usage(uuid) to service_role;

commit;
