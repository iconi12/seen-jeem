-- ═══════════════════════════════════════════════════════════════
-- صفحة «تواصل معنا»
--
-- شغّل هذا في Supabase → SQL Editor.
-- يخلّي اللاعب المسجّل يرسل رسالة من صفحة /contact — اسمه وبريده
-- يُؤخذون من حسابه تلقائياً — وتوصلك في لوحة التحكم ← «الرسائل». فيه
-- حماية من الرسائل المزعجة: حقل مخفي للبوتات، وحد ٥ رسائل بالساعة لكل
-- حساب. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- «تواصل معنا» — the contact page.
--
-- A signed-in player sends a message from /contact: a topic and the
-- message. Their name and email are taken from their account here, in
-- the database — the page does not ask for them, and a browser cannot
-- send someone else's. It lands in the admin panel's «الرسائل» tab, where
-- the admin replies by email and marks it done.
--
-- Spam: the form has a hidden field people never fill (a bot that fills
-- it is told «sent» and nothing is stored), and one account may send
-- five messages an hour.
--
-- The table has RLS on and no policies: it is only reached through the
-- functions below.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete set null,
  -- Copied from the account when sent, so a reply still has an address
  -- after the account is renamed or deleted.
  name        text not null,
  email       text not null,
  topic       text not null
                check (topic in ('game', 'payment', 'account', 'suggestion', 'other')),
  message     text not null check (length(btrim(message)) between 1 and 2000),
  status      text not null default 'new' check (status in ('new', 'done')),
  created_at  timestamptz not null default now()
);

comment on table public.contact_messages is
  'Messages sent from the /contact page by signed-in players. Read and closed from the admin panel only.';

create index if not exists contact_messages_status_idx
  on public.contact_messages (status, created_at desc);
create index if not exists contact_messages_user_idx
  on public.contact_messages (user_id, created_at desc);

alter table public.contact_messages enable row level security;

-- ── Sending ─────────────────────────────────────────────────

create or replace function public.send_contact_message(
  p_topic   text,
  p_message text,
  -- The hidden field. A person never sees it, so anything in it is a bot.
  p_website text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := (select auth.uid());
  v_email text;
  v_name  text;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- A bot: say nothing, store nothing.
  if nullif(btrim(coalesce(p_website, '')), '') is not null then
    return;
  end if;

  if p_topic is null or p_topic not in ('game', 'payment', 'account', 'suggestion', 'other') then
    raise exception 'bad_topic' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_message, ''))) not between 1 and 2000 then
    raise exception 'bad_message' using errcode = '22023';
  end if;

  if (select count(*) from public.contact_messages m
       where m.user_id = v_user
         and m.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_messages' using errcode = '54000';
  end if;

  select u.email into v_email from auth.users u where u.id = v_user;
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_user;

  insert into public.contact_messages (user_id, name, email, topic, message)
  values (
    v_user,
    coalesce(v_name, split_part(coalesce(v_email, ''), '@', 1), ''),
    coalesce(v_email, ''),
    p_topic,
    btrim(p_message));
end;
$$;

-- An earlier draft of this function took a name and an email.
drop function if exists public.send_contact_message(text, text, text, text, text);

revoke all on function public.send_contact_message(text, text, text) from public, anon;
grant execute on function public.send_contact_message(text, text, text) to authenticated;

-- ── The admin panel ─────────────────────────────────────────

create or replace function public.admin_contact_messages(p_status text default 'new')
returns table (
  id          uuid,
  name        text,
  email       text,
  topic       text,
  message     text,
  status      text,
  created_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return query
  select m.id, m.name, m.email, m.topic, m.message, m.status, m.created_at
    from public.contact_messages m
   where m.status = coalesce(p_status, 'new')
   order by m.created_at desc
   limit 500;
end;
$$;

revoke all on function public.admin_contact_messages(text) from public, anon;
grant execute on function public.admin_contact_messages(text) to authenticated;

create or replace function public.admin_new_contact_count()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return (select count(*)::integer from public.contact_messages where status = 'new');
end;
$$;

revoke all on function public.admin_new_contact_count() from public, anon;
grant execute on function public.admin_new_contact_count() to authenticated;

create or replace function public.admin_set_contact_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'done') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  update public.contact_messages set status = p_status where id = p_id;
end;
$$;

revoke all on function public.admin_set_contact_status(uuid, text) from public, anon;
grant execute on function public.admin_set_contact_status(uuid, text) to authenticated;

commit;
