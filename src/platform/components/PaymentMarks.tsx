import { AppleMark } from './icons';
import { MadaLogo } from './MadaLogo';
import { STCPAY_ENABLED } from '../lib/wallets';
import './PaymentMarks.css';

/**
 * The ways to pay, in the middle of the footer.
 *
 * Straight on the footer, no badges behind them. mada is its own logo; the
 * one-colour marks (Visa, Apple Pay, Samsung Pay) are drawn in the text
 * colour so they read on the dark theme and the light one; Mastercard keeps
 * its two circles. STC Pay appears only once it is switched on
 * (VITE_STCPAY_ENABLED), the same switch the checkout uses — a mark for a
 * method the checkout does not offer would be a promise the site does not
 * keep.
 */
export function PaymentMarks() {
  return (
    <ul className="paymarks" aria-label="طرق الدفع المتاحة">
      <li className="paymark paymark--mada" title="مدى">
        <MadaLogo height={24} />
      </li>
      <li className="paymark paymark--visa" title="Visa">
        VISA
      </li>
      <li className="paymark paymark--mc" title="Mastercard" aria-label="Mastercard">
        <span className="paymark__mc-a" aria-hidden="true" />
        <span className="paymark__mc-b" aria-hidden="true" />
      </li>
      <li className="paymark paymark--apple" title="Apple Pay" aria-label="Apple Pay">
        <AppleMark size={20} />
        <span aria-hidden="true">Pay</span>
      </li>
      <li className="paymark paymark--samsung" title="Samsung Pay" aria-label="Samsung Pay">
        <span aria-hidden="true">
          SAMSUNG <b>Pay</b>
        </span>
      </li>
      {STCPAY_ENABLED && (
        <li className="paymark paymark--stc" title="STC Pay" aria-label="STC Pay">
          <span aria-hidden="true">
            stc <small>pay</small>
          </span>
        </li>
      )}
    </ul>
  );
}
