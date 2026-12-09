# Plan 107 — Customer scenarios, analytics-informed simulation, and composable MuJoCo

Status: approved on 5 December 2026 (decisions D1–D9 accepted with their
defaults; Track B Phase 3 unlocked on 6 December 2026; the hold of D1 on Phases
4 and 5 removed by the owner on 7 December 2026, see D10). The facts section was
written against `origin/dev` `9c68b733b`; Plan 106 phases 1 to 3 and every step
of Refactor 18 are live since then. All of Track A (Phase 1A
`sku-demand-timeline`, Refactor 18 Step 17 `scenario-builder.ts`, Phase 1B
analytics replay and product-workflow links, and Phase 2 custom floor layouts,
scenario sweeps and Costs simulation overlay) is live since 5 December 2026 (Platform
`c9420e71`, with its regional D1 patch and capability backfill).
Track B Phase 3 (parametric & data-driven MuJoCo in `crates/bakery-native`, host
protocol v7, externalized F36 recipe/thermal/motor parameters, data-driven
`robots.json` & `appliances.json` covering all 35 appliances including the 13
newly wired `native.xml` models, plus the two deferred Track A execution-bundle
items: `MAX_EVENT_CAP = 50_000` in `scenario.ts` and org-partitioned OPFS
`satyr-physics-results/<organisationId>` in `opfs-result-files.ts`) implemented
on 6 December 2026 with one Rust/WASM/execution bundle release, and live since
7 December 2026 03:41 UTC (Platform `331f1ab6`, no D1 change). Track B Phases 4
and 5 were built on 7 December 2026: each phase has a "Done when" list below,
each condition is met with the proof that the list names, and decisions D10 to
D22 close the choices that the plan left open. They are live since 7 December
2026 09:38 UTC (Platform `5d2eada7` = `dev` `7d746b27d`, with the regional D1
patch, the capability backfill and the container application
`pantry-bakery-simulation`; see "Release of Phases 4 and 5").

Owner: Kitchen (Simulator, Scenarios, Bakes, Costs & margins), Commerce
(per-SKU demand read in the engine) and Platform (Phase 4 container
execution).

Follows and coordinates with:
[Refactor 16](refactor-16.md) (Steps 8A, 10 and 15C are on `origin/dev`),
[Refactor 18](refactor-18.md) (every step is in production since 6 December 2026),
[Plan 84](history/plan-84-general-workflow-canvas.md) (editable workflow DAGs),
[Plan 86](history/plan-86-bakery-costs-and-margins.md) (Costs & margins),
[Plan 102](plan-102-hours-and-roster.md) (Hours & roster, phases 1 and 2 live
since 6 December 2026) and
[Plan 106](history/plan-106-sellout-demand.md) (Sell-outs and censored demand, phases 1
to 3 live since 6 December 2026).

## Goal

A bakery operator or Sous Chef can:

1. **Drive simulations directly from Kiji Pantry sales, stock and waste data**
   — replay a real sales day, scale weekday demand curves with Plan 86
   forecasts (optionally including Plan 106 uncensored lost demand), calibrate
   reject and spoilage rates from measured history, seed opening stock from live
   inventory, test tomorrow's production plan before committing, and project
   simulated labor, energy and waste back into Costs & margins.
2. **Build and edit their own scenarios** — custom room dimensions, equipment
   lineup, staff shifts, recipes, opening stock, waste assumptions and order
   demand — instead of only tweaking built-in presets or task DAGs inside frozen
   worlds.
3. **(Track B — robot kitchens, Phases 3–5)** Run custom physical
   scenarios in MuJoCo without a Rust release per parameter tweak, run heavy
   physics verifications off-tab in bounded server containers, and compose
   workcells at runtime from curated, digest-pinned Kiji parts.

### Out of scope and hard invariants

- **No stock, order or hardware authority.** A simulation never mutates live
  inventory, places orders or dispatches physical robots (Plan 24, Plan 42 and
  Plan 47 invariants stay intact).
- **No second scheduler or Python execution runtime.** Extend
  `@kiji-kinetics/production-simulation` (`engine.ts` + `recorded-execution.ts`)
  and `crates/bakery-native`. Python remains an offline asset tool only.
- **No PII or raw order IDs in scenario artifacts.** Analytics-derived
  scenarios store anonymized arrival timestamps/buckets, variant/inventory item
  IDs, quantities and aggregate rates — never buyer names, contact details or
  `order_id` values.
- **No duplication of Refactor 18 or Plan 106.** Refactor 18 owns explicit
  state machines, Steps 11–13 Rust cleanup, Step 17 scenario builder, Step 21
  host/cell TypeBox contracts and Step 22 floor-shift migration. Plan 106 owns
  sell-out computation, Register asks, Close-the-day discard and `scanNewestFirst`.

## Facts from the code (`origin/dev` `9c68b733b`)

This section is the state on 5 December 2026, before the plan was built. What
changed since: Plan 106 phases 1 to 3 are live; the host protocol is version 7;
gaps 1 to 6 are closed by Track A, and Phase 3 closed the first half of gap 7
(recipe, thermal and motor parameters are request data, and the robot and
appliance lists are descriptors with all 35 appliances). Phases 4 and 5 close
the rest of gap 7.

### What already exists and this plan reuses

- **Core discrete-event engine (`packages/production-simulation`):**
  `CompiledScenario` (`src/scenario.ts`) is already a recipe-agnostic JSON IR
  with generic products, resources, storages, carriers, explicit/periodic
  arrivals, availability windows, changeovers and inspection branches.
- **Fast headless server runs (Refactor 16 Step 10):**
  `runRecordedSchedule` (`src/recorded-execution.ts`), R2 physics summaries
  (`areas/kitchen/server/bakery/physics-summaries.ts`) and `kitchen_schedule_run`
  (`areas/kitchen/server/agent-tools/kitchen/schedule-run-handlers.ts`) already
  run schedules inside Cloudflare Workers in ~32 ms using cached operation
  summaries, with zero Wasm and zero idle cost.
- **Floor shift already runs on `engine.ts` (Refactor 18 Steps 15 & 22, landed at `9c68b733b`):**
  `packages/production-simulation/src/recipes/bakery/floor-run.ts` and
  `areas/kitchen/ui/features/workflow-simulator/floor-shift.ts` run the
  Simulator page's floor shift directly on `engine.ts` (zero floor files call
  `simulate`, `runProcedure` or `simulateSteps`), and `vitrine-demand-store.ts`
  moved vitrine demand out of the engine package so `vitrineStockAt` takes
  `VitrineDemand` as an explicit parameter with zero module globals.
- **Unpinned saved-run replay (Refactor 16 Step 8A) and appliance tables (Step 15C):**
  `src/replay.ts` replays inputs on the current pinned engine (host protocol 6);
  `src/recipes/bakery/appliance-task-table.ts` maps canonical task kinds to
  appliance checks for Plan 84 canvas-edited workflows.
- **Collaborative DAG editor (Plan 84):** `packages/bakery-workflow` lowers
  `BakeryWorkflowDocument` (`bakery_workflow.v1`) to `CompiledScenario` and
  stores immutable revisions in R2 (`bakery-workflows/<orgId>/`) with a regional
  D1 index (`bakery_workflow`, `bakery_workflow_revision`).
- **Plan 106 phase 1 (live since 5 December 2026):**
  - `scanNewestFirst` (`services/commerce/src/commerce-authority/newest-first-scan.ts`)
    scans orders newest-first in 500-row pages across `sales-timeline`,
    `order-times`, `product-sales` and `sell-outs` (the old 1,000-order cap on
    `product-sales` is already gone).
  - `GET .../food-service/reports/sell-outs`
    (`services/commerce/src/plugins/food-service/sell-out-report.ts`) takes
    `locationId`, `timeZone`, `start` and `end` (up to 57 days) and computes
    stock sell-out periods dynamically by walking back from current stock — it
    uses no `sell_out_day` table.
  - `areas/kitchen/server/bakes/sell-outs.ts` already computes lost pieces and
    uncensored demand from that report, and shows yen to every member (matching
    `areas/kitchen/server/control/routes/costs.ts`, which authorizes `GET` for
    `viewer`).
- **Live sales, waste, stock and bake-level reads:**
  - `readSalesTimeline` (`services/commerce/src/commerce-authority/sales-timeline.ts`)
    gives shop-wide half-hour order totals (no per-SKU breakdown).
  - `readCostsOverview`, `summarizeMeasuredWaste` and `summarizeCostsActuals`
    (`areas/kitchen/server/cost-commands.ts`) aggregate 7d and 30d orders,
    `production_batch` planned vs. actual yields, finished-good `waste`/`damage`
    movements, expired lots and supply losses.
  - `bake_stock_level` (`areas/kitchen/server/bakes/records.ts`) stores
    `(inventory_item_id, product_name, level_pieces, pieces_per_group, workflow_id, kitchen_location)`
    for counted fresh products, editable by `admin`+.
  - `production_requests` + `@kiji-kinetics/production-plan-crdt` hold
    per-location collaborative production targets.
- **Existing legacy scenario stores:**
  - Commerce entity-plane custom entities `bakery_scenario`
    (`areas/kitchen/server/bakery/scenario.ts`) and `bakery_production_scenario`
    (`areas/kitchen/server/bakery/production-scenario.ts`) hold legacy
    financier shift copies.
  - Regional D1 `bakery_agent_scenario_save` tracks agent-approved saves of
    those two legacy entity-plane kinds.
- **Real IFC model (`foundation/authority/policy/information-flow/`):**
  - A flow label covers a **Session**, not a field (`README.md`). There is no
    `"order"` or `"costs"` field label and no separate margin permission.
  - `source-labels.ts` declares `recipe_workflow`, `bake_board` and
    `saved_bakery_run` as internal Organisation sources readable by every member.
  - Any agent effect whose output every member reads (`readByEveryMember`)
    must pass `passSharedDraftExit` so one member's private context cannot
    enter a shared org document without approval.
