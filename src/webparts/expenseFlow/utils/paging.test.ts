import { clampPage, pageCount, pageSlice } from './paging';

describe('paging', () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  it('counts pages, with at least one', () => {
    expect(pageCount(0, 5)).toBe(1);
    expect(pageCount(5, 5)).toBe(1);
    expect(pageCount(6, 5)).toBe(2);
    expect(pageCount(12, 5)).toBe(3);
  });
  it('slices the right rows and reports the range', () => {
    const p1 = pageSlice(items, 1, 5);
    expect(p1.rows).toEqual([1, 2, 3, 4, 5]);
    expect([p1.from, p1.to, p1.total, p1.pages]).toEqual([1, 5, 12, 3]);
    const p3 = pageSlice(items, 3, 5);
    expect(p3.rows).toEqual([11, 12]);
    expect([p3.from, p3.to]).toEqual([11, 12]);
  });
  it('clamps a page that no longer exists (the list got shorter)', () => {
    expect(clampPage(9, 12, 5)).toBe(3);
    expect(clampPage(0, 12, 5)).toBe(1);
    expect(pageSlice(items.slice(0, 3), 4, 5).page).toBe(1);
  });
  it('handles an empty list', () => {
    const e = pageSlice([], 1, 5);
    expect(e.rows).toEqual([]);
    expect([e.from, e.to, e.pages]).toEqual([0, 0, 1]);
  });
});
