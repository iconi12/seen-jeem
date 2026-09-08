-- ============================================================
-- فطنة — صفحة الألعاب من لوحة التحكّم.
-- الصقه كاملاً في SQL Editor في Supabase. آمن تشغيله أكثر من مرة.
--
-- ينقل أسماء اللعبتين وأوصافهما إلى جدول، بنفس النصوص الحالية —
-- فلا يتغيّر شيء يراه الزائر إلى أن تعدّله بنفسك.
-- ============================================================

-- ============================================================
-- The games page, editable.
--
-- The name, description and three fact lines of each game lived in
-- src/platform/games/registry.ts, so changing a word was a deploy.
-- They move here.
--
-- What deliberately does NOT move: the id, the route, and the fact
-- that a game exists at all. A game is code — a board, rules,
-- screens — and a row in this table cannot conjure one. So there is
-- no insert and no delete: an admin edits the copy of the games that
-- exist, reorders them, and can hide one. Adding a third game is a
-- code change that seeds a row here, not the other way round.
--
-- Hiding is real and useful: it takes a game off the landing page
-- and the picker without a deploy, which is what you want at 9pm
-- when its question bank has run dry.
--
-- Idempotent — safe to run more than once.
-- ============================================================

create table if not exists public.game_config (
  -- The registry key, not a generated uuid: this table annotates code
  -- that already exists, and the join is by that name.
  id           text primary key,
  name_ar      text not null check (length(btrim(name_ar)) > 0),
  description_ar text not null default '',
  -- Up to three short lines on the card. An array, not three columns,
  -- so a game with two lines does not carry an empty third.
  facts_ar     text[] not null default '{}',
  sort_order   integer not null default 0,
  is_published boolean not null default true,
  updated_at   timestamptz not null default now()
);

comment on table public.game_config is
  'Editable copy for the games that exist in code. No insert or delete: a '
  'game is code, and a row here without one would be a card that opens nothing.';

alter table public.game_config enable row level security;

drop policy if exists game_config_select_published on public.game_config;
create policy game_config_select_published on public.game_config
  for select
  to anon, authenticated
  using (is_published);

create or replace function public.game_config_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists game_config_touch_trg on public.game_config;
create trigger game_config_touch_trg
  before update on public.game_config
  for each row execute function public.game_config_touch();

-- ── Seed ────────────────────────────────────────────────────
-- Exactly what the registry says today, so applying this changes nothing
-- a visitor sees. Per-row `on conflict do nothing`, not a guard on the
-- whole table being empty: a third game added to the code later must be
-- able to seed its own row without resetting the two already edited.

insert into public.game_config (id, name_ar, description_ar, facts_ar, sort_order)
values
  -- The id stays 'seen-jeem' — it is the key `games.game` and
  -- `questions.game` carry, and the public route is /qa. Only the NAME
  -- became «السؤال وجوابه». A database seeded before the rename keeps the
  -- old name here (`do nothing` below) and is corrected by
  -- rename-apply.sql.
  ('seen-jeem', 'السؤال وجوابه',
   'ستّ فئات من اختياركم، وفريقان يتسابقان على ٣٦ سؤالاً.',
   array['ستّ فئات على ثلاثة مستويات',
         'ثلاث وسائل مساعدة لكل فريق',
         'الأعلى نقاطاً يفوز'], 1),
  ('huroof', 'حروف',
   'لوحة فيها ٢٥ حرفاً، وجوابكم لازم يبدأ بحرف الخلية.',
   array['خمس وعشرون خلية، لكل حرف واحدة',
         'الأخضر يوصل أعلى بأسفل، والبرتقالي يمين بيسار',
         'لا تعادل — لا بد من فائز'], 2)
on conflict (id) do nothing;

-- ── What players see ────────────────────────────────────────

drop function if exists public.list_game_catalog();

create or replace function public.list_game_catalog()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order
    from public.game_config g
   where g.is_published
   order by g.sort_order, g.name_ar;
$$;

comment on function public.list_game_catalog() is
  'The published games, in display order. Callable signed-out: the landing '
  'page names the games before anyone has an account. NOT list_games() — '
  'that name is already taken by the player''s match history, and because '
  'that one has a defaulted argument, a no-arg list_games() is ambiguous '
  'rather than an error at create time.';

revoke all on function public.list_game_catalog() from public;
grant execute on function public.list_game_catalog() to anon, authenticated;

-- ── What the admin sees and edits ───────────────────────────

drop function if exists public.admin_list_games();

create or replace function public.admin_list_games()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer,
  is_published   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order, g.is_published
    from public.game_config g
   where public.is_admin()
   order by g.sort_order, g.name_ar;
$$;

create or replace function public.admin_save_game(
  p_id          text,
  p_name        text,
  p_description text default '',
  p_facts       text[] default '{}',
  p_order       integer default 0,
  p_published   boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_facts text[];
  v_hit   boolean;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;

  -- Blank fact lines are dropped: an empty string renders as a bullet with
  -- nothing after it.
  select coalesce(array_agg(x order by ord), '{}')
    into v_facts
    from unnest(coalesce(p_facts, '{}')) with ordinality as t(x, ord)
   where btrim(x) <> '';

  update public.game_config
     set name_ar        = v_name,
         description_ar = btrim(coalesce(p_description, '')),
         facts_ar       = v_facts,
         sort_order     = coalesce(p_order, 0),
         is_published   = coalesce(p_published, true)
   where id = p_id
  returning true into v_hit;

  -- No insert branch on purpose. A row here with no game behind it would
  -- put a card on the games page that opens nothing.
  if not coalesce(v_hit, false) then
    raise exception 'unknown_game' using errcode = '22023';
  end if;

  return jsonb_build_object('id', p_id);
end;
$$;

revoke all on function public.admin_list_games()                                       from public, anon;
revoke all on function public.admin_save_game(text, text, text, text[], integer, boolean) from public, anon;
grant execute on function public.admin_list_games()                                       to authenticated;
grant execute on function public.admin_save_game(text, text, text, text[], integer, boolean) to authenticated;
