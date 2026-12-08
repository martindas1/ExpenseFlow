/**
 * Deep link: the page URL plus ?ExpenseID=<value>, the same name and the same value as the ExpenseID column, which is the expense
 * number (EXP-2026-0018). A plain id (?ExpenseID=18) opens too. Matching of the name ignores case, so older ?expenseId= links keep working.
 */
export const DEEP_LINK_PARAM = 'ExpenseID';

/** The value after ?ExpenseID=: an expense number (EXP-2026-0018, upper-cased) or a positive whole id. Anything else is ignored. */
export function readDeepLink(search: string): string | undefined {
  const m = /[?&]ExpenseID=([^&#]*)/i.exec(search || '');
  if (!m) { return undefined; }
  let raw: string;
  try { raw = decodeURIComponent(m[1]).trim(); } catch { return undefined; }
  if (/^EXP-\d{4}-\d{1,9}$/i.test(raw)) { return raw.toUpperCase(); }
  if (/^\d{1,9}$/.test(raw) && parseInt(raw, 10) > 0) { return String(parseInt(raw, 10)); }
  return undefined;
}

/** The link to put in an email, Teams message or notification. Pass the expense number (or id). */
export function buildDeepLink(pageUrl: string, expenseKey: string | number): string {
  const base = pageUrl.split('#')[0].split('?')[0];
  return base + '?' + DEEP_LINK_PARAM + '=' + encodeURIComponent(String(expenseKey));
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
