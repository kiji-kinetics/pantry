# KIT-05 — Sell-outs and the bake plan

When a fresh product sells out, Kiji Pantry records the time and the customers who still
asked for it. The Bakes page shows what the sell-outs cost and what the leftovers cost,
side by side. For the next sale day, the bake plan suggests a better counter stock level
for each product with a level, with its reason, and an admin or the owner accepts it with
one tap. A suggestion also checks the oven of the products with a recipe workflow, and a
product at its daily limit gets a price step in place of a larger level. Sous Chef agents
read the same report and plan and propose the same levels. The rule is the newsvendor
rule in its simplest form: one more piece pays when the chance to sell it is higher than
its cost share. It is not a forecast model.

## What it does

### Records in the engine

- The food service plugin of the commerce engine (COM-02) keeps the periods of a "Sold
  out today" mark in `sold_out_mark_period`: a mark opens a period, a cleared mark
  closes it. CAFE-01 gives the mark itself.
- `sell_out_ask` keeps one row for each customer who asked for a product that was off
  sale: the location, the variant, the time and `source` (`counter` or `agent`). It holds
  no customer data. The command `commerce.record-sell-out-ask.v1` records an ask or takes
  it back. It refuses a product that a serving menu sells now (`ask.onSale`), a repeated
  ask id and a second withdrawal.
- A product with counted stock sells out by itself, and no row records that. The read
  walks back from the available count now: an order takes its pieces when it is placed,
  and every other movement moves the count when it occurs. A period starts when an order
  takes the count below one piece. It ends at the next change that brings the count back
  on the same day. A day can have several periods, and nothing runs at checkout.
- An expired lot leaves as a `waste` movement (`lot-expiry.ts`), the same reason as a
  discard.
- Both tables came with engine schema 97.

### The sell-out read

- `GET …/food-service/reports/sell-outs?locationId=&timeZone=&start=&end=` takes a
  window of at most 57 days. For each product and local day it gives the pieces sold, the
  pieces sold before the first sell-out, the periods off sale (`at`, `backAt`,
  `source`), the asks, and the pieces that left as waste or damage. It also gives, for
  each weekday, the shop's orders of the last 8 weeks in half hours (`orderCurves`), and
  the count of orders with no location (`ordersWithoutLocation`).
- With `productCurves=1` it also gives the curve of each product (D6 below). A reader
  that does not ask gets no such key, so an engine and a Platform of different ages work
  together.
- An order counts at the location when it is a Register sale there, when it has a
  fulfillment there (a QR pickup order), or when the merchant has one location. The
  counted items are the menu variants at the location with a direct plan of one `each`
  component.
- The read scans at most 60,000 orders and 100,000 stock movements; above that it sets
  `truncated`. It writes nothing.
- The sell-out read, the product sales read, the sales timeline and the order times use
  one scan helper (`scanNewestFirst`), newest first, 500 rows a page. The product sales
  read answers `population_limit` above 20,000 orders or 10,000 lines.
- The engine spec gives the contract (`services/commerce/docs/spec.md`, section 21).

### Lost pieces

For one product on one day (`lostPiecesOf`, `bakes/sell-outs.ts`):

1. `s(t)` is the share of the weekday's orders that come before the local time `t`.
2. The product missed the shares of its periods off sale. A period that stays open ends
   at the end of the day (`s = 1`), or now for today. The order curve has no orders after
   the close, so this equals the share at the close.
3. Lost by traffic: `sold_before × missed / s(first sell-out)`, at most `sold_before`.
4. Lost pieces: the larger of the asks and the lost by traffic. A day with asks and no
   sell-out counts its asks.

Money, both as profit: lost profit is lost pieces × (price − unit cost), and waste is
pieces left as waste × unit cost. The price and the unit cost come from Costs & margins
(KIT-04), ex tax, rounded to whole yen for one piece. A product with no recipe cost takes
the shop's average cost share (`costSource: "shop_average"`), and its row says so.
Without any priced product the page shows pieces only.

### The Register and the agent ask

