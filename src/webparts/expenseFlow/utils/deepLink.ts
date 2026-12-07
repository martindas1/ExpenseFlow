/** Deep link: the page URL plus ?expenseId=<id>. Opening it shows that expense as a popup. */
export const DEEP_LINK_PARAM = 'expenseId';

/** Reads the expense id from a query string ("?expenseId=12"). Anything that is not a positive whole number is ignored. */
export function readDeepLink(search: string): number | undefined {
  const m = /[?&]expenseId=([^&#]*)/i.exec(search || '');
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

/** Removes the parameter from the address bar (no reload), so refreshing the page does not reopen the popup. */
export function clearDeepLink(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(DEEP_LINK_PARAM)) { return; }
    url.searchParams.delete(DEEP_LINK_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* the address bar is cosmetic; never block the popup */ }
}
