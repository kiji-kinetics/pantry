# KIT-04 — Costs and margins

The Costs & margins page of Kiji Pantry is one shared workbook of an Organisation. It is
a tab of the Products sidebar entry. It prices the supplier packs of each stock item and plans the
units of each product for each weekday. It enters the fixed daily labor and rent, and it
shows the net margin of each product after waste, channel fees and included consumption
tax. It also shows the operating profit and the break-even volume, a comparison of the
plan with the shop's real orders, and a 12-week profit and cash forecast. Each person
with the page open sees the same draft cells and the cursors of the others. **Save
changes** writes the draft to the commerce engine and to the regional D1 database. Sous
Chef agents read the same model, edit the same draft and save through the same stores,
with the person's role checks and receipts. One deterministic engine in
`@kiji-kinetics/kitchen-control-api` computes every number for the page and for the agent.

## What it does

### The workbook

- The Portal page is `costs` (`foundation/ui/route.ts`), with the title "Costs &
  margins". A chain of four stages replaces the tab row (Plan 109,
  `CostsChainStrip` in `costs-chain.tsx`): **1 Ingredients** (supply spend a day),
  **2 Recipes** (average cost of one piece), **3 Prices** (average price of one
  piece) and **Profit** (operating profit a day). The chain is one row of underlined
  steps with one number each. The other facts of a stage (the count of items and of
  suppliers, the unsold cost, the pieces sold, the margin and the overhead) are the
  hover text of its step; a warning (a supply with no price, a cash shortfall, a leak)
  also shows in the row. A step opens its stage. A segmented control at the start of
  the search row picks the view of a stage with more than one view; in Profit it
  stands above the figures that it switches. The page opens on **Ingredients**. The workbook tab values are `supplies`,
  `recipes`, `margins`, `weekly`, `pricing`, `actuals` and `forecast`
  (`COSTS_SHEET_TABS`, `CostsSheetTab`): Recipes has the views one recipe and all
  recipes, Prices has `margins`, `weekly` and `pricing`, and Profit has `actuals` and
  `forecast`.
- Every table of the page is the editable `CrmTable` grid of `foundation/ui`, with rich
  cells: `CrmBar` (a value with a bar of its share), `crmHeatBackground` (a heat
  cell) and `summaryRows` (rows under the calculation row). The owner's rule:
  each table stays this grid, with editable cells, the formula bar and the Google Sheets
  sync, and nobody regroups its rows.
- **Margins** has one row for each product. The columns are `Units / d`, `Spoil`,
  `Price`, `COGS`, `Waste`, `Tax & fee`, `Unit net`, `Margin` and `Net / day`. A person
  types a number to set a value, or a formula that starts with `=` (see "Formulas").
- **7d** has one cell for each product and weekday. These cells drive the 7-day batch
  runs and the bulk tier unlocks.
- **Ingredients** has one row for each stock item that is not a finished good, the
  largest spend a day first: pack quantity, pack unit, pack price, the 7-day bulk
  tier, the lot cost, the stock coverage, the products that use the item, the spend a
  day with its share of all supply spend, and the change of the profit a day when the
  price of the item rises 10%.
- **Parts.** An item that an active recipe makes, with no pack price and no invoiced
  lot, is a part (`recipe-parts.ts`). Its cost per base unit is the cost of one batch
  of its recipe, divided by the yield; a part in a part resolves in the same way, and
  two recipes that need the output of each other have no cost. A recipe line with a
  part has the source `recipe`. The demand for a recipe that uses a part is also the
  use of the ingredients of the part: the 7-day usage, the bulk tiers and the spend
  count them. A part recipe with no product has no demand of its own. The Ingredients
  row of a part shows the tier "Recipe" and no spend, and it is not a missing price.
- **Recipes, one recipe** (`costs-recipes-stage.tsx`) shows one product in one
  column of two cards. The first card is the answer: a product picker with a search
  field in its menu, the batch facts and the margin of one piece (or the loss) as its
  key figure, a bar of where the price of one piece goes (ingredients, packaging,
  unsold pieces, tax and fees, margin or loss), and the levers as its foot. The second
  card is the recipe lines at the full width. A line is one row of text: its quantity
  in one batch as an editable cell, the source of its price in one word before the
  price per kg, per L or each (the full source is the hover text), the cost of one
  batch with a bar of its share (the percent is the hover text), and the cost in one
  piece. A total row gives one batch and one piece. Each lever is one button with the
  change and the gain of this product's contribution a day, for up to four changes:
  one batch fewer (or half the unsold pieces when one batch fewer is not possible), a
  price 20 or 50 higher, 10% less of the costliest line, and the costliest priced line
  10% cheaper. The note of a lever is the hover text of its button; a lever that also
  moves other products names the gain of the shop there. A click writes the lever
  into the draft. This view has no search row and no category filter: the picker
  lists each product.
- **Recipes, all recipes** is a grid of ingredients (rows) by products (columns). A cell
  is the cost of the ingredient in one piece, as a heat cell; the darkest cell of a
  column is the costliest ingredient of that recipe. Summary rows give the cost of one
  piece, the unsold pieces, tax and fees, the price, the margin, the pieces sold and
  the profit a day of each product. A select follows one recipe: its column gets a
  frame.
- The Profit stage shows a strip with the daily revenue, COGS and fees, the
  contribution, the fixed overhead (labor and rent), the operating profit and the
  break-even units for each day.
- An assumptions popover sets the shelf spoilage, the prep reject loss, the channel fee,
  the included tax, the bulk tiers on or off, and the lot cost basis.
- A scenario preset writes draft cells for all weekday units: `weekend` multiplies the
  saved units by 1.5, and `rainy` by 0.7 (`changesForMultiplierPreset`).
- The product drawer (`CostsBomDrawer`) shows the recipe bill of materials (BOM) of one
  product. It shows each line from the supplier pack to the unit cost, with a link to
  Kitchen › Recipes. The drawer is read-only; the Recipes stage edits the quantities.
