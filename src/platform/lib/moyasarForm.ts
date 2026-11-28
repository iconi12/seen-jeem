import { MOYASAR_PUBLISHABLE_KEY } from './moyasar';
import {
  availableMethods,
  SAMSUNG_PAY_ENVIRONMENT,
  SAMSUNG_PAY_SERVICE_ID,
  type Method,
} from './wallets';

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
 *
 * ── The wallets ──
 *
 * Apple Pay and Samsung Pay are offered only where they can actually be
 * used — see wallets.ts. Both settle through the same Moyasar payment as a
 * card does, which is the reason they are worth having at all: the amount
 * check on the way back, the webhook, the order row and every test around
 * them are untouched. A wallet changes how the customer proves they will
 * pay; it changes nothing about what they are charged or what they get.
 *
 * Setup OUTSIDE this code:
 *   • Apple Pay needs the domain verified with Apple through the Moyasar
 *     dashboard. Until then the sheet opens and merchant validation fails.
 *     Outside Safari (Windows, Linux, Android) the form does not offer it;
 *     the checkout shows the «Apple Pay & Samsung Pay» window instead,
 *     which is Moyasar's hosted page (WalletPopup.tsx).
 *   • STC Pay must be enabled on the account by Moyasar, then switched on
 *     here with VITE_STCPAY_ENABLED=true.
 *   • Samsung Pay: Moyasar's documents list it, but no published version
 *     of this form (checked up to 1.19.0) contains it, so the method is
 *     not drawn even when offered. It needs a service id from Samsung too
 *     (VITE_SAMSUNG_PAY_SERVICE_ID); without one it is not offered at all.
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

/**
 * The merchant name on the wallet sheet — what the customer reads there.
 *
 * In Latin letters on purpose: Moyasar's Apple Pay merchant validation
 * refuses anything else («Invalid display name, only ASCII is supported»),
 * and with «فطنة» here the sheet opened and closed at once on every iPhone.
 */
export const WALLET_LABEL = 'Ftnah';

export interface FormOptions {
  /** Selector of the element the form is drawn into. */
  selector: string;
  /** In HALALAS. Read from the order, never typed in by hand. */
  amountHalalas: number;
  description: string;
  /** Where Moyasar returns the customer. Must be an absolute URL. */
  callbackUrl: string;
  orderId: string;
  /**
   * Overridable so a test can ask for a method this machine cannot use.
   * Left out, the device decides.
   */
  methods?: Method[];
  /**
   * Told why a payment did not go through, in the provider's own words.
   * Without this the form keeps wallet failures to itself: the Apple Pay
   * sheet closes and nothing on the page says why. Not called when the
   * customer simply closed the sheet.
   */
  onFailure?: (reason: string) => void;
}

/**
 * Whatever the form hands its failure callback, as one line of text.
 *
 * It can be a string, an Error, a failed `fetch` Response (merchant
 * validation refused) or a payment object whose source carries the bank's
 * message. Empty for a plain cancel.
 */
export async function failureText(err: unknown): Promise<string> {
  if (err == null || err === '') return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (typeof Response !== 'undefined' && err instanceof Response) {
    const body = await err
      .clone()
      .text()
      .catch(() => '');
    return `HTTP ${err.status} ${body}`.trim().slice(0, 300);
  }
  if (typeof err === 'object') {
    const o = err as { message?: unknown; status?: unknown; source?: { message?: unknown } | null };
    const msg = o.source?.message ?? o.message;
    if (typeof msg === 'string' && msg) return msg;
    if (typeof o.status === 'string' && o.status) return o.status;
    try {
      return JSON.stringify(err).slice(0, 300);
    } catch {
      /* not serialisable */
    }
  }
  return String(err);
}

export async function mountMoyasarForm(o: FormOptions): Promise<void> {
  const methods = o.methods ?? availableMethods();

  return loadMoyasar().then((Moyasar) => {
    const config: Record<string, unknown> = {
      element: o.selector,
      amount: o.amountHalalas,
      // The ISO code, never the «ر.س» display label the database stores —
      // sending that is exactly what Moyasar refused for a whole evening.
      currency: 'SAR',
      description: o.description,
      publishable_api_key: MOYASAR_PUBLISHABLE_KEY,
      callback_url: o.callbackUrl,
      methods,
      // mada first: it is the card most people in the market actually
      // hold, and the wallets tokenise it too.
      supported_networks: ['mada', 'visa', 'mastercard'],
      // How the order is found again on the way back, by both the return
      // screen and the webhook.
      metadata: { order_id: o.orderId },
    };

    if (o.onFailure) {
      const tell = o.onFailure;
      config.on_failure = (err: unknown) => {
        void failureText(err).then((reason) => {
          if (reason) tell(reason);
        });
      };
    }

    // Configured only when offered. A stray apple_pay block on an Android
    // phone is harmless today and is the kind of thing that starts drawing
    // a button after a library update.
    if (methods.includes('applepay')) {
      config.apple_pay = {
        country: 'SA',
        label: WALLET_LABEL,
        // Moyasar's own endpoint. Apple requires merchant validation to
        // come from a server that holds the merchant certificate, which is
        // precisely what we do not want to be running.
        validate_merchant_url: 'https://api.moyasar.com/v1/applepay/initiate',
      };
    }

    if (methods.includes('samsungpay')) {
      config.samsung_pay = {
        service_id: SAMSUNG_PAY_SERVICE_ID,
        // Unique per order, and the SAME id the metadata carries — so a
        // payment queried at Samsung's end lands on the same order row the
        // webhook settles.
        order_number: o.orderId,
        label: WALLET_LABEL,
        country: 'SA',
        environment: SAMSUNG_PAY_ENVIRONMENT,
      };
    }

    Moyasar.init(config);
    watchPayButton(o.selector);
  });
}

/* ── The riyal symbol on Moyasar's pay button ────────────────
   The form writes its own button label — «ادفع 86 ريال سعودي» — and offers
   no setting for it. The words are taken off the label's text and a class
   is put on the button; CheckoutPage.css draws the symbol after the amount.
   Only text and a class are touched, never the form's own elements, and
   the form redrawing the button (while a payment is in flight) is simply
   corrected again. */

const CURRENCY_WORDS = /\s*(?:ريال\s+سعودي|ر\.\s?س\.?|SAR|SR)\s*/;
const RIYAL_CLASS = 'co-riyal';
/** Buttons whose label has had the words taken off — the form can drop the
 *  class when it redraws, without rewriting the text. */
const cleaned = new WeakSet<Element>();

/** Exported for the test: one pass over the buttons under `root`. */
export function markRiyalButtons(root: ParentNode): void {
  root.querySelectorAll('.mysr-form-button').forEach((btn) => {
    let amount = false;
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      if (CURRENCY_WORDS.test(t.data)) {
        t.data = t.data.replace(CURRENCY_WORDS, ' ').replace(/\s+$/, '');
        amount = true;
        cleaned.add(btn);
      } else if (cleaned.has(btn) && /\d|[٠-٩]/.test(t.data)) {
        amount = true; // already cleaned on an earlier pass
      }
    }
    // No amount on it right now (the spinner while paying): no symbol.
    if (amount !== btn.classList.contains(RIYAL_CLASS)) {
      btn.classList.toggle(RIYAL_CLASS, amount);
    }
  });
}

function watchPayButton(selector: string): void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  const root = document.querySelector(selector);
  if (!root) return;
  let queued = false;
  const pass = () => {
    queued = false;
    try {
      markRiyalButtons(root);
    } catch {
      /* the label stays as Moyasar wrote it */
    }
  };
  pass();
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(pass);
  }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
}