- **Purge catalogue (`areas/kitchen/server/data/purge-entries.ts`):**
  Every new regional D1 table and R2 prefix must be registered in
  `KITCHEN_PURGE_ENTRIES` so archiving an Organisation erases it cleanly.
- **Container runtime (`foundation/agent/workspace-executor-container.ts`):**
  `WorkspaceExecutorContainer` handles one short synchronous request/reply
  (`sleepAfter = "30s"`, `30 s` timeout, `destroy()` in `finally`). It is not a
  multi-minute background daemon.

### Gaps that block customer scenarios and analytics-driven runs

1. **Product-to-workflow binding is tied to `bake_stock_level`.** Only counted
   fresh products with a robot bake level carry `workflow_id`
   (`bake_stock_level.workflow_id`). Made-to-order drinks, uncounted items and
   items without a counter bake level have no workflow link, and
   `financier-flavours.ts` / `pie-products.ts` still hardcode duplicated BOMs
   and `unitPriceJpy`.
2. **No per-SKU, location- and timezone-scoped intra-day demand read.**
   `readSalesTimeline` aggregates shop-wide totals only (no per-SKU breakdown,
   no `locationId` or `timeZone` bucketing). `readOrderTimes` caps at 200 orders.
   `production_batch` records `completedAt` and yields, not `startedAt`.
3. **Shop-owned products cannot be modelled before Phase 2.** Before Phase 2
   unlocks authoring worlds and workflows for arbitrary products, Phase 1 can
   simulate only products bound to applied Plan 84 workflows (the built-in
   recipe families). Unlinked shop SKUs must be surfaced explicitly rather than
   silently dropped.
4. **Frozen `world` and `demand` in workflow authoring.** `compileDraft`
   (`packages/bakery-workflow/src/draft.ts`) copies `...base` for `world` and
   `demand`; `newStepNode` and `WorkflowChange` only create bare `work`, `wait`
   and `decision` steps with no equipment claims, lots or carriers.
5. **Hardcoded floor plans and unscoped client storage.** `BAKERY_FLOOR_PLANS`
   (`packages/production-simulation/src/floor/bakery-room.ts`) is a closed union
   of 4 Tokyo listings. The Portal stores floor edits in browser `localStorage`
   (`satyr:floor-plan-workspace:v1`) without an `organisationId` key, and OPFS
   physics caches (`satyr-physics-results`) are shared per origin.
6. **Physics summary provenance is unrecorded.** `storePhysicsSummaries`
   (`areas/kitchen/server/bakery/physics-summaries.ts`) checks the key digest
   only and writes with `onlyIf: { etagDoesNotMatch: "*" }`. A browser-uploaded
   summary is reported identically to a server-verified one and cannot be
   upgraded.
7. **Compile-time locked MuJoCo engine & browser-only compute (Track B — robot
   kitchens).** `crates/bakery-native` pins 254 offline-baked files in
   `BAKERY_ASSETS_HASH`, hardcodes `1 kg`/`100 N`/`Layout::Fixed`/`mbco_slot_3`
   on persistent cells and recipe curves in Rust (Refactor 18 **F36**), closes
   `Robot` (6) and `appliances::Name` (22) enums (leaving 13 built `native.xml`
   appliances unwired), binds no `mjs_attach`/`mj_parseXMLString` in `mj.rs`,
   and runs only in single-threaded browser WASM (`125 s` watchdog, `512 MiB`
   heap).

---

## Scope split: Track A (all shops) and Track B (robot kitchens)

D1 held Phases 4 and 5 until a robot kitchen needs them. The owner removed that
hold on 7 December 2026 (D10): both phases are built now.

- **Track A — Phases 1 and 2 (16–22 days, TypeScript only, zero Rust change):**
  Serves **every bakery and café** (human or robotic). Delivers Pantry
  analytics replay, Plan 106 uncensored-demand toggle, custom floor layouts,
  customer-authored scenarios, instant 16-variant Tier-1 what-if sweeps, and
  Plan 86 Costs & margins P&L feedback.
- **Track B — Phases 3, 4 and 5 (38–48 days, Rust/MuJoCo + Containers):**
  Serves **robot kitchens** that need custom physical workcells, custom drink
  or thermal curves in MuJoCo, or off-tab server physics verification. Phase 3
  is live; Phases 4 and 5 follow under D10.

---

## Architecture overview

```mermaid
flowchart TB
  subgraph Commerce["Commerce & Plan 106 (Authority)"]
    SkuTimeline["GET .../reports/sku-demand-timeline<br/>(locationId, timeZone, scanNewestFirst)"]
    SellOuts["GET .../food-service/reports/sell-outs<br/>(Plan 106 existing read + lost-pieces)"]
    WasteStock["stock_movement (waste/damage) + production_batch<br/>+ inventory_position + production_requests"]
    CostsRoster["Plan 86 Costs & 12w Forecast + Plan 102 Hours & Roster"]
  end

  subgraph KitchenStore["Kitchen Authoring (Regional D1 + R2, TypeBox)"]
    Link["kitchen_product_workflow<br/>(org, location, inventory_item_id -> workflow_id, output_dest)"]
    Layout["kitchen_floor_layout + R2 FloorLayoutDocument<br/>(room + equipment + rated kW + walk-graph)"]
    Scenario["kitchen_scenario + R2 CustomerScenarioDocument<br/>(world + demand + workflows + calibration; zero PII)"]
  end

  subgraph Compiler["Generic Compiler (@kiji-kinetics/production-simulation)"]
    Demand["compileAnalyticsDemand()"]
    Build["compileCustomerScenario() -> CompiledScenario -> admitScenario()"]
  end

  subgraph Execution["Execution Tiers"]
    Tier1["Tier 1: Fast DES (Worker / Browser)<br/>runRecordedSchedule + R2 summaries (~30 ms, sweeps)"]
    Tier2B["Tier 2a: Browser WASM (interactive single-cell edits)"]
    Tier2S["Tier 2b (Track B): SimulationJobActor + Container<br/>(chunked bounded native MuJoCo + R2 TTL prefix)"]
  end

  subgraph Outputs["Outputs (Read-only to Commerce)"]
    Views["Portal Simulator (SceneHost, Timeline, Sweep table, Unverified banner)"]
    CostLoop["projectSimulationToCosts() -> Plan 86 labor, kWh, waste & P&L overlay"]
  end

  SkuTimeline & SellOuts & WasteStock & CostsRoster --> Demand
  Link & Layout & Scenario --> Build
  Demand --> Build
  Build --> Tier1 & Tier2B & Tier2S
  Tier2B & Tier2S -- "NativeOperationSummary + provenance (R2)" --> Tier1
  Tier1 & Tier2B & Tier2S --> Views & CostLoop
```

---

## Records, contracts and storage

All new schemas use TypeBox 1.x with `Value` parsers (Plan 78) in
`@kiji-kinetics/kitchen-control-api`, `@kiji-kinetics/bakery-model`,
`@kiji-kinetics/bakery-workflow` and `@kiji-kinetics/commerce-contracts`. No
contract lives in Rust.

### 1. Regional D1 tables (`workers/platform/migrations-regional/0001_current_schema.sql`)

Shipped with patch script
`workers/platform/scripts/plan-107-customer-scenarios-d1-patch.sql` (`pnpm lint:d1-patch`
and `d1:schema:remote:check`); the Phase 4 tables ship with
`plan-107-simulation-jobs-d1-patch.sql`. Every table is keyed by
`organisation_id` and registered in
`areas/kitchen/server/data/purge-entries.ts` (`KITCHEN_PURGE_ENTRIES`). The
Track A tables write with a compare-and-swap of the revision, as Kitchen does;
the Phase 4 job and meter writes are one batch with `prepareMutationFence()`.

| Table | Purpose & ownership rule | Key columns | Phase |
| --- | --- | --- | --- |
| `kitchen_product_workflow` | **Single Kitchen owner** of `(location, inventory_item_id) -> workflow_id`. Stores zero copied Commerce IDs (`product_id`, `variant_id`, `commerce_recipe_id` are resolved live from Commerce), zero energy constants and zero station IDs. Migrates `bake_stock_level.workflow_id` so only one owner exists (D2). | `organisation_id`, `location_id`, `inventory_item_id`, `workflow_id`, `output_destination_id`, `revision`, `set_by`, `set_at` (PK: `organisation_id, location_id, inventory_item_id`) | 1B |
| `kitchen_floor_layout` | Tenant floor plans; JSON bodies live content-addressed in R2 under `bakery-layouts/<orgId>/<digest>`. | `organisation_id`, `location_id`, `layout_id`, `title`, `current_revision`, `current_digest`, `updated_by`, `updated_at` | 2 |
| `kitchen_scenario` & `kitchen_scenario_revision` | Named customer scenarios and immutable revisions; JSON bodies live in R2 under `bakery-scenarios/<orgId>/<digest>` (zero PII / zero raw `order_id`). Replaces new writes to legacy entity-plane `bakery_scenario` / `bakery_production_scenario` (D8). | `organisation_id`, `location_id`, `scenario_id`, `title`, `layout_id`, `demand_kind`, `current_revision`, `current_digest`, `scenario_digest`, `applied_by`, `applied_at` | 2 |
| `kitchen_simulation_job` *(Track B)* | State-machine table (`simulation-job.machine.ts`) with lease expiry so a lost container never blocks an Organisation. The R2 prefix of a job follows from its ids, so the row stores none. | `organisation_id`, `job_id`, `target_kind`, `target_id`, `target_title`, `scenario_digest`, `state` (`queued`\|`running`\|`completed`\|`failed`\|`cancelled`\|`expired`), `period_key`, `lease_expires_at`, `reserved_wall_seconds`, `used_wall_seconds`, `progress_steps`, `expected_steps`, `chunks`, `snapshot_id`, `run_status`, `stored_summaries`, `error_code`, `requested_by`, `created_at`, `started_at`, `ended_at` | 4 |
| `kitchen_simulation_quota` & `kitchen_simulation_quota_usage` *(Track B)* | Per-org concurrency & monthly container wall-second limit (`quota`; a shop with no row has the defaults, and the Platform operator sets a row), plus two-phase reserve/settle monthly meter (`quota_usage` keyed by `organisation_id, period_key`). | `max_concurrent_jobs`, `max_job_wall_seconds`, `monthly_wall_seconds_limit`; `period_key`, `reserved_wall_seconds`, `used_wall_seconds` | 4 |

