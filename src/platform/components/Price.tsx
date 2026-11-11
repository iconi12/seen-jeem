import { ar } from '../lib/arabic';
import { RiyalSign, isRiyal } from './RiyalSign';
import './Price.css';

/**
 * One price, drawn the same way everywhere it appears.
 *
 * The landing page, the plans menu and the admin preview all show a package
 * price, and during a sale all three have to show the same two numbers in
 * the same order. Three copies of this JSX would be three chances for one
 * of them to keep showing the old price after the discount changed — which
 * is the failure that matters here, because a struck-through number is a
 * claim about what the customer is saving.
 *
 * The strike-through is driven by the NUMBERS, not by a separate flag:
 * `base > price` is true exactly when there is something to strike through,
 * so the two can never disagree.
 */
export function Price({
  price,
  basePrice,
  currency,
  className = '',
}: {
  price: number;
  basePrice?: number;
  currency: string;
  className?: string;
}) {
  const base = basePrice ?? price;
  const onSale = base > price;

  return (
    <span className={`price${onSale ? ' price--sale' : ''} ${className}`.trim()}>
      {onSale && (
        // aria-hidden on the visual, a real sentence for a screen reader:
        // "٣٤ ٢٧ ر.س" read aloud is not a price, it is two prices.
        <>
          <s className="price__was" aria-hidden="true">
            {ar(base)}
          </s>
          <span className="sr-only">
            كان السعر {ar(base)} {currency}، صار
          </span>
        </>
      )}
      <span className="price__now">{ar(price)}</span>{' '}
      {/* The riyal as its symbol; any other currency as written. */}
      {isRiyal(currency) ? (
        <span className="price__cur price__cur--sign">
          <RiyalSign />
        </span>
      ) : (
        <span className="price__cur">{currency}</span>
      )}
    </span>
  );
}

/** «خصم ٢٠٪» — only when there is one. */
export function SaleTag({ percent }: { percent?: number }) {
  if (!percent || percent <= 0) return null;
  return <span className="saletag">خصم {ar(percent)}%</span>;
}
