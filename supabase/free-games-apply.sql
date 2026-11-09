-- ═══════════════════════════════════════════════════════════════
-- زر «مجانًا» للألعاب
--
-- شغّل هذا في Supabase → SQL Editor.
-- يضيف زر «مجانًا» لكل لعبة في لوحة التحكم ← صفحة الألعاب. اللعبة
-- المجانية يلعبها أي أحد مسجّل بدون رصيد، وما تنقص من رصيده، وعلى
-- بطاقتها شريط أخضر «مجانًا». كل الألعاب تبقى مدفوعة لين تفعّله.
-- آمن تشغّله أكثر من مرة.
-- ═══════════════════════════════════════════════════════════════

-- ============================================================
-- «مجانًا» — a game anyone signed in can play without paying.
--
-- Switched per game from the admin panel («صفحة الألعاب»). While it is
-- on, starting that game needs no balance and takes nothing off it, and
-- its card shows a green «مجانًا» ribbon.
--
-- Where it is enforced, all server-side:
--   • games_spend_trigger — the one place a game is charged. A free game
--     returns before spending (and before claiming the account's single
--     free sample, which stays unused for a game that costs money).
--   • build_board and huroof_start — the «can this account play?» check
--     at the door. They are long functions; rather than copy them whole,
--     the one line is swapped in place (see the bottom), and the
--     migration stops if that line is not where it is expected.
--
-- Idempotent — safe to run more than once.
-- ============================================================

begin;

alter table public.game_config
  add column if not exists is_free boolean not null default false;

comment on column public.game_config.is_free is
  'Free for everyone signed in: no balance needed, nothing spent.';

create or replace function public.game_is_free(p_game text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select g.is_free from public.game_config g where g.id = p_game), false);
$$;

revoke all on function public.game_is_free(text) from public;
grant execute on function public.game_is_free(text) to anon, authenticated;

-- May this account start THIS game.
create or replace function public.can_play_game(p_user uuid, p_game text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.game_is_free(p_game) or public.can_play(p_user);
$$;

revoke all on function public.can_play_game(uuid, text) from public, anon;
grant execute on function public.can_play_game(uuid, text) to authenticated;

-- ── The charge ──────────────────────────────────────────────
-- As in 20260919002600_free_play.sql, with the free-game check first.

create or replace function public.games_spend_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A free game costs nothing — not a purchased game, and not the
  -- account's one free sample either.
  if public.game_is_free(new.game) then
    return new;
  end if;

  if new.is_free then
    insert into public.free_plays as f (user_id, game, game_id)
    values (new.host_id, new.game, new.id)
    on conflict (user_id, game) do update
       set game_id = excluded.game_id
     where f.game_id is null;

    if not found then
      raise exception 'free_play_used' using errcode = '42501';
    end if;

    return new;
  end if;

  perform public.spend_game(new.host_id);
  return new;
end;
$$;

-- ── The door ────────────────────────────────────────────────

do $$
declare
  v_fn   regprocedure;
  v_game text;
  v_def  text;
  v_new  text;
begin
  for v_fn, v_game in
    select * from (values
      (to_regprocedure('public.build_board(uuid[], boolean)'), 'seen-jeem'),
      (to_regprocedure('public.huroof_start(text, text, text, text, smallint, boolean)'), 'huroof')
    ) as t(fn, game)
  loop
    if v_fn is null then
      raise exception 'free_games: a start function is missing (%)', v_game;
    end if;

    v_def := pg_get_functiondef(v_fn);
    if v_def like '%can_play_game(%' then
      continue; -- already done
    end if;

    v_new := replace(
      v_def,
      'public.can_play(v_user)',
      format('public.can_play_game(v_user, %L)', v_game));

    if v_new = v_def then
      raise exception 'free_games: the balance check in % was not found', v_fn;
    end if;

    -- CREATE OR REPLACE with the same signature keeps the grants.
    execute v_new;
  end loop;
end $$;

-- ── The catalog and the admin list carry the flag ───────────

drop function if exists public.list_game_catalog();

create function public.list_game_catalog()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer,
  coming_soon    boolean,
  is_free        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order,
         g.coming_soon, g.is_free
    from public.game_config g
   where g.is_published
   order by g.sort_order, g.name_ar;
$$;

revoke all on function public.list_game_catalog() from public;
grant execute on function public.list_game_catalog() to anon, authenticated;

drop function if exists public.admin_list_games();

create function public.admin_list_games()
returns table (
  id             text,
  name_ar        text,
  description_ar text,
  facts_ar       text[],
  sort_order     integer,
  is_published   boolean,
  coming_soon    boolean,
  is_free        boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name_ar, g.description_ar, g.facts_ar, g.sort_order,
         g.is_published, g.coming_soon, g.is_free
    from public.game_config g
   where public.is_admin()
   order by g.sort_order, g.name_ar;
$$;

revoke all on function public.admin_list_games() from public, anon;
grant execute on function public.admin_list_games() to authenticated;

drop function if exists public.admin_save_game(text, text, text, text[], integer, boolean, boolean);
drop function if exists public.admin_save_game(text, text, text, text[], integer, boolean, boolean, boolean);

create function public.admin_save_game(
  p_id          text,
  p_name        text,
  p_description text default '',
  p_facts       text[] default '{}',
  p_order       integer default 0,
  p_published   boolean default true,
  p_coming_soon boolean default false,
  -- null keeps what is there, so an older screen saving without it
  -- cannot switch a free game back to paid by accident.
  p_is_free     boolean default null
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
         coming_soon    = coalesce(p_coming_soon, false),
         is_free        = coalesce(p_is_free, is_free)
   where id = p_id
  returning true into v_hit;

  if not coalesce(v_hit, false) then
    raise exception 'unknown_game' using errcode = '22023';
  end if;

  return jsonb_build_object('id', p_id, 'coming_soon', coalesce(p_coming_soon, false));
end;
$$;

revoke all on function public.admin_save_game(text, text, text, text[], integer, boolean, boolean, boolean)
  from public, anon;
grant execute on function public.admin_save_game(text, text, text, text[], integer, boolean, boolean, boolean)
  to authenticated;

commit;