- Options (Plan 108 phase 3): the overview gives `options` for each product that an
  active entry of a live café menu sells, with the groups that the entry pins at the
  pinned revisions (`cost-options.ts`, from the stock snapshot that the overview reads).
  After the recipe lines, the drawer lists each option: its price change, its cost
  change with its stock lines ("+210 ml Oat milk ¥63", "−210 ml Whole milk ¥42") and the
  change of the product's contribution. `calculateProductOptions`
  (`costs-options.ts`) takes the price change without the included tax and the channel
  fee, with the rules of the product margin, and each line at the item's effective cost
  per base unit; a line without a pack price has no cost and is named in
  `missingCostItemIds`. The chat view of the page and `costs_read` give the same rows.
  The Google Sheet push leaves the options out.
- A product row shows the product's first photo, or a gradient from its name when the
  product has no photo (`ProductThumb` of `foundation/ui`). Kitchen › Recipes shows the same picture on a
  recipe row: a recipe has no photo of its own, so it shows the photo of the product
  that it makes.
- The page uses the Portal page frame and the Portal colour tokens of the person's
  theme: paper cards on the page ground.
- The lots drawer (`CostsLotsDrawer`, a `SideDrawer`) shows the lots of one stock item,
  their invoice costs, the on-hand coverage, the lot variance and the change of the
  profit a day when the price rises 10%. Its product rows rank the products by the
  spend a day on the item and open the Margins tab with that product.
- **Reset** clears all draft cells. **Undo** (`Ctrl+Z` or `Cmd+Z`) and **Redo**
  (`Ctrl+Shift+Z`, `Cmd+Shift+Z`, or `Ctrl+Y`) step back and forward through this
  person's own unsaved draft edits, including **Reset**. Keystroke edits within one
  focused cell coalesce into one step; pressing undo while typing an uncommitted
  formula or back-solve cancels that text before undoing earlier committed steps.
  The sheet actions stand at the end of the row of page tabs (`PageHeadingActions`):
  the people in the sheet, the Google Sheet, **Undo** and **Redo**, and, only while the
  draft has a change, **Reset** and **Save changes**.
  **Save changes** shows only to a person who can edit. If a person who is not an
  owner or an admin changes a price, the page marks the price as what-if and does not
  save it.

### The price test

The Prices stage has a third view, **Price test** (tab value `pricing`, Plan 109 phase 3,
`costs-price-test.tsx`).

- For one product, a chart shows the units sold a day and the profit a day at each test
  price, from 70% to 160% of the planned price, in steps of ¥10 (0.10 for a currency with
  cents). A slider sets the test price. The panel beside the chart gives the units, the
  margin a piece, the profit a day and the batches at that price, the best price, and the
  prices whose profit is within 2% of the best.
- The units follow a line through the planned price and units:
  `units(p) = u0 × (1 + e × (p − p0) / p0)`, never below 0. A person chooses how much the
  sales fall when the price rises: **A little** (`e` = −0.8), **Normal** (−1.2, the
  default) or **A lot** (−2.0). The page marks every result "Estimate".
- The profit at each price comes from the cost model, with only this product's price and
  daily units changed, so the batch rounding, the unsold pieces and the bulk tiers count.
  The model plans whole pieces, so the profit at 16.4 expected pieces mixes the profits
  at 16 and at 17 pieces. The profit of the product is its contribution at the planned
  price plus the change of the whole plan's contribution: a bulk tier that the volume of
  this product unlocks counts for it.
- **Put ¥X in the plan** writes the price cell and the daily units cell of the product.
  A person who cannot edit prices gets a what-if price, as on Margins.
- Below the chart, a grid gives the best price of each product in view: the price now,
  the best price, the units now and at the best price, the sales fall level (a select
  cell), the profit a day at the best price with its change, and "Estimate".
- `calculateProductPriceTest` (`kitchen-control-api/src/costs-pricing.ts`) is the one
  function for the page, the chat view and `costs_read`. On a tie it keeps the price
  nearest the current one. For the grid it runs a quick search (about 16 prices, then
  each step near the best of them); for the chart it tests each step.

### The cost model

`calculateBakeryCostsAndMargins` (`packages/kitchen-control-api/src/costs.ts`) computes
the model from the commerce snapshot, the saved plan and the draft cells.

- **Units.** The engine converts `gram` and `kilogram`, and `milliliter` and `liter`.
  `each` converts only to `each`. Other pairs are incompatible, and a save with an
  incompatible unit is refused.
- **Demand.** Each product has seven weekday units. With no saved plan, the engine
  spreads a default daily figure over the week with the weights `0.75, 0.8, 0.85, 0.95,
1.1, 1.35, 1.2` (Monday to Sunday).
- **Stocked bakes.** A `stocked` recipe bakes whole batches. The raw need is the demand
  divided by the shelf factor and by the reject factor. Each day with demand bakes at
  least one batch: `ceil(raw / batchYield)`.
- **Prepared drinks.** An `immediate` recipe makes one serving for each order. It adds
  only the prep reject loss and has no shelf spoilage.
- **Bulk tiers.** When the 7-day usage of an item in its pack unit reaches
  `min7dQuantity`, the bulk pack price applies. The engine reports the daily saving.
- **Tax and fees.** The included tax of a price is `round(price × taxBps / (10000 +
taxBps))`. The channel fee is `price × channelFeeBps / 10000`. The unit net is the
  price less COGS, waste, tax and fee.
- **Fixed costs.** The daily fixed cost is labor plus rent. The break-even volume is
  `ceil(fixed / (daily contribution / daily units))`. It is `null` when the
  contribution is not positive, and 0 when the fixed cost is 0. A month has 26
  operating days (`operatingDaysPerMonth`).
- **Back-solve.** A target margin gives a price (`backSolveGrossPriceMinorForMargin`). A
  target unit net gives a price (`backSolveGrossPriceMinorForUnitNet`). A target net
  for each day gives the daily units (`backSolveDailyUnitsForNetDay`).
- **Stock coverage.** `daysOfSupply` is the on-hand quantity divided by the daily usage.
  `reorderSuggested` is true below 4 days. `tenPctHikeWeeklyImpactMinor` is the weekly
  cost of a 10% price rise. `skuImpacts` lists each product that uses the item.

The default assumptions come from `defaultCostAssumptions`:

