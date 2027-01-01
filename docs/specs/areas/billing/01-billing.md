# BIL-01 — Billing

Billing is how an Organisation pays Kiji. Kiji has one Stripe account of its own, and each
Organisation is one Stripe customer in it. A shop pays for three things: a plan with an amount
of Kiji AI for each month, credits for more Kiji AI, and paid Jev use (ORG-02). Stripe shows
each card form, so Pantry keeps no card data. Billing also counts the use of Kiji AI, the
models that Kiji pays for, and a wallet pays that use. Kiji AI is free for an Organisation
with no wallet. Billing is closed on each deployment, because no deployment has the Stripe
values.

## The parts

The area is `areas/billing`. Each part has one job, and a change of one part stays in it:

| Part            | Folder             | Its job                                                                    |
| --------------- | ------------------ | -------------------------------------------------------------------------- |
| Billing account | `server/account/`  | The records of the Stripe customer of an Organisation and of its plan      |
| Payments        | `server/payments/` | The customers, the Checkout, the Customer Portal and the webhook of Stripe |
| Price list      | `server/prices/`   | What a model costs Kiji, what a shop pays for it, the plans and credits    |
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

- Four cards (`SettingsCard`). "Kiji AI balance" says what is left, with a bar, each amount
  with its end, and that Kiji AI stops at the end of the balance. When nothing is left, it
  links to the AI account. With no wallet it says "Free now". "Plan and credits" has the plan,
  the chat history of the plan, and what the shop can buy. "Kiji AI use" has the answers
  and the money of this month or the last one, by work, by member and by project. The
  projects show when the use is in two projects or more. "Jev use" has the free use of the month
  against its limit with a bar, the date the free use starts again, paid use, and the
  charge of the month against the spending limit with a bar, and the payment state of Jev. On the Organisation's own
  key, "Jev use" has one row: TypeSafe bills that key.
- The chat history is the expiry rule of the plan (Plan 112, FND-03), as `plan.chatHistory`
  of the view: "A chat with no message for 60 days is deleted. A pinned chat stays.", or
  "Each chat stays." when the plan has no rule.
- The payment state of Jev is `none`, `active`, `past_due` or `canceled`. `past_due` and
  `canceled` stop paid use, and free use continues.
- For Jev the owner gets one button. "Set up payment" opens Stripe Checkout in subscription mode
  with the one metered price. After payment is set up, "Manage payment" opens the Stripe
  Customer Portal, for the card and the invoices. Stripe returns the owner to the page.
  Each button that opens a page of Stripe is the operation `payment_page.open` (FND-12). It
  is level 4, so the person signs in again with a passkey or with Google. It answers the
  address of the page of Stripe, and the person pays there.
  Pantry shows no card form and keeps no card data.
- An admin reads "Only the owner can set up or manage payment." When paid Jev use is closed,
  the page says that its payment setup is not open yet.
- The link "Change paid use in Jev" opens Settings › Jev at `#jev-paid-use`. The page
  keeps no copy of a balance.

### Plans and credits

- **The price list.** `prices/products.ts` has each price and amount one time. The Stripe
  prices come from it (`scripts/stripe-billing/set-up.mjs`). Tax comes on top.

  | Plan    | Each month    | Kiji AI included |
  | ------- | ------------- | ---------------- |
  | Starter | ¥3,000, $25   | ¥500, $3         |
  | Growth  | ¥9,800, $75   | ¥2,000, $13      |
  | Pro     | ¥29,800, $200 | ¥6,000, $38      |

  Credits are ¥1,000, ¥3,000 or ¥10,000, or $10, $20 or $60. They need no plan and end 180 days
  after the payment. There is no automatic purchase.

- **Who sees them.** A shop with a wallet, from the first moment of the sale on. `sales` of the
  view is null for each other shop, and the server refuses a purchase (`billing_closed`).
- **Who buys.** The owner chooses the plan and has the card. The owner can give admins the
  right to buy credits: the capability `billing.account.manage` on the Access page. A new
  owner reads that another person set up the card.
- **The purchase.** Pantry opens Stripe Checkout and gives nothing before the webhook says that
  the payment passed. Stripe asks for the tax number of a business, and credits get an invoice
  too. A Stripe price that differs from the price list is refused.
- **The currency.** The first payment sets it, because Stripe keeps one currency for a customer.
  The trial and the use so far move to it at the fixed rate. The price of Jev is in dollars, so
  a shop with paid Jev use buys in dollars.
- **A change of plan** is on the Stripe Customer Portal. A larger plan starts now, and the month
  gets the larger amount. A smaller plan starts with the next month. The plan ends at the end
  of the month that is paid.
