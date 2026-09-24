import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ar } from '../lib/arabic';
import { PACKAGES, type Package } from '../brand';
import { listPackages } from '../lib/packages';
import { useCart } from '../cart/CartContext';
import { Price } from './Price';
import './PlansMenu.css';

/**
 * The plans, from the top bar.
 *
 * Same prices as the landing page, from the same RPC — so a price edited in
 * the admin panel changes here too, and the two can never disagree the way
 * they would if this list were typed out again.
 *
 * The fetch is deferred until the menu is first opened. This sits in the top
 * bar of every screen, including the board mid-game; a request on every page
 * load to populate a menu nobody has touched is not worth it.
 */
export function PlansMenu() {
  const navigate = useNavigate();
  const { add } = useCart();
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<readonly Package[] | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || plans) return;
    let live = true;
    void listPackages()
      .then((rows) => {
        if (live) setPlans(rows);
      })
      .catch((err: unknown) => {
        console.warn('list_packages failed; showing built-in prices', err);
        // The built-in list rather than an error: a menu of prices that
        // fails to a blank panel looks like there is nothing to buy.
        if (live) setPlans(PACKAGES);
      });
    return () => {
      live = false;
    };
  }, [open, plans]);

  // Click-away and Escape. Without both, the panel stays open behind the
  // next thing the player taps, which on a phone is most of the screen.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="plans" ref={box}>
      <button
        type="button"
        className={`plans__btn${open ? ' is-on' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
      >
        الباقات
        <span className="plans__caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div className="plans__panel" role="menu">
          {!plans ? (
            <p className="plans__loading">جارٍ التحميل…</p>
          ) : (
            <ul className="plans__list">
              {plans.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    role="menuitem"
                    className="plans__item"
                    onClick={() => {
                      add(p.id);
                      setOpen(false);
                      // Straight to the basket. A plan added from a menu
                      // with no visible result is a click people repeat.
                      navigate('/checkout');
                    }}
                  >
                    <span className="plans__games">
                      {ar(p.games)}{' '}
                      {p.games === 1 ? 'لعبة' : p.games === 2 ? 'لعبتان' : 'ألعاب'}
                    </span>
                    {p.badge && <span className="plans__badge">{p.badge}</span>}
                    <span className="plans__price">
                      <Price
                        price={p.price}
                        basePrice={p.basePrice}
                        currency={p.currency}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="plans__foot">الأسعار شاملة الضريبة.</p>
        </div>
      )}
    </div>
  );
}
