# Plan 106 — Sell-outs, the demand after them, and the bake level

Status: proposed on 4 December 2026, measured on `origin/dev` `d8a2b01cd`. The owner
approved the defaults of D1–D5 and phase 1 on 5 December 2026. Phase 1 is built on the
branch `plan-106-sellout-demand`; it is not released. "As built" below gives each change
from this design. On 5 December 2026 the owner's mock of the bake plan added D6–D10 to
phase 2.

Owner: Kitchen (the Bakes page, the levels and the report), Café (the ask on the
Register) and Commerce (the records in the engine).

## Goal

When a fresh product sells out, Pantry records the time and the customers who still
asked for it. The Bakes page then shows what the sell-outs cost and what the leftovers
cost, in yen, side by side. After a few weeks it suggests a better counter level for each
day of the week, with its reason, and the owner accepts it with one tap.

This is the smaller version of the "demand after a sell-out" feature. It leaves out the
customer alert ("Tell me when the next batch is out"), the ask on the order page and the
refused order-ahead slots. "Later, not built" explains why.

## Why

- Sales after a sell-out understate the real demand. A plan that copies those sales
  repeats the sell-out ("censored demand"). Bakery studies rebuild the lost sales before
  they plan: a German bakery chain with 40 shops (Seubert et al., AMCIS 2020) and the
  lost cookie sales of a bakery (Letham, Letham and Rudin, arXiv 1502.04243).
- At a stockout, about 31% of shoppers buy at another shop and 9% buy nothing (Corsten
  and Gruen, 2002). Some of the lost demand moves to another product of the same shop.
  So the method counts the lost pieces with a cap, and it does not add them all.
- Waste is the first pain point of bakery owners. A high-margin product should sell out
  on some days, and the right share of those days depends on its cost share. So the
  report shows lost profit and waste together, and the rule uses the cost of each
  product.

## Facts from the code

Sell-outs:

- "Sold out today" (Plan 40B phase 3) is the engine command
  `commerce.mark-sold-out.v1` (`services/commerce/src/plugins/food-service`). Its mark is
  `today` (with a time zone) or `cleared`. Staff mark a product from the order queue
  page (`areas/cafe/server/control/routes/sold-out.ts`), with the capability
  `commerce.sold_out.mark`.
- The table `menu_sold_out_mark` keeps one row for each location and variant, with
  `marked_at` and `sold_out_until`. A new mark replaces the row, so the engine keeps only
  the last mark. No event records a mark (the commit has no observation). The history of
  the sell-outs is lost.
- A product with counted stock sells out by itself. `menuEntryIsAvailable`
  (`plugins/food-service/menus.ts`) makes an entry unavailable when its stock position
  cannot cover it. Nothing records that time.
- The Register shows "Sold out" on such a key (`areas/cafe/ui/features/register`). A tap
  on the key only says that the product is sold out.

Sales:

- Register sales (`point_of_sale`) and online orders are both rows of `commerce_order`,
  with their lines and the placed time (`ORDER_PLACED_AT_SQL`).
- `readSalesTimeline` gives the orders of the shop for each half hour. It scans the
  newest orders first and stops at the start of the window.
- `readProductSales` (the `product_sales` agent tool) gives the sales of each product,
  but it reads every order of the merchant since the start. Above 1,000 orders it answers
  `unavailable` (`population_limit`). A café with 75 orders a day reaches that limit in
  two weeks, whatever the window. This plan fixes it (phase 1).

The bake plan:

- The Bakes page (Plan 24) holds one counter stock level for each fresh product
  (`bake_stock_level`: `level_pieces`, `pieces_per_group`). The level is the same on each
  day of the week. A fall of the counted stock below the level opens a bake proposal.
  The Bake rows of the Today page read these levels. A level names only a product with
  counted stock.
- The agent proposes a level with `bake_stock_level_propose`. An admin or the owner
  confirms it on a card.
- The shared production plan (Plan 40D, `production-plan.ts`) holds draft quantities of
  production requests with a due day. It does not drive the counter bakes. So this plan
  changes the counter levels, not the production plan.
- Costs & margins (Plan 86) keeps a Mon–Sun unit plan for each product
  (`bakery_cost_product_plan`, `weekUnits`) and the unit cost and price. The unit plan is
  the cost model. It does not drive the bakes. This plan reads the unit cost and price
  from it.

Waste:

- The engine keeps waste as stock movements (`stock_movement.reason_kind` `waste` or
  `damage`, with `occurred_at`). A lot past its expiry also leaves as waste.
