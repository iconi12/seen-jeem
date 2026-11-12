/**
 * Which wallets this device can actually pay with.
 *
 * ── Why detect at all ───────────────────────────────────────
 *
 * Because a wallet button that cannot work is worse than no button. Apple
 * Pay on an Android phone and Samsung Pay on an iPhone are both dead ends
 * that look like the product is broken, and the customer who taps one is
 * the customer who was about to pay.
 *
 * ── Apple Pay is asked, Samsung Pay is guessed ──────────────
 *
 * Apple exposes `ApplePaySession`, so the answer is a real yes or no:
 * the API exists, the device has the secure element, and a card is set up.
 * Nothing about that is inference.
 *
 * Samsung publishes no equivalent for the web, so the only signal is the
 * user agent — which is a guess, and is documented here as one. It is
 * deliberately loose: showing the button to a Samsung owner who has not
 * set the wallet up costs them one tap and a sheet that says so, while
 * hiding it from somebody who could have used it costs a sale. The error
 * is taken on the side of offering.
 */

/** Set in the dashboard by Samsung, not a secret — it identifies the merchant. */
export const SAMSUNG_PAY_SERVICE_ID: string =
  import.meta.env.VITE_SAMSUNG_PAY_SERVICE_ID ?? '';

/** PRODUCTION once Samsung has approved the service; STAGE until then. */
export const SAMSUNG_PAY_ENVIRONMENT: 'PRODUCTION' | 'STAGE' =
  (import.meta.env.VITE_SAMSUNG_PAY_ENV as 'PRODUCTION' | 'STAGE') ?? 'STAGE';

/**
 * STC Pay — OFF unless VITE_STCPAY_ENABLED=true is set in the build
 * variables. On the live Moyasar account it is not available (12 Nov 2026:
 * «Merchant account cannot use stc pay method», and it is not in their
 * dashboard), so offering it sent customers into an error. One switch for
 * the checkout and the footer mark; turn it on once Moyasar activates it.
 */
export const STCPAY_ENABLED: boolean = import.meta.env.VITE_STCPAY_ENABLED === 'true';

export type Method = 'creditcard' | 'applepay' | 'samsungpay' | 'stcpay';

/* ── Wallets outside Safari ──────────────────────────────────
   Where the browser has no Apple Pay of its own — Windows, Linux, Android —
   the checkout offers one «Apple Pay & Samsung Pay» button that opens
   Moyasar's hosted page (checkout.moyasar.com) in a small window over ours.
   That page carries both wallets on Moyasar's own setup, including the
   pay-with-your-iPhone code on a computer. See WalletPopup.tsx. */

/** Whether the browser has Apple Pay built in (Safari and Apple devices). */
export function hasNativeApplePay(w: unknown = globalThis): boolean {
  try {
    return typeof (w as ApplePayWindow).ApplePaySession !== 'undefined';
  } catch {
    return false;
  }
}

/** The «Apple Pay & Samsung Pay» window is offered where Apple Pay is not built in. */
export function offerWalletPopup(w: unknown = globalThis): boolean {
  return !canUseApplePay(w);
}

interface ApplePayWindow {
  ApplePaySession?: {
    canMakePayments?: () => boolean;
    supportsVersion?: (v: number) => boolean;
  };
}

/**
 * A real capability check, not a browser sniff.
 *
 * `canMakePayments()` is true when the device has the hardware and the API,
 * which is the question worth asking. The heavier
 * `canMakePaymentsWithActiveCard()` returns a promise, needs the merchant
 * identifier, and would hide the button from somebody who has Apple Pay and
 * simply has not added a card yet — who is exactly the person the button
 * should prompt.
 *
 * Wrapped because a cross-origin or sandboxed frame makes the getter throw
 * rather than return false.
 */
export function canUseApplePay(w: unknown = globalThis): boolean {
  try {
    const session = (w as ApplePayWindow).ApplePaySession;
    if (!session || typeof session.canMakePayments !== 'function') return false;
    // Version 6 is what the form asks for by default; a device too old for
    // it would open a sheet and fail.
    if (typeof session.supportsVersion === 'function' && !session.supportsVersion(6)) {
      return false;
    }
    return session.canMakePayments() === true;
  } catch {
    return false;
  }
}

/**
 * A Samsung phone, as far as the user agent will say.
 *
 * `SamsungBrowser` is their own browser. `SM-`/`SAMSUNG` appear in the
 * model string that Samsung's Android builds carry, including in Chrome —
 * which is what most people actually use on those phones, so matching only
 * SamsungBrowser would miss the majority.
 *
 * iOS is excluded explicitly: an iPhone can carry «Samsung» in the UA
 * through a rewriting proxy or a bolted-on app identifier, and the one
 * device that certainly cannot run Samsung Pay is that one.
 */
export function looksLikeSamsungDevice(ua: string): boolean {
  if (!ua) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return false;
  if (!/Android/i.test(ua) && !/SamsungBrowser/i.test(ua)) return false;
  return /SamsungBrowser|SM-[A-Z0-9]|GT-[A-Z0-9]|SAMSUNG/i.test(ua);
}

export function canUseSamsungPay(
  ua: string,
  serviceId: string = SAMSUNG_PAY_SERVICE_ID,
): boolean {
  // No service id means Samsung has not been set up at all. Offering the
  // button then produces a sheet that fails on validation, which reads to
  // the customer as the SITE being broken rather than as a missing setting.
  if (!serviceId.trim()) return false;
  return looksLikeSamsungDevice(ua);
}

/**
 * The methods to hand the form, in the order they should appear.
 *
 * The wallet first where it works: it is one tap against a card number, an
 * expiry and a CVC typed on a phone. Card last, and ALWAYS — it is the one
 * that works everywhere, and a checkout that can offer nothing is not a
 * checkout.
 */
export function availableMethods(
  ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  w: unknown = globalThis,
  serviceId: string = SAMSUNG_PAY_SERVICE_ID,
  stcpay: boolean = STCPAY_ENABLED,
): Method[] {
  const methods: Method[] = [];
  if (canUseApplePay(w)) methods.push('applepay');
  if (canUseSamsungPay(ua, serviceId)) methods.push('samsungpay');
  // STC Pay works on any device — a mobile number and a code by SMS.
  if (stcpay) methods.push('stcpay');
  methods.push('creditcard');
  return methods;
}
