import { describe, expect, it } from 'vitest';
import {
  GULF,
  cleanPhone,
  phoneCountries,
  searchCountries,
  showPhone,
  splitPhone,
} from './phone';

describe('a mobile number as typed', () => {
  it('takes every way a Saudi number is written', () => {
    for (const typed of [
      '0501234567',
      '501234567',
      '966501234567',
      '+966501234567',
      '00966501234567',
      '050 123 4567',
      '050-123-4567',
      '(050) 123.4567',
      '٠٥٠١٢٣٤٥٦٧',
      '۰۵۰۱۲۳۴۵۶۷',
    ]) {
      expect(cleanPhone(typed), typed).toBe('+966501234567');
    }
  });

  it('uses the country chosen in the picker', () => {
    expect(cleanPhone('0501234567', 'AE')).toBe('+971501234567');
    expect(cleanPhone('501234567', 'AE')).toBe('+971501234567');
    expect(cleanPhone('50123456', 'KW')).toBe('+96550123456');
    expect(cleanPhone('33123456', 'QA')).toBe('+97433123456');
    expect(cleanPhone('36123456', 'BH')).toBe('+97336123456');
    expect(cleanPhone('٩٢١٢٣٤٥٦', 'OM')).toBe('+96892123456');
    expect(cleanPhone('96550123456', 'KW')).toBe('+96550123456');
  });

  it('takes a number from outside the Gulf', () => {
    expect(cleanPhone('01001234567', 'EG')).toBe('+201001234567');
    expect(cleanPhone('07911123456', 'GB')).toBe('+447911123456');
    expect(cleanPhone('4155550123', 'US')).toBe('+14155550123');
    expect(cleanPhone('0791234567', 'JO')).toBe('+962791234567');
  });

  it('lets a number typed in full name its own country', () => {
    expect(cleanPhone('+971501234567', 'SA')).toBe('+971501234567');
    expect(cleanPhone('0096550123456', 'SA')).toBe('+96550123456');
    expect(cleanPhone('+201001234567', 'SA')).toBe('+201001234567');
  });

  it('refuses what a message cannot be sent to', () => {
    for (const [typed, country] of [
      ['', 'SA'],
      ['   ', 'SA'],
      ['12345', 'SA'],
      ['0112345678', 'SA'], // a Riyadh landline
      ['+966112345678', 'SA'],
      ['05012345', 'SA'], // too short
      ['050123456789', 'SA'], // too long
      ['abc0501234567', 'SA'],
      ['0501234567 or 0551234567', 'SA'],
      ['0501234567', 'KW'], // a Saudi number under Kuwait
      ['22123456', 'KW'], // a Kuwait landline
      ['501234567', 'QA'], // one digit too many
      ['123', 'EG'],
      ['+999123456789', 'SA'], // no such country
    ] as const) {
      expect(cleanPhone(typed, country), `${typed} (${country})`).toBeNull();
    }
  });

  it('opens a stored number back into the picker and the field', () => {
    expect(splitPhone('+966501234567')).toEqual({ country: 'SA', national: '0501234567' });
    expect(splitPhone('+971501234567')).toEqual({ country: 'AE', national: '0501234567' });
    expect(splitPhone('+96550123456')).toEqual({ country: 'KW', national: '50123456' });
    expect(splitPhone('+201001234567')).toEqual({ country: 'EG', national: '1001234567' });
    expect(splitPhone(null)).toBeNull();
  });

  it('survives the round trip', () => {
    for (const stored of [
      '+966512345678',
      '+971512345678',
      '+96551234567',
      '+97451234567',
      '+97351234567',
      '+96891234567',
      '+201001234567',
      '+447911123456',
    ]) {
      const back = splitPhone(stored)!;
      expect(cleanPhone(back.national, back.country), stored).toBe(stored);
    }
  });

  it('shows a stored number with its country code', () => {
    expect(showPhone('+966501234567')).toBe('+966 501234567');
    expect(showPhone('+96550123456')).toBe('+965 50123456');
    expect(showPhone(null)).toBe('');
  });
});

describe('the country list', () => {
  const all = phoneCountries();

  it('starts with the Gulf, السعودية first', () => {
    expect(all.slice(0, 6).map((c) => c.id)).toEqual([...GULF]);
    expect(all[0]).toMatchObject({ id: 'SA', code: '966', name: 'السعودية' });
  });

  it('then lists every other country once, by Arabic name', () => {
    const rest = all.slice(6);
    expect(all.length).toBeGreaterThan(200);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    const sorted = [...rest].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    expect(rest.map((c) => c.id)).toEqual(sorted.map((c) => c.id));
    expect(rest.every((c) => c.name && c.code)).toBe(true);
  });

  it('is searched by Arabic name, English name, code or ISO id', () => {
    expect(searchCountries('مصر').map((c) => c.id)).toContain('EG');
    expect(searchCountries('egy').map((c) => c.id)).toContain('EG');
    expect(searchCountries('+20').map((c) => c.id)).toContain('EG');
    expect(searchCountries('٩٦٦')[0]?.id).toBe('SA');
    expect(searchCountries('kw').map((c) => c.id)).toContain('KW');
    expect(searchCountries('')).toHaveLength(all.length);
    expect(searchCountries('zzzz')).toHaveLength(0);
  });
});
