# Billing — area guide

How an Organisation pays Kiji: the billing account, Pantry's own Stripe account, the use of
Kiji AI and Settings › Billing. Read [the root guide](../../AGENTS.md) first; this file adds only what is
particular to this area.

- **Spec:** [BIL-01](../../docs/specs/areas/billing/01-billing.md). A spec says what is built;
  change it in the same commit as the behavior.
- **Packages:** `@kiji-kinetics/area-billing` (`server/` for the Worker, `ui/` for the Portal)
  and `@kiji-kinetics/area-billing-contract` (`contract/`).
- **Agent tool family** (`server/agent-tools/`): `billing`.
- **Files, tables and public files:** `node scripts/check-layers.mjs --areas billing`, or
  [the layers page](../../docs/layers.md).

## The parts

Each part has one job. Keep a change inside one part:

- `server/account/` connects an Organisation to its Stripe customer. It knows no price.
- `server/payments/` is the only code that talks to Stripe, with the request in
  `contract/server/stripe-account.ts`. It knows no product and no use.
- `server/prices/` has what each model costs Kiji and what a shop pays for it. A new model of
  Kiji AI needs a line there first. It knows no Organisation.
- `server/meter/` stores the use of Kiji AI in the Organisation Actor, and takes each charge
  from the wallet in the same transaction.
- `server/wallet/` has the balance, the trial and the notices. It knows no model and no plan:
  a caller adds an amount or takes one.
- `server/reads/` gives the use and the balance to the page and the agent.
- `server/views/` only reads. The page and the agent share one view.
- A product that billing charges for gives a port, as Jev does in
  `server/jev-billing-port.ts`. Do not call the code of a product from here.

What a plan permits is in `foundation/tenancy/plans.ts`. What it costs belongs to this area.

## Rules

- Pantry keeps no card data. Stripe shows each card form.
- An Organisation where nothing changes writes nothing: compare before a write, and add no
  cron, no poll and no alarm without its cost for one idle Organisation.
- Our cost is for us. Give a shop its charge, and never the cost of a model.
- An open wallet decides if Kiji AI stops, and not the name of the plan. Open no wallet in
  production before a shop can buy credits.
- A count can come again. Take a charge only in the transaction that stores its count.
- A member sees their own use. The owner and an admin see the shop, and no name of a Project
  that they may not open.
- Only the owner starts a payment. An agent reads the billing state and changes nothing.
- A test uses a stand-in Stripe that only records and answers. No test calls Stripe.
