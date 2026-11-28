import { useCallback, useEffect, useState } from 'react';
import { Button } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { Cur } from '../components/RiyalSign';
import { ar } from '../lib/arabic';
import { baskets, type Baskets } from '../lib/admin';
import { Card, Kpi } from './DashboardPanel';
import './DashboardPanel.css';

/**
 * السلال — from the first thing added, to the money arriving.
 *
 * Two sources, and the page keeps them apart because they do not cover the
 * same people or the same dates:
 *
 *   • the basket itself, kept on the account from the first add
 *     (signed-in accounts only, and only since baskets-apply.sql was run);
 *   • the orders — a basket that reached the payment page — which go back
 *     to the first sale.
 *
 * The note at the top says who is not counted: a number that quietly leaves
 * people out reads as «nobody is buying».
 */

const MONEY = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const money = (n: number) => ar(MONEY.format(n));

/** «٤ دقايق»، «ساعة و١٠ دقايق»، «يومين» — the size that matters, not seconds. */
export function duration(secs: number | null | undefined): string {
  if (secs === null || secs === undefined || !Number.isFinite(secs)) return '—';
  if (secs < 60) return `${ar(Math.max(1, Math.round(secs)))} ثانية`;
  const mins = Math.round(secs / 60);
  if (mins < 60) {
    return mins === 1 ? 'دقيقة' : mins === 2 ? 'دقيقتين' : `${ar(mins)} ${mins <= 10 ? 'دقايق' : 'دقيقة'}`;
  }
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) {
    const h =
      hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : `${ar(hours)} ${hours <= 10 ? 'ساعات' : 'ساعة'}`;
    return rest >= 5 ? `${h} و${ar(rest)} دقيقة` : h;
  }
  const days = Math.round(hours / 24);
  return days === 1 ? 'يوم' : days === 2 ? 'يومين' : `${ar(days)} ${days <= 10 ? 'أيام' : 'يوماً'}`;
}

const pct = (part: number, whole: number) =>
  whole > 0 ? `${ar(Math.round((part / whole) * 100))}%` : '—';

const WHEN = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh',
  hour: 'numeric',
  minute: '2-digit',
  weekday: 'short',
});
const DAY = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh',
  day: 'numeric',
  month: 'long',
});

const ago = (iso: string) => duration((Date.now() - new Date(iso).getTime()) / 1000);

