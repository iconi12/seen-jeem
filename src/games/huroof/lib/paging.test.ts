import { describe, expect, it } from 'vitest';
import { HOST_PAGE_SIZE, clampPage, needsFetch, pageCount, pageSlice } from './paging';

const list = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('pageCount', () => {
  it('counts whole pages', () => {
    expect(pageCount(10)).toBe(1);
    expect(pageCount(20)).toBe(2);
    expect(pageCount(11)).toBe(2);
  });

  it('calls an empty list one page, not zero', () => {
    // Zero would render «صفحة ١ من ٠», and the screen still exists.
    expect(pageCount(0)).toBe(1);
  });

  it('does not divide by zero on a nonsense page size', () => {
    expect(pageCount(30, 0)).toBe(1);
  });
});

describe('pageSlice', () => {
  it('gives exactly one page', () => {
    expect(pageSlice(list(25), 0)).toHaveLength(10);
    expect(pageSlice(list(25), 1)).toEqual(list(20).slice(10));
  });

  it('gives the short last page', () => {
    expect(pageSlice(list(25), 2)).toHaveLength(5);
  });

  it('gives nothing for a page past the end, rather than throwing', () => {
    expect(pageSlice(list(10), 5)).toEqual([]);
    expect(pageSlice(list(10), -1)).toEqual([]);
  });
});

describe('clampPage', () => {
  it('keeps a page inside the list', () => {
    expect(clampPage(5, 20)).toBe(1);
    expect(clampPage(-3, 20)).toBe(0);
    expect(clampPage(1, 20)).toBe(1);
  });

  it('lands on page zero when there is nothing', () => {
    expect(clampPage(4, 0)).toBe(0);
  });
});

describe('needsFetch', () => {
  it('is false for a page already loaded', () => {
    // The case that matters: flicking back and forth between pages must not
    // cost a request, and must not mark another ten questions as shown.
    expect(needsFetch(20, 0)).toBe(false);
    expect(needsFetch(20, 1)).toBe(false);
  });

  it('is true for the page just past the end', () => {
    expect(needsFetch(20, 2)).toBe(true);
    expect(needsFetch(10, 1)).toBe(true);
  });

  it('is true when nothing has been loaded at all', () => {
    expect(needsFetch(0, 0)).toBe(true);
  });

  it('treats a part-full last page as loaded', () => {
    // Five questions is still page zero; asking the server again would
    // return the same short list.
    expect(needsFetch(5, 0)).toBe(false);
    expect(needsFetch(5, 1)).toBe(true);
  });
});

describe('the page size', () => {
  it('matches the ten the server deals', () => {
    expect(HOST_PAGE_SIZE).toBe(10);
  });
});
