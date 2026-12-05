/**
 * Typed domain models. Components and rule modules only ever see these types,
 * never SharePoint internal field names (those stay inside services/).
 */

export type RoleName = 'Employee' | 'Approver' | 'Finance' | 'Finance Manager' | 'Administrator';
export const ALL_ROLES: ReadonlyArray<RoleName> = ['Employee', 'Approver', 'Finance', 'Finance Manager', 'Administrator'];

export type ActorType = 'User' | 'System' | 'AI';

export type ExpenseStatus =
  | 'Draft' | 'Submitted' | 'Awaiting Approval' | 'Approved' | 'Rejected' | 'Reimbursed'
  | 'Returned for Changes' | 'Missing Receipt' | 'Policy Flag';

export type ReceiptStatus = 'Attached' | 'Missing' | 'Waived' | 'Not Required';
export type PolicyStatus = 'Not Checked' | 'Compliant' | 'Flagged' | 'Overridden';
export type Severity = 'Flag' | 'Block';
export type ApprovalStatus = 'Pending' | 'Approved' | 'Rejected' | 'Returned for Changes' | 'Delegated' | 'Cancelled';
export type ReimbursementStatus = 'Scheduled' | 'Processing' | 'Paid' | 'Failed' | 'Cancelled';
export type PaymentMethod = 'Direct Deposit' | 'Payroll' | 'Check';
export type ApproverType = 'None' | 'Direct Manager' | 'Department Head' | 'Finance Manager' | 'Administrator';
export type PolicyRuleType =
  | 'Receipt Required' | 'Amount Limit' | 'Advance Booking'
  | 'Business Purpose Required' | 'Duplicate Check' | 'Weekend Spend';
export type HistoryEventType =
  | 'Created' | 'Submitted' | 'Routed' | 'Status Changed' | 'Approved' | 'Rejected' | 'Returned'
  | 'Receipt Attached' | 'Receipt Missing' | 'Receipt Waived' | 'Policy Flagged' | 'Policy Overridden'
  | 'Reimbursement Scheduled' | 'Reimbursed' | 'Comment Added' | 'AI Suggestion';
export type CommentType = 'Comment' | 'Return Request' | 'Employee Response' | 'System';
export type NotificationType =
  | 'Approval Required' | 'Expense Submitted' | 'Expense Approved' | 'Expense Rejected'
  | 'Returned for Changes' | 'Missing Receipt' | 'Policy Flag' | 'Reimbursement Scheduled' | 'Reimbursed' | 'Reminder';
export type AutomationRuleType = 'Routing' | 'Notification' | 'Policy' | 'Reminder';
export type AiSuggestionType = 'Category' | 'Receipt Extraction' | 'Policy Explanation' | 'Summary';
export type AiDecision = 'Pending' | 'Accepted' | 'Dismissed';
export type DocumentType = 'Receipt' | 'Invoice' | 'Boarding Pass' | 'Other';

export interface IPerson {
  id: number; title: string; email: string;
  /** Directory sign-in name. Set on people found by the people-picker search; they may not be on the site yet (id 0). */
  loginName?: string;
}
export interface ILookup { id: number; title: string; }

export interface IDepartment { id: number; title: string; code: string; head?: IPerson; isActive: boolean; }
export interface ICostCenter { id: number; title: string; code: string; department?: ILookup; owner?: IPerson; isActive: boolean; }
export interface ICategory {
  id: number; title: string; code: string; sortOrder: number; glCode: string;
  receiptRequiredAbove: number; perExpenseLimit: number | undefined;
  requiresBusinessPurpose: boolean; isActive: boolean;
}
export interface IEmployeeProfile {
  id: number; title: string; employee?: IPerson; employeeNumber: string; manager?: IPerson;
  department?: ILookup; defaultCostCenter?: ILookup; jobTitle: string; isActive: boolean;
}
export interface IApprovalRoutingRule {
  id: number; title: string; minAmount: number; maxAmount: number | undefined;
  levels: [ApproverType, ApproverType, ApproverType]; ruleOrder: number; isActive: boolean;
}
export interface IPolicyRule {
  id: number; title: string; ruleType: PolicyRuleType; category?: ILookup;
  thresholdAmount: number | undefined; thresholdDays: number | undefined;
  severity: Severity; isActive: boolean; description: string;
}
export interface IPolicyFlag { rule: string; severity: Severity; message?: string; }

