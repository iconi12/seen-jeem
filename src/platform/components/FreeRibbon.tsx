import './FreeRibbon.css';

/**
 * The green «مجانًا» sash across the top-right corner of a game card.
 * The card it sits in must be `position: relative`.
 */
export function FreeRibbon() {
  return (
    <div className="fribbon">
      <span className="fribbon__band">مجانًا</span>
    </div>
  );
}
