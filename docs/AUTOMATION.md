# Automation: what runs, and when

## The honest limit

ExpenseFlow is an SPFx web part. **It runs only while someone has a page showing it open in a browser.** There is no server, no scheduler and no background job. Anything described as "daily", "overnight" or "every N hours" will **not** happen by itself.

If you need genuinely time-based automation (reminders while nobody is online), use Power Automate or an Azure Function against the same lists. This web part does not replace that.

## 1. Event-driven behaviour (runs when a person acts)

These happen at the moment someone submits, approves, pays and so on. They are built in and do not need an automation row.

| Event | What happens |
| --- | --- |
| Submit | Receipt and policy checks run. The expense is routed to the level-1 approver, or held as **Missing Receipt** or **Policy Flag**. A Block-severity policy rule refuses the submit. Expense number `EXP-yyyy-nnnn` is assigned. |
| Routing | Chosen from **Approval Routing** by amount (first active rule by order). Up to three levels. A missing approver, or an approver who is the requester, **refuses** the submit instead of skipping a level. |
| Approve | Moves to the next level (a new approval row is created for that level) or becomes **Approved**. |
| Reject / Return | Expense becomes Rejected, or Returned for Changes with the reason added as a comment. |
| Receipt added / waived / policy overridden | The hold is released: the expense is checked again and routed or held again. |
| Schedule / mark paid | Reimbursement row created or updated; the expense becomes **Reimbursed** when paid. |
| Every status change | An **Expense History** row is written. |
| Notifications | In-app rows are written to **Expense Notifications** for the people affected (approver, employee). |

Routing and policy follow the **Approval Routing** and **Policy Rules** lists. Rows of type Routing, Policy or Notification in **Expense Automations** are shown in the admin screen but **do not change this behaviour**.

## 2. "Run automations now" (on demand)

On **Settings > Automations**, an Administrator can press **Run automations now**. One press does:

1. **Re-route stuck expenses.** Any expense sitting in "Submitted" (for example, routing failed earlier) is checked and routed or held. At most 25 per press.
2. **Send due reminders.** For each active Expense Automations row with `RuleType = Reminder` and trigger **Awaiting Approval** (reminds the current approver) or **Missing Receipt** (reminds the employee):
   - the expense must have been in that state longer than `DelayHours` (24 if blank),
   - `ThresholdAmount` and the category, if set, must match,
   - the same person must not already have a Reminder about that expense within that delay.
   At most 50 reminders per press.

The result (counts, failures, rules that were not run) is shown on screen. The report is not stored.

## 3. Rules the web part does not run

Rows that are not a supported Reminder are listed as "Not run" with the reason, and are never pretended to work. Unsupported examples: a Reminder with another trigger, a Routing rule, a Policy rule, a Notification rule.

## What is NOT automated

- Nothing runs on a timer or while no page is open.
- Email or Teams messages: only in-app notification rows are written.
- Reimbursements are never scheduled or paid automatically. A person does that.
- Reminders are not escalations: nobody is reassigned automatically.

## Who can run it

Only an Administrator (`run_automations`). The service checks this again; the button is not the only guard. AI cannot run it.
