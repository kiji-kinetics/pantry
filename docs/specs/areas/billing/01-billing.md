# BIL-01 — Billing

Billing is how an Organisation pays Kiji. Kiji has one Stripe account of its own, and each
Organisation is one Stripe customer in it. Today billing carries paid Jev use only (ORG-02)
and is closed on each deployment, because no deployment has the Stripe values. Stripe shows
each card form, so Pantry keeps no card data. Billing also counts the use of Kiji AI, the
models that Kiji pays for. A wallet pays that use. Kiji AI is free for an Organisation with
no wallet, and Kiji staff open each wallet by hand. Nobody can buy an amount yet, so no
Organisation in production gets a wallet before credits are on sale.

## The parts

The area is `areas/billing`. Each part has one job, and a change of one part stays in it:

| Part            | Folder             | Its job                                                                    |
| --------------- | ------------------ | -------------------------------------------------------------------------- |
| Billing account | `server/account/`  | The record that connects one Organisation to one Stripe customer           |
| Payments        | `server/payments/` | The customers, the Checkout, the Customer Portal and the webhook of Stripe |
| Price list      | `server/prices/`   | What each model of Kiji AI costs Kiji, and what a shop pays for it         |
| Meter           | `server/meter/`    | The use of Kiji AI: who, for what, how many tokens, and what it cost       |
| Wallet          | `server/wallet/`   | What a shop has left for Kiji AI, the trial, the stop and the notices      |
| Views           | `server/views/`    | The one read that the Billing page and the agent share                     |
| Reads           | `server/reads/`    | The balance and the use of Kiji AI, for the page and the agent (FND-12)    |
| Contract        | `contract/`        | The Stripe values, the meter event of Jev, plan names and the balance card |

Billing knows no code of a product that it bills. Jev gives its use and takes its payment
state through the port `jevBilling` (`server/jev-billing-port.ts`), which the Worker
registers. The agent runs ask for admission and give their use through the port
`platformModelUse` (`foundation/agent/models/platform-model-use.ts`). What a plan permits is in
`foundation/tenancy/plans.ts`.

## What it does

### Settings › Billing

Settings › Billing (`areas/billing/ui/features/billing/route.tsx`) reads the billing
view (`GET …/billing`). Only the owner and an admin read it; another member reads "Only
the owner or an admin can see the plan and the payment.", with their own use of Kiji AI
below it.

- Four cards (`SettingsCard`). "Kiji AI balance" says what is left and that Kiji AI stops at
  the end of it, with a bar of the part that is left. When nothing is left, it links to the
  AI account. With no wallet it says "Free now". "Plan and payment" has the plan, the chat
  history of the plan, and the payment state with its button. "Kiji AI use" has the answers
  and the money of this month or the last one, by work, by member and by project. The
  projects show when the use is in two projects or more. "Jev use" has the free use of the month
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

### The use of Kiji AI

- **What is counted.** Each agent run on the key of Kiji: the chat, Slack, automations,
  email, WhatsApp, the assistant of the Inbox, receipts and the tests of an agent. The key
  comes only with a lease (FND-04), and the lease carries the meter, so a run that has the
  key also counts its use. A run on the Organisation's own OpenAI, Anthropic or Google
  account has no meter. Jev has its own count (ORG-02).
- **One row for each run.** `ai_use`, in the SQLite of the Organisation Actor, has the
  turn, the Case, the member who asked, the work, the model, the calls, the four token
  counts and the cost in millionths of a US dollar. A row has no text of the turn. The
  member is null for work that no person started, such as a mail from a customer.
- **No double count.** After each model call the run sends its whole use so far. The
  Actor changes the row only when the count has more calls, so a repeat or a late count
  changes nothing. A count that got lost is in the next one, and the end of the run sends
  the last one again. The model stream never waits for a count. A turn that starts again
  has a second row, because the models did that work too. It stays one answer.
- **The cost.** `model-prices.ts` has the price of each model for new input, cached input,
  cache writes and output. A model of Kiji AI with no price does not compile. The row keeps
  the cost of the day of the run, so a new price changes no past row.
- **The read `ai_use.read`** gives the answers and the money of a UTC month, for the whole
  and for each part. With a wallet the money is what the wallet paid (`charged`). With no
  wallet it is the price of the use in yen (`price`), and the page says that Kiji AI is free
  now. The cost of a model for Kiji is in no answer. The owner and an admin get the
  Organisation. Another member gets only their own use.
- **Members and projects.** A row names the member and the Case, and the read finds the
  names. When a Case moves to another Project, its use moves with it. A Project that the
  reader may not open is in "Projects that you cannot open", with no name. The use of
  people who left is in "Former members".

### The wallet of Kiji AI

- **The price.** A shop pays two times what the models cost Kiji, at a fixed rate of 160 yen
  for one dollar (`prices/charge.ts`). An amount is a whole number of millionths of its
  currency. A page shows whole yen or cents, and an amount above zero shows as one at least.
- **The wallet decides, not the plan.** `ai_wallet` and `ai_wallet_amount`, in the SQLite of
  the Organisation Actor, have the currency (yen or US dollars) and the amounts. Each amount
  has its used part, and it can have an end date. The one that ends first is used first. The
  currency of a wallet does not change.
- **To open one.** A `support_admin` sends `PUT …/operator/organisations/:id/ai-wallet`. A
  repeat changes nothing. The wallet starts with the trial, ¥500 or $3.
