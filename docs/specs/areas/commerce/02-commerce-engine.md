# COM-02 — Commerce engine

The commerce engine is the headless commerce backend of Kiji Checkout: the Worker
`pantry-commerce` in `services/commerce`. One SQLite Durable Object, `CommerceMerchantDO`,
holds the records of one merchant and is their only writer. Many operators can use one
deployment, because the URL and the credential name the merchant. The engine is a small
core and the built-in plugins that ship with it. Pantry is one installed app, and the engine imports no Pantry package.
[The engine API contract](../../../../services/commerce/docs/spec.md) gives each route,
scope, event kind and state machine. This spec does not repeat it.

## What it does

### The core

- The core owns the merchant record, access, the ledger, the event feed, the archive,
  the catalog, inventory, checkout, orders, payments and fulfillment.
- A command commits the change, a signed receipt (`commerce.mutation-receipt.v2`) and a
  signed delivery (`commerce.commerce-delivery.v2`) in one transaction
  (`src/commerce-authority/ledger.ts`). Version 1 records stay as they were signed.
- Each lifecycle is data: 23 machines in `COMMERCE_MACHINES`
  (`packages/commerce-contracts/src/commerce-machines.ts`). A planner asks
  `commerceTransition`, and a forbidden move gets `invalid_transition`.
- The checkout pipeline has eight stages: `lines`, `market`, `discounts`, `tax`,
  `shipping`, `total`, `stored_value` and `amount_due`. Pickup and shipping checkouts
  run the same stages. COM-04 gives the payment and tender rules.
- After each request, the merchant object sends email, posts webhooks and runs due work
  (`runDueWork` in `src/http.ts`). Its alarm retries what is left and runs the archive
  when a record is due. The Worker answers catalog reads, search and guest sessions from a snapshot
  in the Cache API.
- The due-work passes are plugin handlers, plugin failure reports, refunds due, terminal
  sales due, online payments due, lapsed checkouts, lot expiry and overdue invoices. A
  pass that fails runs again after at least one minute, and the other passes still run.
- With the R2 `BUCKET`, the alarm arms the next archive run for the time when the oldest
  live event (after 90 days) or the oldest finished order (after 180 days) may move, and
  the archive runs at most once a day. When nothing is due, the alarm writes only that
  next alarm. With nothing left to move, the object keeps no alarm for the archive, and
  its next alarm of another kind arms one.
- Each write of a system entity puts it in the query index and refreshes its own
  attribute rows (`src/entity-plane/relation-text.ts`). A stock position also refreshes
  `low_stock` of the policies of its item and location. Only a changed row is written.
  The archive takes an order, its payments, fulfillments and shipments out of the index.
- `pnpm lint:commerce-spec` refuses a route, scope or event kind that the contract does
  not list, so a change updates the contract in the same commit.

### Built-in plugins

A built-in plugin keeps its code, routes, event kinds and tables in `src/plugins/<plugin>/`
behind an `index.ts`. `BUILT_IN_PLUGINS` (`commerce-contracts/src/commerce-plugins.ts`)
holds the definitions. The route table adds the plugin routes to the core routes.

| Plugin id                                      | Adds                                                                    | Needs |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ----- |
| `collections`, `media`, `markets`, `discounts` | Collections, product images in R2, market prices, discounts             | —     |
| `customers`                                    | Sealed profiles, sign-in with a six-digit email code, export, erasure   | —     |
| `returns`                                      | Returns and exchanges; `returnWindowDays` (0 to 365, default 30)        | —     |
| `stored_value`                                 | Gift cards and store credit                                             | —     |
| `food_service`                                 | Stations, modifiers, recipes, menus, tickets, batches, the pickup queue | —     |
| `purchasing`, `production_demand`              | Entity-plane presets and the replenishment reconciler                   | —     |
| `japan_export`                                 | The `shipping` step: routes from Japan, rates, tax, duty, labels        | —     |

- Each built-in plugin is active until the merchant pauses it. A pause closes its routes
  with 404 `plugin_paused` and skips its steps. Its data stays, and a resume restores it.
  A plugin that an active plugin needs cannot pause. A resume needs each plugin that it
  depends on to be active; no built-in plugin depends on another now. A built-in plugin
  cannot be removed, only paused.
- The core reaches three plugins through `src/plugins/built-in-ports.ts`. The Worker
  passes `japan_export` in with its carrier key.

### Removed merchant plugins

