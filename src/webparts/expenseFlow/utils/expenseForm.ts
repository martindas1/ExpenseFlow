import { ICategory } from '../models/types';

export interface IExpenseFormValues {
  merchant: string;
  /** yyyy-mm-dd (from <input type="date">) */
  expenseDate: string;
  amount: string;
  taxAmount: string;
  categoryId: number | undefined;
  costCenterId: number | undefined;
  notes: string;
}

export type FormErrors = Partial<Record<'merchant' | 'expenseDate' | 'amount' | 'taxAmount' | 'categoryId' | 'notes', string>>;

/** "1,234.50" or "$12" -> number. Returns undefined for blank or unreadable text. Pure. */
export function parseAmount(text: string): number | undefined {
  const cleaned = text.replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') { return undefined; }
  const n = parseFloat(cleaned);
  return isNaN(n) ? undefined : Math.round(n * 100) / 100;
}

export const MAX_AMOUNT = 1000000;

/** Today as yyyy-mm-dd in the user's own time zone. */
export function todayIso(d: Date = new Date()): string {
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  return d.getFullYear() + '-' + (mm < 10 ? '0' : '') + mm + '-' + (dd < 10 ? '0' : '') + dd;
}

function validDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) { return false; }
  const d = new Date(iso + 'T00:00:00');
  return !isNaN(d.getTime()) && todayIso(d) === iso;
}

/**
 * Field errors. A draft only needs a merchant (it becomes the title); submitting needs the rest.
 * Business rules (limits, weekends...) are NOT here: those are policy rules, shown as live checks.
 */
export function validateExpenseForm(values: IExpenseFormValues, mode: 'draft' | 'submit', category: ICategory | undefined): FormErrors {
  const errors: FormErrors = {};
  if (values.merchant.trim().length === 0) { errors.merchant = 'Enter the merchant or supplier.'; }
  if (values.merchant.length > 200) { errors.merchant = 'Keep the merchant under 200 characters.'; }

  const amount = parseAmount(values.amount);
  const tax = parseAmount(values.taxAmount);
  if (values.amount.trim() !== '' && amount === undefined) { errors.amount = 'Enter the amount as a number.'; }
  if (amount !== undefined && amount > MAX_AMOUNT) { errors.amount = 'That amount is too large.'; }
  if (values.taxAmount.trim() !== '' && tax === undefined) { errors.taxAmount = 'Enter the tax as a number.'; }
  if (tax !== undefined && tax < 0) { errors.taxAmount = 'Tax cannot be negative.'; }
  if (tax !== undefined && amount !== undefined && tax > amount) { errors.taxAmount = 'Tax cannot be more than the amount.'; }
  if (values.expenseDate !== '' && !validDate(values.expenseDate)) { errors.expenseDate = 'Enter a valid date.'; }

  if (mode === 'submit') {
    if (amount === undefined) { errors.amount = errors.amount || 'Enter the amount.'; }
    else if (amount <= 0) { errors.amount = 'The amount must be more than zero.'; }
    if (values.expenseDate === '') { errors.expenseDate = 'Choose the expense date.'; }
    if (values.categoryId === undefined) { errors.categoryId = 'Choose a category.'; }
    if (category && category.requiresBusinessPurpose && values.notes.trim().length === 0) {
      errors.notes = 'This category needs a business purpose.';
    }
  }
  return errors;
}

export function hasErrors(errors: FormErrors): boolean {
  return Object.keys(errors).length > 0;
}
