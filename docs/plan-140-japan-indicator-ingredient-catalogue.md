# Plan 140 — Japan indicator ingredient price catalogue

Status: accepted by the owner on 14 December 2026, with the default of each decision
(`D1–D5`). Phase 1 is built and proven (`workers/platform/tests/e2e/market-indicator-costs.test.ts`),
on `dev` (`586579eec`) and in production (checked on 22 December 2026: the release of
`dev` `21e336b50`, 21 December 2026, 06:30 UTC, holds it, and the secret is set). The
release needed the global D1 patch
`workers/platform/scripts/plan-140-market-indicators-global-d1-patch.sql`, the regional
D1 patch `workers/platform/scripts/plan-140-market-indicator-links-regional-d1-patch.sql`,
and the Wrangler secret `MARKET_SCRAPER_TOKEN` (at least 32 characters). Phases 2 and 3
remain open. The code facts are from `HEAD` `93d8e354e` (Kitchen costing unchanged since
`ec9bb1315`).

Connects to: [KIT-04 — Costs and margins](specs/areas/kitchen/04-costs-and-margins.md),
[Plan 109 — Costs & margins as one chain](plan-109-costs-chain.md),
[FND-01 — Tenancy and placement](specs/foundation/01-tenancy-and-placement.md), and
[Plan 110 — The ledger, the daily close and the accountant pack](plan-110-daily-close-and-accountant-pack.md).

Owner: two parts. Platform / Integrations owns the shared Japan reference catalogue
(Global D1 `DB` + `POLICY_KV` snapshot cache) and the authenticated ingestion endpoint
fed by the external industrial scraper. Kitchen (`areas/kitchen` and
`packages/kitchen-control-api`) owns the per-Organisation item links, the
`"market_indicator"` fallback in `calculateBakeryCostsAndMargins`, the Portal UI badges
and picker, and Sous Chef read tools.

## Goal

When a baker or café owner in Japan builds a new recipe, tests a seasonal item, or sets
up `Costs & margins` before collecting supplier invoices, unpriced ingredients break the
cost chain. Today, any stock item without `supply_cost_terms` or an invoiced lot has
`costSource: "unpriced"`, leaving recipe COGS incomplete and blocking the **Prices /
Price test** and **Profit** stages (Plan 109).

Kiji Pantry maintains a curated **Japan indicator ingredient price catalogue** (~150–300
core bakery, pâtisserie, café and packaging items) refreshed by the existing industrial
scraper across representative Japanese supply sites. Every catalogue item publishes a
normalized `JPY` market rate (`¥ / kg`, `¥ / L`, or `¥ / each`) with a low–median–high
band and observation date.

When a chef builds a recipe or inspects `Costs & margins`:

- Unpriced items can use a linked Japan market indicator immediately so the chef gets a
  realistic ballpark production cost and margin on day one.
- Every estimate is clearly badged **Market est. / 市場目安**.
- The moment the shop saves its own supplier pack price (`supply_cost_terms`) or
  receives an invoiced lot, the real shop price takes precedence automatically—and the
  indicator stays available in the item drawer as a market benchmark.

## Economics

- **Shop value.** Eliminates the cold-start gap in recipe costing and lets chefs price
  new recipes in minutes using real Japanese market prices before requesting supplier
  quotes.
- **Shop cost.** None. Included in `Costs & margins` for Japan (`JPY`) shops.
- **Model cost.** ¥0. Price normalization, tax stripping, outlier clamping and median
  calculation are 100% deterministic code—no LLM calls.
- **Platform cost.** One shared Japan catalogue serves every Organisation (0 per-tenant
  scraping). Serving the snapshot from `POLICY_KV` costs 0 Global D1 reads per page load.
  One tenant linking 40 items writes 40 small rows in regional D1 once (<$0.001).

## Rules

- **Curated indicator basket, not an exhaustive supplier directory.** Track ~150–300
  canonical bakery, café and packaging items across a small set of representative Japan
  sources. Do not mirror full wholesaler SKU catalogs or store shop-specific logins in
  Pantry.
- **Real shop prices always win.** In `calculateBakeryCostsAndMargins`, real shop data
  always overrides indicators:
  `fifo_lot` / `weighted_lot` (when lot basis selected) → `bulk_tier` / `standing_pack`
  → `recipe` (for parts) → `market_indicator` → `unpriced`.
- **Estimates never leak into accounting.** Indicator prices exist only for planning and
  recipe costing in Kitchen. They never write to `supply_cost_terms`, never create
  `bakery_lot_invoice_cost` rows, and never post to the Books ledger (Plan 110).