export function BasketsPanel() {
  const [data, setData] = useState<Baskets | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await baskets());
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(
        /admin_baskets|does not exist|schema cache/i.test(msg)
          ? 'هذي الصفحة تحتاج تشغيل ملف baskets-apply.sql في Supabase أول.'
          : msg || 'تعذّر تحميل الأرقام.',
      );
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <Spinner label="جارٍ تحميل الأرقام…" />;

  const cur = data.currency;
  // The basket itself is kept only on a database with the newer function.
  const live = data.in_basket !== undefined;
  const liveList = data.basket_list ?? [];
  const started30 = data.started_30 ?? 0;
  const ordered30 = data.ordered_30 ?? 0;
  const bpaid30 = data.bpaid_30 ?? 0;
  const fullTimed = (data.timed_full ?? 0) > 0;

  return (
    <div className="dsh">
      <div className="dsh-head">
        <p className="dsh-head__note">
          {live ? (
            <>
              السلة محسوبة من أول ما العميل يضيف لها شي — للحسابات المسجّل دخولها فقط، وبدون
              حسابات الإدارة. الزائر اللي ما سجّل دخوله ما تنحسب سلته.{' '}
              {data.since
                ? `حفظ السلال بدأ ${DAY.format(new Date(data.since))}، وأرقام صفحة الدفع من أول طلب في الموقع.`
                : 'حفظ السلال بدأ للتو — تظهر أول ما حساب يضيف شي لسلته. أرقام صفحة الدفع من أول طلب في الموقع.'}
            </>
          ) : (
            <>
              السلة تبقى في جهاز العميل لين يضغط «ادفع»، فالموقع ما يدري إلا عن السلال اللي
              وصلت لصفحة الدفع — وهذي هي المحسوبة هنا.
            </>
          )}
        </p>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          تحديث
        </Button>
      </div>

      <div className="dsh-kpis">
        {live && (
          <Kpi
            label="في السلة الآن"
            value={ar(data.in_basket ?? 0)}
            sub={
              (data.in_basket ?? 0) > 0
                ? `حساب عنده شي في سلته، منهم ${ar(data.in_basket_hour ?? 0)} في آخر ساعة`
                : 'ما فيه حساب عنده شي في سلته'
            }
          />
        )}
        <Kpi
          label="في صفحة الدفع الآن"
          value={ar(data.open)}
          sub={
            data.open > 0
              ? `ضغطوا «ادفع» وما دفعوا، في آخر 24 ساعة`
              : 'ما فيه طلب ينتظر الدفع في آخر 24 ساعة'
          }
        />
        <Kpi
          label="متوسط وقت الدفع"
          value={duration(fullTimed ? data.avg_full_secs : data.avg_secs)}
          sub={
            fullTimed
              ? `من أول إضافة للسلة. نصهم خلال ${duration(data.median_full_secs)}`
              : data.timed > 0
                ? `من صفحة الدفع. نصهم خلال ${duration(data.median_secs)}`
                : 'يظهر بعد أول طلب مدفوع'
          }
        />
        <Kpi
          label="تنتهي بالدفع"
          value={live && started30 > 0 ? pct(bpaid30, started30) : pct(data.paid_30, data.opened_30)}
          sub={
            live && started30 > 0
              ? `${ar(bpaid30)} من ${ar(started30)} سلة بدأت في آخر 30 يوماً`
              : `${ar(data.paid_30)} من ${ar(data.opened_30)} وصلت لصفحة الدفع في آخر 30 يوماً`
          }
        />
        <Kpi
          label="اليوم"
          value={ar(live ? (data.started_today ?? 0) : data.opened_today)}
          sub={
            live
              ? `سلة بدأت، ${ar(data.opened_today)} وصلت للدفع، و${ar(data.paid_today)} اندفعت`
              : `سلة وصلت للدفع، واندفع منها ${ar(data.paid_today)}`
          }
        />
      </div>

      <div className="dsh-grid">
        {live && (
          <Card title="من السلة للدفع (آخر 30 يوماً)">
            <dl className="dsh-facts">
              <div>
                <dt>سلال بدأت</dt>
                <dd>{ar(started30)}</dd>
              </div>
              <div>
                <dt>وصلت لصفحة الدفع</dt>
                <dd>
                  {ar(ordered30)}
                  <span className="dsh-facts__note">{pct(ordered30, started30)}</span>
                </dd>
              </div>
              <div>
                <dt>اندفعت</dt>
                <dd>
                  {ar(bpaid30)}
                  <span className="dsh-facts__note">{pct(bpaid30, started30)}</span>
                </dd>
              </div>
              <div>
                <dt>انفضّت بدون طلب</dt>
                <dd>{ar(data.emptied_30 ?? 0)}</dd>
              </div>
              <div>
                <dt>باقية في السلة</dt>
                <dd>
                  {ar(data.still_open_30 ?? 0)}
                  {(data.in_basket_idle ?? 0) > 0 && (
                    <span className="dsh-facts__note">
                      {ar(data.in_basket_idle ?? 0)} ما تحرّكت من يوم
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </Card>
        )}

        <Card title="صفحة الدفع (آخر 30 يوماً)">
          <dl className="dsh-facts">
            <div>
              <dt>وصلت لصفحة الدفع</dt>
              <dd>{ar(data.opened_30)}</dd>
            </div>
            <div>
              <dt>اندفعت</dt>
              <dd>
                {ar(data.paid_30)}
                <span className="dsh-facts__note">{pct(data.paid_30, data.opened_30)}</span>
              </dd>
            </div>
            <div>
              <dt>دفعوا خلال 5 دقايق</dt>
              <dd>
                {ar(data.within_5m)}
                <span className="dsh-facts__note">من {ar(data.timed)} مدفوع</span>
              </dd>
            </div>
            <div>
              <dt>أخذوا أكثر من ساعة</dt>
              <dd>{ar(data.over_1h)}</dd>
            </div>
            <div>
              <dt>متروكة من أكثر من 24 ساعة</dt>
              <dd>{ar(data.abandoned)}</dd>
            </div>
            <div>
              <dt>انلغت أو فشلت</dt>
              <dd>{ar(data.cancelled_30)}</dd>
            </div>
          </dl>
        </Card>

        <Card title="القيمة">
          <dl className="dsh-facts">
            {live && (
              <div>
                <dt>اللي في السلال الآن</dt>
                <dd>
                  {money(data.in_basket_value ?? 0)} <Cur c={cur} />
                </dd>
              </div>
            )}
            <div>
              <dt>اللي في صفحة الدفع الآن</dt>
              <dd>
                {money(data.open_value)} <Cur c={cur} />
              </dd>
            </div>
            <div>
              <dt>المتروكة (30 يوماً)</dt>
              <dd>
                {money(data.abandoned_value)} <Cur c={cur} />
              </dd>
            </div>
            <div>
              <dt>متوسط الطلب المدفوع</dt>
              <dd>
                {data.average_value === null ? (
                  '—'
                ) : (
                  <>
                    {money(data.average_value)} <Cur c={cur} />
                  </>
                )}
              </dd>
            </div>
          </dl>
        </Card>
      </div>

      {live && (
        <Card title={`في السلة الآن (${ar(data.in_basket ?? 0)})`} wide>
          {liveList.length === 0 ? (
            <p className="dsh-empty">ما فيه حساب عنده شي في سلته.</p>
          ) : (
            <div className="dsh-tablewrap">
              <table className="dsh-table">
                <thead>
                  <tr>
                    <th scope="col">العميل</th>
                    <th scope="col">الجوال</th>
                    <th scope="col">بدأت</th>
                    <th scope="col">آخر تغيير</th>
                    <th scope="col">الألعاب</th>
                    <th scope="col">القيمة</th>
                  </tr>
                </thead>
                <tbody>
                  {liveList.map((b) => (
                    <tr key={b.id}>
                      <th scope="row" dir="ltr">
                        {b.email ?? 'حساب محذوف'}
                      </th>
                      <td dir="ltr">{b.phone ?? '—'}</td>
                      <td className="dsh-table__sec">قبل {ago(b.started)}</td>
                      <td className="dsh-table__sec">قبل {ago(b.updated)}</td>
                      <td className="dsh-table__num">{ar(b.games)}</td>
                      <td className="dsh-table__num">
                        {b.value === null ? (
                          '—'
                        ) : (
                          <>
                            {money(b.value)} <Cur c={cur} />
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card title={`في صفحة الدفع الآن (${ar(data.open)})`} wide>
        {data.open_list.length === 0 ? (
          <p className="dsh-empty">ما فيه طلب ينتظر الدفع.</p>
        ) : (
          <div className="dsh-tablewrap">
            <table className="dsh-table">
              <thead>
                <tr>
                  <th scope="col">العميل</th>
                  <th scope="col">الجوال</th>
                  <th scope="col">وصلت للدفع</th>
                  <th scope="col">الألعاب</th>
                  <th scope="col">المبلغ</th>
                  <th scope="col">الكود</th>
                </tr>
              </thead>
              <tbody>
                {data.open_list.map((o) => (
                  <tr key={o.id}>
                    <th scope="row" dir="ltr">
                      {o.email ?? 'حساب محذوف'}
                    </th>
                    <td dir="ltr">{o.phone ?? '—'}</td>
                    <td className="dsh-table__sec">
                      قبل {ago(o.at)}{' '}
                      <span className="dsh-facts__note">({WHEN.format(new Date(o.at))})</span>
                    </td>
                    <td className="dsh-table__num">{ar(o.games)}</td>
                    <td className="dsh-table__num">
                      {money(o.total)} <Cur c={cur} />
                    </td>
                    <td dir="ltr">{o.coupon ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
