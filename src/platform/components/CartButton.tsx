import { Link } from 'react-router-dom';
import { ar } from '../lib/arabic';
import { useCart } from '../cart/CartContext';
import './CartButton.css';

/**
 * The basket, in the top bar.
 *
 * The badge is the point: somebody who adds a plan and then keeps browsing
 * needs to see, from any screen, that something is waiting. It shows a
 * count, not a dot — «٣» answers "did that click work?" and a dot does not.
 *
 * With nothing in it the button is still there, quiet: hiding it would mean
 * the basket appears and disappears from the bar, and a control that moves
 * is a control people stop trusting.
 */
export function CartButton() {
  const { count } = useCart();

  return (
    <Link
      className={`cartbtn${count > 0 ? ' is-full' : ''}`}
      to="/checkout"
      aria-label={count > 0 ? `السلة، ${ar(count)} عناصر` : 'السلة، فاضية'}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        aria-hidden="true">
        <path d="M6 7h13l-1.4 8.2a2 2 0 0 1-2 1.7H9.4a2 2 0 0 1-2-1.7L5.6 4.9A1 1 0 0 0 4.6 4H3"
          strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20" r="1.3" />
        <circle cx="17" cy="20" r="1.3" />
      </svg>
      {count > 0 && <span className="cartbtn__count">{ar(count)}</span>}
    </Link>
  );
}