- **Zero prompt-injection surface.** The scraper pushes strictly typed numeric
  observations mapped to Kiji-curated canonical `indicatorId` slugs. No raw scraped
  marketing copy, HTML or vendor free text enters Pantry tables or Sous Chef prompts.
- **Deterministic normalization and outlier protection.** Every observation is converted
  to tax-excluded `JPY` per display unit (`kilogram`, `liter`, `each`). Out-of-stock
  items are excluded from the live median. Single observations outside `0.4×–2.0×` of
  the rolling 90-day median are quarantined rather than distorting recipe costs.
- **Staleness transparency.** Live medians use observations from the last 30 days. If
  an item has no fresh observation for 45 days, it falls back to the last valid median
  and sets `stale: true` so the UI flags it plainly.
- **Commerce engine stays clean (COM-01).** Reference catalogue rows live in Global D1
  (`DB`) and item links live in regional D1 (`ORGANISATION_DB_*`). `services/commerce`
  holds no indicator data.

## Facts from the code (`93d8e354e`)

- **Cost source enum (`packages/kitchen-control-api/src/costs.ts`, lines 895–902):**
  `SupplyCostSourceKind` currently has `"standing_pack"`, `"bulk_tier"`, `"fifo_lot"`,
  `"weighted_lot"`, `"recipe"` and `"unpriced"`.
- **Rate resolution (`costs.ts`, lines 1819–1849):** Resolves `effectiveCostPerBaseUnitMinor`
  and `costSource` in order (`fifo_lot` → `weighted_lot` → `bulk_tier` / `standing_pack`
  → `unpriced`) and increments `missingSupplyCostCount` for active non-part items that
  remain `null`.
- **Units (`costs.ts`, lines 38–46):** `CostUnit` is `"each" | "gram" | "kilogram" | "milliliter" | "liter"`.
  `areCostUnitsCompatible` enforces weight (`gram` ↔ `kilogram`), volume (`milliliter` ↔
  `liter`) and count (`each` ↔ `each`) compatibility.
- **Costs & margins UI (`KIT-04`, `Plan 109`):** `areas/kitchen/ui/features/costs/`
  renders the 4-stage chain (**1 Ingredients**, **2 Recipes**, **3 Prices**, **Profit**),
  `CostsBomDrawer`, `CostsLotsDrawer`, `costs_read` (`areas/kitchen/server/agent-tools/kitchen/costs-handlers.ts`),
  and the one-word price source label on every recipe line.
- **Tenancy (`FND-01`):** Global D1 (`DB`, `workers/platform/migrations-global/`) holds
  shared platform tables; Regional D1 (`ORGANISATION_DB_*`) holds tenant tables;
  `POLICY_KV` caches read-heavy platform snapshots.

## Design

### 1. Canonical Japan reference basket

An initial curated set of ~150 items (expanding to ~300 in Phase 3) organized into 8
bakery and café groups:

| Group | Example canonical items | Display unit | Typical Japan tax |
| --- | --- | --- | --- |
| `flour_grain` | 強力粉 (bread flour), 薄力粉 (cake flour), 準強力粉 (French flour), 全粒粉, アーモンドプードル | `kilogram` | 8% |
| `dairy_egg` | 北海道無塩バター, 発酵バター, 生クリーム 35% / 47%, 成分無調整牛乳, 鶏卵 (M/L) | `kilogram` / `liter` / `each` | 8% |
| `cafe_bar` | オーツミルク, 無調整豆乳, コーヒー豆 (ブレンド/シングル), 宇治抹茶, ほうじ茶パウダー, フレーバーシロップ | `kilogram` / `liter` | 8% |
| `sugar_sweetener` | グラニュー糖, 上白糖, きび砂糖, 粉糖, はちみつ, 転化糖/水あめ | `kilogram` | 8% |
| `chocolate_cocoa` | スイート・ミルク・ホワイトクーベルチュール (55–70%), ココアパウダー | `kilogram` | 8% |
| `nuts_fruit_spice` | ヘーゼルナッツ, ピスタチオ, 冷凍フルーツピューレ, バニラビーンズ, ゼラチン, ベーキングパウダー, イースト, 塩 | `kilogram` | 8% |
| `savoury_filling` | ベーコン, ナチュラルチーズ, 玉ねぎ, じゃがいも, オリーブオイル | `kilogram` / `liter` | 8% |
| `packaging` | ホット/アイス紙カップ (8oz/12oz), リッド, パン袋, フィナンシェ個包装袋, 脱酸素剤, ケーキ箱 (4–6号), 紙袋 | `each` | 10% |