| Assumption       | Default                                                  | Range in the engine                    |
| ---------------- | -------------------------------------------------------- | -------------------------------------- |
| Shelf spoilage   | The measured 30-day shelf waste, capped at 45%, else 7%  | 0 to 95%                               |
| Prep reject loss | The measured 30-day batch reject, capped at 30%, else 2% | 0 to 95%                               |
| Channel fee      | 320 bps                                                  | 0 to 5,000 bps                         |
| Included tax     | `defaultIncludedTaxBps` of the overview                  | 0 to 10,000 bps                        |
| Bulk tiers       | On                                                       | —                                      |
| Lot cost basis   | `standing`                                               | `standing`, `fifo_lot`, `weighted_lot` |

`detectIncludedTax` (`commerce/cost-commands.ts`) sets `defaultIncludedTaxBps` and
`includedTaxSource`. It takes the first tax-included order, rounded to 50 bps
(`orders`), then the active checkout profile (`checkout_profile`), then 800 bps for
`JPY` (`jpy_food_default`). Otherwise it gives 0 (`none`).

`COST_SCENARIO_LIMITS` (`costs-formulas.ts`) holds these ranges. The draft cells,
`costs_read` and `costs_sheet_edit` accept the same ranges, so a value that a person or
the agent enters is the value that the margins use.

The measured waste uses the last 30 days (`WINDOW_DAYS`). It reads the `waste` and
`damage` movements, the expired finished-good lots, and the planned and actual yield of
the production batches. It also counts the bakes that a person made by hand
(`bake_hand_record`, Plan 24): the pieces that were planned and are not good count as
wasted. They never entered the stock, so no movement of Commerce has them. All pieces of
a hand bake count as produced, so that the percentage has the pieces made as its base. An
undone bake counts as nothing.

### Lot costs from purchase invoices

- A person records the invoice of one received lot: the invoiced quantity and unit, the
  total, the supplier's invoice reference and an optional supplier. The row goes to
  `bakery_lot_invoice_cost`.
- `lotCostLineProblem` (`kitchen-control-api`) holds the limits of that row
  (`LOT_INVOICE_LIMITS`): a reference of 1 to 120 characters, a supplier id of at most
  128 and a lot or item id of at most 160. The sheet save refuses another value with a
  reason, `lot_cost.save` refuses it as an input that the caller can correct, and the
  lots drawer asks for the reference before it saves.
- A lot save refuses an unknown lot, a lot of another item and a lot of a finished good
  with `lot_cost_invalid`. It refuses an invoiced unit that does not convert to the
  base unit of the item with `lot_cost_unit_mismatch`.
- If a lot has no such row, and its receipt movement names a `replenishment` purchase,
  the read takes the cost from the matching `supplier_payable` row that is not `void`
  (`source: "supplier_payable"`).
- `fifo_lot` takes the active priced lots in the order of receipt and covers the 7-day
  usage. A part that no lot covers uses the standing or bulk rate. `weighted_lot`
  averages the active priced lots by remaining quantity.
- The cost source of each item is `standing_pack`, `bulk_tier`, `fifo_lot`,
  `weighted_lot`, `recipe`, `market_indicator` or `unpriced`.

### Japan indicator ingredient price catalogue

- Global D1 (`DB`) holds one shared Japan reference basket (`market_indicator_item`,
  `market_indicator_observation`, `market_indicator_history`), cached in `POLICY_KV`
  under `market-indicators:jp:v1`.
- An external scraper pushes strictly typed numeric price observations to
  `POST /v1/internal/market-indicators/observations` using `MARKET_SCRAPER_TOKEN`.
  Pantry strips consumption tax when `taxIncluded` is true, normalizes to tax-excluded
  `JPY` per display unit (`kilogram`, `liter`, `each`), quarantines single-observation
  outliers outside `0.4×..2.0×` of the rolling 90-day median, and recomputes the
  30-day deduplicated median and P25–P75 band. After 45 days with no fresh observation,
  the last median stays and the entry is `stale`.
- The basket is a small curated list (`japan-seed-basket.ts`, 59 items). It does not copy
  the catalogue of a supplier, and Pantry keeps no supplier login of a shop. An
  observation has no description, so no text from outside reaches an agent.
- Each Organisation links its stock items to compatible indicators in regional D1
  (`bakery_item_market_indicator`). The page reads the catalogue through
  `GET /v1/control/organisations/:id/commerce/costs/market-indicators`. The link is the
  operation `market_indicator.link` (FND-12, operator or higher): it takes the item and
  the id of one entry, or null to remove the link. A link that the item has already
  writes nothing. The answer has the link of before, and the same operation with that
  value is its undo, so the step is level 1. The agent has it as the tool
  `market_indicator_link`, with an id from `market_indicators_search`.
- In `calculateBakeryCostsAndMargins`, real shop costs (`fifo_lot`, `weighted_lot`,
  `bulk_tier`, `standing_pack`, `recipe`) always win. When an active item has none and
  `useMarketIndicators` is enabled (default `true` for `JPY` shops), its linked
  indicator fills the rate with `costSource: "market_indicator"` and increments
  `indicatorSupplyCostCount`. Indicator estimates never write to `supply_cost_terms`,
  lot costs or the Books ledger.
- Sous Chef reads indicator-backed rates through `costs_read` (with optional
  `useMarketIndicators`) and searches the curated basket through
  `market_indicators_search`.

### The costs of the books

Kitchen gives the books (BKS-01) two reads, which the Worker wires to the ports of
Books. Both write nothing and use one rule of the cost of one base unit
(`server/stock-costs.ts`): the invoice of a lot, else the standing pack price, else the
recipe cost of an item that a recipe makes, at the standing prices with no bulk tier.
Kitchen keeps no cost history, so a rate is the one that it knows at the read.

- **The waste list** (`readKitchenWasteList`, `server/waste-list.ts`): each `waste` and
  `damage` movement of a window, at the rate of its lots, else of its item.
- **The stock of a month end** (`readKitchenStockValue`, `server/stock-value.ts`), for
  an instant. One read of the stock snapshot gives each position and each movement. The
  quantity of an item at the instant is its stock on hand now less each movement at or
  after the instant. The unit cost is the last purchase cost (最終仕入原価法): the newest
  invoiced lot of the item that arrived before the instant, else the standing or the
  recipe rate, so a finished good takes its recipe cost. An item with no cost has a
  unit cost of null and a value of 0. The kind is `ingredient`, `finished` or `supplies`
  (packaging and operating supplies). Only an item with stock at the instant is a row;
  each row also names the last stock count before the instant.

### Plan versus actuals