- Staff record waste with the stock operation `count_stock` and an `adjustment` change
  (reason `waste`), on the Stock page ("Adjust stock").
- Hand bakes (Plan 24) record planned and good pieces. Costs & margins counts the
  difference as bake loss. A bake loss does not depend on the level, so the rule leaves
  it out.
- No step records what is left on the counter at close. Without that record, the waste
  side of the report is empty.

Other:

- Shop hours are not built (Plan 102). A menu has serving hours (`validity` with a
  `schedule`), in the shop's time zone.
- No email leaves production: the engine has no email binding. Plan 104 built no
  customer sign-in. So a customer alert has no channel today.

## Design

### Records in the engine

Two small tables in the food-service plugin. Neither holds customer data.

| Table          | One row for                                   | Written by                                                                                          |
| -------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `sell_out_day` | a product at a location on one local day      | the first "Sold out today" mark of the day, or the commit that leaves a counted product unavailable |
| `sell_out_ask` | one customer who asked for a sold-out product | the ask command                                                                                     |

- `sell_out_day` holds `sold_out_at`, `source` (`mark` or `stock`) and `back_at`. A
  cleared mark, or new stock that makes the product available again, sets `back_at`. A
  second sell-out on the same day keeps the first `sold_out_at` and clears `back_at`.
- `sell_out_ask` holds the location, the variant, the time and `source` (`counter` or
  `agent`). The command `commerce.record-sell-out-ask.v1` refuses a product that is on
  sale (`sellOutAsk.available`).
- One read, `GET …/reports/sell-outs?start&end`, gives for each location, product and
  local day: the pieces sold, the pieces sold before the sell-out, `sold_out_at`,
  `back_at`, the asks, and the pieces that left as waste or damage. It also gives the
  shop's orders for each half hour, for the share of the day (below). The spec gets the
  section in the same commit (`pnpm lint:commerce-spec`).
- `readProductSales`, `readSalesTimeline` and the new read share one scan of the orders
  of a window, newest first. This removes the 1,000-order limit of the product sales.

### Lost pieces: the method

For one product on one day with a sell-out:

1. `s(t)` is the share of the shop's orders on that day of the week that come before the
   local time `t`. It comes from the last 8 same weekdays, in half hours. It uses all
   products, so a product with few sales still has a stable curve.
2. The product was off sale from `sold_out_at` to `back_at`, or to the close. The close
   is the end of the menu's serving hours on that day, or the last order of the day.
3. The share of traffic that it missed is `m = s(back or close) − s(sold_out_at)`.
4. Lost by traffic: `sold_before × m / s(sold_out_at)`.
5. Lost pieces: the larger of the asks and the lost by traffic. The lost by traffic is at
   most `sold_before`, so a day never more than doubles.

Example: 36 croissants sold by 10:00. On Saturdays 40% of the orders come before 10:00
and the shop closes at 17:00. Lost by traffic: 36 × 0.6 / 0.4 = 54, capped at 36. With 9
asks, the lost pieces are 36. The step limit below keeps the change small.

Money (both are profit, so the owner compares like with like):

- Lost profit: lost pieces × (price − unit cost).
- Waste: pieces left as waste × unit cost.
- Unit cost and price come from Costs & margins. A product without a recipe cost uses
  the shop's average cost share, and its row says so.

### The level rule (phase 2)

The level gets an optional value for each day of the week. With no value for a day, the
one level of today holds. The Bakes page and the Today page read the level of the day.

For each counted product with a level, and each day of the week, the rule reads the last
4 same weekdays (it needs at least 3 with sales). `c` is the cost share of the product
(unit cost ÷ price).

- **Raise** when the product sold out on more than `c` of those days, and less than one
  tray was left at close on those days. A pastry with a 30% cost share is raised after
  2 sell-outs in 4 weeks, not after 1. The step is the middle value of the lost pieces
  on the sell-out days, rounded up to whole trays.
- **Lower** when one tray or more was left at close on more than `1 − c` of those days,
  and the product did not sell out. The step is the middle value of the leftovers,
  rounded down to whole trays.
- Each step is at least one tray and at most 20% of the level. If no rule fits, Pantry
  makes no suggestion. A level of 36 rises to 43, not to the estimate of 54; the next
  step comes only if 43 also sells out.

