import { buildDeepLink, readDeepLink } from './deepLink';

describe('deep link', () => {
  it('reads an expense number or a plain id, in any letter case', () => {
    expect(readDeepLink('?ExpenseID=EXP-2026-0018')).toBe('EXP-2026-0018');
    expect(readDeepLink('?expenseid=exp-2026-0018')).toBe('EXP-2026-0018');
    expect(readDeepLink('?ExpenseID=12')).toBe('12');
    expect(readDeepLink('?a=1&expenseid=7&b=2')).toBe('7');
    expect(readDeepLink('?expenseId=5&CT=1&OR=OWA-NT-Mail')).toBe('5');
  });
  it('ignores anything else', () => {
    ['', '?ExpenseID=', '?ExpenseID=0', '?ExpenseID=-3', '?ExpenseID=abc', '?ExpenseID=1.5', '?ExpenseID=12abc', '?ExpenseID=99999999999',
      "?ExpenseID=EXP-2026-0018'", '?ExpenseID=EXP-26-1', '?ExpenseID=%E0%A4%A', '?other=5']
      .forEach((s) => expect(readDeepLink(s)).toBeUndefined());
  });
  it('builds a link from the page address, replacing any query or hash', () => {
    expect(buildDeepLink('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx', 'EXP-2026-0018')).toBe('https://x.sharepoint.com/sites/a/SitePages/ExpenseFlow.aspx?ExpenseID=EXP-2026-0018');
    expect(buildDeepLink('https://x/p.aspx?ExpenseID=1&debug=true#top', 9)).toBe('https://x/p.aspx?ExpenseID=9');
  });
});
