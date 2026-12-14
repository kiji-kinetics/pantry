# Chat retention of a plan

This runbook covers the periods after which Kiji Pantry deletes old Portal chats, the
move of a shop to another plan, and the cold chats (Plan 112). Kiji staff set the
periods for each plan and move a shop. A shop cannot change either.

## Rules

- The rule of a plan is one row of `plan_chat_retention` in the global D1:
  `list_days` (1 to 3650) and `old_days` (7 to 3650). A chat with no message for
  `list_days` leaves the chat list. It is deleted `old_days` later.
- A plan with no row keeps each chat. Since 13 December 2026, `beta` has 30 + 30 days.
- A rule has no hidden period: the owner decided on 13 December 2026 that an old chat is
  deleted, not hidden.
- A pinned chat, a workspace canvas chat, a chat with work and a chat with a fork stay.
- Each change gives the whole `old_days` as notice: no chat is deleted before
  `changed_at + old_days`. The same values again write nothing and keep the notice.
- The daily pass of each Organisation deletes at most 100 chats a day, oldest first.
- Settings › Billing shows the rule of the shop's plan to its owner and admins, and the
  agent reads it with `billing_account_read`.
- The catalog has `beta`, each shop's plan, and `plus`, which no shop has until
  Pantry billing opens. A move of a shop to another plan gives the whole `old_days` of
  the new plan's rule as notice from the move.
- A chat that stays, pinned or on a plan with no rule, goes cold after 60 days with no
  message: the daily pass stores what its agent knows as one archive object and removes
  its Actors. The shop sees no change; the next message continues the chat.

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

```text
PUT /v1/control/operator/organisations/{organisationId}/plan
{ "planId": "plus" }
```

Only `support_admin` moves a shop. The answer is `{ kind: "success", plan: { planId,
name, changedAt } }`. A move to the plan that the shop has writes nothing and keeps the
time of the last move. `422 plan_invalid` names an unknown plan or other keys; `404
organisation_not_found` an Organisation that is not active; `409
organisation_placement_conflict` a move that wrote nothing because the Organisation moved
to another placement during the request: try again. The daily pass reads the plan from
the regional row of the shop, so a directory copy that lags deletes nothing.

## The release that removes the hidden period

Done on 13 December 2026, 15:05 UTC (pantry `258285f8`). Release the Worker first: the Worker of phase 5 (pantry `4be54e60`) reads the two
columns. Then apply `workers/platform/scripts/plan-112-no-hidden-global-d1-patch.sql` to
the global D1 and `plan-112-no-hidden-regional-d1-patch.sql` to each regional D1. The
schema gate lists an extra column as extra and does not fail before the drop. After the
drop, a rollback to `4be54e60` fails each chat read: roll back to `e839d161` instead.

## Before the release of phase 4

Apply `workers/platform/scripts/plan-112-phase-4-global-d1-patch.sql` to the global D1
and `plan-112-phase-4-regional-d1-patch.sql` to each regional D1, then release the
Worker. The schema gate refuses the Worker until both are applied.

## Before the first rule

1. Apply `workers/platform/scripts/plan-112-chat-retention-global-d1-patch.sql` to the
   global D1 and `plan-112-chat-expiry-regional-d1-patch.sql` to each regional D1.
2. Release the Worker.
3. Set the rule. Tell the shops on the plan: their old chats show "Deleted on …" in the
   archived view for the notice period, and **Keep** saves a chat.