- A tap on a sold-out key of the Register opens a popover, for example "Croissant · Sold
  out" and "3 customers asked today.", with **Customer asked**. One tap records one ask,
  and **Undo** shows for 5 seconds. A key shows "Sold out" for a mark and also when the
  counted stock cannot cover one piece. The tap needs the operator role; a viewer
  records nothing. English and Japanese.
- An ask and its Undo are the operations `sell_out_ask.record` and
  `sell_out_ask.withdraw` of the Café area (FND-12, CAFE-01). The caller makes the id of
  the ask: the Register makes it from the tap, and the agent makes one for each
  customer. So a second request with that id finds the ask and adds none, and a second
  Undo finds no ask and changes nothing.
- The tool `sell_out_ask_record` records one ask from a message, for example "a customer
  asked for croissants", and `sell_out_ask_withdraw` takes an ask back. Nobody decides
  these steps, because each one takes the other back. The capability is
  `commerce.sold_out.mark`, and the person needs the operator role or higher.

### The Bakes page

The page has the tabs Today, Tomorrow and Last 7 days (PRT-01). Last 7 days holds the
table and Close the day; Tomorrow holds the bake plan.

- **Close the day.** One flat sheet with three steps. The Bakes page (Last 7 days) and
  the heading of the Register (Café) open it, for an operator or a higher role.
  `close-day-drawer.tsx` holds it; the Register's `register-close-day.tsx` reads the
  counter itself.
  1. **Leftovers.** Each counted product with stock on the counter: "Croissant · 4
     left", with **Discard 4** and **Keep**. For a lot-tracked product, Discard takes the
     lots that expire first, one stock command for each lot with its own key; for any
     other product it sends one command on the position. The reason is `waste`. A count
     that changed since the read is refused (`close_day_changed`). **Keep** writes
     nothing: the pieces stay in their lots. Discard is the operation
     `counter_leftovers.discard` (FND-12).
  2. **Cash** (Plan 110 phase 2). The person types the counted cash, the cash paid from
     the drawer and the float for tomorrow (the float of today by default), and on the
     first close only the float that the drawer started with. The sheet shows the cash
     that the drawer should hold, the difference (short, over or a match) and the cash
     that goes to the safe or comes from it. Full-width digits, commas and a yen sign
     count.
  3. **Summary.** The sales by channel and rate with their tax (an export sale reads
     "Online, export", 「通販・輸出」, with no rate), the refunds, how the
     customers paid, and the number of orders that are not in the sums (the Books show
     them for a check). **Close the day** closes the day; a closed day shows its time
     and its difference. A shop with no hours gets a link to Hours & roster.
- **The day of the shop** (Plan 110 phase 2). `bakes/shop-day.ts` reads the day from
  the commerce engine (`ShopDayView` of `kitchen-control-api`): `open` with the engine's
  summary, the expected cash before the cash paid out (the float, plus the cash sales,
  less the cash refunds) and `firstClose` when the shop never closed a day; `closed` when
  the newest close has the local date of the open day; `shop_hours_not_set`; or
  `not_connected` with no merchant binding. The close is the operation
  `shop_day.close` (FND-12, see "The operations of the page"). It sends the date and
  the expected cash that the person saw; Pantry reads the day again and refuses the
  close when one changed (`shop_day_changed`), so a sale or a refund since the read
  closes nothing, and the sheet reads the day again. A float on a later close is
  refused (`shop_day_float_fixed`): a later day opens with the float that the close
  before left. A first close with no float is refused (`shop_day_float_missing`, 422).
  The engine closes the day with the key of the call, so a repeat answers the same
  close. The other refusals: `shop_hours_not_set`, `day_already_closed`,
  `shop_currency_unknown` (a shop with no offer and no close) and
  `commerce_not_connected` (all 409). When Commerce gives no answer before the close,
  nothing changed (503); when it gives none to the close itself, the outcome is not
  known, and the same call again finishes it. Each refusal has its English and
  Japanese sentence. The reads write nothing; a close writes the engine's one row and
  one feed event, which Books posts (BKS-01). Proof: `books-day-close.test.ts`. The
  demo shop answers the read from its sales of today.