**The curve of the product (D6).** Phase 1 counts the lost pieces with the shop's curve
of all orders. Phase 2 uses the product's own curve when the product has at least 2 of
the last 8 same weekdays with no sell-out and at least 20 pieces sold on those days. A
day with a sell-out cannot give the shape of the demand, so only those days count.
Otherwise the rule uses the shop's curve. The reason line names the curve that it used.

**Shelf life and the target sell-out (D9).** Pantry has no shelf-life field, but each lot
has its receipt and its expiry. The shelf life of a counted product is the middle value
of (expiry − receipt) of its lots of the last 8 weeks. A product whose lots have no
expiry keeps 1 day.

- A product that keeps 1 day: a sell-out in the last 60 minutes of the menu's serving
  hours is on target. It is not a reason to raise, and the row says "on target".
- A product that keeps 2 days or more: a leftover sells the next day, so the target is
  no sell-out. Each sell-out is a reason to raise. The lower rule counts only the pieces
  that leave as waste when a lot expires, not the pieces left at close.

**The decide-by time (D8).** Some products are made the day before: croissant dough is
laminated in the evening. A level gets an optional decide-by time and a day (the same
day or the day before). The suggestion for a day then shows "Decide by 16:00 today" on
the day before, and an Accept after that time changes the next same weekday. Without a
time, a suggestion has no deadline line.

**The paid-off line (D7).** After a person accepts a step, the page compares each later
same weekday with the old level: the pieces sold above the old level × the margin of one
piece. For example: "Last Saturday you accepted 30 → 36 croissants. They sold out at
11:20, not 09:55: +¥1,560. Since 1 November: +¥14,300." A busy day also sells more, so
the line says "about". It reads the level receipts and the sales, and it writes
nothing.

This is the newsvendor rule in its simplest form. One more piece pays when the chance to
sell it is higher than its cost share. It is not a forecast model. Pantry computes the
suggestions when a person reads the page and stores nothing until a person accepts one.

The suggestion shows its reason in one line, for example:

- "Saturday level 43, not 36. Sold out at 10:00, 10:30 and 11:30 on 3 of the last 4
  Saturdays. 9 asks. Nothing left at close."
- "Monday level 24, not 30. 6 to 9 left at close on 4 of the last 4 Mondays. No
  sell-out."

**Accept** sets the level of that day through the level command of today, with the
suggestion's reason in the receipt.

### Screens

- **Register.** A tap on a sold-out key opens a small popover: "Sold out · 3 asks today"
  and the button **Customer asked**. One tap records one ask. **Undo** shows for 5
  seconds. It records no customer data. English and Japanese (Plan 101).
- **Bakes page, Close the day.** A sheet lists each counted product with stock on the
  counter: "Croissant · 4 left", with **Discard 4** and **Keep**. Discard runs the
  `count_stock` adjustment with the reason `waste`, the same command as "Adjust stock".
  A product with nothing left has no row.
- **Bakes page, Last 7 days.** One table: product, sell-outs (the days and times), asks,
  lost profit, left over and waste. Above the table there is one line: "Lost profit
  ¥12,400 · Waste ¥3,100". Every member sees the yen columns (see "As built").
- **Phase 2, the bake plan.** One list for the next day, one row for each product with a
  level: the last 4 same weekdays as one short state ("Sold out 11:20 · 4 of 4",
  "6 left over a day", "Sold out 17:20 · on target"), the level → the suggested level,
  and **Accept** or **Keep**. One line above the list gives the lost margin and the waste
  of the last 4 weeks, in the same size as the text, with no large number tiles. The
  decide-by line and the paid-off line sit above and below the list. A tap on a row opens
  the reason in a side drawer: the reason lines and a chart of the pieces sold, the
  demand on a day with no sell-out, the pieces baked and the suggested level. **Accept
  all** accepts only the rows on the screen, with one receipt for each row, so D1 holds.
  A dismissed suggestion comes back only after 4 more weeks of data.

### The agent

- `sell_out_read` (built as `sell_out_report_read`, Kitchen family): the last 7 days, or a window up to 8 weeks. It gives
  the sell-outs, the asks, the lost pieces, the leftovers, and in phase 2 the open
  suggestions with their reasons. Selection: `kitchen.bake.read`. The yen fields follow
  the same rule as the page. It answers "What sold out this week, and what do I bake
  more of?".
- `sell_out_ask_record` (Café family): records one ask, for example from "a customer
  asked for croissants" in Slack. Selection: `commerce.sold_out.mark`, the right of the
  staff who mark a product as sold out. No new capability.