- **One trial for each person.** The trial belongs to the person who has owned the
  Organisation the longest. `kiji_ai_trial` (global D1) keeps the person and the
  Organisation, also after the Organisation is deleted. Another Organisation of the same
  person gets a wallet with nothing in it.
- **The charge.** The meter stores a count and takes its charge in one transaction. A count
  has the whole run so far, so the wallet pays only what is new in it. A repeat takes
  nothing. An answer that runs is never stopped: when it costs more than what is left, Kiji
  pays the rest. `ai_use.charge_micro` keeps what the wallet paid, and null means free.
- **The stop.** Before an agent run gets the key of Kiji, the lease asks the port (FND-04).
  With nothing left the run ends with `platform_model_balance_used_up`, and no model is
  called. A run on the Organisation's own AI account does not ask. When the Actor does not
  answer, the run does not start.
- **What people see.** The chat and the Slack thread say that the balance is used up and how
  to get answers again. After an amount is added, Retry in the chat works, and the next
  message in the thread gets its answer. Mail and WhatsApp messages stay in the Inbox. The
  mail agent tries again with growing waits for some hours, and a person can always answer.
  A test of an agent ends as "budget exhausted", which is no verdict about the agent.
- **The notices.** At 80% and at the end, the operations channel gets one card with the
  button "Open Billing", one time for each newest amount. The count or the refused run that
  finds the state sends the card, so there is no timer. When Slack does not answer, the next
  use tries again. The Today page has a row for the owner and an admin in both states, also
  in an Organisation with no Slack.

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
owner and the admins read. `ai_use_read` gives the use of Kiji AI and `ai_balance_read` what
is left, with the same rules as the page. The agent has no tool for payment setup, paid
use, the spending limit or the wallet.

## Contracts

- The functions: `startBillingPaymentSetup`, `openBillingPaymentPortal`,
  `applyStripeBillingEvent` and `readBillingView`. The view is `BillingView` in
  `packages/control-api/src/portal/billing.ts`.
- The Worker secrets `PANTRY_STRIPE_BILLING_SECRET_KEY` and
  `PANTRY_STRIPE_BILLING_WEBHOOK_SECRET` and the var `PANTRY_STRIPE_BILLING_PRICE_ID` are
  optional (`stripeBillingConfig`). Without them billing is closed. In production, a
  test-mode key keeps it closed too.
- The D1 tables of the area are `organisation_billing_account` (regional) and
  `kiji_ai_trial` (global). The purge of an Organisation erases the first
  (`server/purge-entries.ts`) and keeps the second. `ai_use` and the wallet go with the
  storage of the Organisation Actor.
- The meter and the wallet: `storeAiUse`, `readAiUse`, `readAiWallet`, `openAiWallet` and
  `markAiWalletTold` of the Organisation Actor (`OrganisationBillingRpc`), in its billing
  layer `organisation-billing-actor.ts`.
- The views: `AiUseView` in `packages/control-api/src/portal/ai-use.ts`, which also lists the
  kinds of work, and `AiBalanceView` in `portal/ai-balance.ts`. Money is in the minor unit:
  whole yen, or cents.

The control routes (`server/control/routes/`):

| Route                                                  | Role            | Purpose                                                                             |
| ------------------------------------------------------ | --------------- | ----------------------------------------------------------------------------------- |
| `GET /v1/control/organisations/:id/billing`            | Admin           | The billing view                                                                    |
| `POST /v1/control/organisations/:id/billing/checkout`  | Owner           | `{ returnPath }`; answers the Stripe Checkout address                               |
| `POST /v1/control/organisations/:id/billing/portal`    | Owner           | `{ returnPath }`; answers the Stripe Customer Portal address                        |
| `PUT /v1/control/operator/organisations/:id/ai-wallet` | `support_admin` | `{ currency }`, `JPY` or `USD`; opens the wallet of Kiji AI and answers the balance |

A role below the route's role gets 404.

## Rules and limits

| Action                   | Viewer and operator | Admin | Owner | Agent                  |
| ------------------------ | ------------------- | ----- | ----- | ---------------------- |
| Read the billing state   | No                  | Yes   | Yes   | `billing_account_read` |
| Read the use of Kiji AI  | Their own           | Yes   | Yes   | `ai_use_read`          |
| Read the balance         | No                  | Yes   | Yes   | `ai_balance_read`      |
| Set up or manage payment | No                  | No    | Yes   | No                     |

- **Capabilities.** An agent can ask for `billing.account.read` in the permission prompt.
  `billing.account.manage` is in the catalogue only: no tool uses it, and an agent cannot
  ask for it.
- **Idle cost.** Billing adds no cron, no alarm and no poll. A webhook event that changes
  nothing writes nothing. An Organisation with no paid use has no billing row and gets no
  event. An Organisation with no answer of Kiji AI has no row in `ai_use`. 600 answers in a
  month write about 3,000 rows, which cost about $0.003. With a wallet each count writes one
  row more, so the same month costs about $0.006. An Organisation with no wallet has no
  wallet row, and a run that asks the wallet writes nothing.
- **Neighbours.** ORG-02 owns Jev, its free use, its price and its limit. FND-01 owns the
  Organisation and its plan. FND-06 owns the members, the roles and the capabilities.

## Open work

- A plan includes no amount of Kiji AI yet, and nobody can buy one. Until then an
  Organisation whose trial is used up can go on only with its own AI account.
- An open wallet cannot close, and staff cannot change an amount.
- The rate of 160 yen for one dollar changes only with a release.
- The row of a run stays while the Organisation exists. No rule deletes an old row.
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