- **Last 7 days.** One table of each product that sold out, that customers asked for, or
  that left as waste: the sell-outs (days and times), the asks, the lost profit, and the
  waste. One line above it gives the sums. Every member reads it, with the yen columns.
- **The bake plan of tomorrow.** One row for each product with a level: the last 4 same
  weekdays as one short state, the level → the suggested level, and **Accept** or
  **Keep**. A line above the list gives the lost profit and the waste of the last 4
  weeks. The decide-by line and the paid-off line sit above and below the list. A tap on
  a row opens the reason in a side drawer, with a chart of the pieces sold, the pieces
  lost after a sell-out, the level of each day and the suggested level.
- **Ordered pieces.** A row says how many pieces guests already ordered for pickup on
  that day (`orderedPieces`, `bakes/ordered-ahead.ts`). The count takes each open order of
  the pickup queue with that pickup date, and the stock that its products use. Commerce
  holds these pieces out of the counter stock when the order comes in, and the level
  counts the free pieces only. So a level below the ordered pieces is no shortage, and
  the count changes no suggestion. When Commerce gives no queue, the value is `null` and
  the row says nothing.
- **Accept all** shows when two or more rows have a level suggestion. It accepts each
  level suggestion, with one request and one receipt for each. It leaves out price steps.
- **Keep** in the plan records a dismissal. For 28 days it hides the suggestion on the
  page, from the agent and on the deadline card.
- The level drawer holds the decide-by time (D8) and the limit (D12), both optional. It
  saves with the operation `bake_level.set` (see "The level of a product").

Routes, all under `…/control/organisations/:id/bakes/`: `sell-outs` and `plan` for every
member; `GET shop-day` for an operator or above, and a viewer gets
`bake_role_insufficient` (403); `plan/price-step` for an admin or the owner. The route
file calls `bakes/sell-outs.ts`, `bakes/plan-commands.ts`, `bakes/deadline-card.ts` (the
plan read) and `bakes/shop-day.ts` (the day of the sheet).

### The operations of the page

Each of these changes is an operation (FND-12): the page sends it with
`requestOperation`, the agent has it as a tool, and a person without the role is refused
by the gate (`organisation_role_insufficient`, 404). The definitions are in
`areas/kitchen/server/operations/shop-day.ts`, `bake-plan.ts` and `bake-runs.ts`.

| Operation                   | Capability                      | Lowest role | Level | What it does                                                      |
| --------------------------- | ------------------------------- | ----------- | ----: | ----------------------------------------------------------------- |
| `shop_day.close`            | `cafe.shop_day.close`           | Operator    |     2 | Closes the open day with the cash count. The books post it        |
| `counter_leftovers.discard` | `commerce.stock.change`         | Operator    |     2 | Records the pieces left on the counter of one product as waste    |
| `bake_plan.accept`          | `kitchen.bake.propose`          | Admin       |     2 | Accepts a suggested level of one weekday, with its oven partner   |
| `bake_plan_step.withdraw`   | `kitchen.bake.propose`          | Admin       |     2 | Takes an accepted step back: the undo of a weekday level          |
| `bake_plan.dismiss`         | `kitchen.bake.propose`          | Admin       |     2 | Keeps the level: the suggestion stays away for 28 days            |
| `hand_bake.record`          | `kitchen.bake.propose`          | Operator    |     2 | Records one bake that a person made by hand. The stock rises once |
| `bake_run.pause`            | `kitchen.bake_run.pause`        | Operator    |     1 | Stops the next dispatch and pauses the cobots of the run          |
| `bake_run.resume`           | `kitchen.bake_run.control`      | Operator    |     2 | Lets a paused run go on. Machines move after it                   |
| `bake_run.stop`             | `kitchen.bake_run.control`      | Operator    |     2 | Stops a run for good. The stock does not change                   |
| `bake_authority.give`       | `kitchen.bake_authority.change` | Admin       |     4 | Lets an approved bake start the devices of one kitchen            |
| `bake_authority.take_back`  | `kitchen.bake_authority.change` | Admin       |     1 | Puts one kitchen back in shadow mode, where it only watches       |

