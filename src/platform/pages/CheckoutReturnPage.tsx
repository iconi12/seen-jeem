import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import { orderStatus, type MyOrder } from '../lib/checkout';
import { useAuth } from '../auth/AuthProvider';
import { useCart } from '../cart/CartContext';
import { paymentMessage, verifyPayment } from '../lib/moyasar';
import { relayIfPaymentWindow } from '../components/WalletPopup';
import './CheckoutPage.css';

/**
 * Where the customer lands on the way back from Moyasar.
 *
 * The query string is decoration. Moyasar appends its own `status` and
 * `message`, and a customer can edit either of them in the address bar —
 * so nothing here reads them to decide anything. The screen asks the
 * server, the server asks Moyasar, and only that answer counts.
 *
 * It keeps asking for a short while rather than answering once. A card
 * settles in a second or two, and a screen that says "not paid" half a
 * second early is worse than a screen that spins for four.
 */

const VERIFY_FALLBACK = 'ما قدرنا نتأكد من الدفع عند ميسر.';
const TRIES = 6;
const GAP_MS = 2000;

type Phase = 'checking' | 'paid' | 'pending' | 'failed';

export function CheckoutReturnPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { refreshEntitlement } = useAuth();
  const { clear: clearCart } = useCart();
  const orderId = params.get('order') ?? '';
  // Moyasar appends the payment's own id when it sends the customer back.
  // Decoration on its own — the server checks it against the order before
  // it counts for anything — but it is what identifies WHICH payment to
  // go and confirm when the form was the embedded one.
  const paymentId = params.get('id') ?? '';

  // Inside the «Apple Pay & Samsung Pay» window: hand the result to the
  // page that opened it and close, rather than showing it in a small window.
  const [relayed] = useState(() => relayIfPaymentWindow(window.location.search));
  const [phase, setPhase] = useState<Phase>('checking');
  const [order, setOrder] = useState<MyOrder | null>(null);
  const [error, setError] = useState('');
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Only the newest check may write to the screen. The callback is rebuilt
  // when the session finishes loading after the bank's redirect, which
  // started a second loop beside the first.
  const run = useRef(0);

  const check = useCallback(async () => {
    const me = ++run.current;
    const live = () => alive.current && run.current === me;
    if (!orderId) {
      setPhase('failed');
      setError('ما فيه رقم طلب في الرابط.');
      return;
    }
    setPhase('checking');
    setError('');

    for (let i = 0; i < TRIES; i++) {
      if (!live()) return;
      try {
        const res = await verifyPayment(orderId, paymentId);
        if (!live()) return;
        if (res.status === 'paid') {
          // Paid, confirmed by the server: now the basket can go. It is kept
          // until here so that backing out of the payment loses nothing.
          clearCart();
          setOrder(await orderStatus(orderId).catch(() => null));
          // The games have just landed. Without this the counter beside
          // the name still shows the old number until a reload — and this
          // is the exact screen where somebody looks to check the purchase
          // worked.
          await refreshEntitlement().catch(() => {
            /* the number stays stale rather than the screen breaking */
          });
          if (live()) setPhase('paid');
          return;
        }
        // The bank said no. Asking eleven more times will not change that,
        // and «we have not heard yet» would send them away to wait for
        // games that are not coming.
        if (res.provider_status === 'failed') {
          if (live()) {
            setError('انرفضت عملية الدفع وما انخصم منك شي. جرّب مرة ثانية أو بطاقة ثانية.');
            setPhase('failed');
          }
          return;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        // A refusal that will never change on its own: stop asking.
        if (
          msg.includes('unknown_order') ||
          msg.includes('amount_mismatch') ||
          msg.includes('currency_mismatch') ||
          msg.includes('order_cancelled') ||
          msg.includes('payment_not_for_order')
        ) {
          if (live()) {
            setError(paymentMessage(msg, VERIFY_FALLBACK));
            setPhase('failed');
          }
          return;
        }
        setError(paymentMessage(msg, VERIFY_FALLBACK));
      }
      // Not settled yet. Wait and ask again — except after the last try,
      // where waiting only delays the answer.
      if (i < TRIES - 1) await new Promise((r) => setTimeout(r, GAP_MS));
    }

    if (!live()) return;
    setOrder(await orderStatus(orderId).catch(() => null));
    if (live()) setPhase(orderId ? 'pending' : 'failed');
  }, [orderId, paymentId, refreshEntitlement, clearCart]);

  useEffect(() => {
    // The page that opened the payment window does the checking.
    if (relayed) return;
    void check();
  }, [check, relayed]);

  if (relayed) {
    return (
      <div className="co">
        <main className="co__main">
          <Card>
            <h1 className="co__title">تم — نكمل في الصفحة الأصلية</h1>
            <p className="co__sub">
              تقدر تسكّر هذي النافذة إذا ما تسكّرت لحالها.
            </p>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="co">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="co__main">
        <Card>
          {phase === 'checking' && (
            <>
              <h1 className="co__title">نتأكد من الدفع…</h1>
              <p className="co__sub">لا تسكّر الصفحة، بس ثواني.</p>
              <Spinner label="جارٍ التأكد…" />
            </>
          )}

          {phase === 'paid' && (
            <>
              <h1 className="co__title">تم الدفع</h1>
              <p className="co__sub">
                {order
                  ? `انضافت ${ar(order.games_total)} ${order.games_total === 1 ? 'لعبة' : 'ألعاب'} لحسابك.`
                  : 'انضافت الألعاب لحسابك.'}
              </p>
              <div className="co__actions">
                <Button size="lg" onClick={() => navigate('/games')}>
                  يلا نلعب
                </Button>
                <Button variant="ghost" size="lg" onClick={() => navigate('/account')}>
                  حسابي
                </Button>
              </div>
            </>
          )}

          {phase === 'pending' && (
            <>
              <h1 className="co__title">لسّه ما وصلنا تأكيد الدفع</h1>
              <p className="co__sub">
                لو دفعت فعلاً، غالباً هي ثواني وتوصل. ما انضاف شي لرصيدك لين
                يتأكد الدفع.
              </p>
              {error && (
                <p className="co__bad" role="alert">
                  {error}
                </p>
              )}
              <div className="co__actions">
                <Button onClick={() => void check()}>تأكد مرة ثانية</Button>
                <Button variant="ghost" onClick={() => navigate('/account')}>
                  حسابي
                </Button>
              </div>
            </>
          )}

          {phase === 'failed' && (
            <>
              <h1 className="co__title">ما قدرنا نتأكد من الدفع</h1>
              {error && (
                <p className="co__bad" role="alert">
                  {error}
                </p>
              )}
              <p className="co__sub">
                لو انخصم منك مبلغ ولا وصلتك الألعاب، كلّمنا ومعك رقم الطلب{' '}
                <span dir="ltr">{orderId.slice(0, 8)}</span>.
              </p>
              <div className="co__actions">
                <Button onClick={() => navigate('/account')}>حسابي</Button>
                <Button variant="ghost" onClick={() => navigate('/')}>
                  الرئيسية
                </Button>
              </div>
            </>
          )}
        </Card>
      </main>

      <Footer />
    </div>
  );
}
