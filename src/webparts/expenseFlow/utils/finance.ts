import { IExpense } from '../models/types';

export interface ISlice { label: string; value: number; }

/** Sums by category or department, biggest first; everything beyond `top` is folded into "Other". Pure. */
export function spendBy(expenses: ReadonlyArray<IExpense>, by: 'category' | 'department', top: number = 6): ISlice[] {
  const totals: { [label: string]: number } = {};
  expenses.forEach((e) => {
    const l = by === 'category' ? e.category : e.department;
    const label = l ? l.title : 'Uncategorised';
    totals[label] = (totals[label] || 0) + e.amount;
  });
  const sorted = Object.keys(totals).map((label) => ({ label, value: Math.round(totals[label] * 100) / 100 })).sort((a, b) => b.value - a.value);
  if (sorted.length <= top) { return sorted; }
  const head = sorted.slice(0, top - 1);
  const rest = sorted.slice(top - 1).reduce((sum, s) => sum + s.value, 0);
  return head.concat([{ label: 'Other', value: Math.round(rest * 100) / 100 }]);
}

export interface IMonthlySeries { labels: string[]; submitted: number[]; reimbursed: number[]; }

function monthIndex(iso: string | undefined): number | undefined {
  if (!iso) { return undefined; }
  const d = new Date(iso);
  return isNaN(d.getTime()) ? undefined : d.getFullYear() * 12 + d.getMonth();
}

/** The last `months` calendar months (oldest first): amount submitted and amount reimbursed in each. Pure. */
export function monthlySeries(expenses: ReadonlyArray<IExpense>, now: Date, months: number = 6): IMonthlySeries {
  const current = now.getFullYear() * 12 + now.getMonth();
  const labels: string[] = [];
  const submitted: number[] = [];
  const reimbursed: number[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = current - i;
    labels.push(new Date(Math.floor(m / 12), m % 12, 1).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }));
    submitted.push(0); reimbursed.push(0);
  }
  const slot = (iso: string | undefined): number => {
    const m = monthIndex(iso);
    return m === undefined ? -1 : months - 1 - (current - m);
  };
  expenses.forEach((e) => {
    const s = slot(e.submittedDate);
    if (s >= 0 && s < months) { submitted[s] += e.amount; }
    const r = slot(e.reimbursedDate);
    if (r >= 0 && r < months) { reimbursed[r] += e.amount; }
  });
  const round = (xs: number[]): number[] => xs.map((x) => Math.round(x * 100) / 100);
  return { labels, submitted: round(submitted), reimbursed: round(reimbursed) };
}

/** Amount reimbursed in each of the last `weeks` 7-day windows ending today (oldest first). Pure. */
export function weeklyPaid(expenses: ReadonlyArray<IExpense>, now: Date, weeks: number = 8): number[] {
  const day = 86400000;
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + day; // exclusive
  const out: number[] = [];
  for (let i = 0; i < weeks; i++) { out.push(0); }
  expenses.forEach((e) => {
    if (!e.reimbursedDate) { return; }
    const d = new Date(e.reimbursedDate);
    if (isNaN(d.getTime())) { return; }
    const t = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const back = Math.floor((end - 1 - t) / (7 * day));
    if (t < end && back >= 0 && back < weeks) { out[weeks - 1 - back] += e.amount; }
  });
  return out.map((x) => Math.round(x * 100) / 100);
}

export interface IFinanceKpis {
  approvedCount: number; approvedTotal: number;
  paidMonthCount: number; paidMonthTotal: number;
  avgDaysToPay: number | undefined;
}

export function financeKpis(expenses: ReadonlyArray<IExpense>, now: Date): IFinanceKpis {
  const month = now.getFullYear() * 12 + now.getMonth();
  const k: IFinanceKpis = { approvedCount: 0, approvedTotal: 0, paidMonthCount: 0, paidMonthTotal: 0, avgDaysToPay: undefined };
  let days = 0; let n = 0;
  expenses.forEach((e) => {
    if (e.status === 'Approved') { k.approvedCount += 1; k.approvedTotal += e.amount; }
    if (e.status === 'Reimbursed') {
      if (monthIndex(e.reimbursedDate) === month) { k.paidMonthCount += 1; k.paidMonthTotal += e.amount; }
      if (e.approvedDate && e.reimbursedDate) {
        const diff = (new Date(e.reimbursedDate).getTime() - new Date(e.approvedDate).getTime()) / 86400000;
        if (!isNaN(diff) && diff >= 0) { days += diff; n += 1; }
      }
    }
  });
  k.approvedTotal = Math.round(k.approvedTotal * 100) / 100;
  k.paidMonthTotal = Math.round(k.paidMonthTotal * 100) / 100;
  k.avgDaysToPay = n > 0 ? Math.round((days / n) * 10) / 10 : undefined;
  return k;
}

/** Batch id for one scheduling run, e.g. B-20260315-143005. */
export function makeBatchId(now: Date): string {
  const p = (n: number): string => (n < 10 ? '0' : '') + n;
  return 'B-' + now.getFullYear() + p(now.getMonth() + 1) + p(now.getDate()) + '-' + p(now.getHours()) + p(now.getMinutes()) + p(now.getSeconds());
}