- **The plan of the Organisation** (FND-01) follows the payment. When the plan ends, the shop is
  on Beta again.
- **A failed payment.** Stripe tries again. The page says that the payment failed.
- **The archive** of a shop first ends its plan at Stripe. When Stripe does not answer, the shop
  stays open (`billing_provider_unavailable`). A restored shop has no plan. It keeps the month
  that it paid and its credits until their end. A plan that is paid after the archive, on a page
  that was open before, ends at once, and the log says `billing.plan_of_archived_shop_ended`, so
  that Kiji staff return the payment.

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
  the Organisation Actor, have the currency (yen or US dollars) and the amounts: the trial,
  the month of a plan, and credits. Each amount has its used part, and it can have an end date.
  The one that ends first is used first.
- **To open one.** An Organisation that is made after the first moment of the sale gets its
  wallet with the trial, ¥500 or $3, at its first use of Kiji AI or the first look at the
  balance (`shop-wallet.ts`). An older one stays free. A `support_admin` can open its wallet with
  `PUT …/operator/organisations/:id/ai-wallet`. A repeat changes nothing.
- **The month of a plan.** `ai_wallet_plan` has the included amount, the end of the last paid
  month and if the plan renews. The paid month is one amount that ends with the month. A new
  month counts from its first moment, for 7 days, while Stripe takes the payment. Its row comes
  with its first charge or its payment, so no timer starts a month. The payment gives it its
  true end.
- **Money that goes back.** A full refund or a dispute ends the credits of that payment. The
  amount keeps its row, so a late event cannot bring it back.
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

- `organisation_billing_account` (regional D1) keeps the Stripe customer, and for Jev the
  subscription, the payment state and the time of the last Stripe event that changed the
  row. Pantry makes the row and the Stripe customer only when a person opens the first
  payment page. An Organisation that never did has no row and no Stripe object.
- `organisation_plan_subscription` (regional D1) keeps the plan: its Stripe subscription, the
  payment state, the end of the month, if it renews, and who paid first. The row starts with the
  first paid month.
- `POST /webhooks/stripe-billing` takes the events of Pantry's own Stripe account, with
  its own signing secret: `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`, `customer.subscription.updated`,
  `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded` and
  `charge.dispute.created`. It finds the account by the Stripe customer.
- **What an event is about.** The metadata `pantry_product` of the Stripe object says `plan` or
  `credits`. An object without it is about Jev, whose flow did not change.
- **A plan event** only says that something changed. Pantry reads the subscription from Stripe
  and applies its state of now, so the order of the events does not matter. The wallet gets the
  change first, then the plan of the Organisation, and the row last. A retry of Stripe after a
  fault runs in full, and a repeat writes nothing.
- **A credits event** adds one amount with the id of its payment, so a repeat adds nothing.
- **A Jev event** is compared with the row and writes only on a change. An event older than the
  last change is ignored. Jev gets the change first and the row last.

### Agents

`billing_account_read` (`server/agent-tools/billing/`, the family `billing`, the capability
`billing.account.read`) gives the view of Settings › Billing, for the owner or an admin
only. The value enters the turn under the source label `billing_account`, which only the
owner and the admins read. `ai_use_read` gives the use of Kiji AI and `ai_balance_read` what
is left, with the same rules as the page. `payment_page.open` is for people only
(`humanOnly: secret`): no chat gets the address. The agent has no tool that buys, and none for payment
setup, paid use, the spending limit or the wallet.

## Contracts

- The functions: `openPaymentPage` and `paymentPageStop` (`server/payments/payment-page.ts`),
  `applyStripeBillingEvent` and `readBillingView`. The port `planStop`
  (`contract/server/plan-stop.ts`) lets the archive end the plan. The view is `BillingView` in
  `packages/control-api/src/portal/billing.ts`.
- The Worker secrets `PANTRY_STRIPE_BILLING_SECRET_KEY` and
  `PANTRY_STRIPE_BILLING_WEBHOOK_SECRET` and the var `PANTRY_STRIPE_BILLING_PRICE_ID` are
  optional (`stripeBillingConfig`). Without the two secrets billing is closed. In production, a
  test-mode key keeps it closed too. Each product opens alone: paid Jev use with the price id,
  and plans, credits and the wallets of new shops with the var `PANTRY_KIJI_AI_SALES_FROM`, an
  ISO time. Without that var nothing changes for a shop.
