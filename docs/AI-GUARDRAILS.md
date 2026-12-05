# AI guardrails

## Position

AI is an **optional advisor**. It is **off by default** and this web part **ships without any AI provider**. Everything works with AI off.

## What AI may do

Advice only, and only when the `AIEnabled` setting is true and the action is not listed in `AIBlockedActions`:

`suggest category`, `extract receipt fields`, `explain policy`, `summarise expense`.

- Output goes **only** to the **AI Suggestions** list as a Pending suggestion (`AiSuggestionService.record`).
- The same action is logged in **Expense History** with `ActorType = AI`.
- A **person** accepts or dismisses it. Accepting records the decision; it does not change the expense. The person fills any form field themselves.
- Wherever AI content appears (Expense Details, history) it carries an **"AI suggestion"** label.

## What AI can never do

There is **no code path** for any of these. They are listed in `core/aiGuard.ts` (`FORBIDDEN_AI_ACTIONS`):

approve, reject, return, cancel, waive receipt, override policy, waive policy, schedule reimbursement, mark paid, release payment, change status, edit expense.

## How that is enforced

| Layer | Control |
| --- | --- |
| Permission matrix | `can()` returns false for any `ActorType = AI`, for every action. |
| State machine | `validateTransition` refuses any transition for an AI actor. |
| Workflow service | `WorkflowService.transition` is the only way status changes. It refuses AI before reading or writing anything. |
| Payments, admin, automations | The permission check refuses AI (`mark_paid`, `schedule`, every `manage_*`, `run_automations`). |
| AI service | `AiSuggestionService` has no method that touches an expense, approval or reimbursement. |
| Guard | `assertAiAllowed(actorType, action)` throws `AiForbiddenError` for anything that is not an advisory action. |

These are covered by unit tests (`core/core.test.ts`, `core/submission.test.ts`, `core/admin.test.ts`).

## Provider interface

`IAiProvider` (`core/aiGuard.ts`) returns **drafts only**: it never writes. The shipped `NoopAiProvider` returns nothing. A real provider would be added behind this interface.

## Secrets and endpoints

- **No API keys, model endpoints or credentials are in client code.** A browser bundle cannot keep a secret.
- A real provider must be a server you control (for example an Azure Function behind your sign-in) that the web part calls with the user's own token, and that holds the keys. That is not built.

## Settings

| Setting | Meaning | Default |
| --- | --- | --- |
| `AIEnabled` | Master switch (true or false). | false |
| `AIMode` | Free text, for your own notes. | blank |
| `AIBlockedActions` | Comma list of advisory actions to switch off. | blank |

Settings > AI shows the status and both lists, read only. Change `AIEnabled` under Settings > App settings.

## Before enabling a provider

1. Decide where the model runs and what data leaves the tenant. Expense data can include personal and financial details.
2. Keep keys server-side.
3. Keep the "AI suggestion" label and the person-decides step.
4. Do not add any action that changes status, pays or waives; the tests will fail if the state machine or permission matrix is loosened.
