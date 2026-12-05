# Roles, access and what "security" means here

## Where roles come from

The **Expense Roles** list is the only source of truth. Only rows with `IsActive = Yes` count.

| Rule | Detail |
| --- | --- |
| Everyone is an Employee | No row is needed. |
| Roles add up | Someone with Approver and Finance has both. |
| Site Owner | A site owner (ManageWeb permission or site admin) is treated as an Administrator, with no row needed. |
| Department | A row with a Department limits that role to that department. A row without one is unrestricted. |
| Lookup fails | The user gets **Employee only** plus a small notice. A failed lookup can never produce a higher role. |

Roles: Employee, Approver, Finance, Finance Manager, Administrator. The code is in `core/roles.ts`; the role lookup is `RoleService.loadAccess`.

## What each role can do

The permission matrix is one typed table in `core/permissions.ts`, tested in `core/core.test.ts` and `core/submission.test.ts`. Row-level rules are applied on top by `can()`.

| | Employee | Approver | Finance | Finance Manager | Administrator |
| --- | :-: | :-: | :-: | :-: | :-: |
| Create, edit, submit, cancel **own** expenses; add receipts to own open expenses | yes | yes | yes | yes | yes |
| Approve / reject / return | | yes | **no** | yes | yes |
| Waive a receipt, override a policy flag (with a reason) | | | | yes | yes |
| Schedule and mark reimbursements paid | | | yes | yes | yes |
| Finance dashboard (approved and reimbursed spend) | | | yes | yes | yes |
| Full dashboard (missing receipts, policy flags) | | | | yes | yes |
| Approvals screen | | yes | | yes | yes |
| Settings: My notifications | yes | yes | yes | yes | yes |
| Settings: Automations, routing, policy, categories, cost centers, roles, app settings, run automations | | | | | yes |

Hard rules that hold regardless of role:

- **Nobody approves, rejects or returns their own expense.** Not an Approver, not an Administrator.
- **Nobody schedules or pays their own expense.**
- **Finance cannot approve.** It has no approve, reject or return permission.
- **Waive and override** are for another person's expense only, and need a written reason.
- **Internal comments** are visible only to staff who are not the requester.
- **AI can do nothing that changes an expense.** See `AI-GUARDRAILS.md`.
- An Administrator cannot switch off their own Administrator role row (lock-out guard).

## Who sees which expenses

Access is enforced **in the service layer's query filters** (`core/visibility.ts`, used by `ExpenseService.listVisible`), not just in the screens. Counts and totals (header tiles, Home, dashboard, queues) are computed only from rows the user may see, so they never reveal data the user cannot open.

| Role | Sees |
| --- | --- |
| Everyone | Their own expenses. |
| Approver, Finance Manager | Also expenses where they are the employee's manager or current approver, or hold an approval row. |
| Finance, Finance Manager | Also **Approved** and **Reimbursed** expenses (limited to their department if the role row has one). |
| Administrator | Everything. |

`ExpenseService.getById` applies the same rules to a single row, so a guessed ID cannot bypass the list filters. "Not found" and "not allowed" look identical on screen.

Finance Manager sees only their finance scope plus their approval scope, not every expense. Only Administrator sees everything.

## Important: this is not real security

**Hiding screens, buttons and filtering queries is a user-experience and consistency control, not a security boundary.** The web part runs in the user's browser with the user's own SharePoint permissions. Anyone who can read a list through the SharePoint UI, the REST API or a script can see everything their SharePoint permissions allow, whatever this app shows.

What the app enforces is only as strong as the **SharePoint permissions on the lists**. If every employee has Read on the Expenses list, every employee can read every expense by other means.

### Hardening step: item-level SharePoint permissions

Recommended before storing sensitive data:

1. Remove broad Read on **Expenses**, **Expense Approvals**, **Expense Receipts**, **Reimbursements**, **Expense History**, **Expense Comments**, **Expense Notifications** and **AI Suggestions**. Give employees Contribute with "read/edit only items they create" where the list offers it, or manage item permissions.
2. Break permission inheritance per item on creation (employee and their manager; add the approver on routing; add Finance when approved). This needs a trusted process (an automation or a service account), because a normal user cannot grant access to others.
3. Restrict **Expense Roles**, **Approval Routing**, **Policy Rules**, **Expense Settings**, **Expense Automations** and the reference lists to administrators for write, and to everyone for read only where needed.
4. Keep the Expense Receipts library private to the expense owner, their approvers and Finance.

The app does not set these permissions. Doing so needs a tenant change that was out of scope.

## If something looks wrong

- A user sees fewer screens than expected: check their row in Expense Roles (active, correct role, department).
- A notice says roles could not be loaded: the user is shown Employee access until the lookup works. Reload.
- A person is unexpectedly an Administrator: they are a site owner.
