-- ============================================================
-- Packages and the dashboard.
--
-- The packages half guards a specific kind of harm: this table sets the
-- price a customer is shown. So the tests care less about the CRUD
-- working and more about the ways it could go wrong quietly — an
-- unpublished package still visible to players, a price a non-admin can
-- change, a package that was on the site being deleted out of history.
--
-- The dashboard half guards against numbers that are merely plausible.
-- Every count is asserted against a known fixture, and the two counts
-- most easily confused — games STARTED and games FINISHED — are checked
-- to actually differ.
-- ============================================================

\set ON_ERROR_STOP on
\pset footer off

create or replace function test_assert(p_condition boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_condition then raise notice '  PASS  %', p_label;
  else raise exception 'FAIL  %', p_label;
  end if;
end $$;

insert into auth.users (id, email)
values ('44444444-4444-4444-4444-444444444444', 'pkg@test.local')
on conflict do nothing;

insert into public.profiles (id, is_admin)
values ('44444444-4444-4444-4444-444444444444', false)
on conflict (id) do update set is_admin = false;

\echo ''
\echo '── the seeded packages ─────────────────────────────────'

do $$
declare v_rows jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  select jsonb_agg(to_jsonb(t)) into v_rows from public.list_packages() t;

  perform test_assert(jsonb_array_length(v_rows) = 3,
    'the three hard-coded packages arrived in the table');

  -- Applying the migration must not change what a visitor sees, so the
  -- seeded values are pinned rather than merely counted.
  perform test_assert((v_rows -> 0 ->> 'games')::int = 1
                  and (v_rows -> 0 ->> 'price')::numeric = 10,
    'one game still costs ١٠');
  perform test_assert((v_rows -> 1 ->> 'badge') = 'الأكثر طلباً',
    'and the middle card still carries the badge');
  perform test_assert(
    (v_rows -> 2 -> 'perks' ->> 0) = 'كل ما في الباقات السابقة',
    'with its perk lines intact');

  -- Display order is the admin's, not the database's insertion order.
  perform test_assert(
    (select array_agg((x ->> 'games')::int order by ord)
       from jsonb_array_elements(v_rows) with ordinality as e(x, ord))
    = array[1, 2, 5],
    'and they come back in the order they are shown');
end
$$;

\echo ''
\echo '── editing a price ─────────────────────────────────────'

do $$
declare v_id uuid; v_rows jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  select id into v_id from public.packages where games = 2;

  perform public.admin_save_package(
    v_id, 2, 12.50,
    array['كل ما في الباقة الأولى', 'أسئلة جديدة في كل مباراة', 'وفّر ٨ ريالات'],
    'الأكثر طلباً', 2, true, 'ر.س');

  select jsonb_agg(to_jsonb(t)) into v_rows from public.list_packages() t;

  perform test_assert(
    (select (x ->> 'price')::numeric from jsonb_array_elements(v_rows) x
      where (x ->> 'games')::int = 2) = 12.50,
    'the new price reaches the landing page');
  perform test_assert(
    (select x -> 'perks' ->> 2 from jsonb_array_elements(v_rows) x
      where (x ->> 'games')::int = 2) = 'وفّر ٨ ريالات',
    'and so does the savings line under it');

  perform test_assert((select count(*) from public.packages) = 3,
    'editing did not add a row');
end
$$;

do $$
declare v_id uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  select id into v_id from public.packages where games = 2;

  -- A blank perk line would render as an empty bullet.
  perform public.admin_save_package(v_id, 2, 12.50,
    array['سطر', '', '   ', 'سطر آخر'], null, 2, true, 'ر.س');

  perform test_assert(
    (select array_length(perks, 1) from public.packages where id = v_id) = 2,
    'blank perk lines are dropped, not stored');
  perform test_assert(
    (select perks[2] from public.packages where id = v_id) = 'سطر آخر',
    'and the remaining lines keep their order');
  perform test_assert(
    (select badge is null from public.packages where id = v_id),
    'clearing the badge stores null, not an empty string');
end
$$;

\echo ''
\echo '── adding a fourth package ─────────────────────────────'

do $$
declare v_res jsonb; v_id uuid; v_rows jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  -- Order 3 is the slot the five-game package already sits in, so this
  -- also checks the tie-break: same sort_order, fewer games first.
  v_res := public.admin_save_package(
    null, 4, 32.00, array['أربع مباريات', 'وفّر ٨ ريالات'], null, 3, true, 'ر.س');
  v_id := (v_res ->> 'id')::uuid;

  perform test_assert(v_id is not null, 'a new package is created');

  select jsonb_agg(to_jsonb(t)) into v_rows from public.list_packages() t;
  perform test_assert(jsonb_array_length(v_rows) = 4,
    'and players see four cards');
  perform test_assert(
    (select array_agg((x ->> 'games')::int order by ord)
       from jsonb_array_elements(v_rows) with ordinality as e(x, ord))
    = array[1, 2, 4, 5],
    'in the order the sort field asks for, not the order it was added');
end
$$;

\echo ''
\echo '── hiding, and the delete rule ─────────────────────────'

do $$
declare v_id uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  select id into v_id from public.packages where games = 4;

  perform public.admin_save_package(v_id, 4, 32.00, array['أربع مباريات'],
    null, 3, false, 'ر.س');

  perform test_assert(
    not exists (select 1 from public.list_packages() where games = 4),
    'an unpublished package disappears from the landing page');
  perform test_assert(
    exists (select 1 from public.admin_list_packages() where games = 4),
    'but the admin still sees it, to bring it back');

  -- It was published once, so deleting it would erase something a
  -- customer may have seen a price on.
  begin
    perform public.admin_delete_package(v_id);
    perform test_assert(false, 'a package that went live cannot be deleted');
  exception when sqlstate '22023' then
    raise notice '  PASS  a package that went live cannot be deleted';
  end;

  perform test_assert(
    not (select can_delete from public.admin_list_packages() where games = 4),
    'and the admin panel is told not to offer the button');
end
$$;

do $$
declare v_id uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  -- A draft that never went live is a different matter: it is a typo,
  -- not history.
  v_id := (public.admin_save_package(null, 9, 70.00, '{}', null, 9, false) ->> 'id')::uuid;

  perform test_assert(
    (select can_delete from public.admin_list_packages() where games = 9),
    'a package that was never published can be deleted');

  perform public.admin_delete_package(v_id);
  perform test_assert(not exists (select 1 from public.packages where games = 9),
    'and deleting it really removes it');
end
$$;

do $$
declare v_id uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  select id into v_id from public.packages where games = 2;

  -- Re-publishing must not clear published_at, or the delete guard could
  -- be walked around by unpublishing and republishing.
  perform public.admin_save_package(v_id, 2, 12.50, '{}', null, 2, false);
  perform public.admin_save_package(v_id, 2, 12.50, '{}', null, 2, true);

  perform test_assert(
    not (select can_delete from public.admin_list_packages() where games = 2),
    'unpublishing and republishing does not make a live package deletable');
end
$$;

\echo ''
\echo '── who may change a price ──────────────────────────────'

do $$
declare v_id uuid;
begin
  select id into v_id from public.packages where games = 1;
  perform set_config('test.user_id', '44444444-4444-4444-4444-444444444444', false);

  begin
    perform public.admin_save_package(v_id, 1, 0.01, '{}', null, 1, true);
    perform test_assert(false, 'a non-admin cannot change a price');
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot change a price';
  end;

  begin
    perform public.admin_delete_package(v_id);
    perform test_assert(false, 'a non-admin cannot delete a package');
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot delete a package';
  end;

  perform test_assert(
    (select price from public.packages where games = 1) = 10,
    'and the price is untouched after both attempts');

  -- admin_list_packages is SQL, not plpgsql: it filters rather than
  -- raising, so the check is that it returns nothing.
  perform test_assert((select count(*) from public.admin_list_packages()) = 0,
    'and the admin listing is empty for a non-admin');

  -- Prices are public by design — the landing page shows them signed out.
  perform test_assert((select count(*) from public.list_packages()) > 0,
    'while the public list still works for anyone');
end
$$;

do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  begin
    perform public.admin_save_package(null, 0, 10.00);
    perform test_assert(false, 'a package of zero games is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a package of zero games is refused';
  end;
  begin
    perform public.admin_save_package(null, 1, -5.00);
    perform test_assert(false, 'a negative price is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a negative price is refused';
  end;
  begin
    perform public.admin_save_package(
      '00000000-0000-0000-0000-000000000000'::uuid, 1, 10.00);
    perform test_assert(false, 'saving over a package that does not exist is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  saving over a package that does not exist is refused';
  end;
end
$$;

\echo ''
\echo '── the dashboard counts (paying customers only) ────────'

-- A customer who has paid (4444, made above), one who never paid (5555),
-- and the admin (1111) who runs the tests. Only 4444's games may count.
insert into auth.users (id, email)
values ('55555555-5555-5555-5555-555555555555', 'free@test.local')
on conflict do nothing;
insert into public.profiles (id, is_admin)
values ('55555555-5555-5555-5555-555555555555', false)
on conflict (id) do update set is_admin = false;

insert into public.orders (user_id, status, subtotal, total, games_total, paid_at)
values ('44444444-4444-4444-4444-444444444444', 'paid', 20, 20, 1, now());
-- A free (100% coupon) order does not make 5555 a paying customer.
insert into public.orders (user_id, status, subtotal, discount, total, games_total, paid_at)
values ('55555555-5555-5555-5555-555555555555', 'paid', 20, 20, 0, 1, now());

-- A free player (the admin panel's «مجانًا» switch) who also paid is still
-- not a paying customer for the dashboard.
insert into auth.users (id, email)
values ('66666666-6666-6666-6666-666666666666', 'freeplayer@test.local')
on conflict do nothing;
insert into public.profiles (id, is_admin, is_free_player)
values ('66666666-6666-6666-6666-666666666666', false, true)
on conflict (id) do update set is_admin = false, is_free_player = true;
insert into public.orders (user_id, status, subtotal, total, games_total, paid_at)
values ('66666666-6666-6666-6666-666666666666', 'paid', 20, 20, 1, now());

-- Starting a game spends one (the games_spend trigger), so every host here
-- needs a balance first.
insert into public.entitlements (user_id, games_remaining)
values ('11111111-1111-1111-1111-111111111111', 10),
       ('44444444-4444-4444-4444-444444444444', 10),
       ('55555555-5555-5555-5555-555555555555', 10)
on conflict (user_id) do update set games_remaining = 10;

do $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_cats   uuid[];
  v_id     uuid;
  v_first  uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  v_before := public.admin_dashboard();

  -- Six categories with enough questions to build a board.
  select array_agg(id) into v_cats
    from (select c.id from public.categories c
           where c.is_active
             and (select count(*) from public.questions q
                   where q.category_id = c.id and q.is_active) >= 6
           order by c.name_ar limit 6) s;

  -- The admin's own game, a never-paid account's game and a free player's
  -- game: none counts.
  insert into public.games (host_id, category_ids)
  values ('11111111-1111-1111-1111-111111111111', v_cats),
         ('55555555-5555-5555-5555-555555555555', v_cats),
         ('66666666-6666-6666-6666-666666666666', v_cats);
  v_after := public.admin_dashboard();
  perform test_assert(
    (v_after #>> '{matches,started}')::int = (v_before #>> '{matches,started}')::int,
    'an admin''s, a free account''s and a free player''s games are not counted');
  perform test_assert(
    (v_after #>> '{players,played}')::int = (v_before #>> '{players,played}')::int,
    'nor are they counted as players');

  -- A paying customer's game is.
  insert into public.games (host_id, category_ids)
  values ('44444444-4444-4444-4444-444444444444', v_cats)
  returning id into v_id;
  v_after := public.admin_dashboard();

  perform test_assert(
    (v_after #>> '{matches,started}')::int = (v_before #>> '{matches,started}')::int + 1,
    'a paying customer''s game moves the started count');
  perform test_assert(
    (v_after #>> '{matches,finished}')::int = (v_before #>> '{matches,finished}')::int,
    'but not the finished count');
  perform test_assert(
    (v_after #>> '{games,seen-jeem,started}')::int
      = coalesce((v_before #>> '{games,seen-jeem,started}')::int, 0) + 1,
    'and it lands under سؤال و جواب, not حروف');
  perform test_assert(
    (v_after #>> '{games,huroof,started}') is not distinct from
    (v_before #>> '{games,huroof,started}'),
    'حروف is untouched by a سؤال و جواب game');
  perform test_assert(
    (v_after #>> '{matches,started_7}')::int = (v_before #>> '{matches,started_7}')::int + 1
    and (v_after #>> '{matches,started_30}')::int = (v_before #>> '{matches,started_30}')::int + 1,
    'and it counts in both the 7 and 30 day windows');
  perform test_assert(
    (v_after #>> '{players,paying}')::int >= 1,
    'the paying customer is counted as paying');

  -- Each of the six categories on that board gains exactly one.
  v_first := v_cats[1];
  perform test_assert(
    (select (x ->> 'games')::int from jsonb_array_elements(v_after -> 'categories') x
      where (x ->> 'id')::uuid = v_first)
    = (select (x ->> 'games')::int from jsonb_array_elements(v_before -> 'categories') x
        where (x ->> 'id')::uuid = v_first) + 1,
    'every category on the board gains one game — from the paying game only');

  update public.games set status = 'finished', finished_at = now() where id = v_id;
  v_after := public.admin_dashboard();
  perform test_assert(
    (v_after #>> '{matches,finished}')::int = (v_before #>> '{matches,finished}')::int + 1,
    'finishing it moves the finished count');
  perform test_assert(
    (v_after #>> '{matches,started}')::int = (v_before #>> '{matches,started}')::int + 1,
    'and does not double-count it as started');
end
$$;

do $$
declare v_d jsonb; v_cat uuid;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  -- A category nobody has picked is the most useful row on the page, and
  -- the easiest one to lose to an inner join.
  v_cat := (public.admin_create_category('فئة لم تُلعب', null, 'ل', true) ->> 'id')::uuid;
  v_d := public.admin_dashboard();
  v_d := public.admin_dashboard();

  perform test_assert(
    exists (select 1 from jsonb_array_elements(v_d -> 'categories') x
             where (x ->> 'id')::uuid = v_cat),
    'a category nobody has picked still has a row');
  perform test_assert(
    (select (x ->> 'games')::int from jsonb_array_elements(v_d -> 'categories') x
      where (x ->> 'id')::uuid = v_cat) = 0,
    'showing zero games rather than being dropped');
  perform test_assert(
    (select (x ->> 'questions')::int from jsonb_array_elements(v_d -> 'categories') x
      where (x ->> 'id')::uuid = v_cat) = 0,
    'and zero questions, which is why nobody could pick it');

  -- Most-played first: that ordering is the point of the table.
  perform test_assert(
    (select bool_and(a >= b) from (
       select (x ->> 'games')::int as a,
              lead((x ->> 'games')::int) over (order by ord) as b
         from jsonb_array_elements(v_d -> 'categories') with ordinality as e(x, ord)
     ) s where b is not null),
    'the table is ordered most-played first');

  perform test_assert(
    (v_d #>> '{content,categories}')::int
      = (select count(*) from public.categories),
    'the category total matches the table');
  perform test_assert(
    (v_d #>> '{players,played}')::int <= (v_d #>> '{players,total}')::int,
    'players who played can never exceed players who exist');
end
$$;

do $$
begin
  perform set_config('test.user_id', '44444444-4444-4444-4444-444444444444', false);
  begin
    perform public.admin_dashboard();
    perform test_assert(false, 'a non-admin cannot read the dashboard');
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot read the dashboard';
  end;
end
$$;

\echo ''
\echo '── the games page ──────────────────────────────────────'

do $$
declare v_rows jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  select jsonb_agg(to_jsonb(t) order by t.sort_order) into v_rows
    from public.list_game_catalog() t;

  perform test_assert(jsonb_array_length(v_rows) = 2, 'both games seeded');
  perform test_assert((v_rows -> 0 ->> 'id') = 'seen-jeem'
                  and (v_rows -> 1 ->> 'id') = 'huroof',
    'in the order the registry had them');
  -- The seed carries the old name and the rename migration corrects it, so
  -- what the page reads is the NEW name. Asserting it here is what catches a
  -- rename that was applied to the code and forgotten in the database.
  perform test_assert((v_rows -> 0 ->> 'name_ar') = 'سؤال و جواب',
    'with سؤال و جواب renamed in the catalog too');
  perform test_assert(
    array_length((select facts_ar from public.list_game_catalog() where id = 'huroof'), 1) = 3,
    'and three fact lines each');
end
$$;

do $$
declare v_rows jsonb;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  -- 0, not 1. السؤال وجوابه already sits at 1, so passing 1 here made a TIE
  -- and the row that came out first was decided by `order by …, name_ar` —
  -- the test was quietly asserting that «حروف» sorts before the other game's
  -- name, and it went red the day that name changed. A number that is
  -- genuinely lower tests the field it claims to test.
  perform public.admin_save_game('huroof', 'حروف الجديدة', 'وصف جديد',
    array['سطر', '', '  ', 'سطر آخر'], 0, true);

  perform test_assert(
    (select name_ar from public.list_game_catalog() where id = 'huroof') = 'حروف الجديدة',
    'renaming a game reaches the players'' list');
  perform test_assert(
    (select array_length(facts_ar, 1) from public.list_game_catalog() where id = 'huroof') = 2,
    'blank fact lines are dropped, not stored');

  -- Reordering is the point of the field.
  select jsonb_agg(to_jsonb(t) order by t.sort_order) into v_rows from public.list_game_catalog() t;
  perform test_assert((v_rows -> 0 ->> 'id') = 'huroof',
    'and the order field really reorders the page');

  perform public.admin_save_game('huroof', 'حروف', 'وصف', array['سطر'], 2, false);
  perform test_assert(
    not exists (select 1 from public.list_game_catalog() where id = 'huroof'),
    'hiding a game takes it off the page');
  perform test_assert(
    exists (select 1 from public.admin_list_games() where id = 'huroof'),
    'but the admin still sees it, to bring it back');

  perform public.admin_save_game('huroof', 'حروف',
    'لوحة فيها ٢٥ حرفاً، وجوابكم لازم يبدأ بحرف الخلية.',
    array['خمس وعشرون خلية، لكل حرف واحدة',
          'الأخضر يوصل أعلى بأسفل، والبرتقالي يمين بيسار',
          'لا تعادل — لا بد من فائز'], 2, true);
end
$$;

-- A row with no game behind it would be a card that opens nothing, so
-- there is no insert path at all.
do $$
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);
  begin
    perform public.admin_save_game('kalimat', 'كلمات', 'لعبة لا وجود لها');
    perform test_assert(false, 'a game that does not exist in code cannot be created');
  exception when sqlstate '22023' then
    raise notice '  PASS  a game that does not exist in code cannot be created';
  end;
  perform test_assert((select count(*) from public.game_config) = 2,
    'and the table still holds exactly the two real games');

  begin
    perform public.admin_save_game('huroof', '   ');
    perform test_assert(false, 'a blank name is refused');
  exception when sqlstate '22023' then
    raise notice '  PASS  a blank name is refused';
  end;
end
$$;

do $$
begin
  perform set_config('test.user_id', '44444444-4444-4444-4444-444444444444', false);
  begin
    perform public.admin_save_game('huroof', 'مخترق');
    perform test_assert(false, 'a non-admin cannot rename a game');
  exception when sqlstate '42501' then
    raise notice '  PASS  a non-admin cannot rename a game';
  end;
  perform test_assert((select count(*) from public.admin_list_games()) = 0,
    'and the admin listing is empty for them');
  perform test_assert((select count(*) from public.list_game_catalog()) = 2,
    'while the public list still works for anyone');
end
$$;

\echo ''

-- ── «قريباً» ────────────────────────────────────────────────
--
-- Different from hiding: the card STAYS on the page and entry is refused.
-- The refusal is a trigger on `games`, so it holds for anyone who skips
-- the button and calls the RPC — which is the only kind of refusal worth
-- having, since the routes are guessable and the anon key is public.

\echo
\echo '-- قريباً ----------------------------------------------'

do $$
declare
  v_ok    boolean := false;
  v_cats  uuid[];
  v_soon  boolean;
begin
  perform set_config('test.user_id', '11111111-1111-1111-1111-111111111111', false);

  perform test_assert(public.game_is_open('huroof'),
    'a game is open by default');
  perform test_assert(public.game_is_open('a-game-with-no-row'),
    'and a game with no config row is open, not silently locked');

  perform public.admin_save_game('huroof', 'حروف', 'وصف', array['سطر'], 2, true, true);

  select coming_soon into v_soon from public.game_config where id = 'huroof';
  perform test_assert(v_soon, 'the switch saves');
  perform test_assert(not public.game_is_open('huroof'), 'and closes the game');

  -- The card must still be on the page. This is the whole difference
  -- between قريباً and hiding, and it is easy to implement as hiding by
  -- accident.
  perform test_assert(
    exists (select 1 from public.list_game_catalog() where id = 'huroof'),
    'the card is still shown to players');
  perform test_assert(
    (select g.coming_soon from public.list_game_catalog() g where g.id = 'huroof'),
    'and the page is told it is not open yet');

  -- Entry, at the point the rule actually lives.
  --
  -- A DIRECT insert, not the RPC: the RPC needs a stocked question bank
  -- that this file has not seeded yet, and more importantly the trigger is
  -- the whole claim. Anyone can call the RPCs with the public anon key or
  -- skip them; what must be true is that no row reaches `games` for a
  -- closed game, however it was attempted. huroof.test.sql covers the
  -- ordinary RPC path once its bank exists.
  begin
    insert into public.games (host_id, game, category_ids, board,
                              team_a_name, team_b_name)
    values ('11111111-1111-1111-1111-111111111111', 'huroof', null,
            '[]'::jsonb, 'أ', 'ب');
  exception when others then
    v_ok := (sqlerrm like '%game_coming_soon%');
  end;
  perform test_assert(v_ok, 'and no game row can be created for it at all');

  -- The other game must be untouched.
  select array_agg(id) into v_cats from (
    select id from public.categories where is_active order by sort_order limit 6) c;
  v_ok := true;
  begin
    perform public.create_game(v_cats, 'أ', 'ب', '{}'::jsonb);
  exception when others then
    v_ok := false;
  end;
  perform test_assert(v_ok, 'a different game is unaffected');

  -- And off again.
  perform public.admin_save_game('huroof', 'حروف', 'وصف', array['سطر'], 2, true, false);
  perform test_assert(public.game_is_open('huroof'), 'switching it off reopens the game');
  v_ok := true;
  begin
    insert into public.games (host_id, game, category_ids, board,
                              team_a_name, team_b_name)
    values ('11111111-1111-1111-1111-111111111111', 'huroof', null,
            '[]'::jsonb, 'أ', 'ب');
  exception when others then
    v_ok := false;
  end;
  perform test_assert(v_ok, 'and rows can be created for it again');
end $$;

-- Only an admin may close a game.
do $$
declare v_ok boolean := false;
begin
  perform set_config('test.user_id', '22222222-2222-2222-2222-222222222222', false);
  begin
    perform public.admin_save_game('huroof', 'حروف', '', '{}', 2, true, true);
  exception when others then
    v_ok := (sqlerrm like '%admin_required%');
  end;
  perform test_assert(v_ok, 'a non-admin cannot mark a game قريباً');
  perform test_assert(public.game_is_open('huroof'), 'and the game stayed open');
end $$;

\echo 'PACKAGE + DASHBOARD CHECKS PASSED'
