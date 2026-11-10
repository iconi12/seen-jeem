import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { paymentMessage, startPayment } from '../lib/moyasar';
import { AppleMark } from './icons';
import './WalletPopup.css';

/**
 * «Apple Pay & Samsung Pay» where the browser has no Apple Pay of its own —
 * Windows, Linux, Android.
 *
 * The button opens Moyasar's hosted page (checkout.moyasar.com — the
 * invoice `moyasar-create` makes for this order) in a small window over
 * ours. Both wallets live on that page on Moyasar's own setup, including
 * paying from an iPhone by scanning a code on a computer. The payment is
 * the same order, settled by the same verify-and-amount check as every
 * other payment.
 *
 * When it is done, Moyasar sends that window to our /checkout/return. That
 * page sees it is the payment window (a flag put in its sessionStorage
 * when it was opened), tells this page — over a BroadcastChannel, with a
 * localStorage event as the fallback, since the hosted page may cut the
 * window's link back to its opener — and closes itself. This page then
 * goes to /checkout/return, which verifies the payment as always.
 *
 * Pop-up blockers: the window is opened in the click itself, blank, and
 * pointed at Moyasar once the invoice exists. If it is blocked anyway, the
 * whole page goes to Moyasar instead, the way the hosted flow always did.
 */

const WINDOW_NAME = 'ftnah-pay';
const FLAG = 'ftnah:pay-window';
const CHANNEL = 'ftnah-pay';
const RELAY_KEY = 'ftnah:pay-return';

/** Opens a centred window of this size, or returns null if it was blocked. */
function openCentred(width: number, height: number): Window | null {
  const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
  return window.open(
    '',
    WINDOW_NAME,
    `popup=yes,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`,
  );
}

/** What the blank window shows while the invoice is being made. */
function paintLoading(w: Window) {
  try {
    w.document.title = 'الدفع — فطنة';
    w.document.documentElement.dir = 'rtl';
    w.document.body.style.cssText =
      'margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
      'background:#0b0d11;color:#e6e8eb;font:16px system-ui,-apple-system,Segoe UI,Tahoma,sans-serif';
    w.document.body.textContent = 'جارٍ فتح صفحة الدفع…';
  } catch {
    /* not ours to paint any more — fine */
  }
}

export function WalletButton({ orderId }: { orderId: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<'idle' | 'opening' | 'open'>('idle');
  const [error, setError] = useState('');
  const popup = useRef<Window | null>(null);

  // The payment window reports back here when Moyasar has sent it to our
  // return page. Listening for as long as this screen is up, not only
  // while we think the window is open: a hosted page that cuts the link
  // makes the window look closed from here while it is not.
  useEffect(() => {
    const go = (search: unknown) => {
      if (typeof search !== 'string' || !search.includes('order=')) return;
      try {
        popup.current?.close();
      } catch {
        /* ignore */
      }
      navigate(`/checkout/return${search}`);
    };
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL);
      bc.onmessage = (e: MessageEvent<{ search?: string }>) => go(e.data?.search);
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== RELAY_KEY || !e.newValue) return;
      try {
        go((JSON.parse(e.newValue) as { search?: string }).search);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      bc?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [navigate]);

  // Notice the window being closed without paying, so the button works again.
  useEffect(() => {
    if (state !== 'open') return;
    const t = window.setInterval(() => {
      if (popup.current?.closed) setState('idle');
    }, 800);
    return () => window.clearInterval(t);
  }, [state]);

  async function open() {
    setError('');
    // Opened in the click itself, or the browser calls it a pop-up and blocks it.
    const w = openCentred(480, 740);
    if (!w) {
      // Blocked: take the whole page to Moyasar instead.
      setState('opening');
      try {
        const pay = await startPayment(orderId);
        window.location.assign(pay.redirect_url!);
      } catch (e) {
        setState('idle');
        setError(paymentMessage(e instanceof Error ? e.message : ''));
      }
      return;
    }
    popup.current = w;
    try {
      w.sessionStorage.setItem(FLAG, '1');
    } catch {
      /* the window still works; it just cannot close itself at the end */
    }
    paintLoading(w);
    setState('opening');
    try {
      const pay = await startPayment(orderId);
      w.location.href = pay.redirect_url!;
      w.focus();
      setState('open');
    } catch (e) {
      try {
        w.close();
      } catch {
        /* ignore */
      }
      setState('idle');
      setError(paymentMessage(e instanceof Error ? e.message : ''));
    }
  }

  return (
    <div className="wpay">
      <button
        type="button"
        className="wpay__btn"
        dir="ltr"
        disabled={state === 'opening'}
        onClick={() => void open()}
        aria-label="الدفع عبر Apple Pay أو Samsung Pay"
      >
        {state === 'opening' ? (
          <span className="wpay__wait">لحظة…</span>
        ) : (
          <>
            <span className="wpay__apple">
              <AppleMark />
              Pay
            </span>
            <span className="wpay__amp">&amp;</span>
            <span className="wpay__samsung">
              SAMSUNG <span>Pay</span>
            </span>
          </>
        )}
      </button>

      {error && (
        <p className="wpay__bad" role="alert">
          {error}
        </p>
      )}

      {state === 'open' && (
        <div className="wpay__veil" role="dialog" aria-modal="true" aria-label="نافذة الدفع مفتوحة">
          <div className="wpay__card">
            <h2 className="wpay__title">كمّل الدفع في النافذة الصغيرة</h2>
            <p className="wpay__text">
              فتحنا صفحة الدفع من ميسر في نافذة صغيرة. ادفع بـ Apple Pay أو Samsung Pay من
              هناك — على الكمبيوتر تقدر تمسح الرمز بجوالك. بعد الدفع ترجع هنا تلقائياً.
            </p>
            <div className="wpay__actions">
              <button
                type="button"
                className="pbtn pbtn--primary pbtn--md"
                onClick={() => (popup.current && !popup.current.closed ? popup.current.focus() : void open())}
              >
                افتح نافذة الدفع
              </button>
              <button
                type="button"
                className="pbtn pbtn--secondary pbtn--md"
                onClick={() => navigate(`/checkout/return?order=${orderId}`)}
              >
                دفعت؟ تحقّق من الدفع
              </button>
              <button
                type="button"
                className="pbtn pbtn--ghost pbtn--md"
                onClick={() => {
                  try {
                    popup.current?.close();
                  } catch {
                    /* ignore */
                  }
                  setState('idle');
                }}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * On /checkout/return: true when this IS the payment window. It then
 * hands the result to the page that opened it and closes itself, instead
 * of showing the result inside a small window.
 */
export function relayIfPaymentWindow(search: string): boolean {
  let mine = false;
  try {
    mine = window.sessionStorage.getItem(FLAG) === '1';
    if (mine) window.sessionStorage.removeItem(FLAG);
  } catch {
    mine = false;
  }
  if (!mine) return false;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(CHANNEL);
      bc.postMessage({ search });
      bc.close();
    }
  } catch {
    /* the storage event below still carries it */
  }
  try {
    window.localStorage.setItem(RELAY_KEY, JSON.stringify({ search, at: Date.now() }));
    window.localStorage.removeItem(RELAY_KEY);
  } catch {
    /* ignore */
  }
  window.setTimeout(() => window.close(), 300);
  return true;
}
