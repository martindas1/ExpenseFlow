import { ActorType, IAppSettings, IAiSuggestion, ICategory, IExpense } from '../models/types';

/**
 * AI is an optional advisor. It may produce suggestions (stored in "AI Suggestions") that a
 * person accepts or dismisses. It has no code path to decide, waive, override or pay.
 */
export type AiAdvisoryAction = 'suggest_category' | 'extract_receipt' | 'explain_policy' | 'summarise_expense';

export const ADVISORY_ACTIONS: ReadonlyArray<AiAdvisoryAction> = [
  'suggest_category', 'extract_receipt', 'explain_policy', 'summarise_expense'
];

/** Everything AI must never do. Listed explicitly so tests and docs can enumerate it. */
export const FORBIDDEN_AI_ACTIONS: ReadonlyArray<string> = [
  'approve', 'reject', 'return', 'cancel', 'waive_receipt', 'override_policy', 'waive_policy',
  'schedule_reimbursement', 'mark_paid', 'release_payment', 'change_status', 'edit_expense'
];

export class AiForbiddenError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'AiForbiddenError';
    Object.setPrototypeOf(this, AiForbiddenError.prototype);
  }
}

/** Throws if an AI actor attempts anything other than an advisory action. */
export function assertAiAllowed(actorType: ActorType, action: string): void {
  if (actorType !== 'AI') { return; }
  if (ADVISORY_ACTIONS.indexOf(action as AiAdvisoryAction) < 0) {
    throw new AiForbiddenError('AI is not allowed to perform "' + action + '".');
  }
}

/** Advisory use of AI also requires the AIEnabled setting (default off) and respects AIBlockedActions. */
export function isAiAdvisoryAllowed(settings: IAppSettings, action: AiAdvisoryAction): boolean {
  if (!settings.aiEnabled) { return false; }
  return settings.aiBlockedActions.indexOf(action) < 0;
}

export interface IAiSuggestionDraft {
  type: IAiSuggestion['type'];
  suggestedValue: string;
  confidence: number;
}

/** The provider interface. Implementations return drafts only; they never write anything. */
export interface IAiProvider {
  readonly name: string;
  suggestCategory(merchant: string, notes: string, categories: ReadonlyArray<ICategory>): Promise<IAiSuggestionDraft | undefined>;
  extractReceiptFields(fileName: string): Promise<IAiSuggestionDraft | undefined>;
  explainPolicyFlag(expense: IExpense, ruleTitle: string): Promise<IAiSuggestionDraft | undefined>;
  summariseExpense(expense: IExpense): Promise<IAiSuggestionDraft | undefined>;
}

/** Default provider: does nothing. Everything works with this. */
export class NoopAiProvider implements IAiProvider {
  public readonly name: string = 'none';
  public suggestCategory(): Promise<IAiSuggestionDraft | undefined> { return Promise.resolve(undefined); }
  public extractReceiptFields(): Promise<IAiSuggestionDraft | undefined> { return Promise.resolve(undefined); }
  public explainPolicyFlag(): Promise<IAiSuggestionDraft | undefined> { return Promise.resolve(undefined); }
  public summariseExpense(): Promise<IAiSuggestionDraft | undefined> { return Promise.resolve(undefined); }
}
