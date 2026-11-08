-- ═══════════════════════════════════════════════════════════════
-- بلاغات الأسئلة («بلّغ عن السؤال»)
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف جدول البلاغات، والدالة اللي يرسل منها اللاعب البلاغ من شاشة
-- السؤال، ودوال تبويب «البلاغات» في لوحة الأدمن (عرض، إغلاق، إيقاف
-- السؤال). ما يغيّر أي سؤال موجود. آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- Player reports on a question («بلّغ عن السؤال»).
--
-- From the question or answer screen, the host can flag a question:
--   wrong    — the question or its answer is wrong
--   category — the question does not belong in this category
--   media    — the picture or video does not load
--   other    — anything else (a note is required)
-- with an optional short note.
--
-- Reports land in the admin panel's «البلاغات» tab, one row per
-- question, where the admin marks them fixed, dismisses them, or takes
-- the question out of play.
--
-- One open report per (player, question, kind): pressing it again
-- updates the note instead of piling up duplicates. A player can file
-- at most 30 reports an hour.
--
-- The table has RLS on and no policies: it is only reached through the
-- functions below.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

create table if not exists public.question_reports (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.questions (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete set null,
  game_id      uuid references public.games (id) on delete set null,
  kind         text not null
                 check (kind in ('wrong', 'category', 'media', 'other')),
  note         text check (note is null or length(note) <= 500),
  status       text not null default 'open'
                 check (status in ('open', 'fixed', 'dismissed')),
  created_at   timestamptz not null default now(),
  closed_at    timestamptz
);

comment on table public.question_reports is
  'Problems players flag on a question. Written by report_question, read and closed from the admin panel.';

create unique index if not exists question_reports_one_open_idx
  on public.question_reports (question_id, user_id, kind)
  where status = 'open';

create index if not exists question_reports_status_idx
  on public.question_reports (status, question_id);

-- The hourly limit counts a player's recent reports.
create index if not exists question_reports_user_recent_idx
  on public.question_reports (user_id, created_at desc);

alter table public.question_reports enable row level security;

-- ── Filing a report ─────────────────────────────────────────

create or replace function public.report_question(
  p_question_id uuid,
  p_kind        text,
  p_note        text default null,
  p_game_id     uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 500)), '');
  v_game uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_kind is null or p_kind not in ('wrong', 'category', 'media', 'other') then
    raise exception 'bad_report_kind' using errcode = '22023';
  end if;

  if p_kind = 'other' and v_note is null then
    raise exception 'report_note_required' using errcode = '22023';
  end if;

  if not exists (select 1 from public.questions q where q.id = p_question_id) then
    raise exception 'unknown_question' using errcode = '22023';
  end if;

  if (select count(*) from public.question_reports r
       where r.user_id = v_user
         and r.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_reports' using errcode = '54000';
  end if;

  -- Only the player's own game is kept against the report.
  select g.id into v_game
    from public.games g
   where g.id = p_game_id and g.host_id = v_user;

  insert into public.question_reports (question_id, user_id, game_id, kind, note)
  values (p_question_id, v_user, v_game, p_kind, v_note)
  on conflict (question_id, user_id, kind) where status = 'open'
  do update set
    note       = coalesce(excluded.note, public.question_reports.note),
    game_id    = coalesce(excluded.game_id, public.question_reports.game_id),
    created_at = now();
end;
$$;

revoke all on function public.report_question(uuid, text, text, uuid) from public, anon;
grant execute on function public.report_question(uuid, text, text, uuid) to authenticated;

-- ── The admin list ──────────────────────────────────────────
--
-- One row per question that has reports in the asked status, the most
-- reported first. Notes come newest first.

create or replace function public.admin_question_reports(p_status text default 'open')
returns table (
  question_id       uuid,
  game              text,
  section_title     text,
  category_id       uuid,
  category_name     text,
  level             smallint,
  text_ar           text,
  answer_ar         text,
  image_url         text,
  answer_image_url  text,
  video_url         text,
  answer_video_url  text,
  is_active         boolean,
  n_wrong           integer,
  n_category        integer,
  n_media           integer,
  n_other           integer,
  notes             jsonb,
  first_at          timestamptz,
  last_at           timestamptz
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
  with r as (
    select qr.question_id,
           count(*) filter (where qr.kind = 'wrong')::integer    as n_wrong,
           count(*) filter (where qr.kind = 'category')::integer as n_category,
           count(*) filter (where qr.kind = 'media')::integer    as n_media,
           count(*) filter (where qr.kind = 'other')::integer    as n_other,
           count(*)                                              as n_all,
           coalesce(
             jsonb_agg(jsonb_build_object('kind', qr.kind, 'note', qr.note, 'at', qr.created_at)
                       order by qr.created_at desc)
               filter (where qr.note is not null),
             '[]'::jsonb)                                        as notes,
           min(qr.created_at)                                    as first_at,
           max(qr.created_at)                                    as last_at
      from public.question_reports qr
     where qr.status = coalesce(p_status, 'open')
     group by qr.question_id
  )
  select q.id, q.game, s.title_ar, c.id, c.name_ar, q.level, q.text_ar, q.answer_ar,
         q.image_url, q.answer_image_url, q.video_url, q.answer_video_url, q.is_active,
         r.n_wrong, r.n_category, r.n_media, r.n_other, r.notes, r.first_at, r.last_at
    from r
    join public.questions q on q.id = r.question_id
    left join public.categories c on c.id = q.category_id
    left join public.category_sections s on s.id = c.section_id
   order by r.n_all desc, r.last_at desc
   limit 500;
end;
$$;

revoke all on function public.admin_question_reports(text) from public, anon;
grant execute on function public.admin_question_reports(text) to authenticated;

-- How many questions are waiting, for the tab's badge.
create or replace function public.admin_open_report_count()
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
  return (select count(distinct qr.question_id)::integer
            from public.question_reports qr
           where qr.status = 'open');
end;
$$;

revoke all on function public.admin_open_report_count() from public, anon;
grant execute on function public.admin_open_report_count() to authenticated;

-- Closes every open report on a question. Returns how many closed.
create or replace function public.admin_close_reports(p_question_id uuid, p_status text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('fixed', 'dismissed') then
    raise exception 'bad_report_status' using errcode = '22023';
  end if;

  update public.question_reports qr
     set status = p_status, closed_at = now()
   where qr.question_id = p_question_id and qr.status = 'open';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.admin_close_reports(uuid, text) from public, anon;
grant execute on function public.admin_close_reports(uuid, text) to authenticated;

-- Takes a question out of play (or back in) without deleting it.
create or replace function public.admin_set_question_active(p_question_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  update public.questions q
     set is_active = coalesce(p_active, true), updated_at = now()
   where q.id = p_question_id;
end;
$$;

revoke all on function public.admin_set_question_active(uuid, boolean) from public, anon;
grant execute on function public.admin_set_question_active(uuid, boolean) to authenticated;

commit;