### 2. R2 prefixes & lifecycle

All R2 prefixes are registered in `KITCHEN_PURGE_ENTRIES` for immediate org
archive erasure:

- `bakery-layouts/<orgId>/<digest>` — durable tenant floor layouts.
- `bakery-scenarios/<orgId>/<digest>` — durable customer scenario documents
  (anonymized; no buyer PII, no `order_id`).
- `bakery-workflows/<orgId>/physics-summaries/<summaryKey>` — existing Step 4
  summaries, extended with `provenance: "browser_reported" | "container_verified"`
  so a container result upgrades a browser-reported entry.
- `bakery-sim-jobs-ephemeral/<orgId>/<jobId>/` *(Track B, Phase 4)* — the
  input, the last save (`run.json`), the scenes and the artifacts of a server
  job, governed by a **Cloudflare R2 bucket lifecycle rule** (90-day automatic
  expiry) so inactive Organisations keep zero stale recordings at zero
  Worker/D1 cost. An operator saves a run to durable `bakery-runs/<orgId>/`
  through the publish path of the saved runs.

### 3. Commerce engine read (`services/commerce`)

Add one read-only admin report endpoint (zero Commerce schema change; update
`services/commerce/docs/spec.md` in the same commit for `pnpm lint:commerce-spec`):

- **`GET /v1/admin/merchants/:merchantId/reports/sku-demand-timeline`**
  - Query parameters: **`locationId`** (required), **`timeZone`** (required,
    validated with `isKnownTimeZone`), **`start`**, **`end`** (max 57 days,
    matching `parseSellOutQuery`), **`mode`** (`"buckets" | "exact"`, where
    `"exact"` requires `end - start <= 48 h`), **`bucketMinutes`** (`15 | 30 | 60`,
    default `30`).
  - Implementation: reuses `scanNewestFirst` (`newest-first-scan.ts`, 500-row
    pages, `ORDER_SCAN_LIMIT = 60_000`) and Plan 106's location-matching rule
    (Register sale at `locationId`, pickup fulfillment at `locationId`, or
    single-location merchant).
  - Returns `CommerceSkuDemandTimelineV1`:
    - `mode: "buckets"`: local-time `(localDate, weekday, bucketStartMinute, variantId, channel)` counts (`units`, `orders`).
    - `mode: "exact"`: anonymized arrival list `{ offsetSeconds, variantId, channel, quantity }` (no `order_id`, no customer fields).
    - `truncated: boolean`.
  - **Does NOT compute or attach `soldOutIntervals`.** Kitchen calls Plan 106's
    existing `readCafeSellOuts(locationId, timeZone, ...)` and reuses Plan 106's
    lost-pieces calculation directly.
- **Optional additive field (Phase 2):** accept optional `startedAt` on
  `completeProductionBatch` in `services/commerce` so confirmed hand/oven
  batches supply measured batch durations alongside `plannedYield` /
  `actualYield`.

---

## Phased implementation plan

### Track A — All bakeries and cafés (Phases 1–2, live since 5 December 2026)

#### Phase 1A — Per-SKU demand timeline read (1–2 days, can ship early)

**Dependency:** Zero Refactor 18 blockers. Shared prerequisite for both Plan 107
Phase 1B and **Plan 106 phase 2 (D6 — product demand curves over the last 8
same weekdays)**.

**Deliverable:** Read-only `GET /v1/admin/merchants/:merchantId/reports/sku-demand-timeline`
endpoint in `services/commerce` (built on `scanNewestFirst`, taking required
`locationId`, `timeZone`, `start`, `end` up to 57 days, `mode: "buckets" | "exact"`,
and `bucketMinutes`), plus spec update in `services/commerce/docs/spec.md`,
contract schema in `@kiji-kinetics/commerce-contracts`, client method in
`@kiji-kinetics/commerce-client`, and E2E engine journey.

#### Phase 1B — Analytics-informed demand & workflow binding (5–6 days, ready to pair with Phase 2)

**Sequencing note:** Refactor 18 Steps 15 and 22 are now on `origin/dev`
(`9c68b733b`), removing the main Track A blocker. Only **Refactor 18 Step 17**
(3 days, scenario builder) remains before Phase 2. Phase 1B can now run right
beside Step 17 (or wait until live sales or Phase 2 starts) so Phases 1B and 2
ship together without migrating `bake_stock_level.workflow_id` prematurely.

**Deliverable:** Operators and Sous Chef replay a real sales day, a 4-week
weekday demand curve (optionally uncensored via Plan 106) or tomorrow's
production plan on the existing Tier-1 headless engine (`runRecordedSchedule`),
calibrated with measured waste and live stock.

**Explicit Phase 1B scope boundary:** Until Phase 2 unlocks authoring workflows
for arbitrary shop products, Phase 1B schedules products bound to an applied
Plan 84 workflow (the built-in recipe families). Any Commerce SKU sold in the
window that has no `kitchen_product_workflow` link is listed explicitly in an
**"Unmodelled SKUs"** panel/field with its unit count so demand is never
silently dropped.

1. **Single product ↔ workflow owner (`kitchen_product_workflow`):**
   - Domain module `areas/kitchen/server/scenarios/product-workflows.ts` and
     routes `GET/PUT/DELETE /v1/control/organisations/:id/kitchen/product-workflows`.
   - Authorization: `viewer` reads; **`admin`+** writes (preserves the
     existing `admin`+ security bar of `bake_stock_level` and
     `applyWorkflowRevision`).
   - D1 patch migrates existing `bake_stock_level.workflow_id` rows into
     `kitchen_product_workflow` (keyed by `kitchen_location` +
     `inventory_item_id`) and updates `areas/kitchen/server/bakes/` to read
     `workflow_id` from `kitchen_product_workflow` (one owner, zero drift).
   - At read/compile time, resolve `product_id`, `variant_id`, active
     `recipe_revision` (BOM + batch yield) and `offer` price live from Commerce
     rather than storing copies in D1.
2. **Pure demand compiler (`packages/production-simulation/src/analytics-demand.ts`):**
   - `compileAnalyticsDemand(input)` consumes:
     - `skuDemandTimeline` from Phase 1A (`historical_day` exact replay, or
       `weekday_curve` 4-week average scaled by optional `%` / Plan 86
       `weekDemandPct`).
     - Optional Plan 106 `SellOutBoard` / `CommerceSellOutReportV1` lost-pieces
       allocation when operator enables **"Include Plan 106 estimated demand
       after sell-outs"** (D3 toggle; default off = observed sales only; when on,
       added arrivals carry `Provenance: "assumed"`).
     - Optional `production_requests` / `@kiji-kinetics/production-plan-crdt`
       targets + `bake_stock_level` replenishment thresholds.
     - Live `inventory_position` usable balances → opening `InitialLot[]`
       (read-only snapshot).
     - `summarizeMeasuredWaste` (`measuredBatchRejectPct`,
       `measuredShelfWastePct`) → deterministic seeded `DecisionRule` reject
       schedules and shelf-hold bounds.
   - Labels every derived parameter with `Provenance` (`"measured"` vs.
     `"assumed"` when `< 14` days of orders exist).
