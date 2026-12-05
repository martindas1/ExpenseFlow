/* eslint-disable @rushstack/no-new-null -- a blank number is written as null to clear a SharePoint column */
import { Action } from './permissions';

/**
 * The admin editors are table-driven: each editable list is described here (fields, validation,
 * which permission guards it). Pure, so it is unit-tested. Keys are the lists' internal column names.
 * Nothing here creates or changes a list or column: it only edits ITEMS in the existing lists.
 */
export type FieldKind = 'text' | 'longtext' | 'number' | 'bool' | 'choice';

export interface IFieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  choices?: ReadonlyArray<string>;
  required?: boolean;
  hint?: string;
  /** Shown in the table. */
  table?: boolean;
  /** Cannot be changed once the item exists. */
  lockedOnEdit?: boolean;
  /** Never written (display only). */
  readOnly?: boolean;
}

export type EntityKey = 'routing' | 'policy' | 'categories' | 'costCenters' | 'automations' | 'settings';

export interface IEntityDef {
  key: EntityKey;
  title: string;
  /** Key into SPECS. */
  spec: 'approvalRouting' | 'policyRules' | 'categories' | 'costCenters' | 'automations' | 'settings';
  action: Action;
  canCreate: boolean;
  orderBy: string;
  help: string;
  fields: ReadonlyArray<IFieldDef>;
}

export type FormValues = { [key: string]: string | boolean };
export type FieldErrors = { [key: string]: string };
export type Payload = { [key: string]: string | number | boolean | null };

const APPROVER_TYPES = ['None', 'Direct Manager', 'Department Head', 'Finance Manager', 'Administrator'];
const RULE_TYPES = ['Receipt Required', 'Amount Limit', 'Advance Booking', 'Business Purpose Required', 'Duplicate Check', 'Weekend Spend'];