- **The close of the day.** The agent reads the day with `shop_day_read` and gives the
  date and the expected cash from that read with the count of the person. The card shows
  the day, each amount, the cash that the drawer should hold and the difference. Only
  the person who asked answers the card. A sale or a refund before the answer stops the
  step with `shop_day_changed`, and nothing closes.
- **The discard.** The input names the pieces on the counter that the person saw, and all
  of them leave. A second run of the call that discarded them finds its own stock
  movement and answers as the first run.
- **A suggestion of the plan.** `bake_plan.accept` takes the values of one row of
  `bake_plan_read`, with `lower` for a second product that gives its oven time (D10), or
  null. `bake_plan.dismiss` takes the product and the weekday. The card of each names
  the product in a value, never in a label.
- **The undo of a step.** `bake_plan_step.withdraw` is the undo of `bake_plan.accept` and
  of `bake_level.set` with a weekday. The outcome of the step holds the id of each step,
  the revision that it made and the weekday level before it (`replacedDays`). The undo
  puts that level back, or removes the weekday level when there was none, and deletes the
  step, so the paid-off line does not count it. The oven partner goes back with it. It is
  refused (`bake_plan_stale`) when a person changed the level of that weekday after the
  step, and the chat agent can call it with the undo that its answer gave.
- **A hand bake.** The card names the product of the level and both counts. The record
  id comes from the key of the call. When the answer of Commerce is lost, the outcome is
  not known; the same step again in the same chat finishes the first bake, and the stock
  rises one time (FND-12, "A repeated call"). The Bakes page keeps its own route for a
  record, a correction and an undo: that request goes out while the page closes, and its
  answer is the record. No operation corrects or undoes a bake.
- **A bake run.** A pause waits for nobody: it starts no machine, and a resume takes it
  back. Its answer counts the cobots of the run and those that the pause reached. A
  cobot that is paused on the Devices page already, or is not enrolled, gets no pause
  from the run, and the sentence tells the person to check it. A resume and a stop wait
  for the press of the person who asked. The Organisation Actor runs each step with the
  role check and the state rules of the run, as it runs a click on the Slack card. The
  refusals are the state rules of the run: `bake_run_shadow`, `bake_run_not_running`,
  `bake_run_not_paused`, `bake_run_ended`, `bake_run_missing` and, for each other,
  `bake_run_refused`. A start, the settle of a hold and the check of the pieces keep the
  route of the run (`proposals/:id/run`): no agent does them.
- **The authority of a kitchen.** Each kitchen starts in shadow mode: an approved bake
  watches the devices and sends them nothing. To let it start them, an admin or the owner
  confirms with a passkey or a Google sign-in (level 4), from the page or after the agent
  asked. The way back waits for nobody, because it gives the machines less to do. It holds
  for the next bakes: a run that started before goes on until a person stops it. The
  refusals are `bake_kitchen_unknown` and `bake_authority_stale`.
- **Two capabilities.** `kitchen.bake_run.control` is new. It is off for an
  Organisation that exists, until `scripts/capability-policy-backfill-sql.mjs` ran, and
  the agent then asks for it one time. `cafe.shop_day.close` and
  `kitchen.bake_run.pause` can now be set to "with approval".
- **A card that waited before the release.** The card families `hand_bake` and
  `shop_day_close` of the older tools stay in the draft store, so such a card can still
  be confirmed. No tool makes a new one.

### The level of a product

`bake_level.set` (`areas/kitchen/server/operations/bakes.ts`, FND-12) sets the counter
stock level of one fresh product. The level drawer of the Bakes page and the agent tool
`bake_level_set` pass the same gate. No route of the page saves a level.

- An admin or the owner asks for it. The press on the page is the decision. For an
  agent, the person who asked confirms a card with the level of today and each part
  that changes (level 2). If the level changed in between, the card shows it again.
