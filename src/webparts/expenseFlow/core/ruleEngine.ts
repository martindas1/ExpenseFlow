import {
  ApproverType, IApprovalRoutingRule, ICategory, IPerson, IPolicyFlag, IPolicyRule,
  ExpenseStatus, PolicyStatus, ReceiptStatus
} from '../models/types';

/* ------------------------------------------------------------------ routing */

/** First active rule (by RuleOrder) whose range contains the amount. MaxAmount blank = no limit. */
export function matchRoutingRule(rules: ReadonlyArray<IApprovalRoutingRule>, amount: number): IApprovalRoutingRule | undefined {
  return rules
    .filter((r) => r.isActive && amount >= r.minAmount && (r.maxAmount === undefined || amount <= r.maxAmount))
    .sort((a, b) => a.ruleOrder - b.ruleOrder)[0];
}

export interface IRoutingContext {
  employee: IPerson;
  employeeManager: IPerson | undefined;
  departmentHead: IPerson | undefined;
  financeManagers: ReadonlyArray<IPerson>;
  administrators: ReadonlyArray<IPerson>;
}

export interface IApprovalLevel {
  level: number;
  approverType: ApproverType;
  approver: IPerson | undefined;
  /** Set when no valid approver could be found; the expense cannot be routed. */
  problem?: string;
}

function resolveApprover(type: ApproverType, ctx: IRoutingContext): IPerson | undefined {
  switch (type) {
    case 'Direct Manager': return ctx.employeeManager;
    case 'Department Head': return ctx.departmentHead;
    case 'Finance Manager': return ctx.financeManagers.filter((p) => p.id !== ctx.employee.id)[0];
    case 'Administrator': return ctx.administrators.filter((p) => p.id !== ctx.employee.id)[0];
    default: return undefined;
  }
}

/**
 * Up to three levels from the matched rule ("None" levels are dropped and the rest renumbered).
 * An approver who would be the requester is NOT accepted: the level is reported as a problem
 * instead of silently skipped, because skipping would remove a control.
 */
export function buildApprovalChain(rule: IApprovalRoutingRule | undefined, ctx: IRoutingContext): IApprovalLevel[] {
  if (!rule) { return [{ level: 1, approverType: 'None', approver: undefined, problem: 'No approval routing rule matches this amount.' }]; }
  const chain: IApprovalLevel[] = [];
  rule.levels.forEach((type) => {
    if (type === 'None') { return; }
    const approver = resolveApprover(type, ctx);
    const level: IApprovalLevel = { level: chain.length + 1, approverType: type, approver };
    if (!approver) { level.problem = 'No ' + type + ' could be found for level ' + level.level + '.'; }
    else if (approver.id === ctx.employee.id) { level.problem = 'The ' + type + ' is the requester.'; }
    chain.push(level);
  });
  if (chain.length === 0) {
    chain.push({ level: 1, approverType: 'None', approver: undefined, problem: 'The matching routing rule has no approvers.' });
  }
  return chain;
}

/* ------------------------------------------------------------------ receipts */

export interface IReceiptInput {
  amount: number;
  category: ICategory | undefined;
  receiptCount: number;
  waived: boolean;
}

/** Receipt required when Amount is above the category's ReceiptRequiredAbove (0 = always). */
export function isReceiptRequired(amount: number, category: ICategory | undefined): boolean {
  if (!category) { return amount > 0; }
  return amount > category.receiptRequiredAbove;
}

export function checkReceipt(input: IReceiptInput): ReceiptStatus {
  if (input.waived) { return 'Waived'; }
  if (input.receiptCount > 0) { return 'Attached'; }
  return isReceiptRequired(input.amount, input.category) ? 'Missing' : 'Not Required';
}

/* ------------------------------------------------------------------ policy */

export interface IPolicyInput {
  employeeId: number;
  expenseId: number | undefined;
  merchant: string;
  amount: number;
  /** ISO date (yyyy-mm-dd or full ISO) */
  expenseDate: string | undefined;
  categoryId: number | undefined;
  notes: string;
  receiptCount: number;
  receiptWaived: boolean;
}

export interface IExistingExpense {
  id: number; employeeId: number | undefined; merchant: string; amount: number;
  expenseDate: string | undefined; status: ExpenseStatus;
}

export interface IPolicyResult {
  status: PolicyStatus;
  flags: IPolicyFlag[];
  blocked: boolean;
}