Refactor 19 step 6 removed the merchant plugins that an agent wrote at run time and
that ran in QuickJS. Engine schema 99 drops their tables. A quote from before it can
still name its plugin runs (`pluginRuns`), and the quote digest covers them.

### Removed draft orders and B2B companies

Refactor 19 step 7 removed the `draft_orders` and `companies` plugins: staff orders
with invoice links, staff prices, company prices and invoice terms. Engine schema 100
drops their tables and plugin state rows. The manual tender of a draft that staff
marked as paid stays with its payment. A quote from before it can still name a staff
price (`priceOverride`), and a refresh of such a quote is refused
(`checkout.draftOrder`). Cash and bank transfers stay for order balances and the
counter.

### Removed API for outside operators

Refactor 19 step 8 removed what served operators outside Kiji: the merchant API keys,
the MCP server, the sites that a storefront listed for the payment frame, the secret
display of a webhook subscription, the server part of `packages/checkout` and Punter.
Engine schema 101 deletes the API key rows and each webhook subscription but `pantry`,
with its deliveries, and drops the site table. App installations, Pantry's webhook
subscription and the payment frame on Kiji's own pages stay. A receipt from before
schema 101 can still name an API key as its `actor`.

### Tenancy

- The merchant is the tenant. A merchant id matches `[a-z0-9][a-z0-9_-]{2,79}`
  (`src/merchant-id.ts`), and the Worker routes no other id.
- The operator sets `externalReference` one time at provisioning. Pantry puts the
  Organisation id there and keeps its own map (COM-01). The signed snapshot
  (`commerce.commerce-snapshot.v2`), receipts, deliveries and buyer tokens name only the
  merchant. The catalog snapshot (`commerce.catalog-snapshot.v1`) carries the
  `externalReference` as `organisationId`.
- The credentials are the operator token (`COMMERCE_SERVICE_TOKEN`) and an app
  installation token (`uca_<id>_<secret>`). The operator token is a Worker secret, and
  it opens the admin routes of every merchant.
- The merchant object checks each app installation in its own SQLite, so a credential
  of one merchant never opens another. An app token is an HMAC-SHA256 of the operator
  token, which the object computes again and compares in constant time. So a new
  operator token stops each earlier app token.
- Only Pantry's app installation and the operator token write the webhook subscription
  `pantry`, move the cursor of the feed consumer `pantry` and acknowledge a delivery
  (COM-01). Each other credential gets 403, whatever its scopes are.
- Each receipt names its `actor`. An app can name a person in the `Commerce-Actor`
  header. Pantry sends the member's person id on Portal changes
  (`commerce/contract/merchant-control.ts`) and approved agent actions.
  `commandRequest` (`src/http/admission.ts`) puts the merchant object's clock in each
  command as `requestedAt`, and it refuses a body that names it. The offer price policy
  routes take `occurredAt` from the caller.
- Merchant closure (`POST …/closure`) revokes each credential, webhook subscription and
  provider link. Pantry calls it when it purges an Organisation (COM-01). A closed
  merchant refuses each new credential, webhook subscription and provider link, and a
  repeated close answers with the first result.

## Contracts

| Package or folder                | Content                                                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `services/commerce`              | The Worker `pantry-commerce` on `commerce.pantry.kiji.sh`, and on `checkout.kiji.sh` for the payment frame (COM-04)                         |
| `packages/checkout`              | `@kiji-kinetics/checkout`: the payment frame and its host for the pages of Kiji (COM-04)                                                    |
| `packages/commerce-contracts`    | TypeBox schemas, `COMMERCE_MACHINES`, `BUILT_IN_PLUGINS`, `COMMERCE_API_SCOPES` (FND-11)                                                    |
| `packages/commerce-client`       | `CommerceAdminClient`, `CommerceStorefrontClient`, `CommerceEntityPlaneClient`                                                              |
| `packages/commerce-query-sqlite` | The SQLite compiler of commerce query plans and the conformance corpus (`./normalized-conformance`) that the engine and the read copy share |

- Durable Objects `CommerceMerchantDO` and `CommerceShopNameDO` (CAFE-01). R2 `BUCKET`
  (`pantry-commerce-apac`) holds archive files and media.
- `src/schema.ts` builds the merchant SQLite from the core and each plugin, in a fixed
  order. `SCHEMA_VERSION` is 103, and a database at 66 or later upgrades in steps. The
  core keeps `plugin_state`. Schema 102 drops the Stripe account and PaymentIntent
  tables (step 9). Schema 103 adds `event_resource`: each live event by the
  records that its delivery observed, for the history of one record
  (`GET …/events/:resourceKind/:resourceId`). `GET …/changes` gives the changes of the
  shop by time, the newest first, with the actor of the signed receipt. Without a record it
  leaves out the commands of a sale. The activity of the Platform reads it (FND-12).
