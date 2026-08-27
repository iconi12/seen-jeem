const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

/**
 * Converts Latin digits in a value to Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩).
 * Non-digit characters pass through untouched.
 */
export function ar(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)] as string);
}

/**
 * The Arabic-Indic zero, ٠ (U+0660), is drawn as a small centred dot — the
 * same glyph as the middle dot · (U+00B7). Put one next to a number and the
 * reader sees a digit nobody typed: «٦ فئات · ٣ مستويات» reads as
 * «٦ فئات ٣٠ مستويات».
 *
 * This has now shipped twice — once to the games picker, once to the
 * dashboard — so the pattern lives here and is asserted repo-wide by
 * src/platform/lib/copy.test.ts.
 */
export const DOT_NEAR_DIGIT = /[٠-٩][\s]*[·•‧∙]|[·•‧∙][\s]*[٠-٩]/u;

/** True when a dot separator sits close enough to be read as ٠. */
export function hasDotNearDigit(text: string): boolean {
  return DOT_NEAR_DIGIT.test(text);
}
