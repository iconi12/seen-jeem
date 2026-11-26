/**
 * The visitor's answer to the notice at the bottom of the site
 * (CookieNotice.tsx):
 *
 *   «تمام»       → 'all'        they agree to offers and reminders on
 *                               their WhatsApp number
 *   «فقط المهم»  → 'essential'  no offers; only what the site needs
 *
 * Kept on this browser. It is what a sign-up on this browser records as
 * the account's agreement (profiles.phone_marketing_ok), and a signed-in
 * account's stored agreement is updated when the answer is given.
 *
 * No answer is NOT agreement. Neither is the old value '1', written when
 * the notice only informed and had nothing to agree to — those visitors
 * are asked again.
 */

export type OffersChoice = 'all' | 'essential';

const KEY = 'ftnah:cookie-notice';

export function getOffersChoice(): OffersChoice | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'all' || v === 'essential' ? v : null;
  } catch {
    return null;
  }
}

export function setOffersChoice(choice: OffersChoice): void {
  try {
    window.localStorage.setItem(KEY, choice);
  } catch {
    /* private mode: the notice shows again next visit, nothing worse */
  }
}

/** Did this browser's visitor agree to be sent offers? */
export function offersAgreed(): boolean {
  return getOffersChoice() === 'all';
}
