/**
 * The single place that knows SharePoint list titles and internal column names.
 * Services build their select/expand from these specs; the debug page checks them against the
 * real lists so a missing or renamed column is reported instead of failing later.
 */
export interface IListSpec {
  title: string;
  /** Plain columns (internal names). "Id" is always included. */
  plain: string[];
  /** Person columns: selected as X/Id, X/Title, X/EMail (expanded). Filter with XId eq n. */
  persons: string[];
  /** Lookup columns whose title is needed: selected as X/Id, X/Title (expanded). Filter with XId eq n. */
  lookups: string[];
  /** Lookup columns where only the id is needed: selected as XId (no expand, no join cost). */
  idLookups: string[];
}

const spec = (title: string, s: Partial<Omit<IListSpec, 'title'>>): IListSpec => ({
  title, plain: [], persons: [], lookups: [], idLookups: [], ...s
});

export const SPECS = {
  departments: spec('Expense Departments', { plain: ['Title', 'DepartmentCode', 'IsActive'], persons: ['DepartmentHead'] }),
  costCenters: spec('Cost Centers', { plain: ['Title', 'CostCenterCode', 'IsActive'], persons: ['CostCenterOwner'], lookups: ['Department'] }),
  categories: spec('Expense Categories', {
    plain: ['Title', 'CategoryCode', 'SortOrder', 'GLCode', 'ReceiptRequiredAbove', 'PerExpenseLimit', 'RequiresBusinessPurpose', 'IsActive']
  }),
  // NOTE: "EmployeeId" (plain column) would collide with the hidden id column of the Employee person field.
  // The employee number is therefore not read until the real internal name is confirmed.
  employeeProfiles: spec('Employee Profiles', {
    plain: ['Title', 'JobTitle', 'IsActive'], persons: ['Employee', 'Manager'], lookups: ['Department', 'DefaultCostCenter']
  }),
  approvalRouting: spec('Approval Routing', {
    plain: ['Title', 'MinAmount', 'MaxAmount', 'Level1Approver', 'Level2Approver', 'Level3Approver', 'RuleOrder', 'IsActive']
  }),
  policyRules: spec('Policy Rules', {
    plain: ['Title', 'RuleType', 'ThresholdAmount', 'ThresholdDays', 'Severity', 'IsActive', 'Description'], lookups: ['Category']
  }),
  expenses: spec('Expenses', {
    plain: [
      'Title', 'ExpenseNumber', 'Merchant', 'ExpenseDate', 'Amount', 'TaxAmount', 'ExpenseStatus', 'SubmittedDate',
      'ApprovedDate', 'ReimbursedDate', 'CurrentLevel', 'TotalLevels', 'ReceiptStatus', 'ReceiptWaiverReason',
      'PolicyStatus', 'PolicyFlags', 'Notes', 'ReturnReason', 'RejectionReason', 'IsAIAssisted', 'Source'
    ],
    persons: ['Employee', 'Manager', 'CurrentApprover', 'ReceiptWaivedBy', 'PolicyOverriddenBy'],
    lookups: ['Department', 'Category', 'CostCenter']
  }),
  lineItems: spec('Expense Line Items', { plain: ['Title', 'Quantity', 'UnitPrice', 'LineTotal'], idLookups: ['Expense'] }),
  approvals: spec('Expense Approvals', {
    plain: ['Title', 'ApprovalLevel', 'ApprovalStatus', 'DueDate', 'DecisionDate', 'Comments'],
    persons: ['Approver', 'DelegatedTo'], idLookups: ['Expense']
  }),
  reimbursements: spec('Reimbursements', {
    plain: ['Title', 'Amount', 'ReimbursementStatus', 'PaymentMethod', 'ScheduledDate', 'PaidDate', 'BatchId'],
    persons: ['Payee', 'ProcessedBy'], idLookups: ['Expense']
  }),
  history: spec('Expense History', {
    plain: ['Title', 'EventType', 'FromStatus', 'ToStatus', 'ActorType', 'EventDate', 'Details'],
    persons: ['Actor'], idLookups: ['Expense']
  }),
  comments: spec('Expense Comments', {
    plain: ['Title', 'CommentType', 'IsInternal', 'CommentText', 'Created'], persons: ['Author'], idLookups: ['Expense']
  }),
  notifications: spec('Expense Notifications', {
    plain: ['Title', 'NotificationType', 'Channels', 'IsRead', 'SentDate', 'ActionLabel', 'Message'],
    persons: ['Recipient'], idLookups: ['Expense']
  }),
  automations: spec('Expense Automations', {
    plain: ['Title', 'RuleType', 'TriggerEvent', 'ActionType', 'ThresholdAmount', 'DelayHours', 'RuleOrder', 'IsActive', 'ConditionJson', 'ActionConfig'],
    lookups: ['Category']
  }),
  roles: spec('Expense Roles', { plain: ['Title', 'RoleName', 'IsActive'], persons: ['AssignedUser'], idLookups: ['Department'] }),
  settings: spec('Expense Settings', { plain: ['Title', 'SettingValue', 'Description'] }),
  aiSuggestions: spec('AI Suggestions', {
    plain: ['Title', 'SuggestionType', 'SuggestedValue', 'Confidence', 'Decision', 'ReviewedDate'],
    persons: ['ReviewedBy'], idLookups: ['Expense']
  }),
  receipts: spec('Expense Receipts', { plain: ['FileLeafRef', 'FileRef', 'DocumentType'], idLookups: ['Expense'] })
};

export type SpecKey = keyof typeof SPECS;

export const ALL_SPECS: IListSpec[] = Object.keys(SPECS).map((k) => SPECS[k as SpecKey]);

/** Internal names a list is expected to have. */
export function expectedFields(s: IListSpec): string[] {
  return ['Id'].concat(s.plain, s.persons, s.lookups, s.idLookups);
}