- `readCostsOverview` gives `actuals` for 7 and 30 days, with no extra table. It counts
  the orders that are not `cancelled` in the main currency, split into point-of-sale and
  online. It reads gross sales, the included tax, completed refunds, credits and price
  adjustments, and the units of each product. It also reads the production batches, the
  finished-good waste, the waste of the hand bakes, the supply losses and the supplier
  payable totals.
- `calculateBakeryPlanVsActuals` (`costs-actuals.ts`) compares the plan with these
  actuals. With orders, the mode is `orders_and_costs`; with none, it is
  `costs_and_waste_only`. It ranks the drivers of the margin gap: `lot_invoice`,
  `product_waste`, `supply_loss` and `volume_mix`.
- The Actuals tab has a 7-day and 30-day `Select`. Each driver chip opens the supply
  lots or selects the product row.

### The 12-week forecast

`calculateBakery12WeekForecast` (`costs-forecast.ts`) runs 12 weeks
(`FORECAST_HORIZON_WEEKS`).

- Each week scales the weekday demand by its demand percentage and runs the cost model
  in `weekly` mode, so a busy week can unlock a bulk tier.
- The demand curves are `steady`, `seasonal_holiday`, `growth_ramp`, `winter_dip` and
  `custom` (`PRESET_FORECAST_DEMAND_CURVES`). A week is 10% to 500%.
- If the demand of a week is at or above `extraShiftThresholdPct` (101 to 400), that
  week adds `extraShiftWeeklyMinor` of labor.
- Rent of 28 days goes out in weeks 3, 7 and 11. `cod` pays supplies in the same week
  and the open supplier payables in week 1.
- `net_15` pays the purchases of a week two weeks later. For the purchases before the
  horizon, weeks 1 and 2 each pay one baseline week of supplies. Week 2 also pays the
  open supplier payables.
- `net_30` pays the purchases in weeks 3, 7 and 11. Week 3 also pays two baseline weeks
  of supplies and the open supplier payables.
- `capexMinor` goes out in week 1. The result gives the lowest cash, its week and reason,
  and `capexPaybackWeeks`.
- The default plan (`defaultCostForecastPlan`) is `seasonal_holiday` and `net_30`, with
  a 125% shift threshold and no capex. Opening cash is 6,400,000 and the shift is
  116,000 in a zero-decimal currency such as `JPY`; else 4,500,000 and 80,000.

### Formulas

`costs-formulas.ts` evaluates a cell that starts with `=`. A formula can name the row
values (`UNITS`, `PRICE`, `BOM`, `INGR`, `PACK`, `COGS`, `WASTE`, `TAX`, `FEE`,
`UNIT_NET`, `MARGIN`, `NET_DAY`, `BATCHES`, `YIELD` and others) and a cell such as `D4`,
with a column letter from `B` to `J`. The saved model and `costs_read` read a cell of any
row as the same column of the current row. Only the formula bar preview in the Portal
reads the named row. The functions are `ROUND`, `CEIL`, `FLOOR`, `MIN`, `MAX`, `SUM`,
`AVG`, `ABS` and `IF`. An error is `syntax_error`, `division_by_zero` or `unknown_ref`.
The columns that take a formula are `COST_FORMULA_COLUMNS`: `units`, `spoil`, `price`,
`cogs`, `waste`, `unitNet`, `margin` and `netDay`.

### Multiplayer

- The draft is one Yjs document for each Organisation. Each cell is a sparse string
  override over the saved baseline, in the `cells` map of the document. Edits to two
  cells merge. For one cell, a later edit replaces the earlier one. For two edits to one
  cell at the same time, the Yjs map keeps one value, the same on each replica.
- `CostsSheetClient` (`costs-sheet-client.ts`) opens the socket. It sends the pointer
  and the selected `{ sheet, cellKey }` of the person. It sends the selection only when
  the socket has `edit` access, and the room shows a reader as viewing. It sends pointer
  frames only while a second person is in the room. It also keeps
  at most 100 local undo and redo steps (`HISTORY_LIMIT`) as inverse cell updates, so
  undo reverses only this person's own draft edits and syncs the reversal to the room.
  A saved baseline (`meta:savedAt` change or completed **Save changes**) or a room
  generation replacement clears both stacks.
- The presence parts are those of the multiplayer module (`sheet-presence.tsx`, FND-10):
  the pointer and name of each other person, a colored border and a name tag on the
  cell that each person selected, dots on the tabs and the collaborator chips.
  `costs-presence.tsx` holds only what Costs knows: the sheet of a cell key, the name of
  each place and the heading row. Each cell that a person can select carries its cell
  key in `data-sheet-key`, so a pointer over a cell shows on the same cell of a window
  of another size. The cell itself carries the key and its mark, not its table cell:
  one key names one element. The sync words show beside the chips only when they say more than
  "Synced": a connection that is not ready, a pause, view only, or unsaved changes. A
  pointer hides after 5 s with no move (`COLLABORATION_POINTER_IDLE_MS`) and when its
  window loses the focus.
- A save removes the cells that it committed. It keeps the other draft cells, such as a
  scenario cell, and stamps `meta:savedAt`. Each open tab then reads the saved baseline
  again. A save whose price writes all saved also removes every draft price cell.
- **A cost saved outside the sheet.** Four kinds of save change what the page shows
  with no draft cell to settle: a confirmed bill of Books writes the invoice cost of its
  lots (`writeBillLotCosts`, the port `booksBillLots`); a recipe revision from the
  Recipes page or the agent's `recipe_save` (`recipeRevisionsSaved`, which also tells
  the Recipes room); a price or a product from the Products page, an approved menu
  price change or an approved `adjust_offer_price` of Commerce; and a single save of
  one pack price, one lot cost or the plan (the three operations of "Agents"). After the writes of one
  request, also after a refusal between two lots or two product commands, the saver
  calls `costsSheetChanged` once (Commerce through the port `costsPagesChanged` of
  `@kiji-kinetics/area-kitchen-contract/server/costs-pages`): the Organisation actor's
  `costsSheetChanged` sends the signal `changed` of `costs_sheet_sync.v1` (a frame
  with no content) to each socket of the room whose access holds and whose page said
  at the open that it reads signals (`?signals=1`): a Costs page of an older bundle
  gets no such frame, as it would refuse it and reconnect. With no open
  socket, the actor builds no room, reads nothing and writes nothing. The page waits
  300 ms for more frames (`ChangedFrames` of the multiplayer module, as the Books page
  does), then reads its costs once; it also reads once after each sync of a socket
  that opened again, as a frame can be lost while it was closed. A frame or a new
  `meta:savedAt` that comes while the page saves waits for the end of the save: the
  read that starts next covers it, and when it came after that read started, the page
  reads once more, also after a refused save. Only the newest read sets the page's
  data: the answer of an older read is dropped. A new path that saves a cost outside
  the sheet calls `costsSheetChanged` too.
