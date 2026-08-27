import { useCallback, useEffect, useState } from 'react';
import { Button, SegmentedControl, TextField, Toggle } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import {
  deleteCoupon,
  listCoupons,
  listOrders,
  saveCoupon,
  type AdminCoupon,
  type AdminOrder,
} from '../lib/admin';
import './CouponsPanel.css';

/**
 * The coupons, and the orders they were used on.
 *
 * Two things shape this screen:
 *
 *   • A code is read off a poster and typed on a phone, so it is forced
 *     upper-case Latin here as well as in the database — an Arabic code
 *     is a support ticket waiting to happen.
 *   • A coupon that a paid order points at is history, not configuration.
 *     It can be switched off, never deleted, and the panel shows how many
 *     orders used it so that decision can be made on a number.
 */

const KINDS = [
  { value: 'percent' as const, label: 'نسبة ٪' },
  { value: 'fixed' as const, label: 'مبلغ ثابت' },
];

const ERRORS_AR: Record<string, string> = {
  code_too_short: 'الكود قصير — ٣ حروف على الأقل.',
  code_must_be_latin: 'الكود لازم يكون حروف إنجليزية وأرقام فقط.',
  bad_kind: 'نوع الخصم غير صحيح.',
  value_must_be_positive: 'القيمة لازم تكون أكبر من صفر.',
  percent_over_100: 'النسبة ما تتجاوز ١٠٠٪.',
  ends_before_starts: 'تاريخ الانتهاء قبل البداية.',
  coupon_in_use: 'الكود مستخدم في طلبات — أوقفه بدل ما تحذفه.',
  unknown_coupon: 'الكود ما عاد موجود.',
};

function message(raw: string): string {
  const key = Object.keys(ERRORS_AR).find((k) => raw.includes(k));
  return key ? ERRORS_AR[key]! : raw || 'ما قدرنا نحفظ.';
}

