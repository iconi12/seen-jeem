import { describe, expect, it } from 'vitest';
import { matchCategoryBriefs, type BriefRef } from './categoryBriefsCsv';

const cats: BriefRef[] = [
  { id: 'a', name_ar: 'تاريخ', image_url: null, description_ar: null },
  { id: 'b', name_ar: 'كرة قدم', image_url: null, description_ar: 'يحتوي على أسئلة كرة' },
];
const csv = (...lines: string[]) => ['section,brief', ...lines].join('\n');

describe('matchCategoryBriefs', () => {
  it('gives each named category its brief, spacing tidied', () => {
    const r = matchCategoryBriefs(csv('تاريخ,يحتوي على   أسئلة تاريخية'), cats);
    expect(r.matches.map((m) => [m.categories[0]?.id, m.brief])).toEqual([
      ['a', 'يحتوي على أسئلة تاريخية'],
    ]);
  });

  it('flags a brief that is already there', () => {
    const r = matchCategoryBriefs(csv('كرة قدم,يحتوي على أسئلة كرة'), cats);
    expect(r.matches[0]?.unchanged).toBe(true);
  });

  it('keeps commas inside a quoted brief', () => {
    const r = matchCategoryBriefs(csv('تاريخ,"أسئلة عن الدول، والحروب، والممالك"'), cats);
    expect(r.matches[0]?.brief).toBe('أسئلة عن الدول، والحروب، والممالك');
  });

  it('lists unknown names, empty and over-long briefs', () => {
    const r = matchCategoryBriefs(
      csv('سيارات,عن السيارات', 'تاريخ,', `تاريخ,${'ا'.repeat(301)}`),
      cats,
    );
    expect(r.matches).toEqual([]);
    expect(r.unmatched.map((u) => u.name)).toEqual(['سيارات']);
    expect(r.problems.map((p) => p.line)).toEqual([3, 4]);
  });

  it('accepts Arabic headers and says what is missing otherwise', () => {
    expect(matchCategoryBriefs('الفئة,النبذة\nتاريخ,عن التاريخ', cats).matches).toHaveLength(1);
    expect(matchCategoryBriefs('name,text\nتاريخ,x', cats).problems[0]?.message).toContain('brief');
  });
});