- The input names the stock item and the pieces. A part that is null keeps its value:
  the name, the pieces of one tray, who bakes it (a person, or the robots of a kitchen
  with a recipe workflow), the decide-by time and the limit. `decideBy { minute: null }`
  and `limit { pieces: null }` remove that part. So an agent changes a level with the
  item and the pieces alone, and no read of the level is necessary.
- A new level needs the name, the pieces of one tray and who bakes it. The refusal
  `bake_level_parts_missing` names each missing part.
- With `day`, the pieces are the level of one weekday from a first date, and the one
  level stays. The step of a weekday has the id of the call, so a repeated call accepts
  it one time.
- The revision is for a page: 0 for a product with no level. With null, the change
  applies to the level of now. A level that has each value already gets no write.
- The refusals, each with words in both languages: a tray above the level
  (`bake_level_tray_too_large`), a level above the limit (`bake_level_limit_too_low`),
  a workflow with no applied revision (`bake_recipe_missing`), a level that changed
  (`bake_level_stale`), a weekday of a product with no level (`bake_level_missing`), a
  first date in the past or a weekday level below one tray (`bake_level_day_invalid`)
  and a weekday level that changed (`bake_level_day_stale`).
- A level with a decide-by time arms the deadline card, as before.
- The undo is the same operation with the values before (`replaced` in the outcome): the
  pieces, the pieces of one tray, who bakes it, the decide-by time and the limit. It names
  the revision that the change made, so it is refused (`bake_level_stale`) when a person
  changed the level after it. A level of one weekday goes back with
  `bake_plan_step.withdraw`. Two changes have no undo: the first level of a product, and a
  change of the product name, because an outcome holds no name.

### The level of each weekday

- A level has an optional value for each weekday from a first date
  (`bake_stock_level_day`, with the level before it). Without a row the one level of
  `bake_stock_level` holds. The bake proposals, the Bakes board and the Today page read
  the weekday's level, so a weekday level drives the bakes of that day.
- A first date before today is refused, and a level holds at least one tray.
- `bake_plan_step` keeps each accepted step (a level step, or a price step), the receipt
  that the paid-off line reads. `bake_plan_dismissal` keeps a dismissal.
- Accept is refused with `bake_plan_stale` (409) when the level of the first date changed
  since the read. A step with `lower` (D10) writes a second step, `…_lower`. Both steps
  and both weekday levels are one transaction: if one level changed, Pantry writes none.
- A weekday level can change again before its first date. The level until that date then
  stays the level before the first change, so the level of today does not move.

### The rule

The plan reads a report of 56 days. For each product with a level, the rule
(`bakes/bake-plan.ts`) reads the last 4 same weekdays. It counts the days with sales
since the last accepted step of that weekday, or since a price step whose new price
holds; a plain edit of the level does not reset the count. It needs at least 3 such days
(else the state is `needs_days`) and a price (else `needs_cost`). `c` is the cost share
of the product (unit cost ÷ price). A sell-out "on target" (D9) does not count as a
sell-out.

- **Raise** when the product sold out on more than `c` of those days (for a product that
  keeps 2 days or more, one sell-out is enough), and less than one tray was left on each
  sell-out day. The step is the middle value of the lost pieces on the sell-out days, rounded up
  to whole trays.
- **Lower** when one tray or more was left on more than `1 − c` of those days and the
  product never sold out before its target. The step is the middle value of the
  leftovers, rounded down to whole trays.
- Each step is at least one tray, and at most 20% of the level rounded down to whole
  trays. With no fitting rule, there is no suggestion. The rule writes nothing until a
  person accepts.
- **D6, the product curve.** The rule uses the product's own curve when it has at least 2
  of the last 8 same weekdays with no sell-out and at least 20 pieces sold on them; else
  the shop's curve. The reason line names the curve.
- **D9, shelf life.** The shelf life of a product is the middle value of (expiry −
  receipt) of its lots of the last 8 weeks; a product with no such lot keeps 1 day. A
  1-day product that sells out in the last 60 minutes of the shop hours is "on target",
  not a reason to raise. For a product that keeps 2 days or more, each sell-out is a
  reason to raise. The waste of a day counts discards and expired lots alike.