Each item has a stable slug (for example, `jp.dairy.butter_unsalted_hokkaido`), curated
Japanese and English display names, a `gradeNote` (for example, `"業務用 450g–10kg"`),
a canonical `displayUnit` (`kilogram`, `liter` or `each`), and a `taxRateBps` (`800` or
`1000`).

### 2. Scraper boundary (`MarketPriceBatchV1`)

The external industrial scraper collects product prices across representative Japanese
supply sites (for example, cotta business, TOMIZ / 富澤商店, M-Mart, Shimojima, and
public indices such as JA全農たまご) on its own cadence and pushes normalized batches to
Platform:

```text
External industrial scraper (existing multi-site engine)
  ──► POST /v1/internal/market-indicators/observations  (HMAC / bearer token)
        { batchId, sourceKey, scrapedAt, observations: [...] }
        │
        ├── Validates MarketPriceBatchV1 schema (packages/contracts)
        ├── Strips consumption tax if taxIncluded === true (using item taxRateBps)
        ├── Converts packPrice / packQuantity to integer JPY per displayUnit
        ├── Flags outliers outside 0.4×..2.0× of 90d rolling median as quarantined
        ├── Writes observations + recomputes median / p25 / p75 / 30d delta in Global DB
        └── Refreshes POLICY_KV key `market-indicators:jp:v1`
```

Schema bounds on each observation (`packages/contracts`):

| Field | Type / rule |
| --- | --- |
| `indicatorId` | Must match an active row in `market_indicator_item` |
| `sourceKey` | Closed slug (e.g. `cotta_biz`, `tomiz_biz`, `mmart`, `shimojima`, `jz_tamago`) |
| `externalSku` | Opaque string, max 120 chars (dedupe key within `sourceKey`) |
| `packQuantity` | Positive number |
| `packUnit` | Must be unit-compatible with `market_indicator_item.displayUnit` |
| `priceJpy` | Positive integer (`JPY`) |
| `taxIncluded` | Boolean |
| `inStock` | Boolean |
| `observedAt` | ISO-8601 timestamp (within last 7 days) |

No product descriptions, HTML snippets or review text are accepted on this endpoint.

### 3. Storage

#### Global D1 (`DB`) — shared across all Organisations

Patch script `workers/platform/scripts/plan-140-market-indicators-global-d1-patch.sql`:

- **`market_indicator_item`**:
  `indicator_id` (PK), `market` (`"JP"`), `currency` (`"JPY"`), `category`, `name_ja`,
  `name_en`, `aliases_json` (curated search terms), `grade_note_ja`, `grade_note_en`,
  `display_unit` (`kilogram` \| `liter` \| `each`), `tax_rate_bps` (`800` \| `1000`),
  `typical_pack_quantity`, `typical_pack_unit`, `median_jpy_per_display_unit`,
  `p25_jpy_per_display_unit`, `p75_jpy_per_display_unit`, `sample_count`, `source_count`,
  `change_30d_bps`, `as_of_at`, `stale`, `active`, `updated_at`.
- **`market_indicator_observation`**:
  `observation_id` (PK), `indicator_id`, `source_key`, `external_sku`, `pack_quantity`,
  `pack_unit`, `price_jpy_ex_tax`, `jpy_per_display_unit`, `in_stock`, `quarantined`,
  `observed_at`, `batch_id`. (Rolling 180-day retention trimmed during ingest.)
- **`market_indicator_history`**:
  One weekly summary row per `(indicator_id, week_start)` holding `median_jpy_per_display_unit`,
  `p25`, `p75` and `sample_count` for 30d/90d change calculations and sparklines.

#### `POLICY_KV` cache

- Key `market-indicators:jp:v1` stores the active catalogue array (~50–80 KB JSON) with
  version/etag. `readCostsOverview` reads from KV (falling back to Global `DB` on cache
  miss), keeping per-request latency near zero.

#### Regional D1 (`ORGANISATION_DB_*`) — per-Organisation links

Patch script `workers/platform/scripts/plan-140-market-indicator-links-regional-d1-patch.sql`:

- **`bakery_item_market_indicator`**:
  `(organisation_id, inventory_item_id)` PK, `indicator_id`, `linked_by_user_id`,
  `linked_at`, `updated_at`.
- Registered in `purge-entries.ts` so Organisation deletion erases all links.