- A refused **Save changes** can name the prices and supplier packs that saved before
  the refusal (`saved` in the answer). The page then reads the saved baseline again and
  says what saved. The other changes stay in the draft, so the next save sends only
  them.
- A single save (`supply_cost.save`, `lot_cost.save`, `costs_plan.save`) settles no
  draft cell and does not stamp `meta:savedAt`: it sends `changed`. A draft cell of the
  same record stays in the draft until a person saves or resets the sheet.

### Agents

The tools are in `areas/kitchen/server/agent-tools/kitchen/costs.ts` and
`areas/kitchen/server/agent-tools/costs/view.ts`. `costs_read` is the read `costs.read`
(`areas/kitchen/server/reads/costs.ts`, FND-12); `costs-read.ts` calculates its answer.

| Tool                                                                             | Capability or selection     | Effect    | What it does                                                                                 |
| -------------------------------------------------------------------------------- | --------------------------- | --------- | -------------------------------------------------------------------------------------------- |
| `costs_read`                                                                     | `portal.pages.read`         | Read      | The model, as the page shows it, with optional what-if values. It changes nothing            |
| `supply_cost_save`                                                               | `commerce.supply_cost.save` | Operation | The operation `supply_cost.save`: the pack price, unit and bulk tier of one stock item       |
| `lot_cost_save`                                                                  | `commerce.supply_cost.save` | Operation | The operation `lot_cost.save`: the invoice cost of one lot                                   |
| `costs_plan_save`                                                                | `commerce.supply_cost.save` | Operation | The operation `costs_plan.save`: labor, rent, the weekday units, the spoilage, the forecast  |
| `costs_sheet_edit`                                                               | `commerce.supply_cost.save` | Operation | The operation `costs_sheet.edit`: 1 to 100 draft cells of one request, each set or none      |
| `costs_sheet_edit_undo`                                                          | `commerce.supply_cost.save` | Operation | The operation `costs_sheet.edit_undo`: takes one such call back (FND-10)                     |
| `costs_google_sheet_push`                                                        | `commerce.costs.export`     | Operation | The operation `costs_google_sheet.push`: the saved model goes to the linked Google Sheet     |
| `costs_google_sheet_pull`                                                        | `commerce.supply_cost.save` | Operation | The operation `costs_google_sheet.pull`: the edited cells of the Sheet go into the draft     |
| `costs_google_sheet_link`, `costs_google_sheet_unlink`                           | `commerce.costs.export`     | Operation | A new Sheet or a Sheet that the person names, and the end of the link                        |
| `costs_google_sheet_auto_push_set`                                               | `commerce.costs.export`     | Operation | The switch **Push on Save changes**                                                          |
| `market_indicator_link`                                                          | `commerce.supply_cost.save` | Operation | The operation `market_indicator.link`: the market price of one stock item, or none           |
| `costs_view_open_tab`, `costs_view_filter_category`, `costs_view_select_product` | The `costs` page surface    | Surface   | Open a tab, filter by category or select a product on the person's screen. They save nothing |

- `costs_read` gives `actuals` when the call passes `actualsWindowDays` (7 or 30). It
  gives `forecast` when the call passes `forecast`. One to 8 `dailyTargets` focus the
  products and add the BOM lines and the supply coverage. It also gives the non-empty
  draft cells and the lots of each item with a priced lot, and the `options` of each
  product that the live café menu sells with options (Plan 108 phase 3).
- `costs_read` gives `priceTest` for each product when the call passes `priceTest: true`
  (Plan 109): the saved sales fall level, the best price, the units and the daily profit
  there, the change from the current price, and the prices within 2% of the best. It is
  opt-in because each product runs the cost model about 40 times.
- **The three single saves are operations** (FND-12,
  `areas/kitchen/server/operations/costs.ts`): level 2, the role operator, no undo. A
  step of an agent waits on a card with the value of today and the new value, and the
  server saves after the allow. No undo is exact, because an item, a lot or a product
  with no saved value cannot get back to none. A person sends the same operation with
  `POST …/operations/<id>`. The same values again write nothing and answer with the
  saved revision.
- `costs_plan_save` takes `priceSensitivity` in each product entry and `forecast`. Null
  keeps the saved level or the saved forecast. `costs_sheet_edit` writes the draft cell
  `product:<id>:sensitivity`.
- The agent pushes to and pulls from a Sheet that a person linked. It does not create,
  link or unlink a Sheet, and it does not change **Push on Save changes**: these choose
  where the saved model goes outside Pantry, so only a person does them, in the
  **Sheets** popover (Plan 86, "Google Sheets sync"). A pull result gives counts only;
  the pulled cells reach the turn through `costs_read`.
- No Costs tool changes a buyer-facing price. The agent asks for a price change with
  `menu_item_price_change` (an owner or an admin decides it), or proposes one with
  `commerce_propose_action` (`adjust_offer_price`).
- `CostsPageViewSource` (`costs-page-view.ts`) gives the page to the Portal chat agent when
  it calls `portal_screen_read` (FND-09): the tab, the filter, the expanded BOM rows, the
  reorder count, the coverage and the product reach, with each edit that is not saved. On the Recipes stage it gives the lines of the selected recipe, each
  with its quantity cell, or the price split of every product. On the Price test view,
  its table is the best price of each product in view.
- `costs_sheet_edit` takes the recipe quantity cells. **Save changes** saves them; the
  agent saves a recipe with `recipe_save`.

## Contracts

