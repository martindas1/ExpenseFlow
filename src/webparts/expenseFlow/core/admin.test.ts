import { IAutomation, IExpense, INotification } from '../models/types';
import { ENTITIES, defaultValues, entityDef, fromRaw, toPayload, validateEntity } from './adminEntities';
import { classifyAutomation, planReminders } from './automation';
import { can } from './permissions';

describe('admin entity definitions', () => {
  it('each editor is guarded by its own manage_* action, Administrator only', () => {
    ENTITIES.forEach((e) => {
      expect(can({ userId: 1, roles: ['Employee', 'Finance Manager'] }, e.action, 'config')).toBe(false);
      expect(can({ userId: 1, roles: ['Employee', 'Administrator'] }, e.action, 'config')).toBe(true);
      expect(can({ userId: 1, roles: ['Administrator'], actorType: 'AI' }, e.action, 'config')).toBe(false);
    });
  });

  it('routing: range and levels are validated', () => {
    const def = entityDef('routing');
    const ok = { ...defaultValues(def), Title: 'Std', MinAmount: '0', MaxAmount: '500', Level1Approver: 'Direct Manager', Level2Approver: 'None', Level3Approver: 'None', RuleOrder: '1' };
    expect(validateEntity(def, ok, true)).toEqual({});
    expect(validateEntity(def, { ...ok, MaxAmount: '-5' }, true).MaxAmount).toBeDefined();
    expect(validateEntity(def, { ...ok, MinAmount: '100', MaxAmount: '50' }, true).MaxAmount).toContain('at least');
    expect(validateEntity(def, { ...ok, Level1Approver: 'None', Level2Approver: 'Finance Manager' }, true).Level1Approver).toBeDefined();
    expect(validateEntity(def, { ...ok, MinAmount: 'abc' }, true).MinAmount).toContain('number');
  });

  it('payload: blank numbers clear the column, locked fields are not rewritten on edit', () => {
    const def = entityDef('policy');
    const v = { ...defaultValues(def), Title: 'Limit', RuleType: 'Amount Limit', Severity: 'Flag', ThresholdAmount: '50', ThresholdDays: '', IsActive: true };
    const created = toPayload(def, v, true);
    expect(created.RuleType).toBe('Amount Limit');
    expect(created.ThresholdAmount).toBe(50);
    expect(created.ThresholdDays).toBeNull();
    expect(toPayload(def, v, false).RuleType).toBeUndefined();
  });

  it('settings: validates known keys and never writes the key or description', () => {
    const def = entityDef('settings');
    const v = (title: string, value: string): { [k: string]: string } => ({ Title: title, SettingValue: value, Description: 'x' });
    expect(validateEntity(def, v('DefaultCurrency', 'usd'), false).SettingValue).toBeDefined();
    expect(validateEntity(def, v('DefaultCurrency', 'EUR'), false)).toEqual({});
    expect(validateEntity(def, v('ReceiptMaxMB', '0'), false).SettingValue).toBeDefined();
    expect(validateEntity(def, v('AIEnabled', 'maybe'), false).SettingValue).toBeDefined();
    const payload = toPayload(def, v('AIEnabled', ' TRUE '), false);
    expect(payload).toEqual({ SettingValue: 'true' });
    expect(def.canCreate).toBe(false);
  });

  it('automations: JSON columns must parse', () => {
    const def = entityDef('automations');
    const v = { ...defaultValues(def), Title: 'R', RuleType: 'Reminder', RuleOrder: '1', ConditionJson: '{bad' };
    expect(validateEntity(def, v, true).ConditionJson).toBeDefined();
    expect(validateEntity(def, { ...v, ConditionJson: '{"a":1}' }, true)).toEqual({});
  });

  it('reads raw list items into form values', () => {
    const v = fromRaw(entityDef('categories'), { Title: 'Meals', ReceiptRequiredAbove: 25, PerExpenseLimit: null, IsActive: true, RequiresBusinessPurpose: false });
    expect(v.ReceiptRequiredAbove).toBe('25');
    expect(v.PerExpenseLimit).toBe('');
    expect(v.IsActive).toBe(true);
  });
});

describe('automation rules', () => {
  const rule = (over: Partial<IAutomation>): IAutomation => ({
    id: 1, title: 'Nudge', ruleType: 'Reminder', triggerEvent: 'Awaiting Approval', actionType: 'Notify', thresholdAmount: undefined,
    category: undefined, delayHours: 48, ruleOrder: 1, isActive: true, conditionJson: '', actionConfig: '', ...over
  });
  const expense = (over: Partial<IExpense>): IExpense => ({
    id: 5, title: '', expenseNumber: '', merchant: 'Cafe', amount: 40, taxAmount: 0, status: 'Awaiting Approval', currentLevel: 1, totalLevels: 1,
    receiptStatus: 'Attached', receiptWaiverReason: '', policyStatus: 'Compliant', policyFlags: [], notes: '', returnReason: '', rejectionReason: '',
    isAiAssisted: false, source: '', submittedDate: '2026-03-01T09:00:00Z', currentApprover: { id: 9, title: 'Boss', email: '' },
    employee: { id: 1, title: 'Emp', email: '' }, ...over
  });
  const now = new Date('2026-03-10T09:00:00Z');

  it('classifies honestly', () => {
    expect(classifyAutomation(rule({})).mode).toBe('on-demand');
    expect(classifyAutomation(rule({ triggerEvent: 'missing_receipt' })).trigger).toBe('missing-receipt');
    expect(classifyAutomation(rule({ triggerEvent: 'Friday' })).mode).toBe('unsupported');
    expect(classifyAutomation(rule({ ruleType: 'Routing' })).mode).toBe('unsupported');
    expect(classifyAutomation(rule({ ruleType: 'Notification' })).mode).toBe('unsupported');
  });

  it('reminds the current approver after the delay, once', () => {
    const due = planReminders([rule({})], [expense({})], [], now);
    expect(due.length).toBe(1);
    expect(due[0].recipientId).toBe(9);
    const recent: INotification = { id: 1, title: '', recipient: { id: 9, title: '', email: '' }, expenseId: 5, type: 'Reminder', channels: [], isRead: false, sentDate: '2026-03-09T09:00:00Z', actionLabel: '', message: '' };
    expect(planReminders([rule({})], [expense({})], [recent], now).length).toBe(0);
  });

  it('does not remind before the delay, for inactive rules, small amounts or other statuses', () => {
    expect(planReminders([rule({ delayHours: 500 })], [expense({})], [], now).length).toBe(0);
    expect(planReminders([rule({ isActive: false })], [expense({})], [], now).length).toBe(0);
    expect(planReminders([rule({ thresholdAmount: 100 })], [expense({})], [], now).length).toBe(0);
    expect(planReminders([rule({})], [expense({ status: 'Approved' })], [], now).length).toBe(0);
  });

  it('missing-receipt reminders go to the employee', () => {
    const due = planReminders([rule({ triggerEvent: 'Missing Receipt' })], [expense({ status: 'Missing Receipt' })], [], now);
    expect(due[0].recipientId).toBe(1);
  });

  it('caps a run at 50 reminders', () => {
    const many: IExpense[] = [];
    for (let i = 1; i <= 80; i++) { many.push(expense({ id: i })); }
    expect(planReminders([rule({})], many, [], now).length).toBe(50);
  });
});