- Phase 2: `bake_stock_level_propose` gets an optional `weekday`. The agent proposes the
  suggested level, and an admin or the owner confirms it on the card, as today.

### As built (phase 1)

- **No `sell_out_day` table.** The engine keeps the periods of a mark in
  `sold_out_mark_period` (a mark opens one, a clear closes it) and the asks in
  `sell_out_ask` (schema 97). A stock sell-out writes no row: the read walks back from the
  available count now. An order takes its pieces when it is placed; every other movement
  except a sale moves the count when it occurs. A period starts when an order takes the
  count below one piece and ends at the next change that brings it back on the same day.
  So a day can have several periods, and nothing runs at checkout.
- **The read** (`GET …/food-service/reports/sell-outs`) takes a location, a time zone and
  a window of at most 57 days. An order counts at the location when it is a Register sale
  there, when it has a fulfillment there (a QR pickup order), or when the merchant has one
  location. The counted items are the menu variants at the location with a direct plan of
  one `each` component.
- **The close.** Shop hours are not built, so a period that does not end on its day ends
  at the end of the day (`s = 1`), or at the time of the read for today.
- **The shared scan.** `scanNewestFirst` reads a window newest first, 500 rows a page, and
  stops at the first row before the window. The sales timeline, the order times, the
  product sales and the sell-out read use it. The product sales read has no 1,000-order
  limit now; it keeps its cap of 10,000 lines.
- **Yen for every member.** Every member reads Costs & margins, so every member sees the
  yen columns. A product without a price shows pieces only.
