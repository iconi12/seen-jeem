import { useCallback, useEffect, useState } from 'react';
import { Button } from './index';
import { ErrorState, Spinner } from './Feedback';
import { ar } from '../lib/arabic';
import { Cur } from './RiyalSign';
import { myOrders, type MyOrder } from '../lib/checkout';
import { isMoyasarConfigured, paymentMessage, startPayment } from '../lib/moyasar';
import { LIST_PREVIEW, ShowMore, formatDate } from './ShowMore';
import './MyOrders.css';

/**
 * طلباتي — the customer's orders, and the way back into an unfinished
 * payment.
 *
 * Every attempt to pay is an order (a declined card, a closed tab), so the
 * list grows fast. It shows three — orders still waiting for payment
 * first, since those are the ones with something to do — and «عرض المزيد»
 * for the rest.
 *
 * Only orders waiting for payment get a button. A paid order is history; a
 * cancelled one cannot be resumed.
 */

const STATUS_AR: Record<string, string> = {
  pending_payment: 'بانتظار الدفع',
  paid: 'مدفوع',
  cancelled: 'ملغي',
  failed: 'ما تم',
};

export function MyOrders() {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [payError, setPayError] = useState('');
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    setError('');
    setOrders(null);
    try {
      const list = await myOrders();
      // Waiting for payment first, then newest first.
      list.sort((a, b) =>
        (a.status === 'pending_payment') === (b.status === 'pending_payment')
          ? b.created_at.localeCompare(a.created_at)
          : a.status === 'pending_payment'
            ? -1
            : 1,
      );
      setOrders(list);
    } catch {
      setError('تعذّر تحميل الطلبات. حاول مجدداً.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function resume(id: string) {
    setBusy(id);
    setPayError('');
    try {
      const pay = await startPayment(id);
      window.location.assign(pay.redirect_url!);
    } catch (e) {
      setPayError(paymentMessage(e instanceof Error ? e.message : ''));
      setBusy('');
    }
  }

  const shown = orders ? (all ? orders : orders.slice(0, LIST_PREVIEW)) : [];

  return (
    <section className="acct-panel acct-panel--orders">
      <div className="acct-panel__head">
        <h2 className="acct-panel__title">طلباتي</h2>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!error && !orders && <Spinner label="جارٍ تحميل الطلبات…" />}
      {payError && (
        <p className="orders__bad" role="alert">
          {payError}
        </p>
      )}

      {orders && orders.length === 0 && (
        <p className="acct-empty">ما عندك طلبات للحين. الباقات من «الباقات» أعلى الصفحة.</p>
      )}

      {orders && orders.length > 0 && (
        <>
          <ul className="orders">
            {shown.map((o) => (
              <li className={`orderrow is-${o.status}`} key={o.id}>
                <div className="orderrow__main">
                  <span className="orderrow__games">
                    {ar(o.games_total)} {o.games_total === 1 ? 'لعبة' : 'ألعاب'}
                  </span>
                  <span className="orderrow__meta">
                    <span className={`orderrow__status is-${o.status}`}>
                      {STATUS_AR[o.status] ?? o.status}
                    </span>
                    <span className="orderrow__date">{formatDate(o.created_at)}</span>
                    {o.coupon_code && (
                      <span className="orderrow__coupon" dir="ltr">
                        {o.coupon_code}
                      </span>
                    )}
                  </span>
                </div>

                <div className="orderrow__side">
                  <span className="orderrow__total">
                    {ar(o.total)} <Cur c={o.currency} />
                  </span>
                  {o.status === 'pending_payment' && isMoyasarConfigured && (
                    <Button
                      size="sm"
                      disabled={busy === o.id}
                      onClick={() => void resume(o.id)}
                    >
                      {busy === o.id ? 'لحظة…' : 'كمّل الدفع'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <ShowMore total={orders.length} open={all} onToggle={() => setAll((v) => !v)} />
        </>
      )}
    </section>
  );
}
