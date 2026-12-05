import {
  IApprovalRoutingRule, ICategory, IPerson, IPolicyRule, ReceiptStatus
} from '../models/types';
import {
  IApprovalLevel, IExistingExpense, IPolicyResult, IRoutingContext, SubmitOutcome,
  buildApprovalChain, checkReceipt, decideSubmitOutcome, evaluatePolicy, matchRoutingRule
} from './ruleEngine';

/**
 * Everything "what would happen if this expense were submitted now" depends on.
 * Pure: the same function drives the live checks on the form and the real submit.
 */
export interface ISubmissionInput {
  expenseId: number | undefined;
  employee: IPerson;
  merchant: string;
  amount: number;
  expenseDate: string | undefined;
  categoryId: number | undefined;
  notes: string;
  receiptCount: number;
  receiptWaived: boolean;
  policyOverridden: boolean;
  categories: ReadonlyArray<ICategory>;
  policyRules: ReadonlyArray<IPolicyRule>;
  routingRules: ReadonlyArray<IApprovalRoutingRule>;
  routing: IRoutingContext;
  existing: ReadonlyArray<IExistingExpense>;
  today: Date;
}

export interface ISubmissionPlan {
  receipt: ReceiptStatus;
  receiptRequired: boolean;
  policy: IPolicyResult;
  outcome: SubmitOutcome;
  rule: IApprovalRoutingRule | undefined;
  chain: IApprovalLevel[];
  /** First problem that stops the expense being routed (no rule, missing approver, approver is the requester). */
  routingProblem: string | undefined;
  /** The status the expense ends up in, or undefined when submission is refused. */
  resultingStatus: 'Awaiting Approval' | 'Missing Receipt' | 'Policy Flag' | undefined;
  /** Why submission is refused (policy Block or routing problem); undefined when it can go ahead. */
  refusal: string | undefined;
}

export function planSubmission(input: ISubmissionInput): ISubmissionPlan {
  const category = input.categories.filter((c) => c.id === input.categoryId)[0];
  const receipt = checkReceipt({ amount: input.amount, category, receiptCount: input.receiptCount, waived: input.receiptWaived });
  const receiptRequired = receipt === 'Missing' || (category ? input.amount > category.receiptRequiredAbove : input.amount > 0);

  const policy = evaluatePolicy({
    employeeId: input.employee.id, expenseId: input.expenseId, merchant: input.merchant, amount: input.amount,
    expenseDate: input.expenseDate, categoryId: input.categoryId, notes: input.notes,
    receiptCount: input.receiptCount, receiptWaived: input.receiptWaived
  }, input.policyRules, input.categories, input.existing, input.today);

  const outcome = decideSubmitOutcome(receipt, policy, input.policyOverridden);

  const rule = matchRoutingRule(input.routingRules, input.amount);
  const chain = buildApprovalChain(rule, input.routing);
  const problemLevel = chain.filter((l) => !!l.problem)[0];
  const routingProblem = problemLevel ? problemLevel.problem : undefined;

  let refusal: string | undefined;
  let resultingStatus: ISubmissionPlan['resultingStatus'];
  if (outcome.kind === 'blocked') {
    refusal = outcome.reason;
  } else if (routingProblem) {
    refusal = routingProblem + ' Save as a draft and ask an administrator to check the approval routing.';
  } else if (outcome.kind === 'hold') {
    resultingStatus = outcome.status;
  } else {
    resultingStatus = 'Awaiting Approval';
  }

  return { receipt, receiptRequired, policy, outcome, rule, chain, routingProblem, resultingStatus, refusal };
}