3. **Tier-1 execution, provenance banner & Portal / Sous Chef entry points:**
   - Extend `NativeOperationSummary` (`packages/production-simulation/src/recorded-execution.ts`)
     and `areas/kitchen/server/bakery/physics-summaries.ts` with
     `provenance: "browser_reported" | "container_verified"` (allowing a
     container-verified summary to upgrade a browser-reported one).
   - Define the explicit UI/report rule for missing summaries: whenever
     `runRecordedSchedule` marks any native task `not_verified`, the Portal and
     Sous Chef display **"Unverified physics (N steps using assumed timing)"**
     with a one-click **"Verify in browser WASM"** action (and **"Verify on
     server"** in Phase 4).
   - Add an **Import from Pantry data** `SideDrawer` in
     `areas/kitchen/ui/features/workflow-simulator/` (Base UI `Select` +
     `controlRead`/`controlMutation`): choose location, demand mode (*Replay
     date*, *Weekday curve*, *Production plan*), toggle Plan 106 uncensored
     demand, inspect linked vs. unmodelled SKUs and measured waste %, and click
     **Run scenario**.
   - Add Sous Chef tools `kitchen_product_workflows_read`,
     `kitchen_product_workflows_set` (`admin`+) and
     `kitchen_scenario_from_analytics` (`operator`+).

**Rough estimate:** 1–2 days (Phase 1A) + 5–6 days (Phase 1B).

---

#### Phase 2 — Customer-authored scenarios, custom floor plans & Costs feedback (no Rust change)

**Dependencies:** Phase 1B and **Refactor 18 Step 17** (one scenario builder
module, 3 days). Refactor 18 Steps 15 and 22 are already done on `origin/dev`
(`9c68b733b`).

**Deliverable:** Customers model their own shop layout, equipment lineup, staff
roster and any custom product workflow, save and compare multi-variant sweeps
in seconds, and see simulated labor, energy (`kWh`) and waste inside Plan 86
Costs & margins.

1. **Tenant-persisted custom floor layouts (`FloorLayoutDocument` v1):**
   - Schema in `packages/bakery-model/src/bakery-floor-layout.ts`: custom room
     dimensions/polygon, walls, doors/windows with swing collision, zones, and
     placed equipment instances from `APPLIANCE_FOOTPRINTS` (extended with
     `ratedKw` per appliance model — one source of truth for energy), with the
     4 existing Tokyo rooms offered as optional starter templates.
   - Domain store `areas/kitchen/server/scenarios/floor-layouts.ts` (D1 index +
     R2 body) and routes `GET/POST/PUT /v1/control/organisations/:id/kitchen/floor-layouts`,
     with `GET/DELETE …/floor-layouts/:layoutId` for one layout (the delete was added on
     7 December 2026: an operator deletes at the revision that the list showed, and a layout
     that a saved scenario uses is refused with `floor_layout_in_use`).
   - Migrate `floor-plan-workspace.ts` and `vitrine-demand-store.ts` off
     unscoped `localStorage` onto the control API; namespace browser OPFS
     caches (`satyr-physics-results/<orgId>`) by `organisationId`.
   - Shortest-path walk-graph solver in
     `packages/production-simulation/src/floor/walk-graph.ts` deriving complete
     `TravelRoute[]` for any placed stations, replacing the fixed 9
     `SHIFT_LOCATIONS`.
2. **Editable `world`, `demand` & any-product workflows (`CustomerScenarioDocument` v1):**
   - Extend `@kiji-kinetics/bakery-workflow`:
     - Add `CustomerScenarioDocument` (`customer_scenario.v1`) referencing
       `floorLayoutDigest`, `equipment[]`, `staff[]` (reading Plan 102
       `shop_hours` / `staff_shift` when built, or inline shift intervals),
       `workflows[]` (including newly created custom product workflows using
       Commerce BOMs/yields), `demand` (manual or analytics profile) and
       `calibration`.
     - Unlock `world` and `demand` editing in `compileDraft` (`draft.ts`), and
       extend `newStepNode` / `WorkflowChange` so steps bind equipment claims,
       material lots and carrier steps.
   - Generic compiler `compileCustomerScenario()` on Refactor 18 Step 17's
     builder:
     - Removes `bakery-shift.ts` magic string rewrites (`"hob" -> "hob-power"`).
     - Replaces hardcoded task-key/destination regexes in `financier-results.ts`
       and `findings.ts` with explicit semantic tags on `TaskDefinition` and
       `ReportingDestination`.
     - Lifts hardcoded caps (`batchCount <= 6`, `workerCount <= 3`,
       `espresso orders <= 4`, `MAX_EVENT_CAP = 10_000`) to validated plan
       limits (default `MAX_EVENT_CAP = 50_000` with Worker CPU guard).
   - Legacy scenario bridge (D8): keep legacy entity-plane `bakery_scenario`,
     `bakery_production_scenario` and D1 `bakery_agent_scenario_save` readable,
     provide one-way import into `kitchen_scenario`, and retire legacy
     entity-plane writers once Phase 2 ships (Step 22 is already landed).
3. **Instant Tier-1 what-if sweeps:**
   - `POST /v1/control/organisations/:id/kitchen/scenarios/:id/sweep` runs up
     to 16 variants (e.g. staffing × oven count × demand multiplier) on
     `runRecordedSchedule` in one bounded request and returns a structured
     comparison matrix (finish time, late orders, max drink wait, stockouts,
     predicted waste, worker utilization %, bottleneck reasons and verification
     counts).
   - Portal **Compare scenarios** table (`CrmTable`) + Sous Chef tool
     `kitchen_scenario_sweep`.
4. **Reverse loop into Plan 86 Costs & margins:**
   - Pure function `projectSimulationToCosts(runResults, floorLayout, costOverview)`
     in `@kiji-kinetics/kitchen-control-api`:
     - Derives per-SKU hands-on staff minutes (from `ResourceHistoryView`),
       extra-shift triggers, appliance energy (`kWh` = active duty seconds ×
       appliance `ratedKw`), predicted shelf waste and stockout lost margin.
     - Adds a **Simulated scenario overlay** toggle in Plan 86
       (`costs-bom-inline.tsx` and `costs-forecast-sheet.tsx`), explicitly
       labelled **Simulated**.

**Rough estimate:** 10–14 days.

---

### Track B — Robot kitchens (Phases 3–5; Phase 3 live, Phases 4 and 5 under D10)

#### Phase 3 — Parametric & data-driven MuJoCo (`crates/bakery-native`, protocol v7) — *Live since 7 December 2026*

**Status:** Implemented in one Rust/WASM/execution bundle release (host protocol
**v7**), together with the two deferred Track A execution-bundle items
(`MAX_EVENT_CAP = 50_000` in `scenario.ts` and org-partitioned OPFS
`satyr-physics-results/<organisationId>` in `opfs-result-files.ts`). Verified by
`verify-parametric-mujoco-cells-journey.mjs` (`parametric-mujoco-cells` in `ci-2`,
Native + WASM parity) and F36 baseline parity on `appliance-hand` and
`cell-definitions`. Note: MBCO-4ME shelf 4 (`spanner-oven-rack`) honestly refuses
with `Collision` because the 72.5 mm overhead spanner beam physically clears
only the 65 mm roof gap on shelves 1–3; MBCO-5E clears all 5 shelves (`1..=5`).

**Honesty note on Refactor 18 F36:** Moving pour-over, espresso and thermal
recipes out of Rust into request parameters **changes the wire protocol and
request digests** (Refactor 18 F36). Existing baseline recordings remain
playable through Refactor 16 Step 8A replay; verification for default parameter
sets asserts **sample parity** against retained baselines rather than identical
request digests.

1. **Parameterize `host::Command::Define` (`host.rs`, `cell.rs`, `native/transfer.rs`):**
   - Pass `ingredients` (mass + CoM), `clamp_force_n`, `rack_x_mm`/`rack_y_mm`,
     `oven_shelf` (`1..=5`, replacing hardcoded `mbco_slot_3`), `robot`
     (unpinning pour-over and pan-staging from `FairinoFr10`) and `timestep`
     into persistent cell definitions.
2. **Externalize recipe & thermal parameters out of Rust (F36):**
   - Move pour-over schedule/dose/temp (`pour_over_control.rs`,
     `pour_over_water.rs`) into `PourOverRecipeParams`, espresso group/dose/shot
     timing/temps (`espresso_cell.rs`) into `EspressoRecipeParams`, and thermal
     / motor constants (`appliance_thermal.rs`, `appliance_motors.rs`) into
     appliance descriptor JSON with load-time safety bounds.
3. **Data-driven robot & appliance descriptors:**
   - Replace closed `Robot` (`robot.rs`) and `appliances::Name` (`appliances.rs`)
     enums and `include_str!` joint files (`limits.rs`) with signed descriptor
     JSON inside model packs.
   - Register the **13 existing `native.xml` equipment folders** in
     `assets/bakery-mujoco/` (`aicohsha-kpl9000s`, `hitachi-r-hws47xl`,
     `hoshizaki-im-25p`, `maruzen-bps30-12b`, `maruzen-bs2-126n`,
     `maruzen-hmhs-054`, `maruzen-mbco-4me`, `square-register-2g`,
     `star-mcp31lb`, `star-mjd36m`, `sugico-to-600n`, `wpm-kd-330x`,
     `wpm-zd-17od`) through `appliances.json` + descriptors with zero new Rust
     `match` arms. Keep existing wire names valid.

**Rough estimate:** 14–18 days.

---

#### Phase 4 — Bounded server-side MuJoCo container jobs & quotas — *Live since 7 December 2026*

**Status:** live since 7 December 2026 09:38 UTC (Platform `5d2eada7`). KIT-02 ("Server jobs")
describes it as built. The text below is the plan; where the build differs,
decisions D11 to D17 say how.

**Measured (7 December 2026, one Mac, the Linux arm64 image with one CPU and
6 GiB):** one simulated minute of one moving cell takes 3.6 wall seconds; two
cells that move take 2.2 wall seconds for each cell-minute. A cell that rests
in its hold costs no wall time: the financier preset with 40 pieces (3.97
simulated hours, 212 s of robot motion) ran in 12.9 wall seconds, and the
journey's two-cell schedule in 10.1 s. The job server used 350 MiB. The
defaults of D6 stay.

**Measured in production (7 December 2026, 13:06 UTC, the first job, a cold
container):** the reach check of the drawer's default floor (95.8 simulated
seconds, 47,900 steps) ran on `standard-2` in one chunk and used 19 wall
seconds, with the container's start; the job ended 21.8 s after it was
created. The same check takes 3.2 wall seconds on the Mac. So a cold job
costs about $0.0007, and the monthly limit of 3,600 s holds about 190 such
checks. A warm job is not measured.

**The image that Cloudflare runs (Linux amd64), checked on the same day.**
Wrangler built the amd64 image and started the real `BakerySimulationContainer`
class with Docker: the health check and a chunk request passed through the
class, and `destroy` removed the container. On this Mac the engine itself
stopped there with "Illegal instruction": MuJoCo's x86-64 release needs AVX,
and the Rosetta emulation of the Mac has none. With QEMU the cause is plain:
the same binary stops on a CPU model with no AVX (`Nehalem`) and runs on one
with AVX (`SandyBridge`, `Haswell`, `max`). The journey `server-mujoco-job`
passed against the amd64 engine of that image under QEMU (`-cpu max`), with
the same end (14,279.5 s) and the same summary key as the arm64 run. A
container host must have AVX; each server CPU since 2011 has it, and the CI
runner (x86-64) runs the same engine in the Platform journey.