- `STRIPE_API_VERSION` is the version of the Stripe API of each request and of the webhook.
- The D1 tables of the area are `organisation_billing_account` and
  `organisation_plan_subscription` (regional) and `kiji_ai_trial` (global). The purge of an
  Organisation erases the first two (`server/purge-entries.ts`) and keeps the third. `ai_use` and the wallet go with the
  storage of the Organisation Actor.
- The meter and the wallet: `storeAiUse`, `readAiUse`, `readAiWallet`, `openAiWallet`,
  `applyAiPayment` and `markAiWalletTold` of the Organisation Actor (`OrganisationBillingRpc`), in its billing
  layer `organisation-billing-actor.ts`.
- The views: `AiUseView` in `packages/control-api/src/portal/ai-use.ts`, which also lists the
  kinds of work, and `AiBalanceView` in `portal/ai-balance.ts`. Money is in the minor unit:
  whole yen, or cents.

The control routes (`server/control/routes/`):

| Route                                                  | Role            | Purpose                                                                             |
| ------------------------------------------------------ | --------------- | ----------------------------------------------------------------------------------- |
| `GET /v1/control/organisations/:id/billing`            | Admin           | The billing view                                                                    |
| `PUT /v1/control/operator/organisations/:id/ai-wallet` | `support_admin` | `{ currency }`, `JPY` or `USD`; opens the wallet of Kiji AI and answers the balance |

A role below the route's role gets 404. The operation `payment_page.open` takes the page
(`setup`, `manage`, a plan or credits) and the `returnPath`. The owner may open each page, and
an admin with the right only the page of the credits. Another person gets 404
(`payment_owner_only`). When Stripe does not answer, the answer is 409
(`billing_provider_unavailable`).

## Rules and limits

| Action                   | Viewer and operator | Admin          | Owner | Agent                  |
| ------------------------ | ------------------- | -------------- | ----- | ---------------------- |
| Read the billing state   | No                  | Yes            | Yes   | `billing_account_read` |
| Read the use of Kiji AI  | Their own           | Yes            | Yes   | `ai_use_read`          |
| Read the balance         | No                  | Yes            | Yes   | `ai_balance_read`      |
| Buy credits              | No                  | With the right | Yes   | No                     |
| Choose a plan            | No                  | No             | Yes   | No                     |
| Set up or manage payment | No                  | No             | Yes   | No                     |

- **Capabilities.** An agent can ask for `billing.account.read` in the permission prompt.
  `billing.account.manage` lets an admin buy credits on the page. No tool uses it, and an agent
  cannot ask for it.
- **Idle cost.** Billing adds no cron, no alarm and no poll. A webhook event that changes
  nothing writes nothing. An Organisation with no paid use has no billing row and gets no
  event. An Organisation with no answer of Kiji AI has no row in `ai_use`. 600 answers in a
  month write about 3,000 rows, which cost about $0.003. With a wallet each count writes one
  row more, so the same month costs about $0.006. An Organisation with no wallet has no
  wallet row, and a run that asks the wallet writes nothing. A paid plan gets about three events
  in a month and writes about four rows. A new shop that nobody opens writes nothing.
- **Neighbours.** ORG-02 owns Jev, its free use, its price and its limit. FND-01 owns the
  Organisation and its plan. FND-06 owns the members, the roles and the capabilities.

## Open work

- A new wallet shows its trial in yen until the first payment, also for a shop outside Japan.
- The price of paid Jev use is in dollars, so a shop that pays in yen cannot start it.
- An open wallet cannot close, and staff cannot change an amount.
- The rate of 160 yen for one dollar changes only with a release.
- The row of a run stays while the Organisation exists. No rule deletes an old row.
- No deployment has the Stripe values. The owner makes the Kiji Stripe account, and the
  meter and the price of Jev. `scripts/stripe-billing/set-up.mjs` makes the
  rest. No journey and no run of that script used real Stripe.
- The meter of Jev has the event name `pantry_jev_input_tokens`. It adds up `value` and
  finds the customer in `stripe_customer_id`. Its one metered price is the price of ORG-02,
  84 cents for each 10,000,000 tokens, and its id is `PANTRY_STRIPE_BILLING_PRICE_ID`.
- Do the first test on real Stripe in test mode on a deployment that is not production,
  because production refuses a test key. Make one payment and one meter event, and read the
  next invoice.
- An archive of an Organisation does not cancel its Stripe subscription of paid Jev use.
- A change of the Stripe customer in Stripe itself (a merge or a delete) has no handler.
- Two events of one customer that arrive in the same instant can apply in the wrong
  order, because an event that changes nothing stores no time. The next subscription
  event of Stripe repairs the state.

## Sources

- Until 24 December 2026 this text was a part of
  [ORG-02](../organisation/02-jev-from-kiji.md).
