# COM-03 — Providers and the read layer

This spec covers how commerce facts come into Kiji Pantry and how people and Sous Chef
agents read them. The one source is the commerce engine of Kiji Checkout. Pantry keeps
no copy of the shop's records: the graph reader and the other readers ask the engine.
The feed drain follows the signed feed of the engine and keeps only the facts that
Pantry acts on, in the SQLite of `OrganisationActor`. The Products page and the Stock
levels page of Ingredients show one stock snapshot of the engine in two views.
Refactor 19 removed the commerce lab, Shopify, Stripe Connect and the read copy. The owner
kept returns, discounts, gift cards, order edits, export shipping and supplier payouts.

## What it does

### The sources

| Source                              | `source` value | What Pantry does with it                                                            |
| ----------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| The commerce engine (Kiji Checkout) | `commerce`     | The Platform reads the signed feed of the engine (COM-01) and acts on each delivery |

### The feed drain

- COM-01 gives the feed, the signature check and the cursor of the consumer `pantry`.
- The drain keeps no copy of a record and no receipt of a delivery. For each delivery it
  does these steps, and then it moves the cursor past the delivery:
  1. An entity-plane delivery makes `entity_plane_changed` cues, which go to `CUE_Q`.
  2. An aggregate delivery with a stock decrease gives the low-stock facts (see
     Commerce cues).
  3. An aggregate delivery gives the available stock of each position in it to the
     Organisation Actor, for the counter stock of Kitchen.
  4. An aggregate delivery with a paid order makes the Slack receipt (COM-04).
  5. An aggregate delivery with a movement, a position or a stock policy starts the
     replenishment check of Purchasing (see The inventory views).
  6. A delivery of a closed shop day (resource `shop_day_close`, the event
     `shop_day.closed`) puts the close id on `EVENT_Q` as `books.day_close.v1`
     (Plan 110 phase 2). The drain does not wait for the ledger engine: the queue
     consumer gives the message to Books ([BKS-01](../books/01-books.md)). A failed send
     retries the drain; a replayed delivery sends the close again, and Books posts it
     one time.
- Each fact is kept by its identity or its revision, so a replayed delivery changes
  nothing. A change that Pantry does not follow, for example a product description,
  writes no row of the Organisation.
- The governed actions of COM-05 and their proposals read the engine. The Activity of a
  record, the product description draft, the product name on a price allowance card, the
  low-stock cue, the paid receipt and the sync state read the engine too.
- Sync state: the engine keeps Pantry's place in the feed (COM-01 gives the states and
  shows them on the Integrations page). A drain that finds no event writes nothing.

### The counter stock of Kitchen

- The bake stock levels of Plan 24 need the counter stock of a product before and after
  a change. The feed gives the available stock of a position after the change, with the
  revision of the position.
- The Organisation Actor keeps the pieces of each position that is counted in `each`
  (`bake_counter_memory`, `areas/kitchen/server/bakes/counter-memory.ts`). A position
  that it holds at the same or a later revision changes nothing. Each change goes to the
  bake rule with the pieces before and after it.
- The first change of a position that the memory does not hold has no pieces before it,
  so it starts no bake proposal. At the upgrade of Refactor 19 step 5, the Actor first
  carries the pieces of its read copy into the memory. The Bakes board reads the counter
  stock from the engine catalog (`bakes/counter-stock.ts`).

### Commerce cues

- The feed drain makes `inventory_low_stock` from the engine's records of the delivery
  (COM-01 gives the rule). It reads the stock policies and the items of the shop once in
  a run, and only for a delivery with a decrease. No other code makes a commerce cue
  fact.
- A delivery with a declined payment wakes the chats that watch for it
  (`payment.declined`, "An event watch" in FND-12). It makes no cue fact.
- The actor writes each fact to `commerce_cue_outbox` as `pending`, one time for each
  native id (`recordCommerceCues` for the low-stock facts). The caller sends it to
  `CUE_Q` and marks it `enqueued`.
- The five-minute feed read first refreshes the low-stock cue snapshot. A failure is a
  retry (`commerce_cue_snapshot_refresh_failed`). The read then takes at most 100 cues
  of the Organisation that are `pending`, or `enqueued` for more than 20 minutes
  (`COMMERCE_CUE_RESEND_AFTER_MS`). It sends again only the cues of the integration
  account of its feed message. A cue in `commerce_cue_settlement` does not go again.

