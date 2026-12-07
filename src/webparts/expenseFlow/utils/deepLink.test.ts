import { buildDeepLink, readDeepLink } from './deepLink';

describe('deep link', () => {
  it('reads a valid expense id, in any letter case', () => {
    expect(readDeepLink('?ExpenseID=12')).toBe(12);
    expect(readDeepLink('?a=1&expenseid=7&b=2')).toBe(7);
    expect(readDeepLink('?expenseId=5')).toBe(5);
  });
  it('ignores anything that is not a positive whole number', () => {
    ['', '?ExpenseID=', '?ExpenseID=0', '?ExpenseID=-3', '?ExpenseID=abc', '?ExpenseID=1.5', '?ExpenseID=12abc', '?ExpenseID=99999999999', '?other=5']
      .forEach((s) => expect(readDeepLink(s)).toBeUndefined());
  });
  it('builds a link from the page address, replacing any query or hash', () => {
    expect(buildDeepLink('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx', 5)).toBe('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx?ExpenseID=5');
    expect(buildDeepLink('https://x/p.aspx?ExpenseID=1&debug=true#top', 9)).toBe('https://x/p.aspx?ExpenseID=9');
  });
});
