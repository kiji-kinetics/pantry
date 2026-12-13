# Chat retention of a plan

This runbook covers the periods after which Kiji Pantry deletes old Portal chats
(Plan 112). Kiji staff set them for each plan. A shop cannot change them.

## Rules

- The rule of a plan is one row of `plan_chat_retention` in the global D1:
  `list_days` (1 to 3650) and `old_days` (7 to 3650). A chat with no message for
  `list_days` leaves the chat list. It is deleted `old_days` later.
- A plan with no row keeps each chat. On the day of the release, no plan has a row.
- A pinned chat, a workspace canvas chat, a chat with work and a chat with a fork stay.
- Each change gives the whole `old_days` as notice: no chat is deleted before
  `changed_at + old_days`. The same values again write nothing and keep the notice.
- The daily pass of each Organisation deletes at most 100 chats a day, oldest first.
- Settings › Billing shows the rule of the shop's plan to its owner and admins, and the
  agent reads it with `billing_account_read`.

## Operator surface

Both routes need a Portal sign-in whose user holds a support role.

```text
GET /v1/control/operator/chat-retention
```

Each support role reads the plans: `{ kind: "success", plans: [{ planId, name,
periods, changedAt }] }`. `periods` is `{ listDays, oldDays }`, or `null` for a plan
that keeps each chat.

```text
PUT /v1/control/operator/chat-retention
{ "planId": "beta", "periods": { "listDays": 30, "oldDays": 30 } }
```

Only `support_admin` changes a rule. `periods: null` removes the rule, and the plan
keeps each chat again. The answer is `{ kind: "success", plan }`.

| Answer | Code                          | Meaning                                              |
| ------ | ----------------------------- | ---------------------------------------------------- |
| 403    | `support_role_required`       | The user holds no support role (GET)                 |
| 403    | `support_admin_role_required` | The user is not `support_admin` (PUT)                |
| 422    | `chat_retention_invalid`      | An unknown plan, a value out of range, or other keys |

## Before the first rule

1. Apply `workers/platform/scripts/plan-112-chat-retention-global-d1-patch.sql` to the
   global D1 and `plan-112-chat-expiry-regional-d1-patch.sql` to each regional D1.
2. Release the Worker.
3. Set the rule. Tell the shops on the plan: their old chats show "Deleted on …" in the
   archived view for the notice period, and **Keep** saves a chat.
