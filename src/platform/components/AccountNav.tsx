import { Link } from 'react-router-dom';
import { ar } from '../lib/arabic';
import { useAuth } from '../auth/AuthProvider';
import { PlansMenu } from './PlansMenu';
import { CartButton } from './CartButton';
import './AccountNav.css';

/**
 * The right-hand side of the top bar.
 *
 * Signed out → sign in / sign up.
 * Signed in  → the account button, with a badge showing how many games
 *              the player has available. It starts at 0 and only becomes
 *              non-zero once a purchase lands, so a new account can see
 *              immediately that it needs to buy something.
 */
export function AccountNav() {
  const { session, entitlement, displayName, loading } = useAuth();

  if (loading) return <span className="anav__ghost" aria-hidden="true" />;

  if (!session) {
    return (
      <div className="anav">
        <PlansMenu />
        <CartButton />
        <Link className="anav__link" to="/signin">
          تسجيل الدخول
        </Link>
        <Link className="anav__cta" to="/signup">
          إنشاء حساب
        </Link>
      </div>
    );
  }

  const games = entitlement?.games_remaining ?? 0;

  return (
    <div className="anav">
      {/* Before the account button in the DOM, which in RTL puts it to that
          button's right — where it was asked for. */}
      <PlansMenu />
      <CartButton />
      <Link className="anav__account" to="/account">
        <span className="anav__avatar" aria-hidden="true">
          {displayName.trim().charAt(0).toUpperCase()}
        </span>
        <span className="anav__name">{displayName}</span>
        <span
          className={`anav__count${games === 0 ? ' anav__count--empty' : ''}`}
          title="الألعاب المتاحة"
        >
          {ar(games)}
        </span>
      </Link>
    </div>
  );
}