### 4. Cost-engine integration (`packages/kitchen-control-api/src/costs.ts`)

1. Extend `SupplyCostSourceKind` with `"market_indicator"`.
2. Add optional `useMarketIndicators: boolean` to `CostAssumptions` (default `true` when
   the shop's main currency is `JPY`, toggleable in the Assumptions popover).
3. Pass resolved `marketIndicators` (for items linked in `bakery_item_market_indicator`
   whose unit is compatible with `item.baseUnit`) into `calculateBakeryCostsAndMargins`.
4. Conversion to base unit:
   - `displayUnit === "kilogram"` and `baseUnit === "gram"` → `medianJpy / 1000`
   - `displayUnit === "liter"` and `baseUnit === "milliliter"` → `medianJpy / 1000`
   - Same unit → `medianJpy`
5. Resolution at `costs.ts` lines 1819–1849:
   - If `fifo_lot`, `weighted_lot`, `bulk_tier`, `standing_pack`, or `recipe` resolves,
     the shop's own price is used (and the linked indicator is attached only as
     `marketBenchmark` metadata for comparison).
   - Otherwise, if `assumptions.useMarketIndicators` is true and a compatible indicator
     is linked, set `effectiveCostPerBaseUnitMinor` to the indicator rate and
     `costSource = "market_indicator"`.
   - Count indicator-priced items in `indicatorSupplyCostCount` separately from
     `missingSupplyCostCount` so unpriced warnings clear while the UI still tells the
     owner how many items rely on estimates.
6. `calculateProductOptions` (`costs-options.ts`) and `calculateProductPriceTest`
   (`costs-pricing.ts`) automatically pick up `effectiveCostPerBaseUnitMinor` with zero
   extra formulas, and flag `usesMarketIndicators: true` whenever any input line uses an
   indicator.

### 5. Portal UX (`Costs & margins` and Recipes)

- **1 · Ingredients stage (`costs-supplies-sheet.tsx`):**
  - Unpriced supply rows display an inline **Use market est. / 市場目安を使う** picker
    (pre-ranked with the top 1–3 Japanese/English matches for the item name).
  - Linked rows with no real pack price show the indicator rate (`¥2,250 / kg`) with a
    muted **Market est. / 市場目安** badge. Hovering shows the band (`¥2,050–¥2,400 / kg`),
    source/sample count, 30-day delta (`+3.4%`) and `asOfDate`.
  - Typing a real pack price in the cell saves normal `supply_cost_terms` and switches
    the row to `Standing` immediately—no unlink required.
- **2 · Recipes stage & BOM drawer (`costs-recipes-stage.tsx`, `costs-bom-drawer.tsx`):**
  - The one-word price source column displays **Market est.** (`目安`) in muted ink, with
    the band and date in hover text.
  - A product card whose recipe uses at least one indicator shows a subtle footnote:
    *"Includes N market estimate(s)"*.
- **Lots / Supply drawer (`CostsLotsDrawer`):**
  - When a shop has both its own price and a linked indicator, shows a single benchmark
    line: *"Your rate ¥2,180/kg · JP market band ¥2,050–¥2,400/kg (as of 14 Dec)"*.
- **Quick-add ingredient from catalogue (Phase 2):**
  - Inside Kitchen › Recipes, searching the Japan indicator catalogue lets a chef add a
    new ingredient (`commerce.create-inventory-item.v1` + `bakery_item_market_indicator`)
    in one click, pre-setting the right unit (`gram`, `milliliter` or `each`) and giving
    immediate recipe COGS.

### 6. Sous Chef access

- `costs_read` returns `costSource: "market_indicator"` and `indicatorSupplyCostCount`
  automatically, so Sous Chef knows which numbers are invoiced vs estimated and states
  that distinction plainly.
- `market_indicators_search` (Kitchen tool family, `operator` or higher): searches the
  curated Japan indicator basket by query, category or unit and returns canonical names,
  median, band (`p25–p75`), `change30dBps` and `asOfDate`. Because it reads only curated
  canonical names and deterministic numeric aggregates, it carries no untrusted outside
  text.
- Sous Chef can propose linking an indicator or drafting a new recipe using indicator
  rates, while saving a real supplier price stays under the existing `supply_cost_save`
  role checks.

### 7. Routes