export const ENTITIES: ReadonlyArray<IEntityDef> = [
  {
    key: 'routing', title: 'Approval routing', spec: 'approvalRouting', action: 'manage_routing', canCreate: true, orderBy: 'RuleOrder',
    help: 'The first active rule (lowest order) whose range contains the amount decides the approval levels. Leave the maximum blank for no upper limit.',
    fields: [
      { key: 'Title', label: 'Name', kind: 'text', required: true, table: true },
      { key: 'MinAmount', label: 'Minimum amount', kind: 'number', required: true, table: true },
      { key: 'MaxAmount', label: 'Maximum amount', kind: 'number', table: true },
      { key: 'Level1Approver', label: 'Level 1', kind: 'choice', choices: APPROVER_TYPES, required: true, table: true },
      { key: 'Level2Approver', label: 'Level 2', kind: 'choice', choices: APPROVER_TYPES, table: true },
      { key: 'Level3Approver', label: 'Level 3', kind: 'choice', choices: APPROVER_TYPES, table: true },
      { key: 'RuleOrder', label: 'Order', kind: 'number', required: true, table: true },
      { key: 'IsActive', label: 'Active', kind: 'bool', table: true }
    ]
  },
  {
    key: 'policy', title: 'Policy rules', spec: 'policyRules', action: 'manage_policy', canCreate: true, orderBy: 'Title',
    help: 'Flag holds an expense for a Finance Manager review. Block stops it being submitted at all. Thresholds left blank fall back to the category settings.',
    fields: [
      { key: 'Title', label: 'Name', kind: 'text', required: true, table: true },
      { key: 'RuleType', label: 'Rule type', kind: 'choice', choices: RULE_TYPES, required: true, lockedOnEdit: true, table: true },
      { key: 'ThresholdAmount', label: 'Amount threshold', kind: 'number', table: true },
      { key: 'ThresholdDays', label: 'Days threshold', kind: 'number', table: true },
      { key: 'Severity', label: 'Severity', kind: 'choice', choices: ['Flag', 'Block'], required: true, table: true },
      { key: 'Description', label: 'Description', kind: 'longtext' },
      { key: 'IsActive', label: 'Active', kind: 'bool', table: true }
    ]
  },
  {
    key: 'categories', title: 'Categories', spec: 'categories', action: 'manage_categories', canCreate: true, orderBy: 'SortOrder',
    help: 'A receipt is required above "Receipt required above" (0 = always). The per-expense limit is used by Amount Limit policy rules.',
    fields: [
      { key: 'Title', label: 'Name', kind: 'text', required: true, table: true },
      { key: 'CategoryCode', label: 'Code', kind: 'text', table: true },
      { key: 'GLCode', label: 'GL code', kind: 'text' },
      { key: 'ReceiptRequiredAbove', label: 'Receipt required above', kind: 'number', required: true, table: true },
      { key: 'PerExpenseLimit', label: 'Per-expense limit', kind: 'number', table: true },
      { key: 'RequiresBusinessPurpose', label: 'Requires a business purpose', kind: 'bool' },
      { key: 'SortOrder', label: 'Sort order', kind: 'number', required: true },
      { key: 'IsActive', label: 'Active', kind: 'bool', table: true }
    ]
  },
  {
    key: 'costCenters', title: 'Cost centers', spec: 'costCenters', action: 'manage_cost_centers', canCreate: true, orderBy: 'Title',
    help: 'Department and owner are not edited here; change them in the list itself.',
    fields: [
      { key: 'Title', label: 'Name', kind: 'text', required: true, table: true },
      { key: 'CostCenterCode', label: 'Code', kind: 'text', table: true },
      { key: 'IsActive', label: 'Active', kind: 'bool', table: true }
    ]
  },
  {
    key: 'automations', title: 'Automation rules', spec: 'automations', action: 'manage_automations', canCreate: true, orderBy: 'RuleOrder',
    help: 'Only some rules run in this web part, and only when an administrator presses "Run automations now". See the column "How it runs".',
    fields: [
      { key: 'Title', label: 'Name', kind: 'text', required: true, table: true },
      { key: 'RuleType', label: 'Rule type', kind: 'choice', choices: ['Routing', 'Notification', 'Policy', 'Reminder'], required: true, table: true },
      { key: 'TriggerEvent', label: 'Trigger', kind: 'text', table: true, hint: 'For reminders: "Awaiting Approval" or "Missing Receipt".' },
      { key: 'ActionType', label: 'Action', kind: 'text' },
      { key: 'ThresholdAmount', label: 'Only for amounts from', kind: 'number' },
      { key: 'DelayHours', label: 'Wait (hours)', kind: 'number', table: true },
      { key: 'RuleOrder', label: 'Order', kind: 'number', required: true },
      { key: 'ConditionJson', label: 'Condition (JSON)', kind: 'longtext' },
      { key: 'ActionConfig', label: 'Action settings (JSON)', kind: 'longtext' },
      { key: 'IsActive', label: 'Active', kind: 'bool', table: true }
    ]
  },
  {
    key: 'settings', title: 'App settings', spec: 'settings', action: 'manage_settings', canCreate: false, orderBy: 'Title',
    help: 'DefaultCurrency (e.g. USD), ReceiptMaxMB (1 to 250), AIEnabled (true or false, default false). Only existing settings can be changed.',
    fields: [
      { key: 'Title', label: 'Setting', kind: 'text', required: true, lockedOnEdit: true, table: true },
      { key: 'SettingValue', label: 'Value', kind: 'text', table: true },
      { key: 'Description', label: 'Description', kind: 'longtext', readOnly: true, table: true }
    ]
  }
];

export function entityDef(key: EntityKey): IEntityDef {
  return ENTITIES.filter((e) => e.key === key)[0];
}

const isBlank = (v: string | boolean | undefined): boolean => v === undefined || v === '' || (typeof v === 'string' && v.trim() === '');

function parseNumber(v: string): number | undefined {
  const t = v.trim();
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) { return undefined; }
  return parseFloat(t);
}

function validJson(text: string): boolean {
  try { JSON.parse(text); return true; } catch { return false; }
}