- **D7, the paid-off line.** For each step of the last 16 weeks, the plan compares each
  later same weekday with the old level. A level step counts the pieces sold above the
  old level, up to the new level, × the margin of one piece today. A price step counts
  each piece sold × the price difference. The page line names the latest step, its
  newest day and the sum, with "about"; the drawer shows one line for each step.
- **D8, the decide-by time.** A level can have a time on the sale day or the day before.
  The plan then shows "Decide by 16:00 today", and an Accept after that time changes the
  next same weekday.

### The price at the limit (D12)

- A level can have a limit: the most pieces that the shop can make in one day. A raise
  below the limit stops at the limit.
- When the level is already at its limit, or when the oven cannot take the raise, the
  rule suggests a price step instead. It does so only when the product sold out (not on
  target) on each counted day, and has a listed offer on the published café menu. A
  product with a deal gets no price step.
- The step is 5% of the price, rounded to ¥10, and at least ¥10.
- **Change price** runs the operation `menu_item_price.change` (CAFE-01, FND-12) with the
  price that the page showed. Only an owner or an admin has the step, so the press is the
  decision and the price is live after it. The operation checks the change against the
  live offer and refuses a changed price (`price_changed`). The page then records the
  step.

### The oven check (D10)

- `bakes/oven-time.ts` reads the oven of each product with a workflow binding
  (`kitchen_product_workflow`) from the applied revision of its recipe workflow (KIT-03):
  the `bake` step's time, its one claimed resource and its counted pieces. The enrolled
  oven of the location (DEV-01) names it. A product whose revision lacks a value stays
  out of the check with its reason (`ovenUnknown`).
- The window is the 3 hours before the shop opens on the sale date, else 06:00–09:00.
  The plan adds the oven minutes of the levels of each oven. A raise that does not fit
  lowers another product on the same oven by whole trays (Accept changes both), else it
  becomes a price step. That product left a tray or more of waste on the last same
  weekday. The reason reads, for example, "Fits your oven: 88% → 91% from 06:00 to
  09:00. Baguette 30 → 25 gives the oven time."
- A hand bake has no binding, so it has no oven time, and the check leaves it out.

### The deadline card (D11)

- One `BakePlanActor` for each Organisation keeps one alarm. A read of the plan on the
  Bakes page with a decide-by time, or a save of a level with a decide-by time, arms it;
  the agent's `bake_plan_read` does not.
- The card goes on the day before the sale date: 2 hours before the deadline, but not
  before the shop opens that day and at the latest 15 minutes before it closes. At the
  alarm the actor reads the plan, and for each due deadline with a suggestion it posts a
  notice to the operations channel with `deliverOperationsCard`, with an "Open Bakes"
  button (delivery id `bake_plan_notice_<date>_<minute>`). A person accepts on the Bakes
  page, or asks Sous Chef in the card's thread.
- The alarm stops when the shop has no shop hours or no decide-by time, when the café sold
  nothing in the last 7 days, or when a run throws an error. A plan that cannot be read
  skips the card and keeps the alarm. A shop without Slack gets no card, but keeps its
  alarm.

### Agents

- `sell_out_report_read` (Kitchen family): the report of 7, 14, 28 or 56 days, in the
  shop's time zone. Capability `kitchen.bake.read`.
- `bake_plan.read` (`areas/kitchen/server/reads/bake-plan.ts`, FND-12): the plan of
  tomorrow, without the chart days, and with the ordered pieces of each product. With
  `timeZone` null, it uses the zone of the shop hours. Each member may read it.
- `bake_level_set` is the tool of the operation `bake_level.set`. It takes `decideBy`,
  `limit` and `day` (a weekday level from a first date). The admin or the owner who
  asked confirms it on a card. Capability `kitchen.bake.propose`.
- `sell_out_ask_record` and `sell_out_ask_withdraw` (operations of the Café area), above.
- `bake_plan_accept`, `bake_plan_dismiss` and `bake_plan_step_withdraw` are the tools of
  the operations of a suggestion (see "The operations of the page").
