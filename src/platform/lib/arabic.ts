const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

/**
 * Converts Latin digits in a value to Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩).
 * Non-digit characters pass through untouched.
 */
export function ar(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)] as string);
}
