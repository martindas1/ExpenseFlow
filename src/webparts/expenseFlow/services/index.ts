import { SPFI } from '@pnp/sp';
import { ApprovalService } from './ApprovalService';
import { AiSuggestionService, AutomationService, RoleService, SettingsService } from './AdminServices';
import {
  CommentService, HistoryService, LineItemService, NotificationService, ReceiptService, ReimbursementService
} from './ChildServices';
import { ExpenseService } from './ExpenseService';
import {
  ApprovalRoutingService, CategoryService, CostCenterService, DepartmentService, EmployeeProfileService, PolicyRuleService
} from './ReferenceServices';
import { WorkflowService } from './WorkflowService';
import { SubmissionService } from './SubmissionService';
import { ExpenseActionService } from './ExpenseActionService';
import { ApprovalDecisionService } from './ApprovalDecisionService';
import { PaymentService } from './PaymentService';
import { AdminEditService } from './AdminEditService';
import { AutomationRunner } from './AutomationRunner';

export interface IServices {
  sp: SPFI;
  departments: DepartmentService;
  costCenters: CostCenterService;
  categories: CategoryService;
  employeeProfiles: EmployeeProfileService;
  approvalRouting: ApprovalRoutingService;
  policyRules: PolicyRuleService;
  expenses: ExpenseService;
  lineItems: LineItemService;
  approvals: ApprovalService;
  reimbursements: ReimbursementService;
  history: HistoryService;
  comments: CommentService;
  notifications: NotificationService;
  automations: AutomationService;
  roles: RoleService;
  settings: SettingsService;
  aiSuggestions: AiSuggestionService;
  receipts: ReceiptService;
  workflow: WorkflowService;
  submission: SubmissionService;
  actions: ExpenseActionService;
  decisions: ApprovalDecisionService;
  payments: PaymentService;
  adminEdit: AdminEditService;
  automationRunner: AutomationRunner;
}

/** One set of services over the single PnPjs instance created in onInit. */
export function createServices(sp: SPFI): IServices {
  const approvals = new ApprovalService(sp);
  const history = new HistoryService(sp);
  const expenses = new ExpenseService(sp, approvals);
  const workflow = new WorkflowService(expenses, approvals, history);
  const receipts = new ReceiptService(sp, expenses);
  const notifications = new NotificationService(sp);
  const categories = new CategoryService(sp);
  const policyRules = new PolicyRuleService(sp);
  const approvalRouting = new ApprovalRoutingService(sp);
  const employeeProfiles = new EmployeeProfileService(sp);
  const departments = new DepartmentService(sp);
  const roles = new RoleService(sp);
  const submission = new SubmissionService({ expenses, approvals, history, notifications, receipts, workflow, categories, policyRules, approvalRouting, employeeProfiles, departments, roles });
  const comments = new CommentService(sp);
  const reimbursements = new ReimbursementService(sp);
  const aiSuggestions = new AiSuggestionService(sp, history);
  return {
    sp,
    departments,
    costCenters: new CostCenterService(sp),
    categories,
    employeeProfiles,
    approvalRouting,
    policyRules,
    expenses,
    lineItems: new LineItemService(sp),
    approvals,
    reimbursements,
    history,
    comments,
    notifications,
    automations: new AutomationService(sp),
    roles,
    settings: new SettingsService(sp),
    aiSuggestions,
    receipts,
    workflow,
    submission,
    actions: new ExpenseActionService({ expenses, approvals, history, comments, receipts, reimbursements, aiSuggestions, workflow, submission }),
    decisions: new ApprovalDecisionService({ expenses, approvals, comments, notifications, workflow, submission }),
    payments: new PaymentService({ expenses, reimbursements, history, notifications, workflow }),
    adminEdit: new AdminEditService(sp),
    automationRunner: new AutomationRunner(expenses, new AutomationService(sp), notifications, submission, sp)
  };
}
