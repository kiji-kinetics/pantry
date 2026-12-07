# Plan 106 — Sell-outs, the demand after them, and the bake level

Status: proposed on 4 December 2026, measured on `origin/dev` `d8a2b01cd`. The owner
approved the defaults of D1–D5 and phase 1 on 5 December 2026. Phase 1 is live since
5 December 2026 (Platform `14fa8639`, engine `4009793b`). "As built" below gives each
change from this design. On 5 December 2026 the owner's mock of the bake plan added D6–D10
to phase 2. On 6 December 2026 the owner asked for five parts of the mock in this design:
the deadline card (D11), the oven check (D10), the price at the limit (D12), shelf life
with Keep (D9) and the paid-off line of each product (D7). The same day the owner
cancelled wholesale between shops; this plan is the only feature of that request. On
6 December 2026 the owner asked to build the remaining steps: phases 2 and 3 are built
with the defaults of D6–D12 ("As built (phases 2 and 3)"). They are live since
6 December 2026 01:06 UTC (Platform `39e7a7f8`), and their regional D1 patch is applied.
The engine release `pantry-commerce` `5a24b222` (6 December 2026, 09:58 UTC) came after
the engine change of phase 2; no record names its source commit. On 7 December 2026 a
read-only request proved that this engine answers the product curve read
(`productCurves=1`). The same day the owner closed the plan (D13): phase 4 ("Later, not
built") stays not built, and [KIT-05](../specs/areas/kitchen/05-sell-outs-and-the-bake-plan.md)
is the spec of what is built.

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

- Shop hours are live since 5 December 2026 (Plan 102 phase 1): `shop_hours` keeps the
  open hours of each weekday and `shop_special_day` the special days. A menu also has
  serving hours (`validity` with a `schedule`), in the shop's time zone.
- No email leaves production: the engine has no email binding. Plan 104 built no
  customer sign-in. So a customer alert has no channel today.

The mock parts of 6 December 2026:

- **A card at a time.** `deliverOperationsCard`
  (`foundation/actor-runtime/actors/operations-channel.ts`) posts a Slack card to the
  operations channel with no agent turn. Device alerts (Plan 85) use it, and
  `DeviceFleetActor` arms its alarm only when an alert is due. The 15-minute cron runs
  `runScheduleDispatch` for `schedule_binding` rows, but each binding starts an agent
  turn, so a daily binding costs one inference every day.
- **The oven.** A recipe workflow's procedure (`packages/bakery-model/src/bakery-procedure.ts`)
  needs `capacity_trays` for each station; the oven is the station `bake`. Each step has
  `minutes` (1 to 60). Since Plan 107 phase 1B (live 5 December 2026),
  `kitchen_product_workflow` binds a product at a location to one workflow. A hand bake
  (Plan 24) records `mould_groups` and `pieces_per_group` of one bake, but no oven, no
  bake time and no limit.
- **The price.** `menu_board_propose_price` (`areas/cafe/server/agent-tools/drafts/drafts.ts`)
  records a price proposal, and an owner or admin approves the exact change on its card.
  No record keeps the most pieces that a shop can make of a product in one day.
- **Keep.** "Keep" in Close the day writes nothing. The pieces stay in their lots until
  they sell, a person discards them or the lot expires.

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
   most `sold_before`, so a day never more than doubles. The asks only raise the
   estimate: a shop whose staff never tap **Customer asked** still gets the lost by
   traffic.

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
- Keep in Close the day needs no record for this rule. A financier that keeps 5 days and
  that staff keep stays in its lot; it counts as waste only if the lot expires or a
  person discards it. So the rule does not lower the level of a product for the pieces
  that staff keep. A 1-day product that staff keep counts as left at close, as today.

**The decide-by time (D8).** Some products are made the day before: croissant dough is
laminated in the evening. A level gets an optional decide-by time and a day (the same
day or the day before). The suggestion for a day then shows "Decide by 16:00 today" on
the day before, and an Accept after that time changes the next same weekday. Without a
time, a suggestion has no deadline line. The Today page shows the same line in its Bake
rows, so staff who open the shop see it.

**The deadline card (D11).** A line on a page reaches the owner only if the owner opens
the page before the deadline. So Pantry also sends the suggestion as a Slack card, 2
hours before the decide-by time:

- One Durable Object for each Organisation (`BakePlanActor`) keeps one alarm. It arms the
  alarm when a person saves a level with a decide-by time, and for the next deadline
  after each run. An Organisation with no decide-by time has no alarm.
- At the alarm it computes the suggestions of the products whose deadline is next. If
  one exists, it records the proposal as an operator configuration draft, as
  `bake_stock_level_propose` does, and posts the draft's Slack confirm card
  (`surfaces/slack/server/configuration-presentation.ts`) with `deliverOperationsCard`.
  The owner or an admin accepts it on that card. If no suggestion exists, it writes
  nothing and sends nothing.
- The card names the product, the level → the suggested level, the reason line and the
  deadline: "Decide by 16:00 today. The croissant dough is laminated tonight."
- It sends only inside the shop hours of that day (Plan 102). The alarm stops when no
  level has a decide-by time, or when the location had no sale in the last 7 days. The
  next save of a level, or the next read of the Bakes page, arms it again.
- A shop without Slack gets no card. It keeps the lines on the Bakes and Today pages.
- An agent schedule (`schedule_binding`) is not used: it would run one agent turn each
  day, which costs inference also on days with no suggestion.

**The paid-off line (D7).** After a person accepts a step, the page compares each later
same weekday with the old level: the pieces sold above the old level × the margin of one
piece. For example: "Last Saturday you accepted 30 → 36 croissants. They sold out at
11:20, not 09:55: +¥1,560. Since 1 November: +¥14,300." A busy day also sells more, so
the line says "about". It reads the level receipts and the sales, and it writes
nothing. The page shows the sum of all products; the drawer of each product shows one
line for each accepted step of that product, and `sell_out_report_read` gives the same
lines to the agent.

**The price at the limit (D12).** A level can get an optional limit: the most pieces
that the shop can make of the product in one day (for example 30 canelé moulds). A
person sets it, as the decide-by time. When the rule would raise a level above its
limit, Pantry suggests a price instead:

- "Canelé: at its limit of 30. Sold out at 11:30 on 4 of 4 Saturdays. Price ¥340 →
  ¥360."
- The step is one price step of 5% of the price, rounded to ¥10. A product that sells
  out on all of the last 4 same weekdays gets the suggestion; a product that sold out
  less often keeps its price.
- Accept opens the price proposal of `menu_board_propose_price`; an owner or admin
  approves the exact change on its card, as for every price. The Bakes page changes no
  price itself.
- The paid-off line (D7) of a price step compares the sales of the later same weekdays
  at the new price with the old price.

**The oven check (D10, phase 3).** A raise must fit the oven. A product with a workflow
binding (`kitchen_product_workflow`) has an oven (`capacity_trays` of the station
`bake`) and a bake time (`minutes` of its oven step). For the products that share one
oven, Pantry adds the oven minutes of the levels of a day, by the bake hour of each
workflow, and compares them with the oven minutes of the window. A raise that does not
fit moves oven time from a product with leftovers to the product that sells out:
"Baguette 30 → 25, croissant 36 → 43. Fits your oven: 88% → 91% from 06:00 to 09:00." A
product with no workflow binding (a hand bake) has no oven time, so the check leaves it
out and its row says so. It reads only, and it writes nothing.

This is the newsvendor rule in its simplest form. One more piece pays when the chance to
sell it is higher than its cost share. It is not a forecast model. Pantry computes the
suggestions when a person reads the page or when the deadline card runs (D11), and stores
nothing until a person accepts one.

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
  A dismissed suggestion comes back only after 4 more weeks of data. A product at its
  limit (D12) shows the price step in place of the level step, with **Propose price** in
  place of **Accept**. The edit of a level holds the decide-by time (D8) and the limit
  (D12), both optional.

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

### As built (phases 2 and 3)

Built on 6 December 2026 with the defaults of D6–D12, before 4 weeks of real data, and
live since the same day. The rule meets real data only in a pilot.

- **Records.** The regional patch `plan-106-bake-plan-d1-patch.sql` adds
  `decide_by_minute` and `limit_pieces` to `bake_stock_level`, and the tables
  `bake_stock_level_day` (the level of one weekday from its first date, with the
  level before it), `bake_plan_step` (each accepted step, the receipt of D7) and
  `bake_plan_dismissal`. The Platform before this release names its columns, so
  the patch can run before the Platform release. No capability changes: the plan
  reads with `kitchen.bake.read`, and Accept takes the role that sets a level.
- **The level of today.** Each level read gives the weekday's level from its first
  date, else the one level. The bake proposals, the Bakes board and the Today
  page read it, so a weekday level drives the bakes of that day.
- **The rule** is `areas/kitchen/server/bakes/bake-plan.ts`; the reads and writes
  are `plan-commands.ts`. `GET …/bakes/plan?timeZone=` gives the plan of tomorrow;
  `POST …/bakes/plan/accept`, `…/plan/dismiss` and `…/plan/price-step` are for an
  admin or the owner. A first date before today is refused.
- **Leftovers.** The rule counts the waste of a day (discards and expired lots).
  Keep writes nothing, so a kept piece is never waste. The engine does not tell a
  discard at close from an expired lot, so a product that keeps 2 days or more
  counts both.
- **The close.** A sell-out period that stays open still ends at the end of the
  day: the order curve has no orders after the shop closes, so the share is the
  same as at the close. Shop hours give the close of the on-target rule (D9).
- **D6.** The engine's sell-out read gives `productCurves` only when the request
  asks (`productCurves=1`), so the engine and the Platform can release in either
  order. The bake plan asks; the sell-outs board does not.
- **D9.** The shelf life is the middle value of expiry − receipt of the lots of
  the last 8 weeks in the engine's stock snapshot.
- **D11.** The card is a notice in the operations channel with an "Open Bakes"
  button, not a confirm card: a confirm card needs an agent turn. A person
  accepts on the Bakes page, or asks Sous Chef in the card's thread. The card
  goes 2 hours before the deadline, on the day before the sale date, moved into
  that day's shop hours; a shop with no shop hours gets no card. One
  `BakePlanActor` for each Organisation keeps the alarm. A read of the plan or a
  save of a level with a deadline arms it; a failed run stops it until the next
  read or save.
- **D12.** The price step opens the Commerce action `change_menu_price` from the
  page (`POST …/commerce/actions`), which an owner or an admin approves on its
  card; the page then records the step. The route checks the change against the
  live offer now (its revision and its price) and refuses a changed price. The
  agent's `menu_board_propose_price` and this route read the item through one
  function (`readMenuPriceItem`). A person proposes as for every Commerce
  action: `commerce.action.propose` on, and a grant on the Commerce account; the
  page shows the permission prompt when the capability is off. A product with a
  deal gets no price step. A raise that the oven cannot take also gives a price
  step when the product sold out on every day.
- **D10 (phase 3).** `oven-time.ts` reads the oven of each product with a
  workflow binding from the applied revision of its Plan 84 workflow: the `bake`
  step's time, its one claimed resource and its counted pieces. The window is
  the 3 hours before the shop opens on the sale date, else 06:00–09:00. A raise
  that does not fit lowers a product with leftovers on the same oven by whole
  trays (Accept changes both), else it becomes a price step. Known gap: the
  financier sample's oven holds 1 mould at a time, but a Plan 24 bake run loads 4
  shelves (`run-start.ts`), so the check counts more oven time than a run uses.
- **The agent.** `bake_plan_read` reads the plan (without the chart days).
  `bake_stock_level_propose` takes `decideByMinute`, `limitPieces` and `day` (a
  weekday level from a first date), and the Slack confirm card names the weekday.
  A dismissal has no tool: it only hides a suggestion on the page.

## Cost for one shop for 30 days

| Item                         | Per 30 days                                        | Cost    |
| ---------------------------- | -------------------------------------------------- | ------- |
| A shop where nothing changes | Nothing reads or writes                            | $0      |
| A busy shop                  | ~5 sell-out rows and ~20 ask rows a day: ~750 rows | ~$0.001 |
| A read of the page or tool   | One scan of up to 8 weeks of orders                | ~$0     |
| An accepted suggestion       | One level row, as a level change today             | ~$0     |
| The deadline card (D11)      | 30 alarms, 30 alarm rows, ≤30 cards with receipts  | ~$0.001 |
| The oven check (D10)         | A read of the workflows of the location            | ~$0     |

The deadline card is the only alarm, and only an Organisation with a decide-by time has
it. An Organisation with no decide-by time, and a location with no sale in 7 days, has no
alarm, so a shop where nothing changes still costs $0. The plan adds no cron, no poll and
no queue message. The weekly report is a read, not a message.

## Phases

1. **Record and report.** The two engine tables and the read; the shared scan of orders
   (the end of the 1,000-order limit); the ask on the Register; Close the day; Last 7
   days on the Bakes page; the tools `sell_out_read` and `sell_out_ask_record`. Rough
   cost: 3 to 4 days.
2. **Suggest.** The level for each day of the week (regional D1 change with its patch
   script, `pnpm lint:d1-patch`), the rule, Accept and Dismiss, and `weekday` on the
   level proposal tool; the curve of the product, shelf life and the target sell-out,
   the decide-by time, the paid-off line and the reason drawer (D6–D9); the deadline card
   (D11, 1 to 1.5 days); the limit and the price step (D12, about 1 day); shop hours
   (Plan 102) as the close of a sell-out period. Rough cost: 6.5 to 8 days. Start it
   after phase 1 has run in a shop for 4 weeks, so that the rule meets real data.
   Built on 6 December 2026 on the owner's word, before that data; live since
   6 December 2026.
3. **The oven check (D10).** The oven minutes of the levels of a day for the products
   with a workflow binding, and the move of oven time from a product with leftovers to
   one that sells out. Rough cost: 2 to 3 days. Start it when the main products of a
   pilot shop have workflow bindings; until then the check has nothing to read.
   Built on 6 December 2026 with phase 2; live since 6 December 2026.
4. **Later, not built.** Closed without them on 7 December 2026 (D13).
   - The customer alert. It needs the engine's email binding and a customer sign-in
     (Plan 104 decision D1), or a LINE channel. A bakery alert must arrive within the
     hour of the batch. The 5–15% figure comes from online shops.
   - "I wanted this" on the order page. A public button needs a limit for each buyer
     session, so that a bot cannot inflate the asks.
   - The refused slots of order ahead (Plan 104 `checkout.pickupFull`).
   - A Monday summary in Slack. It needs one cron run each week (about 4 runs a month
     for each Organisation).
   - An oven check for hand bakes. It needs an oven and a bake time for each hand-baked
     product, which no record keeps.
   - Wholesale between shops. The owner cancelled it on 6 December 2026: the shop has no
     network of shops to sell to.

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
  `workers/platform/tests/e2e-journeys.json`. Phase 2 adds the suggestion steps: a
  product with no asks still gets a raise from the lost by traffic; the deadline card
  reaches the fake Slack once, 2 hours before the decide-by time, and a day with no
  suggestion sends nothing and writes nothing; an Organisation with no decide-by time
  has no alarm; a product at its limit gets a price proposal that a viewer cannot
  approve.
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
- **D10. The oven check.** Recommendation and default: phase 3, only for the products
  with a workflow binding. Cost: 2 to 3 days. Hand bakes keep no oven and no bake time,
  so the check leaves them out and says so. The other choice, an oven and a bake time on
  each level, adds two fields that a person must keep correct.
- **D11. The deadline card.** Recommendation and default: build it in phase 2, as one
  alarm for each Organisation that has a decide-by time, and a Slack card 2 hours before
  the deadline, inside shop hours. Cost: 1 to 1.5 days, and about $0.001 a month for a
  shop that uses it; $0 for a shop that does not. The other choice, a daily agent
  schedule, costs one inference every day, also on days with no suggestion.
- **D12. The price at the limit.** Recommendation and default: build it in phase 2, with
  a limit on the level that a person sets, a step of 5% rounded to ¥10, and the approval
  card of the price proposal. Cost: about 1 day. Without the limit, Pantry cannot tell a
  product that cannot grow from one that can.

- **D13. Close the plan (owner, 7 December 2026).** Phases 1 to 3 are live, and the
  owner closed the plan. The five items of phase 4 are not built: the customer alert,
  "I wanted this" on the order page, the refused order-ahead slots, the Monday summary in
  Slack and the oven check for hand bakes. A later plan takes one of them only after a
  shop has sold for some weeks. Reason: the one production shop had 0 orders and 0
  levels on 7 December 2026, so none of the five would show anything yet, and the
  customer alert would send messages to customers.

## What a pilot still needs

- Sales on at least 3 of the last 4 same weekdays, through the Register or the order
  page. On 7 December 2026 the engine of the production shop had 0 orders.
- A counter stock level for each fresh product (Bakes page, or the agent's
  `bake_stock_level_propose`). On 7 December 2026 production had 0 levels.
- Counted stock for the fresh products. The 21 finished goods of the production shop are
  lot-tracked with a required expiry.
- Lots with their true expiry date, for the shelf life (D9). The production lots of the
  last 8 weeks expire 14 days after receipt, so the rule would read every product as a
  product that keeps 14 days.
- Shop hours (Plan 102), for the on-target rule, the oven window and the deadline card.
  On 7 December 2026 the production shop had none.
- A decide-by time for each product that is made the day before (D8), and a Slack
  connection for the deadline card (D11).
- A limit for each product that cannot grow, such as the moulds of the canelé (D12).
- Workflow bindings for the main products, for the oven check (D10, phase 3).
- Recipe costs in Costs & margins for the main products.
- No release: phases 1 to 3 are live. The regional D1 patch
  `plan-106-bake-plan-d1-patch.sql` is applied to `pantry-organisation-apac`. Do not run
  it again: a second run fails at its two `ALTER TABLE` lines.
- Numbers to read: sell-outs a week, asks a week, accepted and dismissed suggestions, and
  lost profit and waste in yen for each week, before and after the first accepted
  suggestion.
