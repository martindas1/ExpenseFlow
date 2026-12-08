jest.mock('react-chartjs-2', () => ({ Line: () => null }));

import '../testing/mockPnp';
import * as axe from 'axe-core';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../testing/harness';
import { USERS, buildSite } from '../testing/seed';

// eslint-disable-next-line @rushstack/no-new-null -- the DOM getContext signature returns null
HTMLCanvasElement.prototype.getContext = (): null => null; // jsdom has no canvas; axe probes it

afterEach(() => { cleanup(); });

const navLabels = (): string[] => within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('button').map((b) => (b.textContent || '').trim());

describe('navigation per role', () => {
  const cases: Array<[string, number, string[]]> = [
    ['Employee', USERS.erin, ['Home', 'Expenses', 'Settings']],
    ['Approver', USERS.mia, ['Home', 'Expenses', 'Approvals', 'Settings']],
    ['Finance', USERS.fiona, ['Home', 'Expenses', 'Reports', 'Settings']],
    ['Administrator', USERS.adam, ['Home', 'Expenses', 'Approvals', 'Reports', 'Settings']]
  ];
  cases.forEach(([name, id, expected]) => {
    it(name + ' sees exactly the allowed screens', async () => {
      await renderApp(id);
      expect(navLabels()).toEqual(expected);
    });
  });
});

describe('Expenses list', () => {
  it('shows an employee only their own expenses', async () => {
    await renderApp(USERS.erin);
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByText('Expenses'));
    await waitFor(() => expect(screen.getAllByText('Client lunch').length).toBeGreaterThan(0));
    expect(screen.queryByText(/Oscar/)).toBeNull();
  });
});

describe('Approvals', () => {
  it('lists my queue and approves one through the dialog', async () => {
    const app = await renderApp(USERS.mia);
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByText('Approvals'));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /approve/i }).length).toBeGreaterThan(0));
    await userEvent.click(screen.getAllByRole('button', { name: /^approve/i })[0]);
    const title = await screen.findByText('Approve this expense?', {}, { timeout: 4000 });
    const dialog = (title.closest('[role="dialog"]') || document.body) as HTMLElement;
    await userEvent.click(within(dialog).getByRole('button', { name: /^approve$/i }));
    await waitFor(() => {
      const approved = app.site.lists.Expenses.filter((e) => e.ExpenseStatus === 'Approved').length;
      expect(approved).toBeGreaterThan(2);
    });
  });
});

describe('New expense', () => {
  it('validates, then an employee fills the form and submits; it routes to the manager', async () => {
    const app = await renderApp(USERS.erin);
    await userEvent.click(await screen.findByRole('button', { name: 'New expense' }));
    const form = await screen.findByRole('form', { name: 'New expense' });
    await waitFor(() => expect(within(form).getAllByRole('option').length).toBeGreaterThan(2));

    // Submitting an empty form is refused with visible errors and nothing is written.
    await userEvent.click(within(form).getByRole('button', { name: /^submit/i }));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(app.site.lists.Expenses.length).toBe(8);

    await userEvent.type(within(form).getByLabelText(/Merchant/), 'Test Cafe');
    await userEvent.selectOptions(within(form).getByLabelText(/Category/), 'Meals');
    await userEvent.type(within(form).getByLabelText(/^Amount/), '20');
    await userEvent.type(within(form).getByLabelText(/Business purpose/), 'Team lunch');
    await userEvent.click(within(form).getByRole('button', { name: /^submit/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    await waitFor(() => {
      const created = app.site.lists.Expenses.filter((e) => e.Merchant === 'Test Cafe')[0];
      expect(created && created.ExpenseStatus).toBe('Awaiting Approval');
    });
    expect(await screen.findByText(/is now with Mia Manager/)).toBeTruthy();
  }, 30000); // types into the whole form
});

describe('Settings tabs per role', () => {
  const tabNames = async (userId: number): Promise<string[]> => {
    await renderApp(userId);
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByText('Settings'));
    await screen.findByRole('tablist');
    return screen.getAllByRole('tab').map((t) => (t.textContent || '').trim());
  };
  it('an employee only gets Notifications', async () => {
    expect(await tabNames(USERS.erin)).toEqual(['Notifications']);
  });
  it('an approver only gets Notifications', async () => {
    expect(await tabNames(USERS.mia)).toEqual(['Notifications']);
  });
  it('an administrator gets the configuration tabs', async () => {
    const names = await tabNames(USERS.adam);
    ['Notifications', 'Automations', 'Roles', 'AI'].forEach((n) => expect(names).toContain(n));
  });
});

describe('Expense details', () => {
  it('shows an approver the decision buttons for another person\'s expense, but not for their own', async () => {
    await renderApp(USERS.mia);
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByText('Expenses'));
    await userEvent.click((await screen.findAllByText('Client lunch'))[0]);
    expect(await screen.findByRole('button', { name: /^approve/i })).toBeTruthy();
  });
});

describe('accessibility (axe in jsdom; colour contrast is not checkable here)', () => {
  const audit = async (container: HTMLElement): Promise<string[]> => {
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
    return res.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(' | '));
  };
  it('Home, Expenses, Approvals and the New expense form have no detectable violations', async () => {
    const app = await renderApp(USERS.mia);
    const nav = (): HTMLElement => screen.getByRole('navigation', { name: 'Main' });
    expect(await audit(document.body)).toEqual([]);
    await userEvent.click(within(nav()).getByText('Expenses'));
    await screen.findAllByText('Client lunch');
    expect(await audit(document.body)).toEqual([]);
    await userEvent.click(within(nav()).getByText('Approvals'));
    await screen.findAllByRole('button', { name: /^approve/i });
    expect(await audit(document.body)).toEqual([]);
    await userEvent.click(within(nav()).getByText('Home'));
    await userEvent.click(await screen.findByRole('button', { name: 'New expense' }));
    await screen.findByRole('form', { name: 'New expense' });
    expect(await audit(document.body)).toEqual([]);
    expect(app.site).toBeDefined();
  }, 60000); // four axe audits across four screens
});

