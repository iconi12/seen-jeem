import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { ErrorState, Spinner } from '../components/Feedback';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import { useCart } from '../cart/CartContext';
import { listPackages } from '../lib/packages';
import type { Package } from '../brand';
import {
  couponMessage,
  placeOrder,
  quote,
  type PlacedOrder,
  type Quote,
} from '../lib/checkout';
import {
  isMoyasarConfigured,
  moyasarKeyLooksSecret,
  paymentMessage,
  startPayment,
} from '../lib/moyasar';
import { mountMoyasarForm } from '../lib/moyasarForm';
import { offerWalletPopup } from '../lib/wallets';
import { WalletButton } from '../components/WalletPopup';
import './CheckoutPage.css';

/**
 * The basket and the checkout.
 *
 * Every number on this screen comes from `checkout_quote` — the browser
 * sends package ids and a coupon code and is told what it costs. It never
 * computes a total of its own, not even to render one while waiting,
 * because a figure the customer reads has to be the figure they are
 * charged, and two places doing the same arithmetic is how those drift.
 *
 * The last step is deliberately a wall. Moyasar is not connected, so the
 * order is created unpaid and the screen says so in as many words. Nothing
 * here suggests money moved.
 */
export function CheckoutPage() {
  const navigate = useNavigate();
  const { session, refreshEntitlement } = useAuth();
  const { lines, setQuantity, remove, clear, count } = useCart();

  const [names, setNames] = useState<Map<string, Package>>(new Map());
  const [q, setQ] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The code being typed, and the code actually applied. Keeping them apart
  // stops every keystroke from re-pricing the basket on the server.
  const [code, setCode] = useState('');
  const [applied, setApplied] = useState('');

  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  // An order that exists but whose payment page would not open. Held so
  // the customer is told the order is safe rather than left guessing.
  const [paymentFailed, setPaymentFailed] = useState<PlacedOrder | null>(null);
  /** The untranslated failure, for when the Arabic cannot be specific. */
  const [detail, setDetail] = useState('');
  /** Why the form's last attempt did not go through, in Moyasar's words. */
  const [formFailure, setFormFailure] = useState('');
  /** The order whose card form is on screen. Set once and never re-set. */
  const [payingOrder, setPayingOrder] = useState<PlacedOrder | null>(null);
  // Decided once: does this browser need the «Apple Pay & Samsung Pay» window?
  const [walletPopup] = useState(() => offerWalletPopup());
  const formMounted = useRef(false);

  // Names and pictures for the lines. The quote returns ids and money; what
  // the package is CALLED is a separate question and comes from the same
  // list the landing page uses.
  useEffect(() => {
    void listPackages()
      .then((rows) => setNames(new Map(rows.map((p) => [p.id, p]))))
      .catch(() => {
        /* the line still renders, by its games count */
      });
  }, []);

  // Only the newest quote may land: tapping + quickly fires several, and
  // an older reply arriving last used to put a stale total on the button.
  const quoteRun = useRef(0);

  const price = useCallback(
    async (coupon: string) => {
      const me = ++quoteRun.current;
      if (lines.length === 0) {
        setQ(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const next = await quote(lines, coupon);
        if (me === quoteRun.current) setQ(next);
      } catch (e) {
        if (me === quoteRun.current) {
          setError(e instanceof Error ? e.message : 'ما قدرنا نحسب السلة.');
        }
      } finally {
        if (me === quoteRun.current) setLoading(false);
      }
    },
    [lines],
  );

  useEffect(() => {
    void price(applied);
  }, [price, applied]);

  async function submit() {
    if (placing || !q || lines.length === 0) return;
    setPlacing(true);
    setError('');

    let order: PlacedOrder;
    try {
      order = await placeOrder(lines, applied);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(
        msg.includes('not_authenticated')
          ? 'سجّل دخولك أول عشان تكمّل.'
          : couponMessage(msg.split(' ')[0]),
      );
      setPlacing(false);
      return;
    }

    // The order exists and is unpaid. The basket is NOT emptied here: it
    // used to be, and a customer who backed out of the card form came back
    // to an empty basket and had to fill it again. It is emptied once the
    // payment is confirmed — on /checkout/return (CheckoutReturnPage), where
    // every way of paying ends — or right here when nothing is left to pay.

    // A basket that costs nothing — a 100% coupon — is settled by the
    // server the moment the order is made, because Moyasar cannot take a
    // payment under one riyal and the customer would otherwise be left
    // holding an order that can never complete.
    if (order.status === 'paid') {
      // Settled already, so the games are on the account now.
      clear();
      void refreshEntitlement();
      setPlaced(order);
      return;
    }

    if (!isMoyasarConfigured) {
      // No key: the order stands as a record and the screen says plainly
      // that no money moved.
      clear();
      setPlaced(order);
      return;
    }

    // The card form is drawn on THIS page — no second tab, no
    // checkout.moyasar.com. The effect below mounts it once the element
    // exists; if Moyasar's script cannot load, it falls back to the
    // hosted page rather than leaving an empty panel.
    setPayingOrder(order);
    setPlacing(false);
  }

  /**
   * Mount the card form once, after its element is in the DOM.
   *
   * `formMounted` is a ref, not state: React runs effects twice in
   * development, and initialising Moyasar twice into the same element
   * draws two card forms.
   */
  useEffect(() => {
    if (!payingOrder || formMounted.current) return;
    formMounted.current = true;

    const order = payingOrder;
    void mountMoyasarForm({
      selector: '.mysr-form',
      // From the order the SERVER priced. The browser is where Moyasar's
      // form wants the amount, but it is not where the amount is decided,
      // and `moyasar-verify` refuses to settle an order the paid amount
      // does not match.
      amountHalalas: Math.round(order.total * 100),
      description: `فطنة — ${order.games} لعبة`,
      callbackUrl: `${window.location.origin}/checkout/return?order=${order.order_id}`,
      orderId: order.order_id,
      onFailure: setFormFailure,
    }).catch((e: unknown) => {
      // The script did not load — a blocked CDN, an ad blocker, no
      // network. Rather than show an empty box, send them to the page
      // Moyasar hosts, which is what this used to do for everyone.
      const raw = e instanceof Error ? e.message : String(e);
      console.warn('embedded form unavailable; falling back to the hosted page', raw);
      startPayment(order.order_id)
        .then((pay) => window.location.assign(pay.redirect_url!))
        .catch((err: unknown) => {
          const inner = err instanceof Error ? err.message : String(err);
          setPayingOrder(null);
          setPaymentFailed(order);
          setError(paymentMessage(inner));
          // Kept verbatim and shown small underneath. A failure whose
          // Arabic is the generic catch-all leaves nobody anything to act
          // on, and the one line that would have identified it is this.
          setDetail(inner);
        });
    });
  }, [payingOrder]);

  // ── The card form, on our own page ──
  if (payingOrder) {
    return (
      <div className="co">
        <TopBar>
          <AccountNav />
        </TopBar>
        <main className="co__main">
          <Card>
            <h1 className="co__title">الدفع</h1>
            <p className="co__sub">
              المبلغ {ar(payingOrder.total)} {payingOrder.currency} — و
              {ar(payingOrder.games)} {payingOrder.games === 1 ? 'لعبة' : 'ألعاب'}{' '}
              تنضاف لحسابك بعد الدفع.
            </p>

            {/* Where the browser has no Apple Pay of its own (Windows,
                Linux, Android): one button for both wallets, on Moyasar's
                hosted page in a small window. In Safari the form below
                carries Apple Pay itself. */}
            {walletPopup && <WalletButton orderId={payingOrder.order_id} />}

            {/* Moyasar's script draws the card fields in here. Nothing in
                our code reads or stores a card number. */}
            <div className="mysr-form co__form" />

            {/* A wallet that fails says so only to a callback — the sheet
                just closes. Said here instead, with the provider's own
                words small underneath for whoever has to fix it. */}
            {formFailure && (
              <>
                <p className="co__bad" role="alert">
                  ما تم الدفع وما انخصم منك شي. جرّب مرة ثانية أو بطريقة دفع ثانية.
                </p>
                <p className="co__detail" dir="ltr">
                  {formFailure}
                </p>
              </>
            )}

            <p className="co__note">
              بيانات البطاقة تروح لميسر مباشرة. لو طلب منك بنكك تأكيد إضافي،
              بتنتقل لصفحة البنك وترجع لنا بعدها.
            </p>

            <div className="co__actions">
              {/* Back to the basket, which is still full: nothing was paid.
                  The unpaid order stays in the account's history as an
                  attempt, as every payment attempt does. */}
              <Button
                variant="ghost"
                onClick={() => {
                  formMounted.current = false;
                  setFormFailure('');
                  setPayingOrder(null);
                }}
              >
                ألغِ وارجع للسلة
              </Button>
            </div>
          </Card>
        </main>
        <Footer />
      </div>
    );
  }

  // ── The order was created but Moyasar would not open ──
  if (paymentFailed) {
    return (
      <div className="co">
        <TopBar>
          <AccountNav />
        </TopBar>
        <main className="co__main">
          <Card>
            <h1 className="co__title">الطلب محفوظ، بس الدفع ما فتح</h1>
            <p className="co__sub">
              رقم الطلب <span dir="ltr">{paymentFailed.order_id.slice(0, 8)}</span> — المبلغ{' '}
              {ar(paymentFailed.total)} {paymentFailed.currency}.
            </p>
            {error && (
              <p className="co__bad" role="alert">
                {error}
              </p>
            )}
            {detail && (
              <p className="co__detail" dir="ltr">
                {detail}
              </p>
            )}
            <p className="co__sub">
              ما انخصم منك شي. طلبك محفوظ بحالة «بانتظار الدفع» وتقدر تكمّل
              الدفع من صفحة حسابي.
            </p>
            <div className="co__actions">
              <Button onClick={() => navigate('/account')}>حسابي</Button>
              <Button variant="ghost" onClick={() => navigate('/')}>
                الرئيسية
              </Button>
            </div>
          </Card>
        </main>
        <Footer />
      </div>
    );
  }

  // ── After the order ──
  if (placed) {
    return (
      <div className="co">
        <TopBar>
          <AccountNav />
        </TopBar>
        <main className="co__main">
          <Card>
            <h1 className="co__title">
              {placed.status === 'paid' ? 'تمّت' : 'طلبك مسجّل'}
            </h1>
            <p className="co__sub">
              رقم الطلب <span dir="ltr">{placed.order_id.slice(0, 8)}</span> — المبلغ{' '}
              {ar(placed.total)} {placed.currency}، و{ar(placed.games)}{' '}
              {placed.games === 1 ? 'لعبة' : 'ألعاب'}.
            </p>

            {placed.status === 'paid' ? (
              // Nothing to pay, so nothing to warn about — the games are
              // already on the account.
              <p className="co__good">
                الكود غطّى المبلغ كامل، وانضافت {ar(placed.games)}{' '}
                {placed.games === 1 ? 'لعبة' : 'ألعاب'} لحسابك.
              </p>
            ) : (
              /* The honest bit. The order is real and unpaid, and nothing
                 has been added to the account. */
              <div className="co__wall">
                <h2 className="co__wallhead">الدفع لسّه ما هو شغّال</h2>
                <p>
                  الطلب انحفظ بحالة «بانتظار الدفع»، وما انضاف شي لرصيدك. أول ما
                  نوصّل ميسر، بتقدر تدفع وتنضاف الألعاب لحسابك على طول.
                </p>
              </div>
            )}

            <div className="co__actions">
              {placed.status === 'paid' && (
                <Button size="lg" onClick={() => navigate('/games')}>
                  يلا نلعب
                </Button>
              )}
              <Button
                variant={placed.status === 'paid' ? 'secondary' : 'primary'}
                onClick={() => navigate('/account')}
              >
                حسابي
              </Button>
              <Button variant="ghost" onClick={() => navigate('/')}>
                الرئيسية
              </Button>
            </div>
          </Card>
        </main>
        <Footer />
      </div>
    );
  }

  // ── Empty ──
  if (lines.length === 0) {
    return (
      <div className="co">
        <TopBar>
          <AccountNav />
        </TopBar>
        <main className="co__main">
          <Card>
            <h1 className="co__title">السلة فاضية</h1>
            <p className="co__sub">اختر باقة من الرئيسية أو من قائمة الباقات فوق.</p>
            <div className="co__actions">
              {/* Straight to the packages, not the top of the home page. */}
              <Button onClick={() => navigate('/#packages')}>شوف الباقات</Button>
            </div>
          </Card>
        </main>
        <Footer />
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
          <h1 className="co__title">السلة</h1>
          <p className="co__sub">
            {ar(count)} {count === 1 ? 'باقة' : 'باقات'} — الأسعار شاملة الضريبة.
          </p>
          {/* Said here, before paying, not only in the terms: the same rule
              as /terms#refunds — 7 days, and no game from the package used. */}
          <p className="co__refund">
            تقدر تطلب استرجاع المبلغ خلال 7 أيام من الشراء، إذا ما انلعبت أي لعبة من الباقة.{' '}
            <Link to="/terms#refunds">التفاصيل</Link>
          </p>

          <ul className="co__lines">
            {lines.map((l) => {
              const p = names.get(l.packageId);
              const line = q?.lines.find((x) => x.package_id === l.packageId);
              return (
                <li className="co__line" key={l.packageId}>
                  <div className="co__lineid">
                    <span className="co__linename">
                      {p
                        ? `${ar(p.games)} ${p.games === 1 ? 'لعبة' : p.games === 2 ? 'لعبتان' : 'ألعاب'}`
                        : 'باقة'}
                    </span>
                    {line && (
                      <span className="co__lineunit">
                        {Number(line.base_unit_price ?? line.unit_price) >
                          Number(line.unit_price) && (
                          <s className="co__was">
                            {ar(Number(line.base_unit_price))}{' '}
                          </s>
                        )}
                        {ar(Number(line.unit_price))} {q?.currency} للوحدة
                      </span>
                    )}
                  </div>

                  <div className="co__qty" role="group" aria-label="الكمية">
                    <button
                      type="button"
                      onClick={() => setQuantity(l.packageId, l.quantity - 1)}
                      aria-label="أنقص"
                    >
                      −
                    </button>
                    <span className="co__qtynum">{ar(l.quantity)}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity(l.packageId, l.quantity + 1)}
                      aria-label="زد"
                    >
                      +
                    </button>
                  </div>

                  <span className="co__linetotal">
                    {line ? `${ar(Number(line.line_total))} ${q?.currency}` : '…'}
                  </span>

                  <button
                    type="button"
                    className="co__drop"
                    onClick={() => remove(l.packageId)}
                    aria-label="احذف"
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>

          {/* ── The coupon ── */}
          <div className="co__coupon">
            <div className="co__couponfield">
              <TextField
                label="كود خصم"
                value={code}
                dir="ltr"
                placeholder="EID10"
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            {applied && !q?.coupon_error ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setApplied('');
                  setCode('');
                }}
              >
                شيل الكود
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={code.trim() === '' || loading}
                onClick={() => setApplied(code.trim())}
              >
                طبّق
              </Button>
            )}
          </div>

          {q?.coupon_error && (
            <p className="co__bad" role="alert">
              {couponMessage(q.coupon_error)}
            </p>
          )}
          {q?.coupon && !q.coupon_error && (
            <p className="co__good">
              الكود <span dir="ltr">{q.coupon.code}</span> مطبّق.
            </p>
          )}

          {error && (
            <p className="co__bad" role="alert">
              {error}
            </p>
          )}

          {/* ── The totals ── */}
          {loading && !q && <Spinner label="جارٍ الحساب…" />}
          {!loading && !q && !error && (
            <ErrorState message="ما قدرنا نحسب السلة." onRetry={() => void price(applied)} />
          )}

          {q && (
            <div className={`co__totals${loading ? ' is-stale' : ''}`}>
              <div className="co__row">
                <span>المجموع</span>
                <span>
                  {q.sale_total > 0 && (
                    <s className="co__was">
                      {ar(q.base_subtotal)}{' '}
                    </s>
                  )}
                  {ar(q.subtotal)} {q.currency}
                </span>
              </div>
              {/* The sale is a separate line from the coupon: they stack,
                  and a single «الخصم» row would hide that one of them came
                  off before the other was measured. */}
              {q.sale_total > 0 && (
                <div className="co__row co__row--off">
                  <span>خصم {ar(q.sale_percent)}%</span>
                  <span>
                    − {ar(q.sale_total)} {q.currency}
                  </span>
                </div>
              )}
              {q.discount > 0 && (
                <div className="co__row co__row--off">
                  <span>خصم الكوبون</span>
                  <span>
                    − {ar(q.discount)} {q.currency}
                  </span>
                </div>
              )}
              <div className="co__row co__row--final">
                <span>الإجمالي</span>
                <span>
                  {ar(q.total)} {q.currency}
                </span>
              </div>
              <p className="co__games">
                بتحصل {ar(q.games)} {q.games === 1 ? 'لعبة' : 'ألعاب'} على حسابك بعد الدفع.
              </p>
            </div>
          )}

          {/* A secret key in the browser bundle. This is the loudest thing
              on the screen because it is the most serious: every visitor
              can read it, and it can move money. */}
          {moyasarKeyLooksSecret && (
            <div className="co__alarm" role="alert">
              <h2 className="co__wallhead">المفتاح السري متسرّب</h2>
              <p>
                المفتاح اللي محطوط في <span dir="ltr">VITE_MOYASAR_PUBLISHABLE_KEY</span>{' '}
                يبدأ بـ <span dir="ltr">sk_</span> — هذا المفتاح السري، وأي متغيّر
                يبدأ بـ <span dir="ltr">VITE_</span> ينزل داخل ملفات الموقع ويقدر أي
                زائر يقرأه. غيّره من لوحة ميسر الحين، وحط المفتاح السري في أسرار
                الخادم بس.
              </p>
            </div>
          )}

          {/* ── The wall, only when there is no key ──
              Suppressed when the alarm above is up. An sk_ key is not a
              usable publishable key, so payment really is not connected —
              but the red box already says that, at more length and with
              the thing to do about it. Two boxes explaining one problem
              makes the serious one look like boilerplate. */}
          {!isMoyasarConfigured && !moyasarKeyLooksSecret && (
            <div className="co__wall">
              <h2 className="co__wallhead">الدفع عبر ميسر — لسّه ما هو موصول</h2>
              <p>
                لو كمّلت الحين، بنسجّل طلبك بحالة «بانتظار الدفع» بالمبلغ اللي فوق،
                وما ينضاف شي لرصيدك. هذي مو عملية دفع.
              </p>
            </div>
          )}

          <div className="co__actions">
            <Button
              size="lg"
              disabled={!q || placing || !session}
              onClick={() => void submit()}
            >
              {placing
                ? isMoyasarConfigured
                  ? 'جارٍ فتح الدفع…'
                  : 'جارٍ التسجيل…'
                : isMoyasarConfigured
                  ? `ادفع ${ar(q?.total ?? 0)} ${q?.currency ?? ''}`
                  : 'سجّل الطلب'}
            </Button>
            {!session && (
              <Button variant="secondary" size="lg" onClick={() => navigate('/signin')}>
                سجّل دخولك أول
              </Button>
            )}
            <Button variant="ghost" size="lg" onClick={() => navigate('/')}>
              كمّل تسوّق
            </Button>
          </div>
        </Card>
      </main>

      <Footer />
    </div>
  );
}
