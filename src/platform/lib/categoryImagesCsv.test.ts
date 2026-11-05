import { describe, expect, it } from 'vitest';
import { matchCategoryImages, normaliseName, type CategoryRef } from './categoryImagesCsv';

const cats: CategoryRef[] = [
  { id: 'a', name_ar: 'تاريخ', image_url: null },
  { id: 'b', name_ar: 'كرة قدم', image_url: 'https://x.com/old.png' },
  { id: 'c', name_ar: 'أفلام', image_url: 'https://x.com/same.png' },
  { id: 'd', name_ar: 'عامة', image_url: null },
  { id: 'e', name_ar: 'عامة', image_url: null },
];

const csv = (...lines: string[]) => ['section,url', ...lines].join('\n');

describe('normaliseName', () => {
  it('ignores spacing, tatweel, harakat and common spelling variants', () => {
    expect(normaliseName('  كـرة   قَدَم ')).toBe(normaliseName('كرة قدم'));
    expect(normaliseName('افلام')).toBe(normaliseName('أفلام'));
    expect(normaliseName('عامه')).toBe(normaliseName('عامة'));
    expect(normaliseName('Movies')).toBe(normaliseName('movies'));
  });
});

describe('matchCategoryImages', () => {
  it('gives each named category its link', () => {
    const r = matchCategoryImages(
      csv('تاريخ,https://x.com/h.png', 'كرة قدم,https://x.com/f.png'),
      cats,
    );
    expect(r.matches.map((m) => [m.categories[0]?.id, m.url])).toEqual([
      ['a', 'https://x.com/h.png'],
      ['b', 'https://x.com/f.png'],
    ]);
    expect(r.unmatched).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('matches loosely written names', () => {
    const r = matchCategoryImages(csv('افلام,https://x.com/m.png'), cats);
    expect(r.matches[0]?.categories[0]?.id).toBe('c');
  });

  it('flags a link that is already the picture', () => {
    const r = matchCategoryImages(csv('أفلام,https://x.com/same.png'), cats);
    expect(r.matches[0]?.unchanged).toBe(true);
  });

  it('applies to every category sharing the name', () => {
    const r = matchCategoryImages(csv('عامة,https://x.com/g.png'), cats);
    expect(r.matches[0]?.categories.map((c) => c.id)).toEqual(['d', 'e']);
  });

  it('lists names with no category', () => {
    const r = matchCategoryImages(csv('سيارات,https://x.com/c.png'), cats);
    expect(r.matches).toEqual([]);
    expect(r.unmatched).toEqual([{ line: 2, name: 'سيارات', message: 'ما فيه فئة بهذا الاسم' }]);
  });

  it('refuses empty, http and malformed links', () => {
    const r = matchCategoryImages(
      csv('تاريخ,', 'تاريخ,http://x.com/h.png', 'تاريخ,not a link'),
      cats,
    );
    expect(r.matches).toEqual([]);
    expect(r.problems.map((p) => p.line)).toEqual([2, 3, 4]);
  });

  it('keeps the last row when a category is named twice', () => {
    const r = matchCategoryImages(
      csv('تاريخ,https://x.com/1.png', 'كرة قدم,https://x.com/f.png', 'تاريخ,https://x.com/2.png'),
      cats,
    );
    expect(r.matches.map((m) => m.url)).toEqual(['https://x.com/f.png', 'https://x.com/2.png']);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]?.line).toBe(2);
  });

  it('accepts Arabic headers', () => {
    const r = matchCategoryImages('الفئة,الرابط\nتاريخ,https://x.com/h.png', cats);
    expect(r.matches).toHaveLength(1);
  });

  it('says what is missing when the columns are wrong', () => {
    const r = matchCategoryImages('name,picture_link\nتاريخ,https://x.com/h.png', cats);
    expect(r.matches).toEqual([]);
    expect(r.problems[0]?.message).toContain('section');
  });
});
