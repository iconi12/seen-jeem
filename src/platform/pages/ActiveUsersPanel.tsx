import { useCallback, useEffect, useState } from 'react';
import { Button } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { activeUsers, type ActiveUsers } from '../lib/admin';
import { Bars, Card, Kpi } from './DashboardPanel';
import './DashboardPanel.css';

/**
 * المستخدمون النشطون — who is on the site.
 *
 * Five numbers: on the site now, today, this month, and the averages per
 * day and per month. Under them, the last fourteen days one bar each.
 *
 * What is counted is signed-in accounts (admins left out). A visitor who
 * has not signed in, and a player who joined a room from their phone, has
 * no account to count — the note at the top says so, because a number that
 * quietly leaves people out reads as «the site is empty».
 */

const AR_DAY = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** One decimal only when it says something: 3 stays «3», 2.5 stays «2.5». */
function avg(n: number | null): string {
  if (n === null) return '—';
  return ar(Number.isInteger(n) ? n : Number(n.toFixed(1)));
}

export function ActiveUsersPanel() {
  const [data, setData] = useState<ActiveUsers | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await activeUsers());
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(
        /admin_active_users|does not exist|schema cache/i.test(msg)
          ? 'هذي الصفحة تحتاج تشغيل ملف active-users-apply.sql في Supabase أول.'
          : msg || 'تعذّر تحميل الأرقام.',
      );
    }
  }, []);

  useEffect(() => {
    void load();
    // «الآن» goes stale by itself; a minute is as fresh as it needs to be.
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <Spinner label="جارٍ تحميل الأرقام…" />;

  const days = data.daily.map((d) => ({
    key: d.day,
    label: d.day === data.today_date ? 'اليوم' : AR_DAY.format(new Date(`${d.day}T00:00:00Z`)),
    value: d.users,
  }));
  // Newest first, like every other list in the panel.
  days.reverse();

  return (
    <div className="dsh">
      <div className="dsh-head">
        <p className="dsh-head__note">
          الحسابات المسجّل دخولها فقط، بدون حسابات الإدارة. الزائر اللي ما سجّل دخوله، واللاعب
          اللي يدخل الغرفة من جواله بدون حساب، ما ينحسبون.{' '}
          {data.since
            ? `العدّ بدأ ${AR_DAY.format(new Date(`${data.since}T00:00:00Z`))}، وما فيه أرقام قبله.`
            : 'العدّ بدأ للتو — الأرقام تبدأ تظهر مع أول حساب يفتح الموقع.'}
        </p>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          تحديث
        </Button>
      </div>

      <div className="dsh-kpis">
        <Kpi label="نشطون الآن" value={ar(data.now)} sub="فتحوا الموقع في آخر 5 دقايق" />
        <Kpi label="اليوم" value={ar(data.today)} sub="حسابات دخلت اليوم" />
        <Kpi label="هذا الشهر" value={ar(data.month)} sub="حسابات مختلفة من أول الشهر" />
        <Kpi
          label="متوسط اليوم"
          value={avg(data.days_counted > 0 ? data.avg_day : null)}
          sub={
            data.days_counted > 0
              ? data.days_counted === 1
                ? 'على يوم كامل واحد'
                : `على آخر ${ar(data.days_counted)} يوم كامل`
              : 'يظهر بعد أول يوم كامل'
          }
        />
        <Kpi
          label="متوسط الشهر"
          value={avg(data.months_counted > 0 ? data.avg_month : null)}
          sub={
            data.months_counted > 0
              ? data.months_counted === 1
                ? 'على شهر كامل واحد'
                : data.months_counted === 2
                  ? 'على آخر شهرين كاملين'
                  : `على آخر ${ar(data.months_counted)} ${data.months_counted <= 10 ? 'أشهر كاملة' : 'شهراً كاملاً'}`
              : 'يظهر بعد أول شهر كامل'
          }
        />
      </div>

      <Card title="آخر 14 يوماً" wide>
        <Bars rows={days} empty="ما فيه أرقام للحين." />
      </Card>
    </div>
  );
}