### Graph reads and queries

- The graph reader reads the engine only (`createCommerceGraphReader`). The engine
  gives the entity-plane records, for example lists and saved views. The read watermark
  is the merchant revision of the engine (`commerce_native`). Refactor 19 removed the
  second source, which only Shopify used.
- The reader plans each query with the TypeScript planner
  (`@kiji-kinetics/commerce-contracts/query-planner`). The engine checks the plan and
  its watermark; a plan with an older merchant revision is `cursor_stale`.
- In the engine, `@kiji-kinetics/commerce-query-sqlite` compiles a plan to SQLite with
  bound values, over the views `commerce_entity`, `commerce_relationship_relation` and
  `commerce_entity_attribute_relation`.
- The compiler supports these predicates: all, entity, search, any, not, attribute
  (`is_empty`, `is_not_empty`, `equals`, `not_equals`) and relationship. It supports
  only the `count` aggregation. The order keys are `updated_at`, `display_name` and an
  attribute, with the last key `entity_id_ascending`; `created_at` is not an order key.
  A traversal step takes only the `all` predicate, and a list read or a list count
  refuses `search`. Another choice is `commerce_query_plan_unsupported`.
- A cursor is `v1_` and hex text, at most 16 KiB.
- The result has the merchant revision, the entities, relationships, list entries,
  aggregations, the next cursor, a provenance and a freshness for each record. The
  freshness is `current`, `stale` (15 minutes after the later of `observedAt` and
  `validatedAt`) or `unavailable`.
- An order record has `total` (money) and `lifecycle`. The engine also gives
  `placed_at`: the order's `placedAt`, or for an older order the time that its checkout
  was accepted.
- The Orders page (`entity-attribute-columns.tsx`) shows one column for each attribute,
  with `lifecycle` last, in the 920 px reading width. A money column in one currency
  sorts and sums by its amount. A time column sorts by the time, not by its text.

### The inventory views

The Portal shows one engine stock snapshot (`readStockSnapshot`) in two pages.
`connectedStockOverview` (`areas/kitchen/contract/server/inventory-overview.ts`)
builds the rows. The read has no page and no cursor.

| Page             | Path, group           | Rows                                                                   | Drawer actions                                                                                                                                              |
| ---------------- | --------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stock levels** | `/inventory`, Kitchen | `supply`: `ingredient`, `packaging`, `operating_supply`                | **Receive supplies**, **Count stock**, **Open purchasing**                                                                                                  |
| **Products**     | `/products`, Commerce | `product`, `unlinked_product`, and the untracked and archived products | **Count stock**, **Adjust stock**, **Request production** or **Link a recipe**, **Open product details**, **Open production requests**, **Open purchasing** |

- The item category of the record selects the page. A name never selects it.
- A `product` row is one finished-good position for each offered variant whose
  `direct` consumption plan at that location uses the item. If no offered variant
  makes a row, the position is `unlinked_product`, and the page shows **Product link
  missing**. That includes a finished good with a variant but with no offer or no
  direct plan. A position that only an archived variant consumes gets no row. An item
  with no position has one row, "No location recorded".
- An offered variant with no stock item shows **Stock tracking not configured**, or
  **Made to order** when it has an active `prepared` plan.
- The status is `uncounted`, `out`, `low`, `healthy` or `unconfigured`. `low` means
  that the available quantity is at or below the reorder point of the active
  `threshold` policy. `unconfigured` means no reorder point, or a unit of another
  dimension. The page shows `unconfigured` as "In stock".
- An `available_only` balance shows "—" in the table and "Not reported" in the drawer.
  The page shows "Reserved" for allocated finished goods.
- The available quantity comes from the usable stock of the engine. It leaves out
  expired and quarantined lots and subtracts the reservations.
- The table has the amounts before the location, so a phone shows them first.
- The drawer shows the lots, the 10 newest movements and the reservations (`held` or
  `allocated_to_order`), each list in one frame. A lot row has its amount, "Lot" with its
  code, and its expiry date. A movement row has its amount, its reason in the person's
  language and its time. The Products page also shows price and unit margin from Costs
  & margins (KIT-04). Its filter "Shortages" counts the low and out products.