- **Tools.** The Kitchen read is `sell_out_report_read` (days 7, 14, 28 or 56, and the
  shop's time zone). `sell_out_ask_record` is as designed.
- **Register.** A key showed "Sold out" only for a mark. It now also shows it when the
  counted stock cannot cover one piece, so a tap opens the ask.
- **Close the day in lots.** The Bakes stock change took only a whole position, so Commerce
  refused it for a product in lots. A discard now takes the lots that expire first, one
  command for each lot with its own key. A rise (a hand bake) still sends one command on
  the whole position; this plan does not change it.
- **Whole yen.** Costs & margins keeps fractions of a yen for a unit cost. The board rounds
  the price and the cost of one piece, and the sums use those whole numbers.

## Cost for one shop for 30 days

| Item                         | Per 30 days                                        | Cost    |
| ---------------------------- | -------------------------------------------------- | ------- |
| A shop where nothing changes | Nothing reads or writes                            | $0      |
| A busy shop                  | ~5 sell-out rows and ~20 ask rows a day: ~750 rows | ~$0.001 |
| A read of the page or tool   | One scan of up to 8 weeks of orders                | ~$0     |
| An accepted suggestion       | One level row, as a level change today             | ~$0     |

The plan adds no cron, no alarm, no poll and no queue message. The weekly report is a
read, not a message.

## Phases

1. **Record and report.** The two engine tables and the read; the shared scan of orders
   (the end of the 1,000-order limit); the ask on the Register; Close the day; Last 7
   days on the Bakes page; the tools `sell_out_read` and `sell_out_ask_record`. Rough
   cost: 3 to 4 days.
2. **Suggest.** The level for each day of the week (regional D1 change with its patch
   script, `pnpm lint:d1-patch`), the rule, Accept and Dismiss, and `weekday` on the
   level proposal tool; the curve of the product, shelf life and the target sell-out,
   the decide-by time, the paid-off line and the reason drawer (D6–D9). Rough cost: 4.5
   to 5.5 days. Start it after phase 1 has run in a shop for 4 weeks, so that the rule
   meets real data.
3. **Later, not built.**
   - The customer alert. It needs the engine's email binding and a customer sign-in
     (Plan 104 decision D1), or a LINE channel. A bakery alert must arrive within the
     hour of the batch. The 5–15% figure comes from online shops.
   - "I wanted this" on the order page. A public button needs a limit for each buyer
     session, so that a bot cannot inflate the asks.
   - The refused slots of order ahead (Plan 104 `checkout.pickupFull`).
   - A Monday summary in Slack. It needs one cron run each week (about 4 runs a month
     for each Organisation).
   - Shop hours from Plan 102 as the close time.
   - Oven time and price (D10): move oven time from a product with leftovers to one that
     sells out ("fewer baguettes, more croissants in the same oven"), and suggest a
     higher price when a product is at its limit (the canelé moulds). The bakery model
     knows the oven trays (`capacity_trays`) only for the equipment of a recipe workflow,
     not for hand bakes, and a price change goes through the approval card of Commerce.

## Proof

- **Engine journey** (`services/commerce/tests/sell-out-journey.test.ts`): a shop with a
  counted matcha cookie, a latte and a tea, and 34 days of orders (more than 1,000, so the
  old limit would refuse). On a Saturday the cookies sell out at 10:00 through real
  Register sales, staff record 3 asks (a wrong tap is withdrawn), the latte is marked sold
  out at 13:00, new stock at 11:30 brings the cookies back, and 4 leave as waste. The read
  gives both periods, the asks, the sales before the sell-out, the waste and the Saturday
  curve. An ask for a product on sale, a repeated ask and a second withdrawal are refused.
  The artifact is the read as JSON.
- **Platform journey** (`workers/platform/tests/e2e/sell-outs.test.ts`): the pâtisserie
  of the Costs journeys (24 items with recipes and supply prices, products in lots) with a
  second location for its online orders. Two QR orders take the six hotcake financiers.
  Staff record asks on the Register; a repeated request counts once, Undo takes a wrong
  tap back, a viewer records nothing and an item on sale is refused. The Portal chat agent
  records an ask for a pie that staff marked sold out, with one receipt. Staff close the
  day with the 24 houjicha financiers left: a count that changed is refused, a viewer
  cannot, and the discard takes the lots that expire first. Every member reads the same
  Last 7 days in yen (lost profit ¥2,066, waste ¥2,832 in the artifact), and the agent
  reads it with `sell_out_report_read`. The artifact is `output/plan-106/sell-outs.json`.
  The journey is in the groups `cafe` and `kitchen` of
  `workers/platform/tests/e2e-journeys.json`. Phase 2 adds the suggestion steps.
- **Browser:** the repository has no Register browser journey. The `/demo` shop answers
  the asks, Last 7 days and Close the day. In the built-in browser a discard of the
  matcha financiers turned their Register key to Sold out, Customer asked showed 1, and
  Undo showed 0. `pnpm frontend:journeys --demo` passes.

## Decisions for the owner

- **D1. Accept each suggestion, or a standing approval.** Recommendation and default:
  accept each one. A standing approval saves one tap a week, but a wrong level then costs
  a whole day of waste or sell-outs before anyone sees it.
- **D2. The ask button on the Register.** Recommendation and default: always on, only on
  a sold-out key, with no setting. A switch for each shop costs one setting and one more
  line on a page.
- **D3. Close the day.** Recommendation and default: a sheet on the Bakes page with one
  tap for each product. Without it the waste side stays empty, and the rule can only
  raise levels, never lower them. Cost: about half a day of phase 1.
- **D4. A product without a recipe cost.** Recommendation and default: use the shop's
  average cost share, and say so on the row. The other choice is no suggestion until the
  cost exists, which hides most products in a new shop.
- **D5. Where the report lives.** Recommendation and default: the Bakes page, beside the
  levels that it changes. A card on the Today page costs one more block on a full page.
- **D6. The curve of the product.** Recommendation and default: the product's own curve
  when it has 2 days with no sell-out, else the shop's curve. Cost: about half a day. A
  product curve alone is too noisy for a product with few sales.
- **D7. The paid-off line.** Recommendation and default: build it. Cost: about half a
  day. It shows the owner what an accepted step earned.
- **D8. The decide-by time.** Recommendation and default: an optional time on the level,
  set by a person; empty means no deadline line. Cost: about half a day, in the same
  regional D1 patch as the weekday levels. Pantry has no dough or production time to
  read it from.
- **D9. Shelf life.** Recommendation and default: take it from the lots, with no new
  field. Cost: about 1 day. A shelf-life setting for each product comes later, if lots
  are missing.
- **D10. Oven time and price.** Recommendation and default: later, not in phase 2. They
  need the oven trays and the bake times of hand bakes, and a price change needs the
  approval of Commerce.

## What a pilot still needs

- Counted stock for the fresh products. A level, and so a suggestion, needs it.
- Lots with an expiry date for the fresh products, for the shelf life (D9).
- A decide-by time for each product that is made the day before (D8).
- Recipe costs in Costs & margins for the main products.
- The release order: the engine (`pantry-commerce`), then the Platform. Phase 2 also
  needs its regional D1 patch applied to each regional database before the Platform
  release.
- Numbers to read: sell-outs a week, asks a week, accepted and dismissed suggestions, and
  lost profit and waste in yen for each week, before and after the first accepted
  suggestion.