- Main files: `src/worker.ts`, `src/http-routes.ts`, `src/http/admission.ts`,
  `src/api-access.ts`, and `registry.ts` and `plugin-authority.ts` in `src/plugins/`.
- Secrets: `COMMERCE_SERVICE_TOKEN`, `COMMERCE_BUYER_SESSION_SECRET`,
  `COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64` (one Ed25519 key, `key_commerce_v1`, for all
  merchants) and `JAPAN_CARRIER_SIGNING_KEY`.

## Rules and limits

| Action                                                       | Engine access                    | Pantry role or agent |
| ------------------------------------------------------------ | -------------------------------- | -------------------- |
| Provision, install an app, run the archive, close a merchant | `operator` (`src/api-access.ts`) | Pantry only          |
| Record provider results                                      | `payments:record`                | Pantry only          |
| Pause, resume or configure a built-in plugin                 | `settings:write`                 | No page, no tool     |

| Limit                             | Value                                                           | Constant                                         |
| --------------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Idempotency key, `Commerce-Actor` | 1 to 255, 1 to 200 characters                                   | `src/http/admission.ts`                          |
| Catalog snapshot                  | 2 s                                                             | `CATALOG_SNAPSHOT_SECONDS`                       |
| Archive                           | When due, at most daily; orders after 180 days, events after 90 | `ARCHIVE_INTERVAL_MS`, `DEFAULT_ARCHIVE_OPTIONS` |

- **Boundary.** `pnpm lint:runtime-boundary` refuses an engine import of a Pantry
  package, any other path to the engine than `commerce-contracts`, `commerce-client`,
  `commerce-query-sqlite` or the built Worker, a deep import of a plugin, SQL that
  names another plugin's table, and a Cloudflare API outside `worker.ts`,
  `durable-object-database.ts` and `catalog-snapshots.ts`.
- **Personal data.** Events, receipts and webhook posts carry identifiers.
- **Out of scope.** Staff accounts with passwords, a merchant directory, a signing key or
  a rate limit for each merchant, themes, an app store, plugins that an agent or a
  merchant writes, and more than one writer.
- **Neighbours.** COM-01 owns the domain and the read copy rules, COM-03 the read layer,
  COM-04 payments and tenders, COM-05 the action flows, CAFE-01 menus and shop names.
  [Plan 90](../../../plan-90-cafe-pos-checkout.md) owns the Register and GMO `stera`.

## Open work

- Webhook posts through Queues are deferred. The merchant object posts after each command
  and retries from its alarm.
- The archive moves no command receipts, and it has no compaction and no key history.
- Not built: CSV import and export, subscriptions, a tax adapter, fulfillment orders,
  stock transfers and bundles. Gift card sales online and an AWS host are deferred.

## Sources

- [Plan 76](../../../history/plan-76-standalone-underclerk.md),
  [Plan 76A](../../../history/plan-76A-shopify-parity.md),
  [Plan 77](../../../history/plan-77-underclerk-modular-core.md) and
  [Plan 80](../../../history/plan-80-underclerk-multi-tenant-backend.md). Where they differ from
  the code, this spec follows the code. Plan 77 names `docs/evidence/plan-77-step-*` in
  the archive. Archive evidence of Plan 76:
  [standalone](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-1/standalone-underclerk.json),
  [API access](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-2/api-access.json),
  [app access](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-2/e2e-app-access.json),
  [schema baseline](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-5/schema-baseline.json),
  [flash sale](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-7/flash-sale.json),
  [gift cards](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-76-phase-8/gift-card.json).
- Journeys in `services/commerce/tests/` (`.test.ts`): `plugin-journey`,
  `plugin-settings-journey`, `state-machine-journey`, `request-shape-journey`,
  `api-access-journey`, `credential-lifecycle-journey` and `flash-sale-journey`.
  The contract names the other journeys.
- E2E journeys in `workers/platform/tests/e2e/`: `commerce-app-access.test.ts`,
  `commerce-feed-catch-up.test.ts`, `commerce-webhook-catch-up.test.ts` and
  `purged-organisation-commerce.test.ts`.
- Script: `services/commerce/scripts/schema-upgrade-rehearsal.ts`.
