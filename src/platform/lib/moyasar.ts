import { getSupabase } from './supabase';

/**
 * The browser's half of Moyasar.
 *
 * It knows two things: whether a publishable key was configured, and how
 * to ask the Edge Function to open a payment for an order that already
 * exists. It never sees the secret key and never names an amount — the
 * function reads the amount off the order row.
 *
 * NOT TESTED against Moyasar. Written from their documented API; the
 * first live run with a test key is the real test.
 */

/** Only the PUBLISHABLE key belongs in the browser. */
export const MOYASAR_PUBLISHABLE_KEY: string =
  import.meta.env.VITE_MOYASAR_PUBLISHABLE_KEY ?? '';

export type KeyKind = 'missing' | 'publishable' | 'secret' | 'unrecognised';

/**
 * What kind of key somebody has put in the browser's environment.
 *
 * Split out from the constants below so it can be tested without
 * rebuilding the bundle for every case. The `sk_` branch is the point of
 * the whole function: pasting the SECRET key into a VITE_ variable ships
 * it to every visitor, and this is the last place that mistake can be
 * caught before it does.
 */
export function keyKind(key: string): KeyKind {
  const k = key.trim();
  if (k === '') return 'missing';
  if (k.startsWith('sk_')) return 'secret';
  if (k.startsWith('pk_')) return 'publishable';
  return 'unrecognised';
}

/** True when a key that looks publishable is configured. */
export const isMoyasarConfigured: boolean =
  keyKind(MOYASAR_PUBLISHABLE_KEY) === 'publishable';

/** A secret key in the browser bundle — loud, because it is serious. */
export const moyasarKeyLooksSecret: boolean =
  keyKind(MOYASAR_PUBLISHABLE_KEY) === 'secret';

export interface PaymentStart {
  payment_id: string;
  /** The Moyasar-hosted page the customer pays on. */
  redirect_url: string | null;
  status: string | null;
}

/** supabase-js attaches the Response to an HTTP error as `context`. */
interface InvokeError {
  message: string;
  context?: { status?: number; json?: () => Promise<unknown>; text?: () => Promise<string> };
  status?: number;
}

type FnClient = {
  functions: {
    invoke: (
      name: string,
      opts: { body: unknown },
    ) => PromiseLike<{ data: unknown; error: InvokeError | null }>;
  };
};

/**
 * The status hidden inside whatever supabase-js threw.
 *
 * It reports every HTTP failure as the same sentence — "Edge Function
 * returned a non-2xx status code" — which is the least useful thing it
 * could say, because 404 and 500 need completely different actions.
 */
function statusOf(error: InvokeError | null): number | null {
  if (!error) return null;
  const s = error.context?.status ?? error.status;
  return typeof s === 'number' ? s : null;
}

/**
 * The reason the FUNCTION gave, dug out of the failed response.
 *
 * supabase-js sets `data` to null on any non-2xx, so every `{"error":
 * "..."}` the functions return — a missing secret, an order already paid,
 * an amount under a riyal — was being thrown away and replaced with one
 * generic sentence. Every carefully worded refusal in this file was
 * unreachable; only the body carries them.
 */
async function reasonFrom(error: InvokeError): Promise<string | null> {
  const ctx = error.context;
  if (!ctx) return null;
  try {
    if (typeof ctx.json === 'function') {
      const body = (await ctx.json()) as { error?: unknown; detail?: unknown } | null;
      if (body && typeof body.error === 'string') {
        // The provider's OWN words, appended after our code. `moyasar_rejected`
        // on its own says only that something was refused — the detail says
        // WHICH FIELD, which is the entire difference between a fix and a
        // hunt. paymentMessage still matches on the code at the front, so
        // the customer's Arabic is unchanged; this rides along for whoever
        // is looking at the technical line underneath it.
        const detail = body.detail;
        if (detail != null) {
          const text =
            typeof detail === 'string' ? detail : JSON.stringify(detail);
          if (text && text !== 'null') return `${body.error} — ${text.slice(0, 300)}`;
        }
        return body.error;
      }
    }
  } catch {
    /* the body was not JSON, or has already been read */
  }
  try {
    if (typeof ctx.text === 'function') {
      const t = (await ctx.text()).trim();
      // Short and code-like: the webhook answers in bare words.
      if (t && t.length < 60 && /^[a-z_]+$/.test(t)) return t;
    }
  } catch {
    /* nothing readable */
  }
  return null;
}

async function call<T>(fn: string, body: unknown): Promise<T> {
  const client = getSupabase() as unknown as FnClient;
  const { data, error } = await client.functions.invoke(fn, { body });

  // A function that refuses does so with a status, and supabase-js turns
  // that into a generic "non-2xx" message. The reason is in the body, so
  // the body is checked before the error is thrown — otherwise every
  // refusal reaches the customer as the same unhelpful sentence.
  const res = (data ?? null) as ({ error?: string } & T) | null;
  if (res?.error) throw new Error(res.error);

  if (error) {
    // 404 means the function is not there at all. A DEPLOYED function
    // never answers 404 on its own path — without a session it answers
    // 401, and with one it answers whatever it decides. So this is not
    // "something went wrong", it is "nobody ran `supabase functions
    // deploy`", and saying so is the difference between a fix and an
    // afternoon.
    if (statusOf(error) === 404) throw new Error(`function_not_deployed:${fn}`);

    // The function's own reason, if it gave one.
    const reason = await reasonFrom(error);
    if (reason) throw new Error(reason);

    if (statusOf(error) === 401) throw new Error('not_authenticated');

    // No status and no body means the browser blocked the request before
    // it was sent — a CORS preflight that was refused, or an origin the
    // function does not allow. Nothing is logged server-side because
    // nothing arrived, so naming it here is the only way anyone finds out.
    if (statusOf(error) === null && /fetch|network|failed to send/i.test(error.message)) {
      throw new Error('blocked_by_browser');
    }
    throw new Error(error.message);
  }
  return res as T;
}

