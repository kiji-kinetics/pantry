# BIL-01 — Billing

Billing is how an Organisation pays Kiji. Kiji has one Stripe account of its own, and each
Organisation is one Stripe customer in it. Today billing carries paid Jev use only (ORG-02)
and is closed on each deployment, because no deployment has the Stripe values. Stripe shows
each card form, so Pantry keeps no card data.

## The parts

The area is `areas/billing`. Each part has one job, and a change of one part stays in it:

| Part            | Folder             | Its job                                                                    |
| --------------- | ------------------ | -------------------------------------------------------------------------- |
| Billing account | `server/account/`  | The record that connects one Organisation to one Stripe customer           |
| Payments        | `server/payments/` | The customers, the Checkout, the Customer Portal and the webhook of Stripe |
| Views           | `server/views/`    | The one read that the Billing page and the agent share                     |
| Contract        | `contract/`        | The Stripe configuration, the meter event of Jev and the name of a plan    |

Billing knows no code of a product that it bills. Jev gives its use and takes its payment
state through the port `jevBilling` (`server/jev-billing-port.ts`), which the Worker
registers. What a plan permits is in `foundation/tenancy/plans.ts`.

## What it does

### Settings › Billing

Settings › Billing (`areas/billing/ui/features/billing/route.tsx`) reads the billing
view (`GET …/billing`). Only the owner and an admin read it; another member reads "Only
the owner or an admin can see billing."

- Two cards (`SettingsCard`). "Plan and payment" has the plan, the chat history of the
  plan, and the payment state with its button. "Jev use" has the free use of the month
  against its limit with a bar, the date the free use starts again, paid use, and the
  charge of the month against the spending limit with a bar. On the Organisation's own
  key, "Jev use" has one row: TypeSafe bills that key.
- The chat history is the expiry rule of the plan (Plan 112, FND-03), as `plan.chatHistory`
  of the view: "A chat with no message for 60 days is deleted. A pinned chat stays.", or
  "Each chat stays." when the plan has no rule.
- The payment state is `none`, `active`, `past_due` or `canceled`. `past_due` and
  `canceled` stop paid use, and free use continues.
- The owner gets one button. "Set up payment" opens Stripe Checkout in subscription mode
  with the one metered price. After payment is set up, "Manage payment" opens the Stripe
  Customer Portal, for the card and the invoices. Stripe returns the owner to the page.
  Pantry shows no card form and keeps no card data.
- An admin reads "Only the owner can set up or manage payment." When billing is closed,
  the page says that payment setup is not open yet.
- The link "Change paid use in Jev" opens Settings › Jev at `#jev-paid-use`. The page
  keeps no copy of a balance.

### The billing account and the webhook

- `organisation_billing_account` (regional D1) keeps the Stripe customer, the
  subscription, the payment state and the time of the last Stripe event that changed the
  row. Pantry makes the row and the Stripe customer only when the owner starts payment
  setup. An Organisation with no paid use has no row and no Stripe object.
- `POST /webhooks/stripe-billing` takes the events of Pantry's own Stripe account, with
  its own signing secret: `checkout.session.completed`, `customer.subscription.updated`,
  `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`. It finds
  the account by the Stripe customer, compares the event with the row and writes only on
  a change. An event older than the last change is ignored. Jev gets the change first and
  the row last, so a retry of Stripe after a fault runs in full.

### Agents

`billing_account_read` (`server/agent-tools/billing/`, the family `billing`, the capability
`billing.account.read`) gives the view of Settings › Billing, for the owner or an admin
only. The value enters the turn under the source label `billing_account`, which only the
owner and the admins read. The agent has no tool for payment setup, paid use or the
spending limit.

## Contracts

- The functions: `startBillingPaymentSetup`, `openBillingPaymentPortal`,
  `applyStripeBillingEvent` and `readBillingView`. The view is `BillingView` in
  `packages/control-api/src/portal/billing.ts`.
- The Worker secrets `PANTRY_STRIPE_BILLING_SECRET_KEY` and
  `PANTRY_STRIPE_BILLING_WEBHOOK_SECRET` and the var `PANTRY_STRIPE_BILLING_PRICE_ID` are
  optional (`stripeBillingConfig`). Without them billing is closed. In production, a
  test-mode key keeps it closed too.
- `organisation_billing_account` is the one D1 table of the area. The purge of an
  Organisation erases the row (`server/purge-entries.ts`).

The control routes (`server/control/routes/billing.ts`):

| Route                                                 | Role  | Purpose                                                      |
| ----------------------------------------------------- | ----- | ------------------------------------------------------------ |
| `GET /v1/control/organisations/:id/billing`           | Admin | The billing view                                             |
| `POST /v1/control/organisations/:id/billing/checkout` | Owner | `{ returnPath }`; answers the Stripe Checkout address        |
| `POST /v1/control/organisations/:id/billing/portal`   | Owner | `{ returnPath }`; answers the Stripe Customer Portal address |

A role below the route's role gets 404.

## Rules and limits

| Action                   | Viewer and operator | Admin | Owner | Agent                  |
| ------------------------ | ------------------- | ----- | ----- | ---------------------- |
| Read the billing state   | No                  | Yes   | Yes   | `billing_account_read` |
| Set up or manage payment | No                  | No    | Yes   | No                     |

- **Capabilities.** An agent can ask for `billing.account.read` in the permission prompt.
  `billing.account.manage` is in the catalogue only: no tool uses it, and an agent cannot
  ask for it.
- **Idle cost.** Billing adds no cron and no poll. A webhook event that changes nothing
  writes nothing. An Organisation with no paid use has no billing row and gets no event.
- **Neighbours.** ORG-02 owns Jev, its free use, its price and its limit. FND-01 owns the
  Organisation and its plan. FND-06 owns the members, the roles and the capabilities.

## Open work

- No deployment has the Stripe values. The owner makes the Kiji Stripe account, its meter
  and its price (Plan 95 step 6). No journey ran on real Stripe (Plan 95 J7).
- An archive or a purge of an Organisation does not cancel its Stripe subscription.
- A change of the Stripe customer in Stripe itself (a merge or a delete) has no handler.
- Two events of one customer that arrive in the same instant can apply in the wrong
  order, because an event that changes nothing stores no time. The next subscription
  event of Stripe repairs the state.

## Sources

- [Plan 95](../../../plan-95-pantry-own-accounts.md), step 6. Until 24 December 2026 this
  text was a part of [ORG-02](../organisation/02-jev-from-kiji.md).