| Route | Who |
| --- | --- |
| `POST /v1/internal/market-indicators/observations` | scraper service (HMAC / bearer token) |
| `GET /v1/control/organisations/:id/costs/market-indicators` | operator or higher |
| `PUT /v1/control/organisations/:id/costs/market-indicators/links/:inventoryItemId` | operator or higher (see D2) |
| `DELETE /v1/control/organisations/:id/costs/market-indicators/links/:inventoryItemId` | operator or higher |

## Phases

1. **Core Japan catalogue and Costs & margins fallback.** Seed the initial ~100–150
   canonical Japan bakery/café items in Global `DB`, build the authenticated scraper
   ingestion endpoint (tax normalization, outlier clamp, median/band rollup, `POLICY_KV`
   refresh), add `bakery_item_market_indicator` in regional D1, add `"market_indicator"`
   to `SupplyCostSourceKind` in `costs.ts`, and wire the picker and **Market est.**
   badges in `Costs & margins` + `costs_read`.
2. **Recipe authoring flow and benchmarks.** Add one-click "Add ingredient from JP
   catalogue" in Kitchen › Recipes, auto-suggested indicator matches for unpriced items,
   benchmark comparison in `CostsLotsDrawer` for items that already have real prices, and
   `market_indicators_search` for Sous Chef.
3. **Basket expansion and market-move awareness.** Expand the curated basket to ~300
   items (seasonal fruits, specialty chocolates/flours, broader packaging), render 90-day
   trend sparklines in the item drawer, and optionally surface a subtle banner on
   Ingredients when a linked item's 30-day market indicator moves ≥10%.

Each phase delivers standalone value.

## Proof

One E2E journey, `workers/platform/tests/e2e/market-indicator-costs.test.ts`:

- An unsigned or invalid scraper batch push is refused (`401` / `422`).
- Pushing a valid `MarketPriceBatchV1` with tax-included and tax-excluded observations
  across 3 sources computes the exact tax-excluded median, `p25`, `p75`, refreshes
  `POLICY_KV`, and quarantines an injected 5× outlier observation.
- Linking an unpriced Butter item (`baseUnit: "gram"`) to
  `jp.dairy.butter_unsalted_hokkaido` (`displayUnit: "kilogram"`) resolves
  `costSource: "market_indicator"` in `calculateBakeryCostsAndMargins` and `costs_read`,
  reduces `missingSupplyCostCount` by 1, and computes recipe COGS and Price test margins.
- Linking a `liter` indicator to a `gram` stock item is refused with unit mismatch.
- Saving a real pack price (`supply_cost_terms`) for Butter immediately switches
  `costSource` to `"standing_pack"` while preserving the market benchmark in the read.
- Toggling `useMarketIndicators: false` reverts unpriced linked items back to
  `"unpriced"`.
- Purging the Organisation deletes its `bakery_item_market_indicator` rows while leaving
  the shared Global `DB` catalogue intact.

## Not in this plan

- Full SKU-level mirroring of all Japanese wholesale distributors or per-shop
  authenticated distributor scraping.
- Automated purchase orders or price-change writes to `supply_cost_terms`.
- Posting indicator estimates into the Books ledger (Plan 110) or `Plan vs Actuals`.
- Non-Japan (`USD` / `EUR` / `GBP`) indicator baskets (the `market` and `currency`
  columns allow adding them later without schema changes).

## Decisions of the owner (accepted 14 December 2026)

- **D1. Should `useMarketIndicators` default to `true` for `JPY` shops?**
  Decided: **yes (`true` for `JPY` shops, `false` otherwise)**, with one toggle in the
  Assumptions popover of `Costs & margins`. Only items explicitly linked (or added from
  the catalogue) ever pick up an indicator rate.
- **D2. Who can link or unlink a market indicator on a supply item?**
  Decided: **`operator` and higher** (same role that can inspect recipes and run what-if
  planning), since indicator links are estimates only and never modify real
  `supply_cost_terms` or live prices.
- **D3. Tax basis for stored indicator rates?**
  Decided: **tax-excluded (`税抜`)** `JPY` per display unit, matching how wholesale
  bakery quotes and `supply_cost_terms` work in Japan (consumption tax on sales is
  modeled separately by `includedTaxBps` in `costs.ts`).
- **D4. Should indicator-priced items appear in the Google Sheet export of Costs & margins?**
  Decided: **yes, with `Source = Market est.`**, so a chef sharing a planning sheet sees
  complete draft COGS with estimates clearly labeled.
- **D5. Initial source set for the scraper?**
  Decided: start with **3–4 sources** (cotta business, TOMIZ, M-Mart, Shimojima +
  JA全農たまご for eggs) to validate median stability before adding more sites.
