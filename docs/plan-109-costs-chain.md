# Plan 109 — Costs & margins as one chain

Status: done. The four phases are on `dev` and in production (checked on 22 December 2026: the release of `dev` `21e336b50`, 21 December 2026, 06:30 UTC, holds them). Owner: the Kitchen area. Spec to update: [KIT-04](specs/areas/kitchen/04-costs-and-margins.md).

## Why

A chef who wants a better margin works along one chain: the price of each ingredient, the
quantity of each ingredient in each recipe, the price of each product and the number that sells
at that price. Today the chain is spread over the Recipes tab, the Stock pages and the four
tabs of Costs & margins. No page shows how one link moves the next, and no page models how
sales change with the price.

The owner chose the design on 2026-12-07 (design canvas
https://claude.ai/artifact/4EvC5EJAC7JGR6SPW9XudC, mocks A to D). The owner's rules:

- Keep the spreadsheet grid for every table: each cell stays editable, the `fx` bar stays and
  the Google Sheet sync stays. Add rich cells to the grid (bars, pills, heat cells), as an
  Airtable-style table does.
- Keep the layout of mocks A to D. Do not regroup the rows.

## The design

The tab row and the KPI strip become one **chain strip** of four stages. Each stage card shows
its one number and opens its stage:

| Stage           | Number on the card       | What the stage shows                                                        | Old tab                            |
| --------------- | ------------------------ | --------------------------------------------------------------------------- | ---------------------------------- |
| 1 · Ingredients | Supply spend a day       | The supplies grid, sorted by spend, with spend bars and the 10% price risk  | `supplies`                         |
| 2 · Recipes     | Average cost of a piece  | One recipe (mock B) or all recipes as an ingredient × product grid (mock C) | new `recipes`                      |
| 3 · Prices      | Average price of a piece | The margins grid, the 7-day grid, and the price test (mock D)               | `margins`, `weekly`, new `pricing` |
| Profit          | Operating profit a day   | The overhead cells, the plan against the actuals, and the 12-week cash      | `actuals`, `forecast`              |

- **Ingredients.** The supplies grid keeps every editable cell. It adds "Used in" (the count of
  products), "Spend a day" as a bar with its share of all supply spend, and "Price +10%" (the
  daily profit change). The lots drawer adds the standing and bulk prices of the item, the
  products that use it ranked by spend, and one sentence on a 10% price rise.
- **One recipe.** A bar shows where the price of one piece goes: ingredients, packaging,
  unsold pieces, tax and fees, and margin. The grid lists each recipe line with its quantity in
  a batch (an editable cell), its price, its cost a batch as a bar with its share, and its cost
  a piece. A panel ranks the levers of this margin by their daily gain: fewer batches, a price
  step, less of the costliest ingredient, the bulk price. **Try** writes draft cells only.
- **Recipe quantities in the workbook.** A quantity cell is a draft cell
  (`recipe:<recipeId>:input:<itemId>`). The page and `costs_read` compute with it. **Save
  changes** saves a new recipe revision through `saveRecipeDraft`, with the same role check as
  Kitchen › Recipes.
- **All recipes.** Rows are ingredients, columns are recipes, and a cell is the cost of the
  ingredient in one piece, coloured by size. The footer gives the cost of a piece, the unsold
  pieces, tax and fees, the price, the margin, the units and the profit a day.
- **Price test.** One product at a time: a chart of the units sold a day and the profit a day at
  each price, a slider for the test price, and a table of the best price of each product.
  The demand model is linear around the planned price and units: `units(p) = u0 × (1 + e ×
(p − p0) / p0)`, never below 0. The price sensitivity `e` is a per-product setting with
  three levels: a little (−0.8), normal (−1.2) and a lot (−2.0); normal is the default. The
  profit at each price comes from the cost model itself, so batch rounding, unsold pieces and
  bulk tiers count. **Put in the plan** writes the price cell and the daily units cell.
- **Profit.** The labor and rent cells, the summary of the plan, the Actuals sheet and the 12w
  Cash sheet, as today.

## Agent access

- `costs_read` gives the price test of each product when the call asks for it (`priceTest:
true`): the best price, its units and its profit, with the sensitivity used. Each product
  runs the cost model about 40 times, so the read does not always include it.
- `costs_sheet_edit` accepts the new cells: the recipe quantity and the price sensitivity.
- `costs_view_open_tab` accepts the new tabs `recipes` and `pricing`.
- The agent saves a recipe revision only through the existing recipe tools, with the person's
  role checks. No tool changes a buyer-facing price (a proposal only, as today).

## Data

- The price sensitivity of a product is saved in the plan row
  (`bakery_cost_product_plan.price_sensitivity`, nullable; null is normal), with a D1 patch.
- No other table changes.

## Phases

1. The chain strip, the stage routing and the Ingredients stage. Done.
2. One recipe and all recipes, with the recipe quantity cells and their save. Done.
3. The price test, the sensitivity cell, the engine function and `costs_read`. Done.
4. KIT-04, the Japanese text and the E2E journey of the save (`costs-and-margins.test.ts`:
   the agent edits a recipe quantity and a sales fall level, and Save changes saves both).
   Done. The demo journey (`pnpm frontend:journeys --demo`) checks the page in a browser. The
   check of the Japanese text on screen is retired (22 December 2026), with the native review
   of Plan 101.

A release applies `workers/platform/scripts/plan-109-price-sensitivity-d1-patch.sql` to each
regional database before the Platform upload.

## Not in this plan

- More than one supplier price for one item. The commerce engine keeps one pack price and one
  bulk tier for each item (`supply_cost_terms`).
- A sensitivity that the engine fits from past price changes. The page says "Estimate" until
  the shop has sales at two prices.
- The cost field in the receive dialog of Stock.