- Regional D1 (`workers/platform/migrations-regional/0001_current_schema.sql`), owned
  by `areas/kitchen` in `scripts/layers.json`:
  - `bakery_cost_plan`: one row for each Organisation, with `revision`,
    `daily_labor_minor`, `daily_rent_minor` and `forecast_json`.
  - `bakery_cost_product_plan`: one row for each product, with `mon_units` to
    `sun_units`, `spoil_bps` (0 to 9,500), `cogs_override_minor`, `waste_override_minor`,
    `formulas_json` and `price_sensitivity` (`little`, `normal`, `a_lot`, or null for
    normal).
  - `bakery_lot_invoice_cost`: one row for each lot, with `revision`, `currency`,
    `invoiced_quantity`, `invoiced_unit`, `invoice_total_minor`, `invoice_reference`
    (1 to 120 characters, not null) and `supplier_id`.
  - Production holds these tables. Their patch scripts
    (`plan-86-costs-plan-d1-patch.sql`, `plan-86-costs-formulas-d1-patch.sql` and
    `plan-86-lot-costs-d1-patch.sql`) are in git history.
  - `workers/platform/scripts/plan-109-price-sensitivity-d1-patch.sql` adds
    `bakery_cost_product_plan.price_sensitivity`. A release applies it to each regional
    database with the Platform upload.
- The read uses `supplier_payable` (COM-05) and writes it never.
- The commerce engine keeps the pack prices in the `supply_cost_terms` list
  (`SUPPLY_COST_TERMS_LIST_ID`) of the purchasing preset
  (`services/commerce/src/plugins/purchasing/purchasing-preset.ts`). It is a
  `unique_entity` list over the system `inventory_item`.
- `OrganisationDO` keeps the draft in Actor SQLite table `costs_sheet_draft`
  (`areas/kitchen/server/actors/costs-sheet-draft.ts`). It has one row
  (`singleton_id = 'costs-sheet'`), schema `costs_sheet_crdt.v1`, and a state of at
  most 262,144 bytes. `CostsSheetRooms` holds the `CollaborationRoom` of route kind
  `costs_sheet` (FND-10). The RPC methods are `readCostsSheetDraft`,
  `changeCostsSheetDraft` (an operation and its undo, also the pull of a Sheet),
  `settleCostsSheetDraft` and `costsSheetChanged`.
- `@kiji-kinetics/costs-sheet-crdt` (`packages/costs-sheet-crdt`) defines the cell keys,
  the value checks and the sync protocol `costs_sheet_sync.v1`.
- `@kiji-kinetics/kitchen-control-api` holds the TypeBox contracts and the engines:
  `costs.ts`, `costs-formulas.ts`, `costs-actuals.ts`, `costs-forecast.ts`,
  `costs-pricing.ts` (the price test) and `costs-sensitivity.ts` (the sales fall levels).
- `areas/kitchen/server/cost-commands.ts` reads the overview and saves the
  pack prices. `cost-plan-store.ts` reads and writes the three D1 tables and the offer
  prices.
- The Portal code is in `areas/kitchen/ui/features/costs/`.

| Cell key                                                        | Value                                               |
| --------------------------------------------------------------- | --------------------------------------------------- |
| `overhead:dailyLabor`, `overhead:dailyRent`                     | Minor units, 0 to 10,000,000,000                    |
| `scenario:preset`                                               | `saved`, `weekend`, `rainy`, `custom`               |
| `scenario:bakeShelfWastePct`, `scenario:prepRejectPct`          | 0 to 95                                             |
| `scenario:channelFeeBps`, `scenario:includedTaxBps`             | 0 to 5,000; 0 to 10,000                             |
| `scenario:applyBulkTiers`, `scenario:lotCostBasis`              | `true` or `false`; a lot cost basis                 |
| `product:<id>:daily`, `product:<id>:day:<0..6>`                 | Units, 0 to 100,000 (0 is Monday)                   |
| `product:<id>:spoil`                                            | `default` or 0 to 9,500 bps                         |
| `product:<id>:price`, `:cogs`, `:waste`                         | Minor units; `cogs` and `waste` also take `default` |
| `product:<id>:fx:<column>`                                      | `default` or a formula of at most 160 characters    |
| `product:<id>:sensitivity`                                      | `little`, `normal`, `a_lot`, or `default`           |
| `supply:<itemId>:<field>`                                       | The six pack and bulk tier fields                   |
| `lot:<lotId>:invoiceReference`, `lot:<lotId>:invoiceTotalMajor` | Text of 1 to 120 characters; a decimal              |
| `recipe:<recipeId>:input:<itemId>`                              | A decimal above 0, at most 6 places, line unit      |
| `forecast:<field>`, `forecast:week_idx:<0..11>`                 | The six forecast fields; 10 to 500%                 |
| `meta:savedAt`                                                  | The time of the last save                           |

The control routes are under `/v1/control/organisations/:id/commerce/costs`
(`control/routes/costs.ts`, `control/routes/costs-sheet.ts`,
`control/admission/costs-sheet.ts`):

| Route                        | Role                                       | Purpose                                                                            |
| ---------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------- |
| `GET`                        | Viewer                                     | The `CostsOverview`: recipes, items, products, measured waste, plan, lots, actuals |
| `POST`, `kind: "save_sheet"` | Operator; owner or admin for `priceWrites` | Saves the price, supply, recipe, lot and plan writes of **Save changes**           |
| `GET /sheet`                 | Viewer                                     | The draft snapshot                                                                 |
| `GET /sheet/socket`          | Viewer; `edit` access from operator        | The WebSocket of the room, with an `Origin` check                                  |
| `POST /sheet/reset`          | Operator                                   | Clears all draft cells                                                             |

- `POST`, `kind: "save_sheet"` saves the price, supply, lot and plan writes of **Save
  changes**. When a Google Sheet is linked with **Push on Save changes** on, it then
  pushes the updated 7-tab accounting formula workbook to Google Sheets. A failed push does not
  undo the committed save: the answer names the failure in `googleSheetSyncError`, and
  the link keeps it in `lastSyncError`.