/** `datetime-local` wants `YYYY-MM-DDTHH:mm`, an ISO string has more. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v: string): string | null {
  if (!v.trim()) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function CouponRow({
  coupon,
  onSaved,
  onCancel,
}: {
  /** null is a coupon being created. */
  coupon: AdminCoupon | null;
  onSaved: (msg: string) => void;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState(coupon?.code ?? '');
  const [kind, setKind] = useState<'percent' | 'fixed'>(coupon?.kind ?? 'percent');
  const [value, setValue] = useState(coupon ? String(coupon.value) : '');
  const [minTotal, setMinTotal] = useState(coupon ? String(coupon.min_total) : '0');
  const [max, setMax] = useState(coupon?.max_redemptions ? String(coupon.max_redemptions) : '');
  const [starts, setStarts] = useState(toLocalInput(coupon?.starts_at ?? null));
  const [ends, setEnds] = useState(toLocalInput(coupon?.ends_at ?? null));
  const [active, setActive] = useState(coupon?.is_active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(coupon === null);

  const num = Number(value);
  const badCode = code.trim().length < 3 || !/^[A-Za-z0-9_-]+$/.test(code.trim());
  const badValue = value.trim() === '' || !Number.isFinite(num) || num <= 0
    || (kind === 'percent' && num > 100);

  async function save() {
    if (busy || badCode || badValue) return;
    setBusy(true);
    setError('');
    try {
      await saveCoupon({
        id: coupon?.id ?? null,
        code: code.trim().toUpperCase(),
        kind,
        value: num,
        minTotal: Number(minTotal) || 0,
        maxRedemptions: max.trim() === '' ? null : Math.max(1, Number(max) || 1),
        startsAt: fromLocalInput(starts),
        endsAt: fromLocalInput(ends),
        isActive: active,
      });
      onSaved(`حُفظ الكود ${code.trim().toUpperCase()}.`);
    } catch (e) {
      setError(message(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!coupon || busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteCoupon(coupon.id);
      onSaved(`حُذف الكود ${coupon.code}.`);
    } catch (e) {
      setError(message(e instanceof Error ? e.message : ''));
      setBusy(false);
    }
  }

  const used = (coupon?.orders_paid ?? 0) > 0;

  return (
    <li className={`cpn${active ? '' : ' cpn--off'}${open ? ' is-open' : ''}`}>
      <div className="cpn__head">
        <span className="cpn__code" dir="ltr">
          {code.trim().toUpperCase() || '—'}
        </span>
        <span className="cpn__value">
          {kind === 'percent' ? `${ar(value || '—')}٪` : `${ar(value || '—')} ر.س`}
        </span>
        {coupon && (
          <span className="cpn__used">
            استُخدم {ar(coupon.orders_paid)}{' '}
            {coupon.max_redemptions ? `من ${ar(coupon.max_redemptions)}` : ''}
          </span>
        )}
        {!active && <span className="cpn__chip">موقوف</span>}
        {coupon && (
          <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
            {open ? 'إغلاق' : 'عدّل'}
          </Button>
        )}
      </div>

      {open && (
        <div className="cpn__body">
          <div className="cpn__grid">
            <div className="cpn__field">
              <TextField
                label="الكود"
                value={code}
                dir="ltr"
                placeholder="EID10"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </div>
            <div className="cpn__field">
              <span className="plabel">نوع الخصم</span>
              <SegmentedControl
                ariaLabel="نوع الخصم"
                value={kind}
                options={KINDS}
                onChange={setKind}
              />
            </div>
            <div className="cpn__field">
              <TextField
                label={kind === 'percent' ? 'النسبة ٪' : 'المبلغ'}
                value={value}
                inputMode="decimal"
                dir="ltr"
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          </div>

          {badCode && (
            <p className="cpn__bad">الكود ٣ حروف على الأقل، إنجليزي وأرقام فقط.</p>
          )}
          {!badCode && badValue && (
            <p className="cpn__bad">
              {kind === 'percent'
                ? 'النسبة بين ١ و١٠٠.'
                : 'المبلغ لازم يكون أكبر من صفر.'}
            </p>
          )}

          <div className="cpn__grid">
            <div className="cpn__field">
              <TextField
                label="أقل مبلغ للسلة"
                value={minTotal}
                inputMode="decimal"
                dir="ltr"
                onChange={(e) => setMinTotal(e.target.value)}
              />
            </div>
            <div className="cpn__field">
              <TextField
                label="أقصى عدد استخدام (فاضي = بلا حد)"
                value={max}
                inputMode="numeric"
                dir="ltr"
                onChange={(e) => setMax(e.target.value)}
              />
            </div>
          </div>

          <div className="cpn__grid">
            <div className="cpn__field">
              <TextField
                label="يبدأ (اختياري)"
                type="datetime-local"
                value={starts}
                dir="ltr"
                onChange={(e) => setStarts(e.target.value)}
              />
            </div>
            <div className="cpn__field">
              <TextField
                label="ينتهي (اختياري)"
                type="datetime-local"
                value={ends}
                dir="ltr"
                onChange={(e) => setEnds(e.target.value)}
              />
            </div>
          </div>

          <div className="cpn__row">
            <span className="cpn__rowlabel">شغّال</span>
            <Toggle
              ariaLabel="شغّال"
              on={active}
              onLabel="شغّال"
              offLabel="موقوف"
              onChange={setActive}
            />
          </div>

          {error && (
            <p className="cpn__bad" role="alert">
              {error}
            </p>
          )}

          <div className="cpn__actions">
            <Button size="sm" disabled={busy || badCode || badValue} onClick={() => void save()}>
              {busy ? 'جارٍ الحفظ…' : coupon ? 'احفظ' : 'أضف الكود'}
            </Button>
            {onCancel && (
              <Button variant="ghost" size="sm" onClick={onCancel}>
                إلغاء
              </Button>
            )}
            {coupon && !used && !confirming && (
              <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
                احذف
              </Button>
            )}
            {coupon && !used && confirming && (
              <>
                <Button variant="danger" size="sm" onClick={() => void remove()}>
                  تأكيد الحذف
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  تراجع
                </Button>
              </>
            )}
            {coupon && used && (
              <span className="cpn__note">
                مستخدم في طلبات مدفوعة — أوقفه بدل ما تحذفه.
              </span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

const STATUS_AR: Record<string, string> = {
  pending_payment: 'بانتظار الدفع',
  paid: 'مدفوع',
  failed: 'فشل',
  cancelled: 'ملغي',
};

export function CouponsPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [rows, setRows] = useState<AdminCoupon[] | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [c, o] = await Promise.all([listCoupons(), listOrders()]);
      setRows(c);
      setOrders(o);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ما قدرنا نحمّل الأكواد.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!rows) return <Spinner label="جارٍ تحميل الأكواد…" />;

  async function saved(msg: string) {
    onNotice(msg);
    setAdding(false);
    await load();
  }

  const live = rows.filter((r) => r.is_active).length;

  return (
    <div className="cpns">
      <div className="cpns__bar">
        <p className="cpns__summary">
          {ar(rows.length)} كود، منها {ar(live)} شغّال. الكود يُحسب مستخدَماً وقت
          ما يُدفع الطلب، مو وقت ما ينحط في السلة.
        </p>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            كود جديد
          </Button>
        )}
      </div>

      <ul className="cpns__list">
        {adding && (
          <CouponRow coupon={null} onSaved={saved} onCancel={() => setAdding(false)} />
        )}
        {rows.map((c) => (
          <CouponRow key={c.id} coupon={c} onSaved={saved} />
        ))}
      </ul>

      <h3 className="cpns__h">آخر الطلبات</h3>
      {orders.length === 0 ? (
        <p className="admin__empty">ما فيه طلبات بعد.</p>
      ) : (
        <div className="cpns__tablewrap">
          <table className="cpns__table">
            <thead>
              <tr>
                <th scope="col">العميل</th>
                <th scope="col">الحالة</th>
                <th scope="col">المبلغ</th>
                <th scope="col">الألعاب</th>
                <th scope="col">الكود</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td dir="ltr" className="cpns__email">
                    {o.email}
                  </td>
                  <td>
                    <span className={`cpns__status cpns__status--${o.status}`}>
                      {STATUS_AR[o.status] ?? o.status}
                    </span>
                  </td>
                  <td className="cpns__num">
                    {ar(o.total)} {o.currency}
                  </td>
                  <td className="cpns__num">{ar(o.games_total)}</td>
                  <td dir="ltr">{o.coupon_code ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