- `shop_day.read` (`areas/kitchen/server/reads/shop-day.ts`, FND-12): the day of the
  Close the day sheet, for an operator or above.
- `shop_day_close` is the tool of the operation `shop_day.close`. The description says
  "Do not guess a count: ask the person." Capability `cafe.shop_day.close`.
- `counter_leftovers_discard`, `hand_bake_record`, `bake_run_pause`, `bake_run_resume`
  and `bake_run_stop` are the tools of their operations.
- The card `shop_day_close` is work of the day (`isStaffDraft`): the operator, the
  admin or the owner who asked confirms it; a viewer cannot. Its text (Slack and
  Portal) is "Close the day" and a summary with the date, the counted cash, the cash
  paid out, the float for tomorrow, the expected cash and the difference ("¥630
  over", "¥570 short" or "matches"). The confirmation calls `closeShopDayFromSheet`
  through the port `shopDayClose` of the Kitchen contract
  (`contract/server/shop-day-close.ts`), with the date of the card and the key
  `shop_day_card_` and the SHA-256 of the draft's mutation; the engine records the
  person who confirms. A sale or a refund since the card, or another open date,
  settles the card as refused (`shop_day_changed`), and nothing closes. While
  Commerce does not answer, the card stays claimed, and the next confirmation
  finishes it under the same key. Proof: the second journey of
  `books-day-close.test.ts` (artifact `output/plan-110/books-day-close-agent.json`).

## Rules and limits

- An Organisation where nothing changes costs nothing: the plan adds no cron, no poll
  and no queue message. The deadline card is the only alarm. Only an Organisation with
  shop hours, a decide-by time and a sale in the last 7 days keeps it: about one alarm a
  day for each distinct decide-by time, about $0.001 a month.
- A busy shop writes about 5 period rows and 20 ask rows a day.
- Every member reads the yen columns, as every member reads Costs & margins.
- Product names come from people; the tools say so to the agent.
- No capability of the plan is new: the plan reads with `kitchen.bake.read`, and
  Accept takes the role that sets a level. The day close adds
  `cafe.shop_day.close` (Plan 110 phase 2). The access defaults enable it and grant it
  to the owner, admin and operator roles (FND-06), so a shop needs no permission prompt
  before its first close.
- A card of the day close writes the rows of a card; its read and its tools add no
  cron, alarm, poll or queue.

## Open work

These five items of the source plan are not built. On 7 December 2026 the owner closed
the plan without them.

- The customer alert ("Tell me when the next batch is out"). The engine has an email
  outbox, but no email binding in production, and the order page has no customer
  sign-in (Plan 104 D1). It would send messages to customers.
- "I wanted this" on the order page. A buyer session is free to make, so a public button
  needs a limit that a bot cannot pass.
- The order-ahead slots that checkout refused (`checkout.pickupFull`). A refusal writes no
  row today.
- A Monday summary in Slack. It needs one weekly run for each Organisation.
- An oven check for hand bakes. It needs an oven and a bake time for each hand-baked
  product, two fields that a person must keep correct.

The rule meets real data only in a pilot. On 7 December 2026 the one production shop had
0 orders and 0 levels, so no suggestion could show.

## Sources

- Plan 106. Where it differs from the code,
  this spec follows the code. Background: Plan 24 (removed) for the Bakes page and its
  levels.
- Engine journey: `services/commerce/tests/sell-out-journey.test.ts` (34 days of orders,
  a Saturday sell-out through Register sales, asks, a mark, new stock, waste).
- E2E journeys in `workers/platform/tests/e2e/`: `sell-outs.test.ts` (asks on the
  Register and through the Portal chat agent, Close the day, Last 7 days in yen) and
  `bake-plan.test.ts` (suggestions, Accept and Keep, the weekday level, the deadline card
  on a fake Slack, the price step, the oven check). Artifacts:
  `output/plan-106/sell-outs.json` and `output/plan-106/bake-plan.json`.