**Dependencies:** Phase 2 and Phase 3.

**Deliverable:** Heavy multi-cell MuJoCo verifications (up to 12 hours of
*simulated* kitchen time, capped at **300 container wall-seconds** per job) run
off-tab in native Linux containers, upgrade R2 `physics-summaries` to
`"container_verified"`, and play back as portable recordings in browser
Three.js `SceneHost`.

1. **Chunked job orchestration (solving `WorkspaceExecutorContainer`'s 30 s limit):**
   - Do **not** hold one long-lived HTTP request inside a queue consumer with
     `sleepAfter = "30s"`.
   - Instead, `SimulationJobActor` (a per-job Durable Object using alarm-driven
     continuation, stopping immediately on terminal state — zero idle cost)
     invokes `BakerySimulationContainer` (`@cloudflare/containers`,
     `enableInternet = false`, `sleepAfter = "60s"`, Linux native
     `bakery-native serve` from `crates/bakery-native/Dockerfile`) in bounded
     **20-second wall-time chunks**, persisting cell checkpoints in R2 between
     chunks, updating `progress_steps` + renewing `lease_expires_at`, and
     calling `destroy()` in `finally` when the job ends or cancels.
2. **State machine, lease expiry & reserve/settle quota:**
   - `simulation-job.machine.ts` over D1 `kitchen_simulation_job`:
     `queued -> running -> completed | failed | cancelled | expired`.
   - **Stuck-job exit (lease):** Every `submit` and `get` checks
     `state = 'running' AND lease_expires_at < now` and atomically transitions
     any lost job to `expired`, releasing its concurrency slot and reserved
     quota with zero crons.
   - **Two-phase monthly meter (`kitchen_simulation_quota_usage`):**
     - Billing unit: **container wall-seconds** (matching Cloudflare Containers
       billing).
     - Defaults (D6): `max_concurrent_jobs = 1`, `max_job_wall_seconds = 300`
       (5 min wall time ≈ 2–3 h single-cell simulated robot time at native
       speed), `monthly_wall_seconds_limit = 3_600` (60 min/mo).
     - **Measure before the defaults are final.** Nobody measured the native
       speed. Before the release, measure the wall seconds for one simulated
       minute of one cell and of two cells on the chosen instance type, and
       set the three defaults from that result. Name that instance type and
       `max_instances` in the Wrangler configuration; the cost line below
       assumes one fixed type.
     - `submit` atomically reserves `max_job_wall_seconds`; completion,
       cancellation, failure or lease expiry releases the reservation and adds
       actual `used_wall_seconds`.
3. **Artifacts, summary upgrades & Sous Chef tool:**
   - Write portable `RunDocument` (`kind: "evidence"`) under
     `bakery-sim-jobs-ephemeral/<orgId>/<jobId>/` (auto-expired after 90 days
     by an R2 bucket lifecycle rule; zero Worker cleanup cost for inactive
     shops).
   - Extract Step 4 `NativeOperationSummary` entries and store them with
     `provenance: "container_verified"`, upgrading any prior
     `"browser_reported"` summary for that key.
   - Add Sous Chef tool `kitchen_physics_verify` (`kitchen.physics.run`) for
     Portal and Slack verification without an open browser tab.

**Rough estimate:** 10–12 days.

**Done when (Phase 4).** Decisions D11 to D17 fix the open choices.

1. A member with the operator role or higher starts a job for a schedule
   target (a preset or an applied workflow, the targets of
   `kitchen_schedule_run`) with `POST …/kitchen/simulation-jobs`, with the
   Portal action **Verify on server**, or with the agent tool
   `kitchen_physics_verify` in Portal chat and in Slack. No browser page runs
   physics for it.
2. The job runs the production engine and real MuJoCo cells in the container
   `BakerySimulationContainer` (no internet, `sleepAfter = "60s"`), in chunks of
   20 wall seconds. `SimulationJobActor`, one for each job, starts each chunk
   from its alarm, stores the save of each chunk in R2, writes the progress and
   a new lease to D1, and destroys the container when the job ends. It keeps
   no alarm after a terminal state.
3. `simulation-job.machine.ts` owns `kitchen_simulation_job.state`:
   `queued → running → completed | failed | cancelled | expired`. A submit and
   a read expire each job whose lease ended, and free its place and its
   reserved seconds. No cron exists for it.
4. The quota is two-phase: a submit reserves wall seconds in
   `kitchen_simulation_quota_usage`, and each end (completed, failed,
   cancelled, expired) releases the reservation and adds the used seconds. A
   submit above the concurrent limit or the monthly limit gets `429`.
5. The finished job stores the run document and its recordings under
   `bakery-sim-jobs-ephemeral/<orgId>/<jobId>/`, stores each native operation
   summary with `provenance: "container_verified"` (it replaces a
   `"browser_reported"` summary of the same key), and a later
   `kitchen_schedule_run` reports these steps as verified.
6. A person can cancel a job that runs, play the recording of a finished job in
   the Portal scene, and save it as a saved run.
7. The plan states the measured wall seconds for one simulated minute (one cell
   and two cells), the instance type, `max_instances` and the cost of one job.
8. The release holds: the D1 patch `plan-107-simulation-jobs-d1-patch.sql`, the
   purge entries (three tables, one R2 root), the capability
   `kitchen.physics.run` with its backfill, the R2 lifecycle rule, and the
   specs KIT-01 and KIT-02.
9. Proof: the Platform journey `server-mujoco-container-job.test.ts` (API,
   Slack tool, refusal without the right, progress over more than one chunk,
   summary upgrade, cancel, crash and lease, `429`), the Kitchen journeys
   `server-mujoco-job` (the real job program: chunks, a killed process, a
   restore) and `server-mujoco-job-browser` (playback in the Portal scene), and
   `idle-tenant-cost.test.ts` with its present budget.

---

#### Phase 5 — Runtime `mjSpec` composition from curated packs & collision-aware motion — *Live since 7 December 2026*

**Status:** live since 7 December 2026 09:38 UTC (Platform `5d2eada7`). KIT-02 ("Composed
workcells", and the reach check in "Server jobs") describes it as built. The
text below is the plan; where the build differs, decisions D18 to D22 say how.
The release has the runtime bundle `f1b5430e` and the execution bundle
`acab7b4b`; the store keeps `853e8f77` and `ecb6c16b` of the release before.

**Measured (7 December 2026, one Mac).** The default layout (the UR5e oven
and rack cell of `workcell.py`) gives the outcomes, the plans and the step
counts of the baked cell, and the tray ends within 0.13 mm of it (the bound is
0.5 mm). In the custom workcell of a floor layout (the FR10, a column in the
way, an articulated door, two carriers) the door opens to 100°, the blocked
carry to the oven gets a searched path (74 nodes, 7 shortcuts, 5 parts), the
trays end within 3.1 mm and 1.2 mm of their places, no joint passes half of
its rated speed, and nothing touches the column. The poses that
`workcellPresentation` gives equal the poses of MuJoCo within 1e-15 m, and the
Portal scene draws each of the 72 fixed parts within 1e-6 m of its body. A
reach check runs 98.5 simulated seconds in 3.2 wall seconds (9 chunks, across
a killed process). The journeys pass on the native engine and on the Wasm
runtime.

**Dependencies:** Phase 2 (`FloorLayoutDocument`), Phase 3 (descriptors) and D9
(motion-planning boundary). Makes **one** Rust engine release.

1. **Expose MuJoCo 4.0 `mjSpec` composition in `crates/bakery-native/src/mj.rs`:**
   - Bind `mj_parseXMLString`, `mjs_attach`, `mjs_setFrame`, `mjs_addBody`,
     `mjs_addGeom`, `mjs_addJoint`, `mjs_addSite`, `mjs_addActuator` and
     `mjs_delete` (all `unsafe` isolated in `mj.rs`).
   - Port `workcell.py` and `pour_over_station.py` into `compose.rs`, reading
     `WorkcellLayoutSpec` JSON derived from `FloorLayoutDocument` (keeping
     articulated oven doors and supporting `carrierSlots: 0..=6`).
2. **Pinned catalog pack digests (consistent with D5 — no arbitrary mesh upload):**
   - Replace the single monolithic `BAKERY_ASSETS_HASH` over pre-baked static
     scenes with a **pinned manifest of curated component pack digests**
     (`component-packs.json`: approved robots, grippers, appliances, fixtures
     and tables).
   - `compose.rs` accepts only packs listed in that pinned manifest plus
     parametric box obstacles within validated bounds, validates compiled
     mass/inertia/body/geom limits, and computes `modelHash` from
     `(componentPackDigests, canonicalLayoutJson)`. No untrusted raw MJCF or
     mesh upload enters the runtime.
3. **Collision-aware execution primitives (`crates/bakery-native/src/planner.rs`):**
   - Per **D9**: TypeScript (`engine.ts`) owns task sequencing and manipulation
     intent (`pick_from_site`, `place_at_site`, `open_door`, `pour_curve`);
     Rust executes low-level damped-least-squares IK + obstacle-clearance
     checking + bounded RRT-Connect/shortcut-spline fallback inside the 2 ms
     contact loop, gated by existing `limits.rs` speed/torque/penetration checks.
   - Drive Three.js `SceneHost` transforms from the same `WorkcellLayoutSpec`
     so visual geometry stays aligned with MuJoCo collision geometry.

**Rough estimate:** 14–18 days.

**Done when (Phase 5).** Decisions D18 to D22 fix the open choices.

1. `mj.rs` binds `mj_parseXMLString`, `mjs_attach`, `mjs_setFrame`,
   `mjs_addBody`, `mjs_addGeom`, `mjs_addJoint`, `mjs_addSite`,
   `mjs_addActuator` and `mjs_delete`, and it stays the only file with unsafe
   MuJoCo calls.
2. `compose.rs` builds a transfer workcell and a pour-over station at runtime
   from a `WorkcellLayoutSpec` (`workcell_layout.v1`), with no Python step: the
   robot, its gripper, the source table, an optional rack, an optional oven
   with a fixed or an articulated door, box obstacles and 0 to 6 carriers.
   A default layout gives the same samples as the baked fixture of
   `workcell.py`, within the parity bound of Phase 3.
3. The pinned manifest `component-packs.json` lists each curated pack and its
   digest, and its SHA-256 is the compile-time pin of the engine. A layout
   that names a pack or a digest outside the manifest is refused. The engine
   checks the mass, the inertia and the body and geometry counts of the
   compiled model. The model hash of a composed cell comes from the pack
   digests and the canonical layout.
4. `planner.rs` plans each move with damped-least-squares IK and a clearance
   check, and it searches a path (RRT-Connect, then a shortcut pass) when the
   direct move is blocked. The search is bounded and repeatable. The checks of
   `limits.rs` still fail or warn the operation.
5. TypeScript gives the intent of an operation (`pick_from_site`,
   `place_at_site`, `open_door`, `pour_curve`); Rust plans and runs the motion.
6. `workcellLayoutFromFloorLayout` derives the spec from a
   `FloorLayoutDocument`, and the Portal scene places each part from the same
   spec, so the Three.js parts and the MuJoCo bodies have the same poses.
7. One Rust release: a new runtime bundle and execution bundle, at most two of
   each in the store, with `pnpm lint:physics-bundle` green.
8. Proof: the journey `runtime-mjspec-workcell` (native and Wasm: a custom
   workcell with a box obstacle, an articulated door and two carriers; an
   unpinned digest is refused; a transfer that needs the path search passes
   the limits) and `runtime-mjspec-workcell-browser` (the Portal scene shows
   the composed cell and its replay with the poses of the recording).
9. A person and the agent use a composed cell (D22): the reach check of a
   saved floor layout runs as a server job, names the carry that failed, and
   plays in the Portal. Proof: the Platform journey
   `server-mujoco-container-job` (the agent starts the check from Slack; a
   far rack, a table outside the cell and a floor with no robot cell give
   their results) and step 7 of the journey `server-mujoco-job`.

---

## Agent tools, capabilities and information flow

Every operator action gets a `defineTool` entry under
`areas/kitchen/server/agent-tools/kitchen/` and a capability in
`foundation/authority/authorization/capability-catalogue.ts` (backfilled via
`node scripts/capability-policy-backfill-sql.mjs` before release):

| Tool | Effect | Capability | Role | Shared-draft exit | Phase |
| --- | --- | --- | --- | --- | --- |
| `kitchen_product_workflows_read` | Reads `kitchen_product_workflow` links and unmodelled SKUs | `kitchen.scenario.read` | `viewer`+ | No (read) | 1B |
| `kitchen_product_workflows_set` | Sets or clears `(location, inventory_item_id) -> workflow_id` | `kitchen.product_workflow.edit` | `admin`+ | Yes (`passSharedDraftExit`) | 1B |
| `kitchen_scenario_from_analytics` | Compiles and runs a Tier-1 scenario from real orders, waste, stock or production plan | `kitchen.scenario.run` | `operator`+ | No (ephemeral run) | 1B |
| `kitchen_floor_layout_read` / `_set` / `_delete` | Reads, saves or deletes a tenant floor layout | `kitchen.scenario.read` / `.edit` / `.edit` | `viewer`+ / `operator`+ / `operator`+ | Yes on `_set` and `_delete` | 2 |
| `kitchen_scenario_save` | Saves a named scenario revision | `kitchen.scenario.edit` | `admin`+ (propose for `operator`) | Yes (`passSharedDraftExit`) | 2 |
| `kitchen_scenario_sweep` | Runs up to 16 Tier-1 variants and returns a comparison matrix | `kitchen.scenario.run` | `operator`+ | No (ephemeral run) | 2 |
| `kitchen_physics_verify` *(Track B)* | Starts, reads or cancels a bounded server MuJoCo job within quota: a schedule (`preset`, `workflowId`) or the reach check of a saved floor layout (`layoutId`, D22) | `kitchen.physics.run` | `operator`+ (a status: every member) | No shared draft; a submit and a cancel pass the turn's authority check | 4, 5 |

**Information flow (aligned with `foundation/authority/policy/information-flow/`):**

- Register `kitchen_scenario` and `kitchen_floor_layout` in `source-labels.ts`
  as internal Organisation sources readable by every member (same visibility
  model as `recipe_workflow`, `bake_board` and Plan 86 Costs & margins — yen
  and unit counts are visible to every member, matching `costs.ts` and Plan 106
  as built).
- Register every new tool capability in `sinks.ts` (`pnpm lint:ifc-boundaries`).
- Any agent write that persists to a shared org record (`kitchen_product_workflows_set`,
  `kitchen_floor_layout_set`, `kitchen_floor_layout_delete`, `kitchen_scenario_save`) runs
  `passSharedDraftExit` first so private chat/DM context cannot enter a shared
  Kitchen record without explicit approval.
- R2 scenario bodies strip all customer PII and raw `order_id` values before
  persistence.

---

## Cost for one shop for 30 days

This plan adds **zero cron triggers, zero recurring alarms and zero polls**.
`SimulationJobActor` (Phase 4 only) alarms only while a job is active and
terminates cleanly in `completed | failed | cancelled | expired`.
`workers/platform/tests/e2e/idle-tenant-cost.test.ts` must pass with its
present budget.

| Workload (per shop, 30 days) | Reads / writes / compute | Estimated cost |
| --- | --- | --- |
| Idle shop (no simulation use) | 0 D1 writes, 0 DO writes, 0 R2 writes, 0 container seconds | **$0.00** |
| Active shop — Track A (60 Tier-1 analytics runs/sweeps, 10 saves) | ~60 Worker calls (30–300 ms CPU), ~10 R2 scenario/layout writes, ~60 D1 reads | **~$0.002** |
| Active shop — Browser WASM physics (30 runs/mo) | Client CPU only; ~30 small R2 summary uploads (`< 4 KiB`) | **~$0.0005** |
| Active shop — Track B Phase 4 at full monthly cap (3,600 wall-s/mo, at least 12 jobs) | 3,600 wall seconds of one `standard-2` container: CPU 3,600 × $0.00002, memory 6 GiB × 3,600 × $0.0000025, disk 12 GB × 3,600 × $0.00000007; about 1 GB of R2 recordings (auto-expired at 90d by the R2 lifecycle rule); about 60 Durable Object rows and 45 D1 rows for each 300 s job | **$0.13 + $0.02 R2 = about $0.15** (hard-capped by `kitchen_simulation_quota`; inside the included usage of the Workers Paid plan while the account uses under 375 vCPU-minutes a month) |

---

## Proof and verification

Per `AGENTS.md`, **no unit tests**. Every phase ships repeatable E2E journeys
producing verifiable JSON artifacts (and light/dark Portal screenshots for UI
phases), using real product code and real authorities:

| Phase | E2E Journeys | Pass criteria & artifacts |
| --- | --- | --- |
| **1A** | `sku-demand-timeline-journey` (Commerce SQLite) | Seed 8 weeks of POS + QR orders across two locations and a DST boundary. Query `GET .../reports/sku-demand-timeline` in `"buckets"` (57-day cap) and `"exact"` (48-hour cap) modes. Assert exact local-timezone bucketing by `(locationId, variantId, channel)`, zero PII/`order_id` in `"exact"` output, refusal above window limits, and compatibility with Plan 106 phase 2 D6 same-weekday product curves. |
| **1B** | `analytics-scenario-replay` (Platform + Commerce SQLite) + `analytics-scenario-portal` (Browser) + `analytics-scenario-auth-ifc` | Seed 4 weeks of location-scoped POS + QR orders, confirmed batches with 12% reject rate, waste movements, and one sold-out Saturday (via Plan 106). Bind workflow via `kitchen_product_workflows_set` (`admin` succeeds; `operator` refused). Run exact-day replay and weekday curve (with and without Plan 106 uncensored toggle) via Portal drawer and `kitchen_scenario_from_analytics` (no open browser). Assert exact local-timezone arrivals, unmodelled SKUs listed (not dropped), live opening stock, measured reject calibration, zero mutation of real stock, zero PII/`order_id` in stored payloads, unverified-physics banner when summary absent, and `passSharedDraftExit` blocking private-session leakage into shared workflow bindings. |
| **2** | `custom-scenario-floor-sweep` (Platform + Browser) + `scenario-costs-feedback` | Create a custom 6 m × 4 m floor layout with 2 ovens + 1 mixer, author a workflow for a shop-specific product using its Commerce BOM/yield, run a 6-variant sweep, verify zero cross-org browser storage/OPFS leak, import a legacy `bakery_scenario` copy cleanly, and verify simulated labor, `kWh` and waste overlay in Plan 86 Costs & margins. |
| **3** | `parametric-mujoco-cells` (Native + Browser WASM) | Run protocol v7 persistent cells with custom payload/clamp/rack offset, oven shelf 1 vs. 5, custom espresso & pour-over curves, and 3+ of the 13 newly wired `native.xml` appliances. Verify sample parity on default presets and passing `limits.rs` margins. |
| **4** | `server-mujoco-container-job.test.ts` (Platform, with the real job server and the native runner) + `server-mujoco-job` (Kitchen, the job server; also against the built image with `--server`) + `server-mujoco-job-browser` (Kitchen, the Portal player) | Submit a multi-chunk job via API and from Slack (`kitchen_physics_verify`, no browser open); verify progress, the `"container_verified"` summary upgrade overwriting `"browser_reported"` in the next schedule run, a save as a saved run, mid-job cancel, a crashed container whose job expires at `lease_expires_at` (freeing concurrency + reserved quota), and 429 refusal at monthly cap. The Kitchen journeys prove the chunk protocol across a killed process and a restore, and the playback in the Portal scene with no engine in the page. Artifacts: `output/plan-107/phase-4-server-mujoco-container-job.json`, `server-mujoco-job/report.json`. |
| **5** | `runtime-mjspec-workcell` (Kitchen, native and Wasm) + `runtime-mjspec-workcell-browser` (Kitchen, the Portal scene) + step 7 of `server-mujoco-job` and step 3b of `server-mujoco-container-job.test.ts` (the reach check) | A default layout gives the outcomes and the placements of the baked cell. A workcell derived from a floor layout (a column, an articulated door, two carriers) opens its door, loads the oven on a searched path and racks the second tray, inside the limits, on both builds. A pack or a digest outside the pinned manifest, a raw model and a layout outside the bounds are refused. The Portal draws each fixed part within 1e-6 m of its MuJoCo body, and the door, the carriers and the gripper follow the samples. The agent starts a reach check from Slack; a far rack names the failed carry, the engine's refusal reaches the job, and a floor with no robot cell starts no job. |

Required narrow checks before every merge:
- `pnpm --filter @kiji-kinetics/platform check:types` & `check:test-types`
- `pnpm portal:build`
- `pnpm lint:runtime-boundary`, `pnpm lint:commerce-spec`, `pnpm lint:d1-patch`, `pnpm lint:ifc-boundaries`, `pnpm lint:portal-fetch`, `pnpm lint:portal-select`, `pnpm lint:file-size`, `pnpm lint:purge-catalogue`, `pnpm lint:state-machines`, `pnpm lint:physics-bundle`, `pnpm lint:appliance-registry`
- `pnpm --filter @kiji-kinetics/platform test:e2e tests/e2e/idle-tenant-cost.test.ts`
- `cargo fmt --manifest-path crates/bakery-native/Cargo.toml --check` (Track B). `cargo clippy -- -D warnings` does not pass: it has 18 style findings (complex types, long argument lists, collapsible `if`), 17 of them in files from before Phase 4. No CI job runs clippy. A change of these lines needs an engine release of its own.

---

## Release of Phases 4 and 5

**Released on 7 December 2026 at 09:38 UTC**, on the owner's "Yes, release
now" in the Plan 107 session. `pantry` `3a1a43d9` (= `dev` `58d80b033`) became
`5d2eada7-01a8-45ab-8b47-4d8d29e3a904` (= `dev` `7d746b27d`). `pantry-commerce`
`5a24b222` and `kiji-shop` `286115f3` did not change. The release held only the
commits of Phases 4 and 5.

**Result.**

- R2: the upload sent the 6 new files (9.3 MiB); each object read back from
  the bucket has its SHA-256.
- CI: run 47787261240 (tier `affected` since `58d80b033`) passed on
  `7d746b27d`: 301 Platform journeys in 8 shards and the Kitchen sets `ci-1` to
  `ci-4` and `kitchen-long-1` to `kitchen-long-4`.
- The guarded step: the live version matched before each write; the D1 patch
  and the backfill ran; the schema gate then passed (global 53 objects,
  regional 398 objects); the upload created the Durable Object classes
  `SimulationJobActor` and `BakerySimulationContainer` and the container
  application `pantry-bakery-simulation` (1 vCPU, 6 GiB, at most 2 instances;
  `ready` 2 minutes later).
- The R2 lifecycle rule `plan-107-simulation-jobs` expires
  `bakery-sim-jobs-ephemeral/` after 90 days.
- Checks after: `/health`, `/portal` and `/demo` answer 200; the 15 files that
  live `/portal` loads equal the build; the 5 D1 objects exist; the policy row of
  `kitchen.physics.run` is `disabled` for the one Organisation.
- A job in production (13:06 UTC, after the fix below was live as `pantry`
  `1400822d` = `dev` `dbb87a8fe`): an operator saved a floor with the robot
  cell in the drawer and started "Check the robot's reach". The job completed
  in one chunk (19 wall seconds with the cold start), stored 2 summaries, and
  the drawer said "The robot reached each place of this floor. Verified
  carries: 2." The recording played from R2 with the composed cell: at the
  end of the first carry, the tray stands on the oven shelf.
- The first use in production found a fault: with the robot cell switch on,
  the drawer's floor put the table over the deck oven, so the server refused
  it (`floor_layout_invalid`, "Equipment stage-1 overlaps oven-1."), and the
  drawer showed only a general error. The proof of the switch had used a fake
  answer, and step 7 of `server-mujoco-job` a floor written by hand. The fix:
  the drawer saves the floor of `customFloorLayout` (`bakery-model`), the
  drawer shows the server's reason, and step 7 runs the reach check on that
  floor (both carries complete, 95.8 simulated s in 3.2 wall s, with a
  killed process).

The text below is the plan of the release, as written before it.

The live state before the release (7 December 2026): `pantry` `3a1a43d9` =
`dev` `58d80b033`, `pantry-commerce` `5a24b222`, `kiji-shop` `286115f3`.

**Order.**

1. Upload the two new bundle folders to R2 (`node scripts/repo-binaries.mjs
   upload` of runtime `f1b5430e…` and execution `acab7b4b…`; 6 new files,
   9.3 MiB; 15 files have a key that the bucket holds). CI and each new
   checkout fetch them. The older pair `97cbe5ce` / `e1f1edd2` stays in the
   bucket; only the manifest stops naming it.
2. Rebase on `dev`, run `pnpm lint:source` again, push, and wait for CI.
3. In a clean worktree at the release commit: install, fetch the R2 files,
   build the Portal, stage the simulation image, write the capability backfill
   SQL (`node scripts/capability-policy-backfill-sql.mjs`).
4. Dry run: the schema gate (it names the 5 objects that the patch adds, and
   nothing else) and `scripts/run-worker.mjs platform deploy production
   --dry-run`.
5. One guarded script, with the live `pantry` version checked before each
   write: the D1 patch `workers/platform/scripts/plan-107-simulation-jobs-d1-patch.sql`
   on `ORGANISATION_DB_APAC` (3 tables, 2 indexes; safe to repeat), the
   capability backfill (`kitchen.physics.run`, disabled; safe to repeat), the
   schema gate (it must pass now), then the Platform upload. Wrangler builds
   the image for linux/amd64, pushes it and creates the container application
   `pantry-bakery-simulation` (`standard-2`, at most 2 instances).
6. The R2 lifecycle rule: `wrangler r2 bucket lifecycle add pantry-archive-apac
   plan-107-simulation-jobs bakery-sim-jobs-ephemeral/ --expire-days 90`.
7. Checks after: the live version, `/health`, `/portal` and `/demo`, the
   container application, the 5 D1 objects, the policy row. Then one job in
   production (the reach check or the financier preset from the Portal): it
   proves the container on Cloudflare and gives the speed of `standard-2`,
   which no local run can measure.

**Dry run (7 December 2026, the branch at `e30750f4a`, the Kiji account).**
The build passes (install, R2 files, Portal build, physics files of the
build, simulation image staged; the backfill SQL holds `kitchen.physics.run`).
The schema gate reads production: the global database matches (53 objects),
and the regional database lacks exactly the 5 objects of the patch
(`kitchen_simulation_job`, `kitchen_simulation_quota`,
`kitchen_simulation_quota_usage` and their 2 indexes). `wrangler deploy
--dry-run` passes: 10,941.94 KiB (gzip 2,630.56 KiB), with the bindings
`SIMULATION_JOB` and `BAKERY_SIMULATION` and the container
`pantry-bakery-simulation`; a dry run builds and sends no image. On a SQLite
replica, the live regional baseline (393 objects) with the patch equals the
new baseline (398 objects), and a second run of the patch changes nothing. An
upload dry run of the two bundle folders sends 6 of 21 files, 9.3 MiB.

**No engine and no shop change.** `pantry-commerce` and `kiji-shop` stay.

**Rollback.** `wrangler rollback 3a1a43d9-a5b5-4970-ab3d-6f75a8ef1f64 --name
pantry` (read the live id again at the release). The D1 objects and the policy
row stay: they only add, and the Platform before this release reads none of
them. The release adds two Durable Object classes; if Cloudflare refuses the
rollback for that reason, the forward fix is preferred: a job that fails does
not touch another feature, and `kitchen.physics.run` is disabled until an
owner grants it, so the agent has no tool. A person with the operator role can
still start a job from the Portal.

**What costs money.** Nothing while no job runs. A job costs about $0.000036
for each wall second of the container; the monthly limit of an Organisation
(3,600 s) caps it at about $0.15 with its recordings (see "Cost for one shop
for 30 days").

---

## Decisions for the owner

| ID | Decision | Recommendation | Cost / Trade-off | Default if unanswered |
| --- | --- | --- | --- | --- |
| **D1** | **Scope cut line (Track A vs. Track B)** | Approve **Track A (Phases 1–2)** now for all shops; gate **Track B (Phases 3–5)** until a robot kitchen needs custom MuJoCo workcells or off-tab physics verification. | Ships analytics replay, custom scenarios, sweeps and Costs feedback in 16–22 days without committing 38–48 days of Rust/Container work early (plus ~16–18 days of Refactor 18 Rust steps first, see D4). | Approve Track A now; defer Track B |
| **D2** | **Single owner of product ↔ workflow binding (`kitchen_product_workflow`)** | Store only `(organisation_id, location_id, inventory_item_id) -> (workflow_id, output_destination_id)` in Kitchen D1, migrate `bake_stock_level.workflow_id` onto it so one owner exists, resolve Commerce product/BOM/price live, and keep writes at **`admin`+**. | Eliminates drift and dual ownership; one small D1 migration touching `areas/kitchen/server/bakes/`. | Recommendation (`kitchen_product_workflow`, `admin`+) |
| **D3** | **Plan 106 uncensored demand in analytics replay** | Default to **observed sales only** (`sku-demand-timeline`), and provide an explicit opt-in toggle to add Plan 106's estimated lost pieces (from existing `readCafeSellOuts`, labelled `"assumed"`). | Zero duplicate sell-out logic; operators compare observed vs. uncensored demand clearly. | Observed by default + Plan 106 opt-in toggle |
| **D4** | **Sequencing against Refactor 18 & Phase 1 split** | Steps 15 & 22 are now done on `origin/dev` (`9c68b733b`). Ship **Phase 1A** (`sku-demand-timeline`, 1–2 days, also needed by Plan 106 phase 2 D6) and **Refactor 18 Step 17** (3 days) first, then run **Phase 1B + Phase 2** together so custom products and analytics replay land as one usable feature (migrating `bake_stock_level.workflow_id` in Phase 1B). Gate **Phase 3** behind Steps 11–13 & 21 if Track B is approved. | Removes the 9–14 day Step 22 wait; avoids shipping Phase 1B alone with "Unmodelled SKUs" before Phase 2; unblocks Plan 106 phase 2 D6 immediately. | Phase 1A + Step 17 first; Phase 1B + Phase 2 together; Phase 3 after Steps 11–13 & 21 |
| **D5** | **Curated component packs only in Phase 5** | Compose runtime MuJoCo workcells exclusively from a pinned manifest of curated Kiji component pack digests + parametric box obstacles (no untrusted raw MJCF/STL uploads). | Keeps cryptographic integrity and prevents broken-inertia crashes while covering real bakery layouts. | Pinned curated component packs |
| **D6** | **Phase 4 server MuJoCo container budget & retention** | Meter **container wall-seconds** via two-phase reserve/settle (`1` concurrent job, `300 s` max single job, `3,600 s/month` per shop), expire lost jobs via `lease_expires_at`, and auto-expire unpinned recordings after 90 days via an R2 lifecycle rule. | Hard cap under $1/mo per active shop; zero stuck-job deadlocks; zero idle cost. | `1` concurrent, `300 s` max, `3,600 s/mo`, 90d R2 TTL |
| **D7** | **Visibility, IFC & privacy** | Follow Plan 86 and Plan 106 as built: every org member reads saved scenarios and yen overlays (`source-labels.ts`); enforce `passSharedDraftExit` on agent writes to shared records; strip all PII and raw `order_id` values from R2 bodies. | Matches real IFC model with zero invented field labels or fake permissions. | Recommendation |
| **D8** | **Legacy scenario stores (`bakery_scenario`, `bakery_production_scenario`, `bakery_agent_scenario_save`)** | Keep legacy entity-plane saves read-only; write all new scenarios to regional D1 `kitchen_scenario` + R2 with a one-way importer in Phase 2, and retire legacy entity-plane writers in Phase 2 (Step 22 is already on `origin/dev`). | Aligns with Plan 84 D3 (no simulation data in Commerce entity plane) without breaking existing financier saves. | One-way import + retire writers in Phase 2 |
| **D9** | **F36 protocol change & motion-planning ownership (Track B)** | Accept host protocol v7 in Phase 3 (verified by sample parity on defaults, not request-digest equality), and keep high-level task planning in TypeScript while placing collision-checked IK/spline trajectory execution for curated workcells in Rust. | Keeps 2 ms contact/Jacobian execution fast inside Rust while removing hardcoded recipe scripts from the crate. | Protocol v7 + TS task intent / Rust low-level trajectory execution |
| **D10** | **Phases 4 and 5 now (7 December 2026)** | The owner removed the hold of D1: "finish them completely". Build Phase 4, then Phase 5, each to its "Done when" list. | 24–30 days of estimated work spent before a robot kitchen asks for it. | Decided by the owner |
| **D11** | **What a server job runs** | The job takes the same target as `kitchen_schedule_run`: a preset or an applied workflow. The server compiles the scenario, and it defines each cell from a curated cell configuration whose model hash equals the hash in the scenario. A scenario with a cell of an unknown model is refused (`physics_cell_unknown`). | A workflow with a cell that the server does not know stays a browser verification. No client sends a cell definition to the server (same rule as D5). | Decided on 7 December 2026 |
| **D12** | **Where the engine runs in a job** | The TypeScript production engine and `bakery-native serve` both run in the container (the `headless` backend). The job server of `services/bakery-simulation` gives the host protocol (`begin`, `drive`, `save`) over HTTP on port 8080; `serve` stays a line protocol. The Actor only moves the input and the output of each chunk. | One HTTP call for each chunk and almost no Worker CPU. The image holds Node 22 beside the native package. | Decided on 7 December 2026 |
| **D13** | **Checkpoints and a lost container** | Each chunk ends with a host `save`. The document and its artifacts go to R2 before the Actor writes the progress. A container that lost its session gets the last save as a `snapshot` origin and continues. A chunk that fails writes no terminal state: the Actor tries again until the lease ends, then the job is `expired`. | A job loses at most one chunk of work. A broken image costs at most one lease (120 s) of retries. | Decided on 7 December 2026 |
| **D14** | **The stored recording** | `RunDocument` has only `kind: "resumable"` since Refactor 18 step 1 (the plan named `kind: "evidence"`). The job stores that document and its artifacts; the Portal plays its recording segments and can save it under `bakery-runs/<orgId>/`. | No second document kind. A saved job run opens on the browser engine as a replay (Refactor 16 step 8). | Decided on 7 December 2026 |
| **D15** | **Instance type and limits** | `standard-2` (1 vCPU, 6 GiB memory, 12 GB disk), `max_instances = 2`. MuJoCo uses one thread, so a part of a vCPU makes each job slower by that part, and the wall-second limits then buy less. Defaults stay `1` job at a time, `300 s` for one job and `3,600 s` for a month. | One wall second costs $0.0000358 (CPU $0.00002, memory $0.000015, disk $0.00000084): a 300 s job costs $0.011, the monthly limit $0.13. No fixed fee: an idle shop pays nothing. | Decided on 7 December 2026 |
| **D16** | **Lease and Actor writes** | The lease is 120 s and each stored chunk renews it. The Actor keeps the job identity and the last save id in its own storage and writes D1 one time for each chunk. | About 4 Durable Object rows and 3 D1 rows for each chunk; a 300 s job has 15 chunks: under $0.0001. | Decided on 7 December 2026 |
| **D17** | **One agent tool** | `kitchen_physics_verify` takes `action`: `submit`, `status` or `cancel`. The turn offers the tool with `kitchen.physics.run`. A submit and a cancel are effects for the operator role or higher, with the turn's authority check; a status is a read for each member. | One capability and one tool for the whole job. The agent reads a result with a second call, because a job takes longer than a turn. | Decided on 7 December 2026 |
| **D18** | **The pinned manifest** | `crates/bakery-native/component-packs.json` is compiled into the engine, and its SHA-256 replaces `BAKERY_ASSETS_HASH` as the pin. It lists each pack (robot, gripper, appliance, fixture, carrier, station) with the digest of its file list. The list of the baked scenes (`assets.json`) is one pack of it, so each present model hash stays the same. | Git holds the pin, so a review sees each change of a pack. No recording and no stored summary becomes invalid. | Decided on 7 December 2026 |
| **D19** | **The composed cell** | A new fixture `persistent-composed/1`: `define` takes a `WorkcellLayoutSpec`. The baked fixtures stay for the present cells and their saved runs; Python stays the offline tool that bakes them. | Two ways to get a model until a later plan moves each baked fixture to a layout. | Decided on 7 December 2026 |
| **D20** | **The path search** | The planner tries the direct move first, so a clear layout moves as today. A blocked move starts RRT-Connect in joint space with a fixed seed from the request, at most 4,000 nodes, then at most 200 shortcut tries; the solver budget of the operation counts each collision check. | A blocked move costs planning steps of the 6,000,000-step budget; a layout with no path fails with `unreachable`. | Decided on 7 December 2026 |
| **D21** | **Intents on the wire** | The task of a composed cell is a list of intents. A transfer is `pick_from_site` then `place_at_site` in one operation, because a cell is settled only with no carrier in the gripper. `open_door` moves an articulated door. `pour_curve` is the pour schedule of a composed pour-over station. | The baked cells keep their task names. | Decided on 7 December 2026 |
| **D22** | **The first use of a composed cell: the reach check** | A server job takes a third target, a saved floor layout (`{ kind: "layout", layoutId }`). The Platform derives the workcell of the floor with `workcellLayoutFromFloorLayout` (the FAIRINO FR10 with the fork clamp at the floor's robot cell, the nearest stage as the table, the nearest oven and cooling rack, each other footprint within 2 m as a box obstacle, the oven door fixed open). The container composes the cell and runs a small schedule on it: one tray from the table to the middle shelf of the oven, and one tray from the table to the rack. The job stores the recording as each job does; the Portal plays it with the scene of the composed cell. A completed job names the first task that failed (`failedTask`); a workcell that the engine refuses fails the job with the engine's words (`errorDetail`). The Portal has the check in the floor layouts drawer, and the agent has it in `kitchen_physics_verify` (`layoutId`). | A composed cell with no way for a person to reach it is an engine feature only. The cell of a browser run stays one of the fixed cells: a page that composes a cell from a floor in the Simulator is later work. A composed cell has no rest model, as the oven cells have none: it steps while it is idle, so a long schedule on it costs wall time. | Decided on 7 December 2026 |
