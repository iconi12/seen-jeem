import './Price.css';

/**
 * The Saudi riyal symbol (introduced by the Saudi Central Bank in 2025).
 *
 * Drawn from SAMA's own SVG (public domain, via Wikimedia Commons:
 * File:Saudi_Riyal_Symbol.svg) rather than typed: the symbol has a Unicode
 * code point, but most phones' fonts cannot draw it yet and would show an
 * empty box. In the text colour, sized to the text around it.
 */
export function RiyalSign({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`riyal ${className}`.trim()}
      viewBox="0 0 1124.14 1256.39"
      role="img"
      aria-label="ريال سعودي"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M699.62,1113.02h0c-20.06,44.48-33.32,92.75-38.4,143.37l424.51-90.24c20.06-44.47,33.31-92.75,38.4-143.37l-424.51,90.24Z"
      />
      <path
        fill="currentColor"
        d="M1085.73,895.8c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.33v-135.2l292.27-62.11c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.27V66.13c-50.67,28.45-95.67,66.32-132.25,110.99v403.35l-132.25,28.11V0c-50.67,28.44-95.67,66.32-132.25,110.99v525.69l-295.91,62.88c-20.06,44.47-33.33,92.75-38.42,143.37l334.33-71.05v170.26l-358.3,76.14c-20.06,44.47-33.32,92.75-38.4,143.37l375.04-79.7c30.53-6.35,56.77-24.4,73.83-49.24l68.78-101.97v-.02c7.14-10.55,11.3-23.27,11.3-36.97v-149.98l132.25-28.11v270.4l424.53-90.28Z"
      />
    </svg>
  );
}

/**
 * A currency beside an amount in running text: the riyal as its symbol, any
 * other currency as written. For the big package price use <Price>.
 */
export function Cur({ c }: { c?: string | null }) {
  if (!c) return null;
  return isRiyal(c) ? <RiyalSign className="riyal--inline" /> : <>{c}</>;
}

/** The currencies the symbol stands for, as the packages table stores them. */
export function isRiyal(currency: string): boolean {
  return /^(ر\.?\s?س\.?|ريال|sar)$/i.test(currency.trim());
}
