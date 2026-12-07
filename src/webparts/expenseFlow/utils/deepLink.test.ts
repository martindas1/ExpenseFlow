import { buildDeepLink, readDeepLink } from './deepLink';

describe('deep link', () => {
  it('reads a valid expense id', () => {
    expect(readDeepLink('?expenseId=12')).toBe(12);
    expect(readDeepLink('?a=1&expenseid=7&b=2')).toBe(7);
  });
  it('ignores anything that is not a positive whole number', () => {
    ['', '?expenseId=', '?expenseId=0', '?expenseId=-3', '?expenseId=abc', '?expenseId=1.5', '?expenseId=12abc', '?expenseId=99999999999', '?other=5']
      .forEach((s) => expect(readDeepLink(s)).toBeUndefined());
  });
  it('builds a link from the page address, replacing any query or hash', () => {
    expect(buildDeepLink('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx', 5)).toBe('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx?expenseId=5');
    expect(buildDeepLink('https://x/p.aspx?expenseId=1&debug=true#top', 9)).toBe('https://x/p.aspx?expenseId=9');
  });
});
