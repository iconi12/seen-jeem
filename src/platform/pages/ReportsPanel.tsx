import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Stat, StatRow } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { Cur } from '../components/RiyalSign';
import { salesReport, type SalesReport } from '../lib/admin';
import { fetchFees, paymentMessage } from '../lib/moyasar';
import {
  MONTHS_AR,
  PROVIDER_AR,
  bestSeller,
  change,
  hasFees,
  monthLabel,
  monthOf,
  packageLabel,
  reportFileName,
  reportSheets,
  schemeLabel,
  shiftMonth,
  share,
} from '../lib/salesReport';
import { downloadXlsx } from '../lib/xlsx';
import './ReportsPanel.css';

/**
 * التقارير — the money, one calendar month at a time.
 *
 * Day 1 to day 1 in Riyadh time, and «دخل» means paid: a basket that
 * reached the payment page and stopped there is reported beside the money,
 * never inside it. Every figure on this screen is also in the Excel file,
 * which is the one to hand to an accountant.
 */

const MONEY = new Intl.NumberFormat('ar-SA-u-nu-arab', { maximumFractionDigits: 2 });
const money = (n: number) => MONEY.format(n);

/** A headline amount: the figure large, the currency small beside it. */
function Amount({ n, cur }: { n: number; cur: string }) {
  return (
    <>
      {money(n)} <span className="rep__cur"><Cur c={cur} /></span>
    </>
  );
}
const pct = (x: number) => `${ar(Math.round(x * 100))}%`;
/** One decimal: a fee of 2.9% and one of 3.4% are not both «3%». */
const PCT1 = new Intl.NumberFormat('ar-SA-u-nu-arab', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const pct1 = (x: number) => PCT1.format(x);

function ChangeLine({
  now,
  before,
  prevName,
}: {
  now: number;
  before: number;
  prevName: string;
}) {
  const c = change(now, before);
  if (c === null) {
    return <span className="rep__chg">{now > 0 ? `${prevName} ما كان فيه شي` : '—'}</span>;
  }
  const up = c > 0;
  const same = Math.round(c * 100) === 0;
  return (
    <span className={`rep__chg${same ? '' : up ? ' is-up' : ' is-down'}`}>
      {same ? 'نفس' : up ? '▲' : '▼'} {same ? prevName : `${pct(Math.abs(c))} عن ${prevName}`}
    </span>
  );
}

/** Revenue per day — one series, so no legend; the title names it. */
function DailyChart({ report }: { report: SalesReport }) {
  const max = Math.max(0, ...report.daily.map((d) => d.revenue));
  const days = report.daily.length;
  const monthName = MONTHS_AR[Number(report.month.slice(5, 7)) - 1] ?? '';
  // Labels on a few days only: thirty numbers under thirty bars is noise.
  const labelled = new Set([1, 5, 10, 15, 20, 25, days]);

  return (
    <figure className="rep__chart" aria-label="الدخل لكل يوم">
      <div className="rep__plot">
        <span className="rep__max" aria-hidden="true">
          {max > 0 && (
            <>
              {money(max)} <Cur c={report.currency} />
            </>
          )}
        </span>
        <div className="rep__bars">
          {report.daily.map((d) => {
            const day = Number(d.day.slice(8, 10));
            const h = max > 0 ? (d.revenue / max) * 100 : 0;
            const tip =
              `${ar(day)} ${monthName}: ` +
              (d.orders === 0
                ? 'ما فيه مبيعات'
                : `${money(d.revenue)} ${report.currency}، ${ar(d.orders)} ${
                    d.orders === 1 ? 'طلب' : 'طلبات'
                  }`);
            return (
              <div
                key={d.day}
                className={`rep__col${d.orders === 0 ? ' is-zero' : ''}`}
                tabIndex={0}
                aria-label={tip}
                data-tip={tip}
              >
                <span className="rep__stick" style={{ blockSize: `${h}%` }} />
                <span className="rep__day" aria-hidden="true">
                  {labelled.has(day) ? ar(day) : ''}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </figure>
  );
}

export function ReportsPanel() {
  const current = monthOf();
  const [month, setMonth] = useState(current);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [allOrders, setAllOrders] = useState(false);
  // «جيب الرسوم من ميسر»: busy while it runs, then what came of it.
  const [feesBusy, setFeesBusy] = useState(false);
  const [feesNote, setFeesNote] = useState('');

  const load = useCallback(async (m: string) => {
    setLoading(true);
    setError('');
    try {
      setReport(await salesReport(m));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ما قدرنا نحمّل التقرير.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setAllOrders(false);
    setFeesNote('');
    void load(month);
  }, [month, load]);

  /** Asks Moyasar for the fees not on record yet, then reads the month again. */
  const pullFees = useCallback(async () => {
    setFeesBusy(true);
    setFeesNote('');
    try {
      const r = await fetchFees();
      setFeesNote(
        r.updated > 0
          ? `انجابت رسوم ${ar(r.updated)} ${r.updated === 1 ? 'طلب' : 'طلبات'}` +
              (r.left > 0 ? `، وباقي ${ar(r.left)}. اضغط مرة ثانية للباقي.` : '.')
          : r.checked === 0
            ? 'كل الطلبات رسومها معروفة.'
            : 'ميسر ما عطتنا رسوم هالطلبات. جرّب بعدين، أو شوفها في لوحة ميسر.',
      );
      await load(month);
    } catch (e) {
      const raw = e instanceof Error ? e.message : '';
      setFeesNote(
        raw.includes('function_not_deployed')
          ? 'دالة moyasar-fees مو منشورة على Supabase بعد.'
          : raw.includes('fees_not_installed')
            ? 'شغّل ملف payment-fees-apply.sql في Supabase أول.'
            : raw.includes('admin_required')
              ? 'هذي للمشرف بس.'
              : paymentMessage(raw, 'ما قدرنا نجيب الرسوم من ميسر.'),
      );
    } finally {
      setFeesBusy(false);
    }
  }, [load, month]);

  const best = useMemo(() => (report ? bestSeller(report) : null), [report]);

  if (error && !report) return <ErrorState message={error} onRetry={() => void load(month)} />;
  if (!report) return <Spinner label="جارٍ تحميل التقرير…" />;

  const s = report.summary;
  // The payment company's fees, once the database keeps them.
  const fees = hasFees(report);
  const feeMissing = s.fee_missing ?? 0;
  const schemes = report.schemes ?? [];
  const prevName = MONTHS_AR[Number(report.previous.month.slice(5, 7)) - 1] ?? '';
  const cur = report.currency;
  const canBack = !report.first_month || month > report.first_month;
  const canForward = month < current;
  // Newest first either way.
  const shown = allOrders ? [...report.orders].reverse() : report.orders.slice(-10).reverse();

  return (
    <div className={`rep${loading ? ' is-loading' : ''}`}>
      {/* ── The month, and the file ── */}
      <div className="rep__bar">
        <div className="rep__nav" role="group" aria-label="اختيار الشهر">
          <Button
            variant="ghost"
            size="sm"
            disabled={!canBack || loading}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            → السابق
          </Button>
          <h3 className="rep__month" aria-live="polite">
            {monthLabel(month)}
          </h3>
          <Button
            variant="ghost"
            size="sm"
            disabled={!canForward || loading}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            التالي ←
          </Button>
          {month !== current && (
            <button
              type="button"
              className="rep__link rep__today"
              onClick={() => setMonth(current)}
            >
              هذا الشهر
            </button>
          )}
        </div>
        <Button
          size="sm"
          disabled={loading}
          onClick={() => downloadXlsx(reportFileName(report.month), reportSheets(report))}
        >
          حمّل Excel
        </Button>
      </div>

      <p className="rep__period">
        من 1 {monthLabel(month)} إلى 1 {monthLabel(shiftMonth(month, 1))}، بتوقيت الرياض. الدخل هو
        المدفوع فعلاً — السلال اللي ما انْدفعت محسوبة تحت لحالها.
        {fees && ' الصافي هو الدخل بعد ما تاخذ ميسر رسومها.'}
      </p>

      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {/* ── The headline numbers ── */}
      <StatRow>
        <Stat
          label="الدخل"
          value={<Amount n={s.revenue} cur={cur} />}
          hint={<ChangeLine now={s.revenue} before={report.previous.revenue} prevName={prevName} />}
        />
        {fees && (
          <Stat
            label="الصافي"
            value={<Amount n={s.net ?? 0} cur={cur} />}
            hint={
              <span className="rep__chg">
                بعد رسوم ميسر {money(s.fees ?? 0)} <Cur c={cur} />
              </span>
            }
          />
        )}
        <Stat
          label="الطلبات المدفوعة"
          value={ar(s.orders)}
          hint={<ChangeLine now={s.orders} before={report.previous.orders} prevName={prevName} />}
        />
        <Stat
          label="الباقات المباعة"
          value={ar(s.units)}
          hint={<ChangeLine now={s.units} before={report.previous.units} prevName={prevName} />}
        />
        <Stat
          label="الألعاب المباعة"
          value={ar(s.games)}
          hint={<ChangeLine now={s.games} before={report.previous.games} prevName={prevName} />}
        />
        <Stat label="متوسط الطلب" value={<Amount n={s.avg_order} cur={cur} />} />
        <Stat
          label="المشترون"
          value={ar(s.buyers)}
          hint={s.new_buyers > 0 ? `منهم ${ar(s.new_buyers)} أول مرة` : undefined}
        />
      </StatRow>

      {s.orders === 0 && (
        <p className="rep__empty">ما فيه مبيعات مدفوعة في {monthLabel(month)}.</p>
      )}

      {s.orders > 0 && (
        <>
          {/* ── Best seller + the chart ── */}
          <div className="rep__row">
            {best && (
              <section className="rep__card rep__best" aria-labelledby="rep-best">
                <h4 className="rep__h" id="rep-best">
                  الأكثر مبيعاً
                </h4>
                <p className="rep__bestname">{packageLabel(best)}</p>
                <p className="rep__bestline">
                  انباع منها {ar(best.units)} {best.units === 1 ? 'باقة' : 'باقات'}
                </p>
                <p className="rep__bestline">
                  ودخلها {money(best.revenue)} <Cur c={cur} />
                </p>
                <p className="rep__bestline rep__faint">
                  {pct(share(best.revenue, s.revenue))} من دخل الشهر
                </p>
              </section>
            )}

            <section className="rep__card rep__daily" aria-labelledby="rep-daily">
              <h4 className="rep__h" id="rep-daily">
                الدخل لكل يوم
              </h4>
              <DailyChart report={report} />
            </section>
          </div>

          {/* ── Where the money came from ── */}
          <div className="rep__row rep__row--even">
            <section className="rep__card" aria-labelledby="rep-money">
              <h4 className="rep__h" id="rep-money">
                {fees ? 'من السعر للصافي' : 'من السعر للدخل'}
              </h4>
              <dl className="rep__dl">
                <div>
                  <dt>قبل أي خصم</dt>
                  <dd>
                    {money(s.gross)} <Cur c={cur} />
                  </dd>
                </div>
                <div>
                  <dt>خصم العروض</dt>
                  <dd className={s.sale_discount > 0 ? 'is-minus' : ''}>
                    {s.sale_discount > 0 ? '− ' : ''}
                    {money(s.sale_discount)} <Cur c={cur} />
                  </dd>
                </div>
                <div>
                  <dt>خصم الأكواد</dt>
                  <dd className={s.coupon_discount > 0 ? 'is-minus' : ''}>
                    {s.coupon_discount > 0 ? '− ' : ''}
                    {money(s.coupon_discount)} <Cur c={cur} />
                  </dd>
                </div>
                <div className="rep__total">
                  <dt>الدخل</dt>
                  <dd>
                    {money(s.revenue)} <Cur c={cur} />
                  </dd>
                </div>
                {fees && (
                  <>
                    <div>
                      <dt>رسوم ميسر (شاملة الضريبة)</dt>
                      <dd className={(s.fees ?? 0) > 0 ? 'is-minus' : ''}>
                        {(s.fees ?? 0) > 0 ? '− ' : ''}
                        {money(s.fees ?? 0)} <Cur c={cur} />
                      </dd>
                    </div>
                    <div className="rep__total">
                      <dt>الصافي</dt>
                      <dd>
                        {money(s.net ?? 0)} <Cur c={cur} />
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {fees && schemes.length > 0 && (
                <p className="rep__note">
                  {schemes.map((sc, i) => (
                    <span key={sc.scheme}>
                      {i > 0 && '، '}
                      {schemeLabel(sc.scheme)}: {ar(sc.orders)} {sc.orders === 1 ? 'طلب' : 'طلبات'}
                      {sc.fees > 0 && sc.revenue > 0 && (
                        <>
                          {' '}
                          (الرسوم {money(sc.fees)} <Cur c={cur} /> = {pct1(sc.fees / sc.revenue)})
                        </>
                      )}
                    </span>
                  ))}
                </p>
              )}
              {fees && (feeMissing > 0 || feesNote) && (
                <div className="rep__fees">
                  {feeMissing > 0 && (
                    <p className="rep__note rep__warn">
                      {ar(feeMissing)} {feeMissing === 1 ? 'طلب مدفوع' : 'طلبات مدفوعة'} ما انعرفت
                      رسومها بعد، فالصافي الحقيقي أقل من هذا الرقم.
                    </p>
                  )}
                  {feeMissing > 0 && (
                    <Button size="sm" variant="ghost" disabled={feesBusy} onClick={() => void pullFees()}>
                      {feesBusy ? 'جارٍ السؤال…' : 'جيب الرسوم من ميسر'}
                    </Button>
                  )}
                  {feesNote && (
                    <p className="rep__note" role="status">
                      {feesNote}
                    </p>
                  )}
                </div>
              )}
              {s.free_orders > 0 && (
                <p className="rep__note">
                  منها {ar(s.free_orders)} {s.free_orders === 1 ? 'طلب' : 'طلبات'} مجانية
                  بالكامل بكود 100%.
                </p>
              )}
            </section>

            <section className="rep__card" aria-labelledby="rep-baskets">
              <h4 className="rep__h" id="rep-baskets">
                السلال هذا الشهر
              </h4>
              <dl className="rep__dl">
                <div>
                  <dt>وصلت لصفحة الدفع</dt>
                  <dd>{ar(s.opened)}</dd>
                </div>
                <div>
                  <dt>انْدفعت</dt>
                  <dd>
                    {ar(s.opened_paid)}
                    {s.opened > 0 && (
                      <span className="rep__faint"> ({pct(s.opened_paid / s.opened)})</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>ما انْدفعت بعد</dt>
                  <dd>
                    {ar(s.pending)}
                    {s.pending > 0 && (
                      <span className="rep__faint">
                        {' '}
                        بقيمة {money(s.pending_value)} <Cur c={cur} />
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>فشلت أو انلغت</dt>
                  <dd>{ar(s.failed)}</dd>
                </div>
              </dl>
              {report.providers.length > 0 && (
                <p className="rep__note">
                  {report.providers
                    .map(
                      (p) =>
                        `${PROVIDER_AR[p.provider] ?? p.provider}: ${ar(p.orders)} ${
                          p.orders === 1 ? 'طلب' : 'طلبات'
                        }`,
                    )
                    .join('، ')}
                </p>
              )}
            </section>
          </div>

          {/* ── Per package ── */}
          <section aria-labelledby="rep-pkgs">
            <h4 className="rep__h rep__h--out" id="rep-pkgs">
              الباقات
            </h4>
            <div className="rep__tablewrap">
              <table className="rep__table">
                <thead>
                  <tr>
                    <th scope="col">الباقة</th>
                    <th scope="col">المبيع</th>
                    <th scope="col">الطلبات</th>
                    <th scope="col">الألعاب</th>
                    <th scope="col">الدخل</th>
                    <th scope="col">من الدخل</th>
                  </tr>
                </thead>
                <tbody>
                  {report.packages.map((p) => {
                    const top = Math.max(...report.packages.map((x) => x.units));
                    return (
                      <tr key={`${p.package_id}-${p.games}`}>
                        <th scope="row">
                          {packageLabel(p)}
                          {p.published === false && <span className="rep__off">مخفية</span>}
                        </th>
                        <td>
                          <div className="rep__meter">
                            <span className="rep__num">{ar(p.units)}</span>
                            <span className="rep__track" aria-hidden="true">
                              <span
                                className="rep__fill"
                                style={{ inlineSize: `${top > 0 ? (p.units / top) * 100 : 0}%` }}
                              />
                            </span>
                          </div>
                        </td>
                        <td className="rep__num">{ar(p.orders)}</td>
                        <td className="rep__num">{ar(p.games_sold)}</td>
                        <td className="rep__num">
                          {money(p.revenue)} <Cur c={cur} />
                        </td>
                        <td className="rep__num">{pct(share(p.revenue, s.revenue))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="rep__note">
              الدخل بعد خصم الكوبون. الكوبون ينحسب على الطلب كامل، فينوزّع على باقاته بنسبة
              سعر كل وحدة.
            </p>
          </section>

          {/* ── Coupons ── */}
          {report.coupons.length > 0 && (
            <section aria-labelledby="rep-cpn">
              <h4 className="rep__h rep__h--out" id="rep-cpn">
                الأكواد
              </h4>
              <div className="rep__tablewrap">
                <table className="rep__table">
                  <thead>
                    <tr>
                      <th scope="col">الكود</th>
                      <th scope="col">الاستخدام</th>
                      <th scope="col">الخصم</th>
                      <th scope="col">الدخل منها</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.coupons.map((c) => (
                      <tr key={c.code}>
                        <th scope="row" dir="ltr" className="rep__code">
                          {c.code}
                        </th>
                        <td className="rep__num">{ar(c.uses)}</td>
                        <td className="rep__num">
                          {money(c.discount)} <Cur c={cur} />
                        </td>
                        <td className="rep__num">
                          {money(c.revenue)} <Cur c={cur} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ── The orders themselves ── */}
          <section aria-labelledby="rep-orders">
            <div className="rep__hbar">
              <h4 className="rep__h rep__h--out" id="rep-orders">
                {allOrders ? 'كل الطلبات المدفوعة' : 'آخر الطلبات المدفوعة'}
              </h4>
              {report.orders.length > 10 && (
                <button
                  type="button"
                  className="rep__link"
                  onClick={() => setAllOrders(!allOrders)}
                >
                  {allOrders ? 'اعرض آخر 10 بس' : `اعرض الكل (${ar(report.orders.length)})`}
                </button>
              )}
            </div>
            <div className="rep__tablewrap">
              <table className="rep__table">
                <thead>
                  <tr>
                    <th scope="col">التاريخ</th>
                    <th scope="col">العميل</th>
                    <th scope="col">الألعاب</th>
                    <th scope="col">المدفوع</th>
                    {fees && <th scope="col">رسوم ميسر</th>}
                    <th scope="col">الكود</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((o) => (
                    <tr key={o.id}>
                      <td className="rep__num rep__when">
                        {new Date(o.at).toLocaleString('ar-SA-u-ca-gregory-nu-arab', {
                          timeZone: 'Asia/Riyadh',
                          day: 'numeric',
                          month: 'short',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </td>
                      <td dir="ltr" className="rep__email">
                        {o.email ?? '—'}
                      </td>
                      <td className="rep__num">{ar(o.games)}</td>
                      <td className="rep__num">
                        {money(o.total)} <Cur c={cur} />
                      </td>
                      {fees && (
                        <td className="rep__num">
                          {typeof o.fee === 'number' ? (
                            <>
                              {money(o.fee)} <Cur c={cur} />
                              {(o.scheme ?? o.method) && (
                                <span className="rep__faint"> {schemeLabel(o.scheme ?? o.method)}</span>
                              )}
                            </>
                          ) : o.total > 0 ? (
                            <span className="rep__faint">غير معروفة بعد</span>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      <td dir="ltr" className="rep__code">
                        {o.coupon ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
