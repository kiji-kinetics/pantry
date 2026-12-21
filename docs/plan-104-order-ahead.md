# Plan 104 — Order ahead and pick up, with "my usual"

Status: phases 1 and 2 are built on branch `plan-104-order-ahead` (4 December 2026), from
`origin/dev` `38920b516`. Both phases are on `dev` and in production (checked on 22 December
2026: the release of `dev` `21e336b50`, 21 December 2026, 06:30 UTC, holds them, and the live Portal shows the
Order ahead settings). The owner asked for the
build on the same day, through the market research session. Each decision below has a
default, and the build uses it.

Owner: Commerce (the engine rules) and Café (the order page settings and the agent tools).

## Goal

A regular customer orders on the QR order page, chooses a pickup time, pays, and collects
at the counter with no wait. A returning customer repeats "my usual" with one tap. The
shop pays the card fee only.

## Facts from the code

- The engine accepts a chosen pickup time: `pickupAt` of
  `commerce.create-buyer-pickup-checkout.v1`. It checks only the lead time of the
  storefront (`readyLeadTimeSeconds`) and a limit of 60 days
  (`commerce-authority/checkout-planning.ts`). Before this plan, the refresh command could
  not change the time.
- The order page (`apps/storefront`) sends no `pickupAt`. It has no control for a time.
- The order queue already knows a chosen time: "For 15:00", a place in the queue 15
  minutes before it, and "late" only after it (CAFE-01).
- A menu has serving hours: `validity` with a `schedule` (an IANA time zone and weekly
  slots). The engine checks them against the time of the order, not the pickup time. The
  guest read leaves a menu out when it does not serve now. So a buyer cannot order in the
  evening for the next morning.
- The engine has no shop hours, no closed date, no cut-off and no slot capacity.
- A "sold out today" mark is checked at the time of the order. It ends at midnight.
- Stock is held at the quote, moves to the order at payment and is used at the hand-over.
  An order for next week holds stock of today.
- Orders and the Kitchen production plan have no link. A production request holds a
  recipe, a location, a quantity and a day.
- The engine has an email sign-in with a six-digit code, a customer record, and the
  orders of a customer (`commerce.buyer-customer.v1`). An order of a guest joins the
  customer of its email. The order page uses none of this: each buyer is a guest.
- The sign-in code needs the email binding of the engine. `services/commerce/wrangler.jsonc`
  does not have it, so no code email leaves production today.
- The buyer pays online only. An order exists only after the capture. The page has no
  "pay at the counter".
- The shop of the owner has no working online payment account (25 November 2026).
- Plan 102 (proposed, not built) owns the shop hours and the special days in the Platform.
  The engine cannot read the Platform.

## Design

### One rule for a pickup time

The engine owns the rule. The order page, an agent and an API key get the same answer.

A new record beside the storefront, `storefront_pickup_ahead`, holds the policy. A change
does not end the sessions of the buyers in the shop (as `storefront_site_origin`).

| Field          | Values                       | Default |
| -------------- | ---------------------------- | ------- |
| `state`        | `off`, `on`                  | `off`   |
| `daysAhead`    | 0 to 14 days after today     | 2       |
| `slotMinutes`  | 5, 10, 15, 20, 30, 60        | 15      |
| `slotCapacity` | no limit, or 1 to 500 orders | none    |
| `cutoff`       | none, or a time of the day   | 18:00   |
| `pausedUntil`  | none, or an instant          | none    |

With the policy `on`, a chosen time is correct when all of these are true:

1. It is after the lead time of the storefront, and a product rule can ask for more
   (the `checkout.delivery` hook, as today).
2. It is in a serving slot of each menu of the order. The serving hours are the pickup
   hours. A menu with no schedule offers no later time.
3. It is not after the last day of `daysAhead`.
4. For a later day: the order comes before the cut-off time of the day before.
5. Its slot has fewer orders than the capacity.
6. The policy is not paused.

A refusal says `checkout.pickupAt`, or `checkout.pickupFull` for a full slot. With the
policy `off`, the engine keeps the behaviour of today, so an agent or an API key can
still name a time.

Other changes of the engine:

- For a chosen time, the menu hours and the sold-out mark are checked at the pickup time.
- With the policy `on`, the guest read keeps a menu that does not serve now, with
  `serving: "later"`. The page then asks for a time.
- `GET …/storefronts/:s/pickup-times` gives the buyer the days and the slots, each `open`
  or `full`, with the time zone of the shop.
- `GET` and `PUT …/admin/…/storefronts/:s/pickup-ahead` read and set the policy.
- A quote refresh can name a new `pickupAt`, or `null` for "as soon as possible". With no
  `pickupAt` it keeps the time of the checkout. So a buyer changes the time in the order
  drawer with no new checkout.

### The order page

- The order drawer gets **Pickup time**: "As soon as possible", or a day and a time. The
  page shows only open slots. A full slot says "Full".
