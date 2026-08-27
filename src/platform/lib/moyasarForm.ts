import { MOYASAR_PUBLISHABLE_KEY } from './moyasar';

/**
 * Moyasar's payment form, mounted on our own page.
 *
 * The hosted-invoice flow sent the customer to `checkout.moyasar.com` and
 * back. This keeps the card fields on our site instead. Moyasar's own
 * script renders and submits them — we never read a card number, and none
 * of it is in our code.
 *
 * ── The thing to understand about this flow ──
 *
 * The amount is set HERE, in the browser, because that is how the form
 * works. Anyone can edit it in devtools. That is not a hole in this
 * design, but only because of what happens afterwards: `moyasar-verify`
 * and the webhook both re-read the amount from the ORDER ROW and compare
 * it against what Moyasar says was actually paid, and neither grants a
 * single game unless the two match. A tampered payment goes through
 * Moyasar and settles nothing.
 *
 * So the amount below is a display and a request, never an authority. If
 * anyone ever removes the amount check on the way back, this becomes a
 * way to buy forty riyals of games for one.
 *
 * 3-D Secure still leaves the site: the customer's bank hosts that step
 * and nobody can embed it. They return to `callback_url` afterwards.
 */

const VERSION = '1.14.0';
const SCRIPT = `https://cdn.moyasar.com/mpf/${VERSION}/moyasar.js`;
const STYLES = `https://cdn.moyasar.com/mpf/${VERSION}/moyasar.css`;

interface MoyasarGlobal {
  init: (config: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    Moyasar?: MoyasarGlobal;
  }
}

let loading: Promise<MoyasarGlobal> | null = null;

/** Loads the script and stylesheet once, however many times it is asked. */
export function loadMoyasar(): Promise<MoyasarGlobal> {
  if (window.Moyasar) return Promise.resolve(window.Moyasar);
  if (loading) return loading;

  loading = new Promise<MoyasarGlobal>((resolve, reject) => {
    if (!document.querySelector(`link[href="${STYLES}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = STYLES;
      document.head.appendChild(link);
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    const el = existing ?? document.createElement('script');
    el.src = SCRIPT;
    el.async = true;

    el.addEventListener('load', () => {
      if (window.Moyasar) resolve(window.Moyasar);
      // Loaded but no global: a CDN that answered with something other
      // than the script. Saying which is the difference between a fix and
      // a blank box.
      else reject(new Error('moyasar_script_no_global'));
    });
    el.addEventListener('error', () => {
      // A blocked CDN, an ad blocker, or no network. The caller falls back
      // to the hosted page rather than showing an empty panel.
      loading = null;
      reject(new Error('moyasar_script_blocked'));
    });

    if (!existing) document.body.appendChild(el);
  });

  return loading;
}

export interface FormOptions {
  /** Selector of the element the form is drawn into. */
  selector: string;
  /** In HALALAS. Read from the order, never typed in by hand. */
  amountHalalas: number;
  description: string;
  /** Where Moyasar returns the customer. Must be an absolute URL. */
  callbackUrl: string;
  orderId: string;
}

export function mountMoyasarForm(o: FormOptions): Promise<void> {
  return loadMoyasar().then((Moyasar) => {
    Moyasar.init({
      element: o.selector,
      amount: o.amountHalalas,
      // The ISO code, never the «ر.س» display label the database stores —
      // sending that is exactly what Moyasar refused for a whole evening.
      currency: 'SAR',
      description: o.description,
      publishable_api_key: MOYASAR_PUBLISHABLE_KEY,
      callback_url: o.callbackUrl,
      methods: ['creditcard'],
      // How the order is found again on the way back, by both the return
      // screen and the webhook.
      metadata: { order_id: o.orderId },
    });
  });
}