export async function startPayment(orderId: string): Promise<PaymentStart> {
  const res = await call<PaymentStart>('moyasar-create', { order_id: orderId });
  if (!res?.payment_id || !res.redirect_url) throw new Error('moyasar_no_payment');
  return res;
}

export interface PaymentCheck {
  status: string;
  provider_status?: string | null;
}

/**
 * Asks the server to confirm a payment with Moyasar and settle the order.
 *
 * The return screen calls this rather than waiting for the webhook, so a
 * purchase completes even when no webhook has been configured yet.
 */
export function verifyPayment(
  orderId: string,
  paymentId?: string,
): Promise<PaymentCheck> {
  // The payment id comes from Moyasar's own return URL. It is not trusted:
  // the function reads that payment from Moyasar, checks its metadata names
  // THIS order, and checks the amount against the order row before
  // anything is granted.
  return call<PaymentCheck>('moyasar-verify', {
    order_id: orderId,
    payment_id: paymentId || undefined,
  });
}

export interface FeesFetch {
  /** Orders looked up this call (at most 40). */
  checked: number;
  /** Of those, how many now have their fee on record. */
  updated: number;
  /** Looked up, and Moyasar gave no fee for them. */
  unknown: number;
  /** Paid orders still without a fee after this call. */
  left: number;
}

/**
 * Admin only: asks Moyasar what it kept from paid orders whose fee is not
 * on record, so التقارير can show the net. See
 * supabase/functions/moyasar-fees.
 */
export function fetchFees(): Promise<FeesFetch> {
  return call<FeesFetch>('moyasar-fees', {});
}

/** Arabic for what the function can refuse with. */
export const PAYMENT_ERRORS_AR: Record<string, string> = {
  moyasar_secret_missing:
    'مفتاح ميسر السري مو محطوط في الخادم — شغّل: supabase secrets set MOYASAR_SECRET_KEY=…',
  not_authenticated: 'سجّل دخولك أول.',
  unknown_order: 'الطلب هذا ما لقيناه.',
  already_paid: 'الطلب هذا مدفوع من قبل.',
  order_not_payable: 'الطلب هذا ما عاد يقبل دفع.',
  amount_below_minimum: 'أقل مبلغ يقبله ميسر ريال واحد.',
  // NOT "check your key". It said that once while the keys were
  // perfectly correct and the refused field was the currency, and it
  // cost a long hunt in the wrong place. The detail line underneath
  // names the actual field.
  moyasar_rejected: 'ميسر رفضت الطلب. التفاصيل بالسطر اللي تحت — يسمّي الحقل المرفوض.',
  moyasar_no_payment: 'ميسر ما رجّع رقم عملية.',
  blocked_by_browser:
    'المتصفح منع الطلب قبل ما يوصل (CORS). تأكد إن الدوال منشورة بـ Verify JWT ' +
    'مطفي، وإنك ناشر آخر نسخة منها.',
  function_not_deployed:
    'دوال الدفع مو منشورة على Supabase. شغّل: supabase functions deploy moyasar-create ' +
    '(وكذلك moyasar-verify و moyasar-webhook).',
  payment_lookup_failed: 'ما قدرنا نتأكد من العملية عند ميسر.',
  payment_not_for_order: 'العملية هذي مو تبع هذا الطلب.',
  moyasar_script_blocked:
    'ما قدرنا نحمّل نموذج الدفع (يمكن مانع إعلانات أو الشبكة). جرّب من جديد.',
  amount_mismatch: 'المبلغ المدفوع ما يطابق الطلب — كلّمنا.',
  currency_mismatch: 'الدفع لازم يكون بالريال السعودي — كلّمنا.',
  order_cancelled:
    'هذا الطلب انلغى (انطلب بعده طلب جديد بنفس الكود، أو مرّ عليه وقت طويل). إذا انخصم منك مبلغ كلّمنا ومعك رقم الطلب ونرجّعه لك.',
  mark_failed: 'الدفع تم بس ما قدرنا نضيف الألعاب — كلّمنا ومعك رقم الطلب.',
};

/**
 * The fallback is a parameter because the same unrecognised failure means
 * different things in different places: on the checkout screen the
 * payment page would not open, on the return screen the payment could not
 * be confirmed. One sentence for both would be wrong in one of them.
 */
export function paymentMessage(raw: string, fallback = 'ما قدرنا نفتح صفحة الدفع.'): string {
  const key = Object.keys(PAYMENT_ERRORS_AR).find((k) => raw.includes(k));
  return key ? PAYMENT_ERRORS_AR[key]! : fallback;
}
