import { IExpense } from '../models/types';

export type StepState = 'done' | 'current' | 'todo' | 'stopped';
export interface ILifecycleStep { key: string; label: string; state: StepState; note?: string; }

type LifecycleInput = Pick<IExpense, 'status' | 'currentLevel' | 'totalLevels'>;

const MAIN: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'draft', label: 'Draft' }, { key: 'submitted', label: 'Submitted' }, { key: 'approval', label: 'Awaiting approval' },
  { key: 'approved', label: 'Approved' }, { key: 'reimbursed', label: 'Reimbursed' }
];

/**
 * The steps shown on the lifecycle bar. Every state carries a text note as well as a shape,
 * so the bar never relies on colour alone. Pure; exported for tests.
 */
export function lifecycleSteps(e: LifecycleInput): ILifecycleStep[] {
  const step = (i: number, state: StepState, note?: string): ILifecycleStep => ({ key: MAIN[i].key, label: MAIN[i].label, state, note });

  if (e.status === 'Rejected') {
    return [step(0, 'done'), step(1, 'done'), { key: 'rejected', label: 'Rejected', state: 'stopped', note: 'Stopped' }];
  }
  if (e.status === 'Reimbursed') {
    return MAIN.map((_, i) => step(i, 'done'));
  }

  let at: number;
  let note: string | undefined;
  switch (e.status) {
    case 'Draft': at = 0; break;
    case 'Returned for Changes': at = 0; note = 'Returned for changes'; break;
    case 'Submitted': at = 1; break;
    case 'Missing Receipt': at = 1; note = 'On hold: receipt missing'; break;
    case 'Policy Flag': at = 1; note = 'On hold: policy review'; break;
    case 'Awaiting Approval': at = 2; note = e.totalLevels > 0 ? 'Level ' + Math.max(1, e.currentLevel) + ' of ' + e.totalLevels : undefined; break;
    default: at = 3; break; // Approved
  }
  return MAIN.map((_, i) => (i < at ? step(i, 'done') : i === at ? step(i, 'current', note || 'Current') : step(i, 'todo')));
}