The stock operations. Each one is a form in the drawer of the item, in place of the
item. Cancel, Escape and the cross go back to the item, and typed changes get a question
first. After **Link a recipe**, the button of the drawer says **Request production**.

A delivery, a count and an adjustment are the operations `stock.receive`, `stock.count`
and `stock.adjust` (FND-12, `areas/kitchen/server/operations/stock.ts`). The forms and
the agent are two of their callers. A caller names the item, the location and the lot
by its code. The operation reads the position, the lot and each revision from the stock
of that moment, and it sends the engine command.

1. **Receive supplies** (`stock.receive`) sends `commerce.receive-inventory.v3`. The
   receipt can name a replenishment entry of Purchasing. The engine checks the unit, the
   lot and expiry that the tracking needs, and a unique lot code. The position must be
   `accounted`. The form needs only the amount, and the expiry when the tracking needs
   it:
   - With one open purchase request, the form names it and fills the amount that has
     not arrived. With more than one, the person chooses. The read gives each request
     the name of its supplier from the Supplier Directory.
   - The expiry is a date. The record stores the end of that day in the person's zone.
   - The undo of a delivery is a stock correction (`stock.adjust`) that takes the same
     amount out of the same lot. A delivery that answers a purchase request has no undo.
   - The lot code and the delivery slip number are optional. Pantry makes one delivery
     number for each form, its day and six signs, and it takes the place of each empty
     field.
   - The receipt line is the position, with the lot code when the person typed one. So
     one slip can bring many items, and the engine refuses the same item of the same
     slip a second time.
   - The tab keeps the delivery number and the key of its request until Pantry
     answers. After a lost answer, each new attempt sends the same number, also from a
     form that opens again, and the same change sends the same key.
2. **Count stock** (`stock.count`) and **Adjust stock** (`stock.adjust`) send
   `commerce.reconcile-inventory.v1`. A form names the revision of the position that
   the person saw, so a change by someone else refuses it (`stock_changed`). A
   count gives the observed quantity. An adjustment is an increase (`correction`) or a
   decrease (`correction`, `waste`, `damage`) with an explanation of at most 1,000
   characters. The note of a count is optional: without one, the record says "Stock
   count". An adjustment needs the person's own words. The engine refuses each count
   and each adjustment on a position that is not `accounted`, for example an
   `available_only` position (`stock_not_counted`). The forms write each unit by its
   short name ("Amount you counted (g)").
3. A count or a decrease that puts the on-hand quantity below the reserved quantity is
   refused with `stock_reserved_short` (the engine says `inventory_count_shortage`).
   The engine writes no movement and keeps the reservations. The Portal shows the
   words of the refusal.
4. **Request production** makes an entry in the engine list `production_requests`. Its
   states are `requested`, `accepted`, `scheduled` and `completed`, in that order. The engine requires an active
   finished good, a position at an active location and an active `stocked` recipe. The
   page **Production requests** (`/production-requests`, Kitchen) lets staff accept,
   schedule and complete one request at a time. A completed request stays visible.
   Completion closes it to further steps and batches. It records no batch or stock movement.
5. A completed production batch can name an `accepted` or `scheduled` request at its
   revision, with the same item, recipe revision, location and unit. The engine checks
   that the total yield of the batches of the request is not more than the request. A
   request alone changes no stock.

- Each command names the merchant revision and the revision of the position, item, lot
  or entry. A different revision is `stale_resource_revision`: a stock operation
  answers `stock_changed`. The same `Idempotency-Key` gives the stored answer of the
  gate again, and the engine refuses a receipt line that it applied
  (`inventory_receipt_already_applied`, as `stock_delivery_recorded`).
- The engine keeps the key of a stock operation. If the answer of the first run was
  lost, a second run of the same call finds the change by that key and makes no other,
  also when the stock moved in between.
- After a command, the Platform queues a feed read. If the send fails, the
  five-minute read catches up.
- After a feed delivery with a movement, a position or a stock policy, the Platform
  runs the replenishment check of Purchasing (`reconcilePurchasing` in the engine). A
  request becomes `received` when the received quantity reaches the required quantity,
  `partial` when some quantity is received, and otherwise `late` after its delivery
  date.

### Agents

