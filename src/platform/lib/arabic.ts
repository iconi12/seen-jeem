/**
 * Formats a value for display with Western digits (0123456789).
 *
 * The site shows numbers as 1, 2, 3 — not ١، ٢، ٣. Every number on screen
 * goes through here, so this is the one switch. It also NORMALISES: any
 * Arabic-Indic (٠-٩) or Persian (۰-۹) digit already in the text — typed into
 * a question, a package perk, a game description — comes out Western, along
 * with the Arabic percent sign and decimal separator. Text from the database
 * is passed through this as it is loaded, so stored content never has to be
 * rewritten. Everything that is not a digit passes through untouched.
 */
export function ar(value: string | number): string {
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٪/g, '%')
    .replace(/٫/g, '.');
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
