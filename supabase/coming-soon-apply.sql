-- ============================================================
-- فطنة — مفتاح «قريباً» لكل لعبة.
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- الفرق بينه وبين الإخفاء: الإخفاء يشيل البطاقة من الصفحة،
-- و«قريباً» يخلّيها ظاهرة وعليها الشارة ويمنع الدخول — لأن
-- الهدف إنك تعلن عن اللعبة قبل ما تفتحها.
--
-- المنع trigger على جدول games مو زر معطّل. الزر المعطّل مو قاعدة:
-- الروابط يمكن تُكتب باليد، والمفتاح العلني متاح للكل. الـtrigger
-- يشتغل على كل إدخال، فالأربع طرق اللي تنشئ لعبة (سين جيم، حروف،
-- وطريقتين للإعادة) كلها تمرّ من نفس الفحص.
-- ============================================================

-- «قريبا» — a game announced but not yet open.
--
-- Distinct from `is_published`, which takes a game OFF the page entirely.
-- Coming soon keeps the card visible, badges it, and refuses entry: it is
-- for a game people should know about and cannot play yet.
--
-- The refusal is a TRIGGER, not a disabled button. A hidden button is not
-- a rule — the routes are guessable, `/qa/setup` is typed as easily as it
-- is clicked, and the RPCs are callable by anyone with the anon key. This
-- fires on every insert into `games`, so all four ways a match is created
-- (سين جيم, حروف, and the two replay paths) go through the same check
-- rather than three of four.
--
-- Idempotent — safe to run more than once.

begin;

alter table public.game_config
  add column if not exists coming_soon boolean not null default false;

comment on column public.game_config.coming_soon is
  'Shown with a «قريبا» badge and refused entry. Unlike is_published = false, '
  'the card stays on the page — the point is to announce it.';

-- ── What players see ────────────────────────────────────────

drop function if exists public.list_game_catalog();

create or replace function public.list_game_catalog()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer,
  coming_soon    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order, g.coming_soon
    from public.game_config g
   where g.is_published
   order by g.sort_order, g.name_ar;
$$;

comment on function public.list_game_catalog() is
  'The published games, in display order, each flagged if it is not open '
  'yet. Callable signed-out: the landing page names the games before '
  'anyone has an account.';

revoke all on function public.list_game_catalog() from public;
grant execute on function public.list_game_catalog() to anon, authenticated;

-- ── Is this game open? ──────────────────────────────────────

create or replace function public.game_is_open(p_game text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- A game with no row here is OPEN. The table annotates games that exist
  -- in code, and a missing row means nobody has configured it — which must
  -- not silently lock players out of a game that works.
  select not coalesce(
    (select g.coming_soon from public.game_config g where g.id = p_game),
    false);
$$;

revoke all on function public.game_is_open(text) from public;
grant execute on function public.game_is_open(text) to anon, authenticated;

-- ── The refusal ─────────────────────────────────────────────

create or replace function public.games_available_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.game_is_open(new.game) then
    raise exception 'game_coming_soon' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Named to sort BEFORE games_spend: Postgres fires same-timing triggers in
-- name order, and refusing after a game has been spent would take one off
-- the balance for a match that never starts.
drop trigger if exists games_available on public.games;
create trigger games_available
  before insert on public.games
  for each row
  execute function public.games_available_trigger();

-- ── What the admin sees and edits ───────────────────────────

drop function if exists public.admin_list_games();

create or replace function public.admin_list_games()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer,
  is_published   boolean,
  coming_soon    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order,
         g.is_published, g.coming_soon
    from public.game_config g
   where public.is_admin()
   order by g.sort_order, g.name_ar;
$$;

revoke all on function public.admin_list_games() from public, anon;
grant execute on function public.admin_list_games() to authenticated;

drop function if exists public.admin_save_game(text, text, text, text[], integer, boolean);

create or replace function public.admin_save_game(
  p_id          text,
  p_name        text,
  p_description text default '',
  p_facts       text[] default '{}',
  p_order       integer default 0,
  p_published   boolean default true,
  p_coming_soon boolean default false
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
         is_published   = coalesce(p_published, true),
         coming_soon    = coalesce(p_coming_soon, false)
   where id = p_id
  returning true into v_hit;

  -- No insert branch on purpose. A row here with no game behind it would
  -- put a card on the games page that opens nothing.
  if not coalesce(v_hit, false) then
    raise exception 'unknown_game' using errcode = '22023';
  end if;

  return jsonb_build_object('id', p_id, 'coming_soon',
                            coalesce(p_coming_soon, false));
end;
$$;

revoke all on function public.admin_save_game(text, text, text, text[], integer, boolean, boolean)
  from public, anon;
grant execute on function public.admin_save_game(text, text, text, text[], integer, boolean, boolean)
  to authenticated;

commit;