The tools are in `areas/commerce/server/agent-tools/commerce/`. A turn offers a tool when
it holds the capability.

| Tool                          | Capability                            | Effect    | What it does                                                                                                                                                     |
| ----------------------------- | ------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commerce_entity_context`     | `commerce.entity_plane.context`       | Read      | A graph query, depth at most 4 and at most 100 results. A read with the card message or the noshi name of a gift order carries the writer `outside` (COM-04)     |
| `commerce_merchant_report`    | `commerce.entity_plane.context`       | Read      | `open_orders`, `low_stock_exposure`, `payment_failures`, `fulfillment_exceptions`, `product_sales`. `low_stock_exposure` uses the rows of the inventory views    |
| `stock_receive`               | `commerce.stock.change`               | Operation | A delivery of one item: the quantity, the lot code and the expiry, the slip number and the purchase request. The person who asked confirms it on a card (FND-12) |
| `stock_count`, `stock_adjust` | `commerce.stock.change`               | Operation | A count of an item or of one lot by its code; waste, damage or a correction by a quantity. The card shows the quantity before and after                          |
| `production_plan_read`        | `portal.pages.read`                   | Read      | Review the quantities and revisions of waiting requests at one location, and the ingredients that are short for them.                                            |
| `production_plan_accept`      | `commerce.production_request.advance` | Operation | Confirm all lines on one card.                                                                                                                                   |
| `production_request_create`   | `commerce.stock_request.change`       | Operation | Request a finished good. The server finds the position, recipe and revision.                                                                                     |
| `production_request_advance`  | `commerce.production_request.advance` | Operation | Accept, schedule or complete one request from `production_requests_read`. Only completion normally requires the operator to confirm in chat.                     |
| `purchase_request_update`     | `commerce.purchasing.manage`          | Operation | The order of a purchase request: who ordered, the delivery day and notes. The request keeps its number. It sends nothing to the supplier                         |

COM-04 and COM-05 own the other commerce read tools (`order_queue_read`,
`payments_read`, `sales_read`, `bank_payouts_read`, `sold_out_read`, `counter_sale_read`
and the description draft). `inventory_read` gives the products and the stock levels as
the Products and Stock pages show them (`areas/commerce/server/reads/inventory.ts`,
FND-12). It is the read `inventory.read`, for each member. Each line also gives the
unit of the item, if the shop keeps it in lots (`lotTracking`) and the codes of its
lots: one read is enough for a stock operation. `product_photos_read` gives the photos
of one product in the order that buyers see, with the id of each photo (COM-05).
`orders_read` finds an order from the
code that staff say, with its lines and what a refund can give back (COM-01).

## Contracts

- `OrganisationActor` SQLite: `commerce_cue_outbox` and `commerce_cue_settlement`
  (schema plan `commerce_cue`, version 1, `actors/commerce-cues.ts`), and
  `bake_counter_memory` of Kitchen. On an Actor from before Refactor 19 step 5, the
  plan drops the read copy: the projection tables and views, the receipts, the lab
  state and `shopify_location_observation` (FND-02).
- Queue messages on `EVENT_Q`: `commerce.outbox_reconcile.v1`.
- Ports: `CommerceProvider` (`commerce/contract/commerce-provider.ts`) with `kind`,
  `wire`, `resolveActionCredential`, `executeAction` and `reconcileAction`; the one
  provider is the built-in engine (`commerce-providers.ts`); `commerceDeliveryIntake`
  (`commerce/contract/delivery-intake.ts`), which drains the feed of a merchant.
- The counter stock that the drain gives Kitchen: `InventoryPositionStock`
  (`commerce/contract/stock-positions.ts`).
- Packages: `@kiji-kinetics/commerce-contracts` (`inventory-overview.ts`, the query
  plan, cursor and result schemas), `@kiji-kinetics/commerce-query-sqlite` and
  `@kiji-kinetics/commerce-client`.
- Main files: `actors/commerce-cues.ts`, `actors/organisation/organisation-commerce.ts`,
  `commerce/provider.ts` (the signature check of a delivery),
  `commerce/entity-plane/graph-reader.ts`,
  `commerce/outbox-worker.ts` and `areas/commerce/ui/features/commerce/inventory*.tsx`.

The control routes are under `/v1/control/organisations/:id/`:

| Route                                                                | Role     | Purpose                                                   |
| -------------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `POST commerce/graph`                                                | Viewer   | Up to 8 graph queries (`COMMERCE_GRAPH_QUERIES_TOGETHER`) |
| `GET commerce/graph/changes`, `POST commerce/graph/activity`         | Viewer   | Engine changes, and the history of a record               |
| `GET commerce/inventory`                                             | Viewer   | The rows of the two inventory views                       |
| `GET commerce/inventory/receipts`, `/reconciliations`, `/deliveries` | Viewer   | The context of a receipt or a count, and the deliveries   |
| `POST operations/stock.receive`, `stock.count`, `stock.adjust`       | Operator | Receive, count or adjust stock (FND-12)                   |
| `GET commerce/inventory/production-requests`                         | Viewer   | The requests, 100 for each page                           |
| `POST commerce/inventory/production-requests`                        | Operator | `create`, `accept`, `schedule`, `complete`                |
| `POST operations/production.set_up`                                  | Admin    | Turn the production requests on (FND-12)                  |
| `POST operations/production_recipe.link`                             | Operator | A recipe for a finished good that has none (FND-12)       |
| `POST operations/production_plan.accept`                             | Operator | "Accept plan" of a location, with a result for each line  |

The history of a record (Activity) joins the governed actions, Cases, proposals,
approvals and receipts of the record with the engine's live events that observed it
(`GET …/events/:resourceKind/:resourceId` of the engine, COM-02). An event shows as
`commerce_event` with its engine kind and the revision of the record. A resource that
is not a system entity reads `commerce_events` as an unsupported source.

## Rules and limits

| Action                                              | Viewer                         | Operator             | Admin and owner      | Agent                             |
| --------------------------------------------------- | ------------------------------ | -------------------- | -------------------- | --------------------------------- |
| Read the graph                                      | Yes, to sensitivity `internal` | Yes, to `restricted` | Yes, to `restricted` | Read tools                        |
| Read the inventory views (no sensitivity level)     | Yes                            | Yes                  | Yes                  | Read tools                        |
| Receive, count or adjust stock, or create a request | No                             | Yes                  | Yes                  | Proposal only                     |
| Accept, schedule or complete one production request | No                             | Yes                  | Yes                  | The requester confirms completion |
| Set up the production request list                  | No                             | No                   | Yes                  | `production_set_up`, on a card    |

An insufficient role on an inventory route or operation gives 404.

- **The set-up steps are operations** (`areas/kitchen/server/operations/kitchen-setup.ts`).
  `production.set_up` publishes the list of the production requests, and a shop that has
  the list does not change. `production_recipe.link` takes the item, its location and an
  active recipe whose yield has the unit of the item: the shop gets a new recipe with the
  same ingredients that makes the item. The server finds the position and each revision.
  Each step is level 2, because no step takes it back.
- **"Accept plan" is the operation `production_plan.accept`**
  (`production-plan-accept.ts`). A call has 1 to 100 lines, each a request and its
  quantity. The step gives a request that quantity when the plan changed it, then
  accepts the request. One line can fail while the others pass, so the outcome has one
  result for each line: `accepted`, `refused` with `request_missing`, `request_changed`
  or `quantity_invalid`, or `not_reached` when the engine gave no answer before a
  command of that line. The page and chat send the revision of each request they read.
  Chat uses `commerce.production_request.advance`. The card shows all waiting lines.
  A change to a planned quantity during review requires another confirmation.
  A changed request must be read again before it can be updated. Purchasing stays separate.
  After the lines, the card names up to 6 ingredients that the stock does not cover. Each
  command has an id from the key of the call, and a request that is accepted
  with the planned quantity counts as accepted, so a second run accepts no request two
  times. When the engine gives no answer to a command, the end is not known, and the
  same call again finishes it. Accepted lines and lines of requests that are gone leave
  the shared plan.
- **The ingredients of a whole plan** (`areas/kitchen/server/production/plan-ingredients.ts`).
  `production_plan.read`, the card of "Accept plan" and the page of the plan use one sum
  for a location. It has the waiting requests in their planned quantities, and the
  accepted and scheduled requests without the pieces that the kitchen made already.
  Each request takes whole batches of its recipe. An ingredient is short when the sum is
  more than the usable stock of the location; with no stock record, the whole sum is
  missing. `countedAll` is false when a request has no stocked recipe in its unit, or when
  more than 100 accepted requests wait. The card gives only totals, so the text stays the
  same when an interrupted acceptance goes on. The gate reads the card again at the yes:
  if the stock changed the shortage, the person gets the new card first.

| Limit                              | Value                | Constant                                                                    |
| ---------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| Cue resend                         | 20 minutes           | `COMMERCE_CUE_RESEND_AFTER_MS` (`CUE_CLAIM_ABANDONED_AFTER_MS` + 5 minutes) |
| Query page, traversal depth, seeds | 1 to 500, 0 to 8, 64 | `commerceQueryLimitSchema`, `query-limits.ts`, `graph-query-schema.ts`      |
| Cursor length                      | 16 KiB               | `MAX_COMMERCE_CURSOR_LENGTH`                                                |
| Control read authority             | 60 s                 | A literal in `control/commerce-graph.ts`                                    |
| Expiring soon                      | 7 days               | A literal in `inventory.tsx`                                                |

The cue outbox and the counter memory have no retention limit.

- **Provider facts stay provider facts.** Pantry keeps no copy of a record of the
  engine, so it is not the system of record.
- **Information flow.** An agent read enters the turn through
  `admitCommerceReadObservation` as an `integration_resource` observation (FND-07).
- **Out of scope:** a desktop or file workspace; a copy of the shop's records in Pantry;
  a connected store (Refactor 19 removed Shopify).

Neighbours:

- **COM-01** owns the domain records, the system selection and the delivery rules.
  **COM-02** owns the engine: its feed, its stock and production commands, its lists.
- **COM-04** owns payments, Square and KOMOJU. **COM-05** owns the governed action
  flows, Purchasing and the merchant brief. **KIT-03** owns recipes, **KIT-04** costs.
- **INT-01** owns the provider lifecycle, the connection attempts and the integration
  accounts. **FND-08** owns the Vault. **ORG-01** owns onboarding.

## Open work

- The provider-neutral actions
  `publish_offer`, `receive_inventory`, `purchase_shipping_label` and
  `advance_fulfillment` of Plan 9, and the `ProductView`, `InventoryView` and
  `OrderView` reads, are not built in the Platform.
- The inventory views have no reorder dialog (only a Purchasing link) and no pages.

## Sources

- Plan 9,
  Plan 47 and
  Refactor 19. Where they differ from the code, this spec
  follows the code.
- The evidence of Plan 9 in the archive:
  [local loop](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-16-local-commerce-loop-2026-08-04.md),
  [NF9, MC0 and CK4](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-14-nf9-mc0-ck4-local-2026-08-06.md),
  [Shopify production acceptance](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-ck4-shopify-production-acceptance-2026-08-08.md),
  [fixture manifest](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-16-ck0r-fixture-manifest-2026-08-08.json).
- The evidence of Plan 47 in the archive:
  [operations](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-inventory-operations-2026-10-01.md),
  [recovery](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-recovery-2026-10-02.md),
  [settlement](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-settlement-2026-10-02.md),
  [purchasing and query](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-purchasing-query-2026-10-02.md),
  [production recovery](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-production-recovery-2026-10-02.md),
  [schema 49 upgrade](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-47-schema-49-upgrade-2026-10-10.json).
- E2E journeys in `workers/platform/tests/e2e/`: `commerce-feed-catch-up.test.ts`, `commerce-webhook-catch-up.test.ts`,
  `commerce-read-copy-upgrade.test.ts` (an Actor from before step 5),
  `inventory-operations.test.ts`, `stock-operations.test.ts`,
  `chat-agent-stock-report.test.ts`,
  `request-operations.test.ts`, `chat-agent-order-read.test.ts`,
  `chat-agent-order-lifecycle.test.ts`, `paid-receipt-outbox.test.ts`,
  `commerce-low-stock-slack.test.ts` and `description-draft-publish.test.ts` (the readers
  that read the engine, Refactor 19 step 4).
- Journeys in `services/commerce/tests/`: `expired-lot-journey.test.ts`,
  `purchasing-replenishment.test.ts` and `food-service-entity-plane-journey.test.ts`.
