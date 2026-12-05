/** Pure helpers for paging a list on screen. Pages are numbered from 1. */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}

/** Keeps a page number inside 1..last (for example after the list gets shorter). */
export function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), pageCount(total, pageSize));
}

export interface IPageSlice<T> { rows: T[]; page: number; pages: number; from: number; to: number; total: number; }

export function pageSlice<T>(all: ReadonlyArray<T>, page: number, pageSize: number): IPageSlice<T> {
  const p = clampPage(page, all.length, pageSize);
  const start = (p - 1) * pageSize;
  const rows = all.slice(start, start + pageSize);
  return { rows, page: p, pages: pageCount(all.length, pageSize), from: all.length === 0 ? 0 : start + 1, to: start + rows.length, total: all.length };
}