- The quote and the order say "For Saturday, 08:00".
- **My usual.** After an order, the phone keeps its lines, the name and the email
  (`pantry.usual.<merchant>.<storefront>`). The next visit shows one button, **Order my
  usual**, with the items. One tap fills the order, takes the next free time and opens the
  payment step. **Forget me on this phone** removes it. Text in English and Japanese.
- No account is necessary. The engine already joins each order to the customer of its
  email, so a later stamp card, ticket book or standing order has its record.

### The Portal and the agent

- The Menu items sheet gets **Order ahead**, under the serving hours: on or off, days
  ahead, slot length, orders in a slot, cut-off, and **Pause for today**. An admin or
  an owner saves the settings. A pause is a step of the day, as "sold out today" is, so
  an operator can pause and end the pause. English and Japanese (Plan 101).
- `GET` and `PUT /v1/control/organisations/:id/commerce/order-ahead`. The `PUT` body names
  the settings that change, and the revision that the sheet showed. The page and the
  agent run the same command (`areas/cafe/contract/server/order-ahead-commands.ts`).
- Tools of the Café family: `order_ahead_read` gives the policy and the orders for a
  chosen time of each day, with the total of each product. `order_ahead_set` changes the
  policy or pauses it for today, with a receipt. It needs the new capability
  `commerce.order_ahead.manage`. The policy backfill runs before the release.
- "Tomorrow's bake": the read tool gives the product totals of a day. The agent or the
  baker puts them into the production plan with the tools that exist.

## Cost for one shop for 30 days

| Item                       | Per 30 days                 | Cost |
| -------------------------- | --------------------------- | ---- |
| A shop with the policy off | Nothing reads or writes     | $0   |
| A change of the policy     | One row for each change     | ~$0  |
| A buyer who opens the page | One more read of the engine | ~$0  |

The plan adds no cron, no alarm, no poll and no queue message.

## Phases

1. **Pickup times.** The policy, the rule, the slots, the time choice on the page, the
   Portal settings and the two tools. Built first.
2. **My usual.** The button on the page, from the memory of the phone.
3. **Later, not built.** Sign-in with an email code on the page (it needs the email
   binding), a cancel button for the buyer, a switch and a lead time for each product in
   the Portal, closed dates (Plan 102), stock from the bake plan for a later day, and an
   automatic line in the production plan.

## Proof

- **Engine journey** (`services/commerce/tests/order-ahead-journey.test.ts`): a shop that
  serves Monday to Saturday. On Friday evening the menu is still on the page. Saturday is
  past the cut-off and Sunday is closed, so the first offered day is Monday. Two buyers
  order for Monday 08:00 and pay. The third gets "full". A sold-out product of today is
  on sale for Monday. A pause refuses each later time. The artifact is the offered times
  and the queue as JSON.
- **Platform journey** (`workers/platform/tests/e2e/order-ahead.test.ts`): an owner turns
  order ahead on, and the buyer API takes two orders for one slot of tomorrow and refuses
  the third. An operator pauses and cannot change a setting, and a viewer is refused. The
  chat agent reads tomorrow's product totals, pauses after one prompt and changes one
  setting, with one receipt for each change. The artifact is
  `output/plan-104/order-ahead.json`.
- **Browser journey** (`services/commerce/tests/browser/order-ahead.browser.ts`, Chromium
  and WebKit): a buyer chooses a time and pays, then orders "my usual" with one tap.

## Decisions for the owner

- **D1. Sign-in method.** Recommendation and default: no sign-in in this version. The
  phone remembers the buyer, and the engine keeps the history by email. An email code
  costs one binding and one template; LINE Login costs a LINE channel and its review.
- **D2. One-tap payment.** Recommendation and default: Apple Pay and Google Pay in the
  payment frame, with no stored card. They need a connected payment account and the
  Apple Pay domain check.
- **D3. Cancel rule.** Recommendation and default: free until the cut-off, then no
  refund. Staff cancel and refund on the Orders page. The buyer has no cancel button yet.
- **D4. Hours.** Recommendation and default: the serving hours of the menu are the pickup
  hours. Plan 102 then writes its shop hours and special days into the engine, and no
  second hours model exists. Until then a special day needs **Pause for today**.
- **D5. "My usual".** Recommendation and default: the last order. The most frequent order
  needs more history than a new shop has.
- **D6. Capacity.** Default: no limit until the owner sets one.

## What a pilot still needs

- A connected online payment account for the shop.
- The engine release (`pantry-commerce`), then the shop page (`kiji-shop`), then the
  Platform. Before the Platform release, apply
  `node scripts/capability-policy-backfill-sql.mjs` to each regional database, for the new
  capability `commerce.order_ahead.manage`. The plan changes no D1 baseline of the
  Platform.
- Numbers to read: the share of orders with a chosen time, the visits in a month of the
  buyers who order ahead, the orders that nobody collects, and the waste of those products.