/** Per-field errors for one form. An empty object means valid. */
export function validateEntity(def: IEntityDef, values: FormValues, isNew: boolean): FieldErrors {
  const errors: FieldErrors = {};
  def.fields.forEach((f) => {
    if (f.readOnly || (f.lockedOnEdit && !isNew)) { return; }
    const raw = values[f.key];
    if (f.kind === 'number') {
      const text = typeof raw === 'string' ? raw : '';
      if (text.trim() === '') { if (f.required) { errors[f.key] = f.label + ' is required.'; } return; }
      const n = parseNumber(text);
      if (n === undefined) { errors[f.key] = f.label + ' must be a number.'; return; }
      if (n < 0) { errors[f.key] = f.label + ' cannot be negative.'; }
    } else if (f.kind === 'choice') {
      if (f.required && isBlank(raw)) { errors[f.key] = 'Choose ' + f.label.toLowerCase() + '.'; }
      else if (!isBlank(raw) && f.choices && f.choices.indexOf(String(raw)) < 0) { errors[f.key] = f.label + ' is not one of the allowed values.'; }
    } else if (f.kind === 'text' || f.kind === 'longtext') {
      if (f.required && isBlank(raw)) { errors[f.key] = f.label + ' is required.'; }
      else if (typeof raw === 'string' && raw.length > (f.kind === 'text' ? 255 : 4000)) { errors[f.key] = f.label + ' is too long.'; }
    }
  });
  if (Object.keys(errors).length > 0) { return errors; }

  const num = (k: string): number | undefined => (typeof values[k] === 'string' ? parseNumber(values[k] as string) : undefined);
  switch (def.key) {
    case 'routing': {
      const min = num('MinAmount'); const max = num('MaxAmount');
      if (min !== undefined && max !== undefined && max < min) { errors.MaxAmount = 'The maximum must be at least the minimum.'; }
      const levels = ['Level1Approver', 'Level2Approver', 'Level3Approver'].map((k) => String(values[k] || 'None'));
      if (levels.every((l) => l === 'None')) { errors.Level1Approver = 'At least one level needs an approver type.'; }
      else if (levels[0] === 'None') { errors.Level1Approver = 'Level 1 must have an approver type.'; }
      break;
    }
    case 'automations': {
      ['ConditionJson', 'ActionConfig'].forEach((k) => {
        const v = values[k];
        if (typeof v === 'string' && v.trim() !== '' && !validJson(v)) { errors[k] = 'This must be valid JSON.'; }
      });
      break;
    }
    case 'settings': {
      const key = String(values.Title || '');
      const v = String(values.SettingValue || '').trim();
      if (key === 'DefaultCurrency' && !/^[A-Z]{3}$/.test(v)) { errors.SettingValue = 'Use a three-letter currency code such as USD.'; }
      if (key === 'ReceiptMaxMB') { const n = parseNumber(v); if (n === undefined || n < 1 || n > 250) { errors.SettingValue = 'Enter a number from 1 to 250.'; } }
      if (key === 'AIEnabled' && !/^(true|false)$/i.test(v)) { errors.SettingValue = 'Enter true or false.'; }
      break;
    }
    default: break;
  }
  return errors;
}

/** Values to write. Blank numbers clear the column (null); read-only fields and (on edit) locked fields are never written. */
export function toPayload(def: IEntityDef, values: FormValues, isNew: boolean): Payload {
  const p: Payload = {};
  def.fields.forEach((f) => {
    if (f.readOnly || (f.lockedOnEdit && !isNew)) { return; }
    const raw = values[f.key];
    switch (f.kind) {
      case 'number': { const n = typeof raw === 'string' ? parseNumber(raw) : undefined; p[f.key] = n === undefined ? null : n; break; }
      case 'bool': p[f.key] = raw === true; break;
      case 'choice': p[f.key] = isBlank(raw) ? null : String(raw); break;
      default: p[f.key] = typeof raw === 'string' ? raw.trim() : ''; break;
    }
  });
  if (def.key === 'settings' && String(values.Title) === 'AIEnabled') { p.SettingValue = String(values.SettingValue).trim().toLowerCase(); }
  return p;
}

/** Form values from a raw list item (internal column names). */
export function fromRaw(def: IEntityDef, raw: { [key: string]: unknown }): FormValues {
  const v: FormValues = {};
  def.fields.forEach((f) => {
    const x = raw[f.key];
    if (f.kind === 'bool') { v[f.key] = x === true || x === 1 || x === '1'; }
    else if (x === null || x === undefined) { v[f.key] = ''; }
    else { v[f.key] = String(x); }
  });
  return v;
}

export function defaultValues(def: IEntityDef): FormValues {
  const v: FormValues = {};
  def.fields.forEach((f) => { v[f.key] = f.kind === 'bool' ? (f.key === 'IsActive') : ''; });
  return v;
}
