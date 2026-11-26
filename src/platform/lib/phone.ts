import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
  type PhoneNumber,
} from 'libphonenumber-js/min';

/**
 * A mobile number, as a person types it → one stored form.
 *
 * Stored as +9665XXXXXXXX (E.164) so a message can be sent to it later
 * without guessing what «0501234567» meant. The number is NOT verified:
 * nothing here proves the person owns it, only that it is shaped like a
 * number of the chosen country. public.clean_phone() in the database
 * checks the stored form again, and is the one that decides what is kept.
 *
 * Every country is offered — the Gulf first, then the rest by name. The
 * country comes from the picker beside the field; the person types the
 * number the way they write it at home — with or without the leading 0,
 * with spaces, in Arabic digits. A number typed in full (+9715…,
 * 009715…) names its own country and wins over the picker.
 *
 * How strict: a Gulf number must be a MOBILE number (these are the people
 * the messages are for, and a landline cannot take one). Any other
 * country only has to be a possible length for that country.
 */

export type PhoneCountryId = CountryCode;

export interface PhoneCountry {
  /** ISO code — also the name of its flag. */
  id: PhoneCountryId;
  /** Calling code, digits only. */
  code: string;
  /** In Arabic. */
  name: string;
  /** In English, for the search box only. */
  nameEn: string;
}

/** السعودية first, then its neighbours. */
export const GULF: readonly PhoneCountryId[] = ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'];
export const DEFAULT_PHONE_COUNTRY: PhoneCountryId = 'SA';

/** National mobile number per Gulf calling code, without a leading 0. */
const GULF_MOBILE: Record<string, RegExp> = {
  '966': /^5\d{8}$/,
  '971': /^5\d{8}$/,
  '965': /^[3-9]\d{7}$/,
  '974': /^[3-9]\d{7}$/,
  '973': /^[3-9]\d{7}$/,
  '968': /^[3-9]\d{7}$/,
};

/** Written with a leading 0 at home. */
const LEADING_ZERO = new Set(['966', '971']);

/** Short names where the full one is a mouthful in a list. */
const NAME_AR: Partial<Record<PhoneCountryId, string>> = {
  SA: 'السعودية',
  AE: 'الإمارات',
  OM: 'عُمان',
};

let cached: PhoneCountry[] | null = null;

/** Every country: the Gulf first, then alphabetically by Arabic name. */
export function phoneCountries(): readonly PhoneCountry[] {
  if (cached) return cached;
  let ar: Intl.DisplayNames | null = null;
  let en: Intl.DisplayNames | null = null;
  try {
    ar = new Intl.DisplayNames(['ar'], { type: 'region' });
    en = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    /* a browser without it lists the ISO codes */
  }
  const all: PhoneCountry[] = getCountries().map((id) => ({
    id,
    code: getCountryCallingCode(id),
    name: NAME_AR[id] ?? ar?.of(id) ?? id,
    nameEn: en?.of(id) ?? id,
  }));
  const gulf = GULF.map((id) => all.find((c) => c.id === id)!);
  const rest = all
    .filter((c) => !GULF.includes(c.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  cached = [...gulf, ...rest];
  return cached;
}

export function phoneCountry(id: PhoneCountryId): PhoneCountry {
  const all = phoneCountries();
  return all.find((c) => c.id === id) ?? all[0]!;
}

/** What the search box matches: Arabic or English name, the code, the ISO id. */
export function searchCountries(query: string): readonly PhoneCountry[] {
  const q = latinDigits(query).trim().toLowerCase().replace(/^\+|^00/, '');
  const all = phoneCountries();
  if (!q) return all;
  return all.filter(
    (c) =>
      c.name.includes(q) ||
      c.nameEn.toLowerCase().includes(q) ||
      c.code.startsWith(q) ||
      c.id.toLowerCase() === q,
  );
}

/** What to show in the empty field for a country. */
export function phoneExample(id: PhoneCountryId): string {
  const code = getCountryCallingCode(id);
  if (LEADING_ZERO.has(code)) return '05XXXXXXXX';
  if (GULF_MOBILE[code]) return 'XXXXXXXX';
  return 'رقم الجوال';
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function latinDigits(s: string): string {
  let out = '';
  for (const ch of s) {
    const a = ARABIC_DIGITS.indexOf(ch);
    const p = PERSIAN_DIGITS.indexOf(ch);
    out += a >= 0 ? String(a) : p >= 0 ? String(p) : ch;
  }
  return out;
}

function usable(p: PhoneNumber | undefined): p is PhoneNumber {
  if (!p || !p.isPossible()) return false;
  const gulf = GULF_MOBILE[p.countryCallingCode];
  return gulf ? gulf.test(p.nationalNumber) : true;
}

/** The stored form, or null when it is not a usable number. */
export function cleanPhone(
  raw: string,
  country: PhoneCountryId = DEFAULT_PHONE_COUNTRY,
): string | null {
  let v = latinDigits(raw).replace(/[\s\-().]/g, '');
  if (v.startsWith('00')) v = `+${v.slice(2)}`;
  // Digits only, with at most a leading +: «0501234567 or 055…» is not a number.
  if (!/^\+?\d+$/.test(v)) return null;

  // Typed in full: the number says which country it is.
  if (v.startsWith('+')) {
    const p = parsePhoneNumberFromString(v);
    return usable(p) ? p.number : null;
  }

  const national = parsePhoneNumberFromString(v, country);
  if (usable(national)) return national.number;

  // The country's code typed without the +, as in «966501234567».
  if (v.startsWith(getCountryCallingCode(country))) {
    const full = parsePhoneNumberFromString(`+${v}`);
    if (usable(full)) return full.number;
  }
  return null;
}

/** A stored number back into the picker's country and the field's text. */
export function splitPhone(
  stored: string | null | undefined,
): { country: PhoneCountryId; national: string } | null {
  if (!stored) return null;
  const p = parsePhoneNumberFromString(stored);
  if (!p) return null;
  const country =
    p.country ?? phoneCountries().find((c) => c.code === p.countryCallingCode)?.id;
  if (!country) return null;
  // Shown the way it is written at home: 05… where a leading 0 is used.
  const national = LEADING_ZERO.has(p.countryCallingCode)
    ? `0${p.nationalNumber}`
    : p.nationalNumber;
  return { country, national };
}

/** How a stored number is shown back: «+966 501234567». */
export function showPhone(stored: string | null | undefined): string {
  if (!stored) return '';
  const p = parsePhoneNumberFromString(stored);
  return p ? `+${p.countryCallingCode} ${p.nationalNumber}` : stored;
}
