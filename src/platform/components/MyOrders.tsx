import { useCallback, useEffect, useState } from 'react';
import { Button, Card } from './index';
import { ErrorState, Spinner } from './Feedback';
import { ar } from '../lib/arabic';
import { myOrders, type MyOrder } from '../lib/checkout';
import { isMoyasarConfigured, paymentMessage, startPayment } from '../lib/moyasar';
import './MyOrders.css';

/**
 * The customer's orders, and the way back into an unfinished payment.
 *
 * This exists because a payment can fail after the order is created — the
 * network drops, the card is declined, the tab is closed on Moyasar's
 * page. Without somewhere to resume, that order is money the customer
 * meant to spend and a purchase they have to start over.
 *
 * Only orders still waiting for payment get a button. A paid order is
 * history; a cancelled one is not resumable.
 */

const STATUS_AR: Record<string, string> = {
  pending_payment: 'بانتظار الدفع',
  paid: 'مدفوع',
  cancelled: 'ملغي',
  failed: 'ما تم',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  const months = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];
  return `${ar(d.getDate())} ${months[d.getMonth()]} ${ar(d.getFullYear())}`;
}

export function MyOrders() {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [payError, setPayError] = useState('');

  const load = useCallback(async () => {
    setError('');
    setOrders(null);
    try {
      setOrders(await myOrders());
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

  // Nothing at all is not worth a heading and an empty box on a page that
  // already has one of those.
  if (orders && orders.length === 0) return null;

  return (
    <section className="account__section">
      <div className="account__sectionhead">
        <h2 className="account__subtitle">طلباتي</h2>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!error && !orders && <Spinner label="جارٍ تحميل الطلبات…" />}
      {payError && (
        <p className="orders__bad" role="alert">
          {payError}
        </p>
      )}

      {orders && orders.length > 0 && (
        <Card pad="sm">
          <ul className="orders">
            {orders.map((o) => (
              <li className="orderrow" key={o.id}>
                <div className="orderrow__main">
                  <span className={`orderrow__status is-${o.status}`}>
                    {STATUS_AR[o.status] ?? o.status}
                  </span>
                  <span className="orderrow__date">{formatDate(o.created_at)}</span>
                  <span className="orderrow__games">
                    {ar(o.games_total)} {o.games_total === 1 ? 'لعبة' : 'ألعاب'}
                  </span>
                  {o.coupon_code && (
                    <span className="orderrow__coupon" dir="ltr">
                      {o.coupon_code}
                    </span>
                  )}
                </div>

                <span className="orderrow__total">
                  {ar(o.total)} {o.currency}
                </span>

                <div className="orderrow__action">
                  {o.status === 'pending_payment' && isMoyasarConfigured ? (
                    <Button
                      size="sm"
                      disabled={busy === o.id}
                      onClick={() => void resume(o.id)}
                    >
                      {busy === o.id ? 'لحظة…' : 'كمّل الدفع'}
                    </Button>
                  ) : (
                    <span className="orderrow__ref" dir="ltr">
                      {o.id.slice(0, 8)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
