/**
 * «± 2» — how far off a number answer may be and still count. Shown under
 * the category name, above the question, so the room knows before anyone
 * answers. Renders nothing for an exact question.
 */

/** Western digits, no trailing zeros, thousands grouped: 2, 0.05, 1,000,000. */
export function formatMargin(margin: number): string {
  return margin.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export function MarginBadge({
  margin,
  compact = false,
}: {
  margin?: number | null;
  /** The smaller form beside the category pill on the answer screen. */
  compact?: boolean;
}) {
  if (!margin || margin <= 0) return null;
  return (
    <p
      className={`sj-margin${compact ? ' sj-margin--compact' : ''}`}
      aria-label={`الهامش المقبول ± ${formatMargin(margin)}`}
    >
      <bdi dir="ltr" className="sj-margin__value">
        ± {formatMargin(margin)}
      </bdi>
    </p>
  );
}