- **Google Sheets sync.** An Organisation with an active `google_drive` (`drive.file`)
  connection can create a live 7-tab Google Sheet (`Income_Statement`, `Assumptions`,
  `Menu`, `Weekly`, `Supplies`, `BOM`, `Forecast_12w`) or link an existing Sheet from the
  **Sheets** popover. Each step uses the same operation on the page and in chat (FND-12,
  `areas/kitchen/server/operations/costs-google-sheet.ts`): `costs_google_sheet.link`,
  `.unlink`, `.auto_push_set`, `.push` and `.pull`.
  `Income_Statement` opens first with a traditional vertical P&L (Gross Sales,
  Consumption Tax, Net Revenue, COGS split by ingredients, packaging and spoilage,
  Gross Profit, OpEx split by payment fees, base payroll, peak extra shifts and rent,
  Operating Income), unit economics memo, category P&L breakdown, 12-week cash bridge
  and 7-day supply spend split. The sync is two-way and on demand: a push writes the
  saved model with live formulas, and a pull brings the edited Sheet cells back into
  the shared Yjs draft for review, undo and **Save changes**. The link metadata lives
  in `OrganisationDO` Actor SQLite (`costs_google_sheet_link`, one row). `GET` adds
  `googleSheet` with the Drive connection, its account name, export access and the link.
  An admin or owner selects the destination and controls automatic exports.
  Linking an existing Sheet starts with both overwrite switches off. Creating a new
  Sheet enables automatic export. Operators can save costs and pull edits. Manual
  export requires the operator grant `commerce.costs.export`. Chat needs this
  capability for export and settings. Each save uses the configured automatic export.
- With `drive.file`, Pantry reaches only a Sheet that it created or that the person
  opened with Pantry. A link to another Sheet gets 404 from Google, and the operation
  refuses with `google_sheet_no_access`. Each other refusal of Google is
  `google_sheet_refused`: the link keeps the reason in `lastSyncError`, and the popover
  shows it.
- **The operations of the Sheet.** The shop has one linked Sheet.

  | Operation                          | Level | What it does                                                                                   |
  | ---------------------------------- | ----: | ---------------------------------------------------------------------------------------------- |
  | `costs_google_sheet.link`          |     2 | `spreadsheet` null makes a new Sheet. A text is the address or the id of a Sheet of the person |
  | `costs_google_sheet.unlink`        |     2 | Removes the link. The Sheet stays in Google Drive                                              |
  | `costs_google_sheet.auto_push_set` |     1 | The switch. The answer has the setting of before, and the same operation is its undo           |
  | `costs_google_sheet.push`          |     2 | Replaces what the tabs of the Sheet hold with the saved model                                  |
  | `costs_google_sheet.pull`          |     1 | Sets the changed cells in the draft as one change. `costs_sheet.edit_undo` takes the pull back |

  A link while a Sheet is linked is refused (`google_sheet_linked`), so a second run of a
  call makes no second Sheet. The same Sheet again changes nothing. An answer holds the
  id of the Sheet, counts and times: no token, no address and no text of the Sheet. The
  card of a link shows the address that the person gave, and each other card names the
  Sheet by its title and URL. A push and a link wait for the person who asked,
  because the costs of the shop go into a document and a push replaces its tabs. A pull
  writes a draft that each member reads: in a private chat the person who asked allows
  one card, and the server then makes the pull.

- A pull takes only valid cell entries (the table above): numbers, units, curve and terms
  names, `default` and blank overrides. It counts each other value and each row of an
  unknown product or supply as `skippedCount`, and puts no free text of the Sheet into
  the draft. It reads the five editable tabs; `Income_Statement` and `BOM` are read-only
  outputs.

One pack price, one lot cost and the plan have no route here: they are the operations
`supply_cost.save`, `lot_cost.save` and `costs_plan.save` (`POST …/operations/<id>`,
FND-12). A `POST` of this route with another body answers 422 `cost_sheet_invalid`.

The `POST` routes of `control/routes/costs.ts` pass `admitUserMutation`, so the
same `Idempotency-Key` replays the same receipt. Each route parses the body, admits the
mutation and calls one domain function: `saveCostsSheetAndPushGoogleSheet` for
`save_sheet`, or `runCostsGoogleSheetAction` for a Sheets kind
(`areas/kitchen/server/costs-google-sheets/sync.ts`). `GET` calls `readCostsPage`. `POST /sheet/reset` takes no key:
it checks the operator role, and a repeat clears the draft again. A stale
`expectedPlanRevision`, `expectedOfferRevision`, `expectedEntryRevision` or
`expectedRevision` gives 409 `stale_resource_revision` from `save_sheet`, and
`supply_cost_changed`, `lot_cost_changed` or `cost_plan_changed` from an operation. If a
save already applied the same values, a repeat with the old expected revision gives the
saved result again. This is true for `save_sheet` and for the three operations.

`save_sheet` replaces every product row of the plan. It refuses a product that is not
active with 422 `cost_plan_invalid`. `costs_plan_save` merges its products with the
saved rows.

## Rules and limits

| Action                                         | Viewer                | Operator          | Admin and owner | Agent                                                                        |
| ---------------------------------------------- | --------------------- | ----------------- | --------------- | ---------------------------------------------------------------------------- |
| Read the model and the draft                   | Yes                   | Yes               | Yes             | `costs_read`, for a current member                                           |
| Edit draft cells, reset the draft              | No (read-only socket) | Yes               | Yes             | `costs_sheet_edit`, if the person is not a viewer                            |
| Save pack terms, lot costs, labor, rent, units | No                    | Yes               | Yes             | The save tools, if the person is an operator or higher                       |
| Save recipe quantities                         | No                    | Yes               | Yes             | `recipe_save`, which the person who asked confirms, with the rules of KIT-03 |
| Save a buyer-facing price                      | No                    | No (what-if only) | Yes             | No; a proposal only                                                          |
| Push to the linked Google Sheet                | No                    | With export grant | Yes             | `costs_google_sheet_push` (a card)                                           |
| Pull from the linked Google Sheet              | No                    | Yes               | Yes             | `costs_google_sheet_pull`                                                    |
| Create, link or unlink a Sheet; auto-push      | No                    | No                | Yes             | The operations; a link and an unlink wait for the person who asked           |
| Read actuals                                   | Yes                   | Yes               | Yes             | With the `order` read of the turn                                            |

