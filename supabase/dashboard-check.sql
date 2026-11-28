-- ============================================================
-- فحص لوحة المعلومات: كل المباريات المسجّلة، وليش كل وحدة محسوبة
-- أو مو محسوبة في اللوحة.
--
-- للقراءة فقط — ما يغيّر أي شي. شغّله في Supabase → SQL Editor.
--
-- اللوحة تحسب المباراة بس إذا صاحبها دفع طلب فعلي (أكثر من صفر)،
-- وما هو حساب إدارة ولا حساب «مجاناً».
-- ============================================================

with paying as (
  select distinct o.user_id
    from public.orders o
   where o.status = 'paid' and o.total > 0
),
rows as (
  select
    g.game,
    g.created_at,
    case
      when coalesce(p.is_admin, false)        then '٢. ما تنحسب: حساب إدارة'
      when coalesce(p.is_free_player, false)  then '٣. ما تنحسب: حساب «مجاناً»'
      when g.host_id not in (select user_id from paying where user_id is not null)
           and g.is_free                      then '٤. ما تنحسب: اللعبة المجانية الأولى لحساب ما دفع'
      when g.host_id not in (select user_id from paying where user_id is not null)
                                              then '٥. ما تنحسب: حساب ما دفع (كود 100% أو ألعاب ممنوحة)'
      else                                         '١. محسوبة في اللوحة'
    end as "الحالة"
  from public.games g
  left join public.profiles p on p.id = g.host_id
)
select
  "الحالة",
  game                                                            as "اللعبة",
  count(*)                                                        as "كل المباريات",
  count(*) filter (where created_at >= now() - interval '7 days')  as "آخر 7 أيام",
  count(*) filter (where created_at >= now() - interval '30 days') as "آخر 30 يوم",
  to_char(max(created_at) at time zone 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') as "آخر مباراة (الرياض)"
from rows
group by "الحالة", game
order by "الحالة", game;