function dayNumber(iso: string | undefined): number | undefined {
  if (!iso) { return undefined; }
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (isNaN(d.getTime())) { return undefined; }
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

function weekday(iso: string | undefined): number | undefined {
  if (!iso) { return undefined; }
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return isNaN(d.getTime()) ? undefined : d.getDay();
}

function sameMerchant(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Evaluates every ACTIVE policy rule. Pure: "today" and existing expenses are passed in.
 * Rule types:
 *  - Receipt Required: no receipt (and not waived) above ThresholdAmount (default: the category's receipt threshold).
 *  - Amount Limit: amount above ThresholdAmount (default: the category's PerExpenseLimit).
 *  - Advance Booking: ExpenseDate is more than ThresholdDays (default 0) in the future.
 *  - Business Purpose Required: notes empty for the rule's category (or any category that requires a purpose).
 *  - Duplicate Check: same employee, merchant, amount and date as another non-rejected expense.
 *  - Weekend Spend: ExpenseDate falls on a Saturday or Sunday.
 */
export function evaluatePolicy(
  input: IPolicyInput,
  rules: ReadonlyArray<IPolicyRule>,
  categories: ReadonlyArray<ICategory>,
  existing: ReadonlyArray<IExistingExpense>,
  today: Date
): IPolicyResult {
  const category = categories.filter((c) => c.id === input.categoryId)[0];
  const flags: IPolicyFlag[] = [];
  const todayDay = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000);

  rules.filter((r) => r.isActive).forEach((rule) => {
    if (rule.category && rule.category.id !== input.categoryId) { return; }
    let message: string | undefined;

    switch (rule.ruleType) {
      case 'Receipt Required': {
        const threshold = rule.thresholdAmount !== undefined ? rule.thresholdAmount : (category ? category.receiptRequiredAbove : 0);
        if (input.amount > threshold && input.receiptCount === 0 && !input.receiptWaived) {
          message = 'A receipt is required for amounts above ' + threshold + '.';
        }
        break;
      }
      case 'Amount Limit': {
        const limit = rule.thresholdAmount !== undefined ? rule.thresholdAmount : (category ? category.perExpenseLimit : undefined);
        if (limit !== undefined && input.amount > limit) {
          message = 'Amount ' + input.amount + ' is above the limit of ' + limit + '.';
        }
        break;
      }
      case 'Advance Booking': {
        const day = dayNumber(input.expenseDate);
        const allowed = rule.thresholdDays !== undefined ? rule.thresholdDays : 0;
        if (day !== undefined && day - todayDay > allowed) {
          message = 'Expense date is more than ' + allowed + ' day(s) in the future.';
        }
        break;
      }
      case 'Business Purpose Required': {
        const needed = rule.category ? true : !!(category && category.requiresBusinessPurpose);
        if (needed && input.notes.trim().length === 0) { message = 'A business purpose is required.'; }
        break;
      }
      case 'Duplicate Check': {
        const day = dayNumber(input.expenseDate);
        const dup = existing.filter((e) =>
          e.id !== input.expenseId && e.employeeId === input.employeeId && e.status !== 'Rejected' &&
          sameMerchant(e.merchant, input.merchant) && e.amount === input.amount &&
          day !== undefined && dayNumber(e.expenseDate) === day)[0];
        if (dup) { message = 'Looks like a duplicate of expense #' + dup.id + '.'; }
        break;
      }
      case 'Weekend Spend': {
        const wd = weekday(input.expenseDate);
        if (wd === 0 || wd === 6) { message = 'Expense is dated on a weekend.'; }
        break;
      }
      default:
        break;
    }

    if (message) { flags.push({ rule: rule.title, severity: rule.severity, message }); }
  });

  const blocked = flags.some((f) => f.severity === 'Block');
  return { status: flags.length > 0 ? 'Flagged' : 'Compliant', flags, blocked };
}

/* ------------------------------------------------------------------ outcome of submit checks */

export type SubmitOutcome =
  | { kind: 'blocked'; reason: string }
  | { kind: 'hold'; status: 'Missing Receipt' | 'Policy Flag' }
  | { kind: 'route' };

/**
 * What happens after the checks. Block stops submission; a missing receipt or a flag holds the
 * expense (a Finance Manager can waive/override with a reason); otherwise it is routed.
 * A waived receipt / overridden policy no longer holds the expense.
 */
export function decideSubmitOutcome(receipt: ReceiptStatus, policy: IPolicyResult, policyOverridden: boolean): SubmitOutcome {
  if (policy.blocked && !policyOverridden) {
    const first = policy.flags.filter((f) => f.severity === 'Block')[0];
    return { kind: 'blocked', reason: first && first.message ? first.message : 'Blocked by policy.' };
  }
  if (receipt === 'Missing') { return { kind: 'hold', status: 'Missing Receipt' }; }
  if (policy.status === 'Flagged' && !policyOverridden) { return { kind: 'hold', status: 'Policy Flag' }; }
  return { kind: 'route' };
}

/** EXP-{year}-{id padded to 4}. */
export function formatExpenseNumber(year: number, id: number): string {
  let digits = String(id);
  while (digits.length < 4) { digits = '0' + digits; }
  return 'EXP-' + year + '-' + digits;
}
