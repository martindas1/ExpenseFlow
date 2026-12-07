/**
 * Deep link: the page URL plus ?ExpenseID=<id>, the same name as the ExpenseID column. Opening it shows that expense as a popup.
 * Matching ignores case, so earlier ?expenseId= links keep working.
 */
export const DEEP_LINK_PARAM = 'ExpenseID';

/** Reads the expense id from a query string ("?ExpenseID=12"). Anything that is not a positive whole number is ignored. */
export function readDeepLink(search: string): number | undefined {
  const m = /[?&]ExpenseID=([^&#]*)/i.exec(search || '');
  if (!m) { return undefined; }
  const raw = decodeURIComponent(m[1]).trim();
  if (!/^\d{1,9}$/.test(raw)) { return undefined; }
  const id = parseInt(raw, 10);
  return id > 0 ? id : undefined;
}

/** The link to put in an email, Teams message or notification. */
export function buildDeepLink(pageUrl: string, expenseId: number): string {
  const base = pageUrl.split('#')[0].split('?')[0];
  return base + '?' + DEEP_LINK_PARAM + '=' + expenseId;
}

/** Removes the parameter (any casing) from the address bar (no reload), so refreshing the page does not reopen the popup. */
export function clearDeepLink(): void {
  try {
    const url = new URL(window.location.href);
    const names: string[] = [];
    url.searchParams.forEach((_value, name) => { if (name.toLowerCase() === DEEP_LINK_PARAM.toLowerCase()) { names.push(name); } });
    if (names.length === 0) { return; }
    names.forEach((n) => url.searchParams.delete(n));
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* the address bar is cosmetic; never block the popup */ }
}