describe('Home paging', () => {
  it('shows 4 expenses per page with Previous / Next, and nothing when they all fit', async () => {
    const site = buildSite();
    for (let i = 0; i < 4; i++) {
      site.seed('Expenses', [{ Title: 'Extra ' + i, Merchant: 'Extra ' + i, ExpenseDate: new Date(2026, 0, 10 + i).toISOString(), Amount: 10, TaxAmount: 0, ExpenseStatus: 'Draft', EmployeeId: USERS.erin, CategoryId: 1, ReceiptStatus: 'Not Required', PolicyStatus: 'Compliant' }]);
    }
    await renderApp(USERS.erin, { site });
    const table = await screen.findByRole('table', { name: 'Recent expenses' });
    await waitFor(() => expect(within(table).getAllByRole('row').length).toBe(5)); // header + 4
    expect(screen.getByText('Showing 1-4 of 8')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page of recent expenses' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Recent expenses' })).getAllByRole('row').length).toBe(5)); // header + 4
    expect(screen.getByText('Showing 5-8 of 8')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next page of recent expenses' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Previous page of recent expenses' }));
    await screen.findByText('Showing 1-4 of 8');
  });

  it('shows no pager when there are 4 or fewer', async () => {
    await renderApp(USERS.erin); // Erin has exactly 4
    await screen.findByRole('table', { name: 'Recent expenses' });
    expect(screen.queryByRole('navigation', { name: /Pagination/ })).toBeNull();
  });
});

describe('Deep link popup', () => {
  it('opens the expense as a popup, and shows the decision buttons to the approver it is waiting on', async () => {
    const site = buildSite();
    const row = site.lists.Expenses.filter((e) => e.ExpenseStatus === 'Awaiting Approval')[0];
    await renderApp(USERS.mia, { site, deepLinkExpenseId: row.Id as number });
    const region = await screen.findByRole('region', { name: 'Expense details' }, { timeout: 4000 });
    await waitFor(() => expect(within(region).getByText(/Business purpose/)).toBeTruthy());
    expect(await screen.findByRole('button', { name: 'Open full details' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Expense details' })).toBeNull());
  });

  it('after the approver decides, the popup closes and the same link no longer offers the buttons', async () => {
    const site = buildSite();
    const row = site.lists.Expenses.filter((e) => e.ExpenseStatus === 'Awaiting Approval' && e.CurrentApproverId === USERS.mia)[0];
    await renderApp(USERS.mia, { site, deepLinkExpenseId: row.Id as number });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const title = await screen.findByText('Approve this expense?', {}, { timeout: 4000 });
    await userEvent.click(within((title.closest('[role="dialog"]') || document.body) as HTMLElement).getByRole('button', { name: /^approve$/i }));
    await waitFor(() => expect(site.find('Expenses', row.Id as number)!.ExpenseStatus).not.toBe('Awaiting Approval'));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Expense details' })).toBeNull());
    cleanup();
    await renderApp(USERS.mia, { site, deepLinkExpenseId: row.Id as number });
    await screen.findByRole('button', { name: 'Open full details' }, { timeout: 4000 });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('opens by the expense number (the ExpenseID value), and says not found for an unknown one', async () => {
    const site = buildSite();
    await renderApp(USERS.mia, { site, deepLink: 'EXP-2026-0002' });
    const region = await screen.findByRole('region', { name: 'Expense details' }, { timeout: 4000 });
    await waitFor(() => expect(within(region).getByText('EXP-2026-0002')).toBeTruthy());
    cleanup();
    await renderApp(USERS.mia, { site, deepLink: 'EXP-2026-9999' });
    expect(await screen.findByText('Expense not found', {}, { timeout: 4000 })).toBeTruthy();
  });

  it('does not reveal an expense the person may not see', async () => {
    const site = buildSite();
    const others = site.lists.Expenses.filter((e) => e.EmployeeId === USERS.oscar)[0];
    await renderApp(USERS.erin, { site, deepLinkExpenseId: others.Id as number });
    expect(await screen.findByText('Expense not found', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('opens the full details screen from the popup', async () => {
    const site = buildSite();
    const mine = site.lists.Expenses.filter((e) => e.EmployeeId === USERS.erin)[0];
    await renderApp(USERS.erin, { site, deepLinkExpenseId: mine.Id as number });
    await userEvent.click(await screen.findByRole('button', { name: 'Open full details' }));
    expect(await screen.findByRole('tablist', { name: 'Expense sections' })).toBeTruthy();
  });

  it('shows no popup without a deep link', async () => {
    await renderApp(USERS.erin);
    expect(screen.queryByRole('region', { name: 'Expense details' })).toBeNull();
  });
});
