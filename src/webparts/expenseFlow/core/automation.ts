import { IAutomation, IExpense, INotification } from '../models/types';

/**
 * Honest automation model. A web part only runs while someone has the page open, so nothing here is
 * scheduled. Rules are either:
 *  - on-demand: evaluated when an administrator presses "Run automations now" (reminders), or
 *  - unsupported: the web part has no behaviour for this rule (shown as such, never pretended).
 * Routing, notification-on-event and policy behaviour are built into the submit / approve flow and the
 * Approval Routing and Policy Rules lists; they do not need an automation row.
 */
export type AutomationMode = 'on-demand' | 'unsupported';
export type ReminderTrigger = 'awaiting-approval' | 'missing-receipt';

export interface IAutomationClass { mode: AutomationMode; trigger?: ReminderTrigger; note: string; }

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function classifyAutomation(rule: IAutomation): IAutomationClass {
  if (rule.ruleType === 'Reminder') {
    const t = norm(rule.triggerEvent);
    if (t === 'awaitingapproval') { return { mode: 'on-demand', trigger: 'awaiting-approval', note: 'Runs when an administrator presses "Run automations now".' }; }
    if (t === 'missingreceipt') { return { mode: 'on-demand', trigger: 'missing-receipt', note: 'Runs when an administrator presses "Run automations now".' }; }
    return { mode: 'unsupported', note: 'Reminder trigger "' + rule.triggerEvent + '" is not supported (use "Awaiting Approval" or "Missing Receipt").' };
  }
  if (rule.ruleType === 'Routing') { return { mode: 'unsupported', note: 'Routing is driven by the Approval Routing list, not by this rule.' }; }
  if (rule.ruleType === 'Policy') { return { mode: 'unsupported', note: 'Policies are driven by the Policy Rules list, not by this rule.' }; }
  return { mode: 'unsupported', note: 'Event notifications are built into submit, approve, reject, return and payment; this row does not change them.' };
}

export interface IReminder { ruleId: number; expenseId: number; recipientId: number; title: string; message: string; }

const HOUR = 3600000;
const MAX_REMINDERS_PER_RUN = 50;

/**
 * Which reminders are due. Pure: the list of expenses, existing reminder notifications and "now" are passed in.
 * A reminder is due when the expense has been in the state longer than the rule's DelayHours (default 24),
 * the amount and category match, and the same person has not already had a reminder about it within that delay.
 */
export function planReminders(
  rules: ReadonlyArray<IAutomation>, expenses: ReadonlyArray<IExpense>, recentReminders: ReadonlyArray<INotification>, now: Date
): IReminder[] {
  const out: IReminder[] = [];
  const claimed: { [key: string]: boolean } = {};
  rules.filter((r) => r.isActive).forEach((rule) => {
    const cls = classifyAutomation(rule);
    if (cls.mode !== 'on-demand' || !cls.trigger) { return; }
    const delay = (rule.delayHours !== undefined && rule.delayHours > 0 ? rule.delayHours : 24) * HOUR;

    expenses.forEach((e) => {
      if (out.length >= MAX_REMINDERS_PER_RUN) { return; }
      if (rule.thresholdAmount !== undefined && e.amount < rule.thresholdAmount) { return; }
      if (rule.category && (!e.category || e.category.id !== rule.category.id)) { return; }

      let recipientId: number | undefined;
      let since: string | undefined;
      let message: string;
      if (cls.trigger === 'awaiting-approval') {
        if (e.status !== 'Awaiting Approval' || !e.currentApprover) { return; }
        recipientId = e.currentApprover.id; since = e.submittedDate;
        message = (e.merchant || e.title) + ' is still waiting for your approval.';
      } else {
        if (e.status !== 'Missing Receipt' || !e.employee) { return; }
        recipientId = e.employee.id; since = e.submittedDate;
        message = 'A receipt is still needed for ' + (e.merchant || e.title) + '.';
      }
      const waitedSince = since ? new Date(since).getTime() : NaN;
      if (isNaN(waitedSince) || now.getTime() - waitedSince < delay) { return; }

      const key = recipientId + ':' + e.id;
      if (claimed[key]) { return; }
      const recent = recentReminders.some((n) => n.expenseId === e.id && !!n.recipient && n.recipient.id === recipientId
        && !!n.sentDate && now.getTime() - new Date(n.sentDate).getTime() < delay);
      if (recent) { return; }
      claimed[key] = true;
      out.push({ ruleId: rule.id, expenseId: e.id, recipientId, title: 'Reminder', message });
    });
  });
  return out;
}
