import { FakeSharePoint } from './fakeSharePoint';

export const USERS = { erin: 1, mia: 2, fiona: 3, frank: 4, adam: 5, oscar: 6 };

const daysAgo = (n: number): string => new Date(Date.now() - n * 86400000).toISOString();

/**
 * A small believable company, in the shape the real lists have (internal column names). Users:
 * Erin (employee), Mia (approver, Erin's and Oscar's manager), Fiona (finance), Frank (finance manager),
 * Adam (administrator), Oscar (another employee).
 */
export function buildSite(): FakeSharePoint {
  const site = new FakeSharePoint();
  site.addUser(USERS.erin, 'Erin Employee');
  site.addUser(USERS.mia, 'Mia Manager');
  site.addUser(USERS.fiona, 'Fiona Finance');
  site.addUser(USERS.frank, 'Frank FinanceManager');
  site.addUser(USERS.adam, 'Adam Admin');
  site.addUser(USERS.oscar, 'Oscar Other');

  site.seed('Expense Departments', [
    { Id: 1, Title: 'Sales', DepartmentCode: 'SAL', IsActive: true, DepartmentHeadId: USERS.mia },
    { Id: 2, Title: 'Engineering', DepartmentCode: 'ENG', IsActive: true, DepartmentHeadId: USERS.adam }
  ]);
  site.seed('Cost Centers', [{ Id: 1, Title: 'CC-100 Sales', CostCenterCode: '100', IsActive: true, DepartmentId: 1 }]);
  site.seed('Expense Categories', [
    { Id: 1, Title: 'Meals', CategoryCode: 'MEA', SortOrder: 1, GLCode: '6100', ReceiptRequiredAbove: 25, PerExpenseLimit: 100, RequiresBusinessPurpose: false, IsActive: true },
    { Id: 2, Title: 'Travel', CategoryCode: 'TRV', SortOrder: 2, GLCode: '6200', ReceiptRequiredAbove: 50, PerExpenseLimit: 2000, RequiresBusinessPurpose: false, IsActive: true },
    { Id: 3, Title: 'Software', CategoryCode: 'SW', SortOrder: 3, GLCode: '6300', ReceiptRequiredAbove: 100, PerExpenseLimit: null, RequiresBusinessPurpose: true, IsActive: true }
  ]);
  site.seed('Employee Profiles', [
    { Id: 1, Title: 'Erin', EmployeeId: USERS.erin, ManagerId: USERS.mia, DepartmentId: 1, DefaultCostCenterId: 1, JobTitle: 'Rep', IsActive: true },
    { Id: 2, Title: 'Oscar', EmployeeId: USERS.oscar, ManagerId: USERS.mia, DepartmentId: 1, DefaultCostCenterId: 1, JobTitle: 'Rep', IsActive: true },
    { Id: 3, Title: 'Mia', EmployeeId: USERS.mia, ManagerId: USERS.frank, DepartmentId: 1, DefaultCostCenterId: 1, JobTitle: 'Lead', IsActive: true },
    { Id: 4, Title: 'Fiona', EmployeeId: USERS.fiona, ManagerId: USERS.frank, DepartmentId: 2, JobTitle: 'Analyst', IsActive: true }
  ]);
  site.seed('Approval Routing', [
    { Title: 'Small', MinAmount: 0, MaxAmount: 500, Level1Approver: 'Direct Manager', Level2Approver: 'None', Level3Approver: 'None', RuleOrder: 1, IsActive: true },
    { Title: 'Large', MinAmount: 500, MaxAmount: null, Level1Approver: 'Direct Manager', Level2Approver: 'Finance Manager', Level3Approver: 'None', RuleOrder: 2, IsActive: true }
  ]);
  site.seed('Policy Rules', [
    { Title: 'Large single expense', RuleType: 'Amount Limit', ThresholdAmount: 1500, ThresholdDays: null, Severity: 'Flag', IsActive: true, Description: '' },
    { Title: 'Never above', RuleType: 'Amount Limit', ThresholdAmount: 9000, ThresholdDays: null, Severity: 'Block', IsActive: true, Description: '' }
  ]);
  site.seed('Expense Roles', [
    { Title: 'Mia - Approver', AssignedUserId: USERS.mia, RoleName: 'Approver', IsActive: true },
    { Title: 'Fiona - Finance', AssignedUserId: USERS.fiona, RoleName: 'Finance', IsActive: true },
    { Title: 'Frank - Finance Manager', AssignedUserId: USERS.frank, RoleName: 'Finance Manager', IsActive: true },
    { Title: 'Adam - Administrator', AssignedUserId: USERS.adam, RoleName: 'Administrator', IsActive: true },
    { Title: 'Oscar - Approver (switched off)', AssignedUserId: USERS.oscar, RoleName: 'Approver', IsActive: false }
  ]);
  site.seed('Expense Settings', [
    { Title: 'DefaultCurrency', SettingValue: 'USD', Description: 'Currency' },
    { Title: 'ReceiptMaxMB', SettingValue: '10', Description: 'Max receipt size' },
    { Title: 'AIEnabled', SettingValue: 'false', Description: 'AI advisor' }
  ]);

  const expense = (over: { [k: string]: unknown }): { [k: string]: unknown } => ({
    Title: 'x', ExpenseNumber: '', Merchant: 'x', ExpenseDate: daysAgo(5), Amount: 10, TaxAmount: 0, ExpenseStatus: 'Draft', CurrentLevel: 0, TotalLevels: 0,
    ReceiptStatus: 'Missing', PolicyStatus: 'Not Checked', PolicyFlags: '', Notes: '', ReturnReason: '', RejectionReason: '', ReceiptWaiverReason: '',
    IsAIAssisted: false, Source: '', DepartmentId: 1, CostCenterId: 1, ...over
  });
  site.seed('Expenses', [
    expense({ Id: 1, Title: 'Taxi', Merchant: 'Taxi', Amount: 30, CategoryId: 2, EmployeeId: USERS.erin }),
    expense({ Id: 2, Title: 'Client lunch', Merchant: 'Client lunch', Amount: 120, CategoryId: 1, EmployeeId: USERS.erin, ManagerId: USERS.mia, ExpenseNumber: 'EXP-2026-0002', ExpenseStatus: 'Awaiting Approval', CurrentLevel: 1, TotalLevels: 1, CurrentApproverId: USERS.mia, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(3) }),
    expense({ Id: 3, Title: 'Conference', Merchant: 'Conference', Amount: 800, CategoryId: 2, EmployeeId: USERS.erin, ManagerId: USERS.mia, ExpenseNumber: 'EXP-2026-0003', ExpenseStatus: 'Approved', CurrentLevel: 2, TotalLevels: 2, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(6), ApprovedDate: daysAgo(2) }),
    expense({ Id: 4, Title: 'Books', Merchant: 'Books', Amount: 60, CategoryId: 3, EmployeeId: USERS.erin, ManagerId: USERS.mia, ExpenseNumber: 'EXP-2026-0004', ExpenseStatus: 'Reimbursed', CurrentLevel: 1, TotalLevels: 1, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(12), ApprovedDate: daysAgo(10), ReimbursedDate: daysAgo(1) }),
    expense({ Id: 5, Title: 'Hotel', Merchant: 'Hotel', Amount: 200, CategoryId: 2, EmployeeId: USERS.oscar, ManagerId: USERS.mia, ExpenseNumber: 'EXP-2026-0005', ExpenseStatus: 'Awaiting Approval', CurrentLevel: 1, TotalLevels: 1, CurrentApproverId: USERS.mia, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(2) }),
    expense({ Id: 6, Title: 'Oscar secret', Merchant: 'Oscar secret', Amount: 15, CategoryId: 1, EmployeeId: USERS.oscar }),
    expense({ Id: 7, Title: 'Mia dinner', Merchant: 'Mia dinner', Amount: 90, CategoryId: 1, EmployeeId: USERS.mia, ManagerId: USERS.frank, ExpenseNumber: 'EXP-2026-0007', ExpenseStatus: 'Awaiting Approval', CurrentLevel: 1, TotalLevels: 1, CurrentApproverId: USERS.frank, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(1) }),
    expense({ Id: 8, Title: 'Fiona laptop bag', Merchant: 'Fiona laptop bag', Amount: 140, CategoryId: 3, EmployeeId: USERS.fiona, ManagerId: USERS.frank, ExpenseNumber: 'EXP-2026-0008', ExpenseStatus: 'Approved', CurrentLevel: 1, TotalLevels: 1, ReceiptStatus: 'Attached', PolicyStatus: 'Compliant', SubmittedDate: daysAgo(4), ApprovedDate: daysAgo(1), DepartmentId: 2 })
  ]);
  site.seed('Expense Approvals', [
    { Title: 'Level 1 approval', ExpenseId: 2, ApproverId: USERS.mia, ApprovalLevel: 1, ApprovalStatus: 'Pending' },
    { Title: 'Level 1 approval', ExpenseId: 5, ApproverId: USERS.mia, ApprovalLevel: 1, ApprovalStatus: 'Pending' },
    { Title: 'Level 1 approval', ExpenseId: 7, ApproverId: USERS.frank, ApprovalLevel: 1, ApprovalStatus: 'Pending' }
  ]);
  ['Expense Line Items', 'Reimbursements', 'Expense History', 'Expense Comments', 'Expense Notifications', 'Expense Automations', 'AI Suggestions', 'Expense Receipts']
    .forEach((t) => site.seed(t, []));
  return site;
}
