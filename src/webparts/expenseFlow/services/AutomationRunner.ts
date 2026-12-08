import { SPFI } from '@pnp/sp';
import { IAccess } from '../models/types';
import { repairExpenseKeys } from './expenseKey';
import { can } from '../core/permissions';
import { classifyAutomation, planReminders } from '../core/automation';
import { AutomationService } from './AdminServices';
import { NotificationService } from './ChildServices';
import { AccessDeniedError, ExpenseService } from './ExpenseService';
import { SubmissionService } from './SubmissionService';

export interface IRunReport {
  ranAt: string;
  routed: number;
  routeFailures: Array<{ expenseId: number; reason: string }>;
  remindersSent: number;
  /** ExpenseID values corrected to the expense number. */
  idsFixed: number;
  skippedRules: Array<{ title: string; note: string }>;
  warnings: string[];
}

const MAX_ROUTE_PER_RUN = 25;
const LOOKBACK_DAYS = 14;

/**
 * "Run automations now". It does only what the page can do while it is open, once, when an administrator
 * asks: (1) routes expenses stuck in "Submitted" (e.g. a routing step that failed earlier), (2) sends the
 * reminders that active Reminder rules say are due. Nothing here runs by itself or on a timer.
 */
export class AutomationRunner {
  public constructor(
    private expenses: ExpenseService, private automations: AutomationService,
    private notifications: NotificationService, private submission: SubmissionService, private sp: SPFI
  ) {}

  public async run(access: IAccess, money: (n: number) => string): Promise<IRunReport> {
    if (!can({ userId: access.userId, roles: access.roles }, 'run_automations', 'config')) {
      throw new AccessDeniedError('Only an Administrator can run automations.');
    }
    const now = new Date();
    const report: IRunReport = { ranAt: now.toISOString(), routed: 0, routeFailures: [], remindersSent: 0, idsFixed: 0, skippedRules: [], warnings: [] };

    const [all, rules] = await Promise.all([this.expenses.listVisible(access, { lite: true }), this.automations.list(true)]);

    // 1. Expenses stuck in Submitted.
    const stuck = all.filter((e) => e.status === 'Submitted').slice(0, MAX_ROUTE_PER_RUN);
    for (const e of stuck) {
      try {
        const r = await this.submission.releaseHold(e.id, money);
        if (r.expense.status === 'Submitted') { report.routeFailures.push({ expenseId: e.id, reason: r.warnings[0] || 'Still not routed.' }); } else { report.routed += 1; }
      } catch (err) {
        report.routeFailures.push({ expenseId: e.id, reason: err instanceof Error ? err.message : 'Could not route.' });
      }
    }

    // 2. Reminders that are due.
    rules.forEach((r) => {
      const cls = classifyAutomation(r);
      if (cls.mode === 'unsupported') { report.skippedRules.push({ title: r.title, note: cls.note }); }
    });
    try {
      const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString();
      const recent = await this.notifications.recentReminders(since);
      for (const due of planReminders(rules, all, recent, now)) {
        try {
          await this.notifications.add(due.recipientId, due.expenseId, 'Reminder', due.title, due.message, 'Open');
          report.remindersSent += 1;
        } catch {
          if (report.warnings.indexOf('Some reminders could not be sent.') < 0) { report.warnings.push('Some reminders could not be sent.'); }
        }
      }
    } catch {
      report.warnings.push('Reminders could not be checked.');
    }

    // 3. ExpenseID text = the expense number on every list (rows from before numbers were used, or before the column existed).
    try {
      const repair = await repairExpenseKeys(this.sp, 200);
      report.idsFixed += repair.fixed;
      if (repair.missingColumn.length > 0) { report.warnings.push('No ExpenseID column on: ' + repair.missingColumn.join(', ') + '.'); }
    } catch {
      report.warnings.push('ExpenseID values could not be checked.');
    }
    return report;
  }
}
