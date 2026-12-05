import { ApproverType, IPerson } from '../models/types';
import { IApprovalLevel } from './ruleEngine';

export type NextApproval =
  | { kind: 'final' }
  | { kind: 'next'; level: number; approverType: ApproverType; approver: IPerson }
  | { kind: 'blocked'; reason: string };

/**
 * After a person approves level `currentLevel` of `totalLevels`: is the expense fully approved, does it
 * move to the next level, or can it not move on (so nothing may be written)? Pure.
 * A next approver who is the requester, or who cannot be found, BLOCKS: a level is never skipped.
 */
export function nextApproval(currentLevel: number, totalLevels: number, chain: ReadonlyArray<IApprovalLevel>): NextApproval {
  if (currentLevel >= totalLevels) { return { kind: 'final' }; }
  const next = chain.filter((l) => l.level === currentLevel + 1)[0];
  if (!next) { return { kind: 'blocked', reason: 'The approval route has changed since this expense was submitted; ask an administrator.' }; }
  if (next.problem || !next.approver) { return { kind: 'blocked', reason: next.problem || 'The next approver could not be found.' }; }
  return { kind: 'next', level: next.level, approverType: next.approverType, approver: next.approver };
}