| Limit                    | Value                                    | Constant                                              |
| ------------------------ | ---------------------------------------- | ----------------------------------------------------- |
| Draft cells              | 2,500                                    | `COSTS_SHEET_CELL_LIMIT`                              |
| Draft state, update      | 256 KiB                                  | `COSTS_SHEET_STATE_LIMIT`, `COSTS_SHEET_UPDATE_LIMIT` |
| State vector             | 16 KiB                                   | `COSTS_SHEET_STATE_VECTOR_LIMIT`                      |
| Open sockets in the room | 20                                       | `COLLABORATION_SOCKET_LIMIT`                          |
| Compaction               | Above 48 KiB of state or 4 KiB of vector | `COMPACT_STATE_BYTES`, `COMPACT_VECTOR_BYTES`         |
| Measured waste window    | 30 days                                  | `WINDOW_DAYS`                                         |
| Actuals windows          | 7 and 30 days                            | `actualsWindowDaysSchema`                             |
| Pack terms save attempts | 4, then `supply_cost_busy`               | `SAVE_ATTEMPT_LIMIT`                                  |
| Room mutation deadline   | 30 s                                     | In `CostsSheetRooms.reset` and `settleSaved`          |
| Reorder warning          | Below 4 days of supply                   | In `calculateBakeryCostsAndMargins`                   |

- **Checks before the first write.** `save_sheet` reads the commerce snapshot and the
  saved rows, and checks every refusal before it writes: the price role, an unknown
  offer, the stock item and unit of each pack terms line, the lot owner and unit, an
  inactive plan product, and the lot and plan revisions.
- **Recipe writes.** `recipeWrites` (`RecipeQuantityWrite`) changes the quantities of
  recipe lines, with `expectedRecipeRevision` for each recipe
  (`areas/kitchen/server/costs-recipe-save.ts`). The check refuses an unknown recipe or
  line, a unit that is not the unit of the line, and a stale revision. The save writes
  a new revision of each recipe through `saveRecipeDraft` (KIT-03), so the recipe keeps
  its workflow rules. A changed or busy recipe gives 409 `stale_resource_revision`; a
  quantity that the recipe store refuses gives 422 `recipe_invalid`.
- **Save order.** Then `save_sheet` writes the offer prices and the pack terms to the
  commerce engine, one record at a time, then each recipe, and then the lots and the
  plan in one D1 batch. The batch starts with a revision guard for each row, so a row
  that changed after the check fails the whole batch, and no lot or plan row of it
  applies. Pantry does not undo a saved price, pack terms or recipe write when a later
  step fails. The refusal names the saved records in `saved` (`offerIds`,
  `inventoryItemIds`, `recipeIds`), the save settles the draft cells of each saved
  record, and the route records no receipt. A failed batch gives 503
  `cost_sheet_write_failed`. A retry with the same key runs every step again: the
  commerce engine answers each offer price and each pack terms write that it has from
  its key (`…:offer:<offerId>`, `…:supply:<n>`), and the recipe store answers each
  recipe from its key (`…:recipe:<recipeId>`).
- **Settlement.** A failed settlement of the draft does not fail the save. The save
  writes `commerce.costs_sheet_settle_deferred` to `traceWarn`.
- **Idle cost.** The Actor writes no draft row until a person opens or resets the room,
  or an agent edits it. A settlement with no draft row and no open socket writes
  nothing. The draft compacts only when the room opens with no other socket.
  The Google Sheet link row changes only on a Sheets action of a person or an agent, or
  on a push after **Save changes**. `GET` and a settings call that changes nothing
  write nothing, and the sync adds no cron, alarm or poll. Each sync refreshes the
  Drive access token, so the Vault stores the new token: one write for each action.
- **Retention.** The draft cells stay until a save or a reset. The Organisation purge
  erases the three D1 tables (`areas/kitchen/server/data/purge-entries.ts`).
- **Information flow.** `costs_read` passes the gate of a read (FND-12): the turn records
  one observation, for each member of the Organisation. The save tools are staff page effects with a `tool_effect` sink. If the label of the turn does
  not let that audience read the result, or the turn read content from outside the
  Organisation, the exit holds the call and asks the person. Any other refusal stops the
  call (FND-07). `costs_sheet_edit` is an operation (FND-12): a cell goes into a draft
  that each member reads, so in a private chat the person who asked allows one card,
  which names each cell with its value before and after. The card names a cell as the
  page does, such as "Daily labor cost". The name of a product, an item or a recipe is
  text of a person, so the card has it in the value and never in a label: a card in a
  Slack thread shows its labels. Its undo holds an id and asks nobody.
- **Information flow of the Sheets sync.** A push writes only the saved model, never
  content of the turn, to the Sheet that a person linked; the agent's push is a staff
  page effect with the same checks as the save tools. A pull writes only typed cell
  entries into the draft, and the agent's pull is a shared draft effect for every
  member. The pull result holds counts, and an agent refusal names no text
  of Google or of the Sheet. The **Sheets** popover shows the Sheet title and the provider
  error to the members of the page only.
- **Out of scope:** labor and energy costs from the recipe workflows; a change to stock,
  to an order or to a payment. A save moves no stock and pays nothing.
- **COM-02** owns the `supply_cost_terms` list, the offers and their revision checks.
  **COM-05** owns suppliers, purchase requests and `supplier_payable`. **KIT-03** owns
  the recipe workflows. **FND-09** owns the agent tool catalog and the page surface
  protocol. **FND-10** owns the collaboration room.

## Open work

- The Japan price catalogue has no press that adds a new ingredient from it on the Recipes
  page, no price trend line in the item drawer and no notice when a price moves.

## Sources

- Plan 86. Where it differs from the
  code, this spec follows the code. The plan gives no evidence links in the archive.
- E2E journeys: `workers/platform/tests/e2e/costs-and-margins.test.ts`, with its
  helper `costs-sheet-room-support.ts` (step 9 fails the lot and plan batch after a
  price write and retries the rest),
  `workers/platform/tests/e2e/costs-google-sheets-sync.test.ts` for the Google Sheets
  sync and its two agent tools, `workers/platform/tests/e2e/pi-menu-option-stock.test.ts`
  for the cost of an option, and
  `services/commerce/tests/purchasing-replenishment.test.ts` for the
  `supply_cost_terms` list. `workers/platform/tests/e2e/books-supplier-bills.test.ts`
  proves one `changed` frame for each request of another person to an open Costs page:
  a recipe save, a price change on the Products page and a confirmed bill, each with the
  new value in the next read.
  The demo run of the browser journeys also runs
  `scripts/frontend-foundation/costs-changes-journey.js`: it drives the demo's Costs
  page and plays a second person. A change during a save that is then refused shows
  after the refusal, and when the read of an older change answers last, the page keeps
  the newest prices.