export interface IExpense {
  id: number; title: string; expenseNumber: string;
  employee?: IPerson; manager?: IPerson; department?: ILookup; category?: ILookup; costCenter?: ILookup;
  merchant: string; expenseDate?: string; amount: number; taxAmount: number;
  status: ExpenseStatus; submittedDate?: string; approvedDate?: string; reimbursedDate?: string;
  currentApprover?: IPerson; currentLevel: number; totalLevels: number;
  receiptStatus: ReceiptStatus; receiptWaivedBy?: IPerson; receiptWaiverReason: string;
  policyStatus: PolicyStatus; policyFlags: IPolicyFlag[]; policyOverriddenBy?: IPerson;
  notes: string; returnReason: string; rejectionReason: string; isAiAssisted: boolean; source: string;
}
export interface ILineItem { id: number; title: string; expenseId?: number; quantity: number; unitPrice: number; lineTotal: number; }
export interface IApproval {
  id: number; title: string; expenseId?: number; approver?: IPerson; level: number; status: ApprovalStatus;
  delegatedTo?: IPerson; dueDate?: string; decisionDate?: string; comments: string;
}
export interface IReimbursement {
  id: number; title: string; expenseId?: number; payee?: IPerson; amount: number; status: ReimbursementStatus;
  paymentMethod?: PaymentMethod; scheduledDate?: string; paidDate?: string; processedBy?: IPerson; batchId: string;
}
export interface IHistoryEvent {
  id: number; title: string; expenseId?: number; eventType: HistoryEventType; fromStatus: string; toStatus: string;
  actor?: IPerson; actorType: ActorType; eventDate?: string; details: string;
}
export interface IComment {
  id: number; title: string; expenseId?: number; commentType: CommentType; isInternal: boolean; text: string;
  author?: IPerson; created?: string;
}
export interface INotification {
  id: number; title: string; recipient?: IPerson; expenseId?: number; type: NotificationType;
  channels: string[]; isRead: boolean; sentDate?: string; actionLabel: string; message: string;
}
export interface IAutomation {
  id: number; title: string; ruleType: AutomationRuleType; triggerEvent: string; actionType: string;
  thresholdAmount: number | undefined; category?: ILookup; delayHours: number | undefined;
  ruleOrder: number; isActive: boolean; conditionJson: string; actionConfig: string;
}
export interface IRoleAssignment {
  id: number; note: string; user?: IPerson; role: RoleName; departmentId: number | undefined; isActive: boolean;
}
export interface ISettingEntry { id: number; key: string; value: string; description: string; }
export interface IAiSuggestion {
  id: number; title: string; expenseId?: number; type: AiSuggestionType; suggestedValue: string;
  confidence: number; decision: AiDecision; reviewedBy?: IPerson; reviewedDate?: string;
}
export interface IReceiptFile {
  id: number; name: string; serverRelativeUrl: string; expenseId?: number; documentType: DocumentType | undefined;
}

/** Everything the app needs to know about who is acting. */
export interface IAccess {
  userId: number;
  roles: ReadonlyArray<RoleName>;
  /**
   * Department scope per role. A role present with `'all'` is unrestricted.
   * Otherwise it is limited to those department ids.
   */
  scopes: Partial<Record<RoleName, ReadonlyArray<number> | 'all'>>;
}

export interface IAppSettings {
  defaultCurrency: string;
  receiptMaxMB: number;
  aiEnabled: boolean;
  aiMode: string;
  aiBlockedActions: string[];
}
