# Refactor 19 — A bakery and café focus: one order model, no Shopify, fewer side paths

Date: 2026-12-07.
Status: proposed. Nothing is built. Measured on `origin/dev` at `cc53a36a7`.

## Goal

Kiji Pantry is the operating system of small bakeries, pâtisseries and cafés
(the pivot plan of 2026-12-03). The Starter plan sells the counter Register,
menus, QR orders and recipe margins. The owner's café sells at the counter and
sells gift boxes online. Payments go through Square, KOMOJU and GMO.

Parts of the code serve an older direction: a commerce engine for many outside
merchants, with Shopify as a second source of orders. These parts cost
attention in each change, in CI and in each release. This refactor removes
the parts that the bakery and café direction does not use, and it removes the
second order model.

The result:

- One order model: the engine's `CommerceOrderV1`. One entity plane: the
  engine's.
- No Shopify code.
- No code paths that serve only outside operators or the commerce lab.
- About 140,000 fewer lines (source and tests), and no loss of a feature that
  a café uses.

## The owner's decisions

The owner decided these points on 2026-12-07:

- Remove Shopify.
- Remove the second order model and the second entity plane.
- Keep returns, discounts, gift cards and order edits.
- Keep export shipping: rates, duty and labels.
- Keep supplier payouts (Wise, GMO Aozora).
- Keep WhatsApp. The Meta account is blocked now, but the integration must
  work later.
- Keep the Vault items and the 1Password store Worker, for now.
- Keep Google Sheets. Google Docs and Google Sheets connectors may come later.

The owner read a table of proposed removals on 2026-12-07 and kept only the
rows above. This plan treats the other rows of that table as removals: the
merchant plugins that agents write at run time, the API for outside
operators, B2B companies, draft orders and the commerce lab. Stripe Connect
and the connectors of step 10 wait for the decisions D1 and D2.

Markets were in that table too, but they stay. Export shipping uses them: a
market lets a buyer abroad pay in the currency of the buyer's country
(`services/commerce/tests/market-shipping-journey.test.ts`). Buyer accounts
stay too: gift cards need them.

## Decisions that wait for the owner

| Id  | Decision                                                                  | Recommendation                                                                                                                                  | Cost                                                                                      | Default if no answer |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------- |
| D1  | Remove Stripe Connect as a payment provider of a shop (step 9)            | Yes. The pivot plan names Square, GMO and KOMOJU. Stripe Billing for Kiji's own subscriptions stays                                             | Move one file to billing first. Step 9 reads production for Stripe payment accounts first | Yes                  |
| D2  | Remove custom connectors, Airtable, Notion, Dropbox and Discord (step 10) | Yes. The owner named WhatsApp as the integration to keep. A Google Docs connector is a provider entry like Google Drive, not a custom connector | The owner removes the OAuth apps at Dropbox, Airtable and Notion                          | Yes                  |

## The system today

### Commerce

The commerce stack is about 370,000 lines: the engine Worker `pantry-commerce`
(`services/commerce`, 171,000 lines with tests), `areas/commerce` (98,000),
`packages/commerce-contracts` (54,000), `packages/commerce-client` (17,000),
`apps/storefront` (19,000) and smaller packages.

The engine is the only writer of catalog, checkout, orders, stock, payments
and fulfilment (AD-036). The Platform also keeps a read copy of commerce
records in the SQLite of `OrganisationActor` (COM-03). Three sources write
into the copy:

| Source           | `source` value | Path                                                                     |
| ---------------- | -------------- | ------------------------------------------------------------------------ |
| The engine       | `commerce`     | The signed feed, mapped to canonical deliveries (`provider.ts`)          |
| Shopify          | `shopify`      | Webhooks, a snapshot and an order refresh (`areas/integrations/shopify`) |
| The commerce lab | `lab`          | Signed scenario events (`areas/commerce/server/commerce-lab`)            |

So the Platform has two order models: the engine's `CommerceOrderV1` and the
canonical `CommerceOrder` of `packages/commerce-contracts/src/records/commerce-records.ts`.
About 2,400 lines in `areas/commerce/server/provider.ts` map one to the other,
and 1,300 lines in `commerce-projection/validation.ts` check the result.

It also has two entity planes. The engine keeps its records and their
relation indexes (`services/commerce/src/entity-plane`). The Platform keeps a
second index over the copy (`commerce-query-schema.ts`) and a second graph
source over it (`entity-plane/blotter-source.ts`). The graph reader uses that
second source only for Shopify (`provider_backed`). For Kiji Checkout it reads
the engine only (`commerce_engine`).

These parts read the copy for Kiji Checkout records today:

| Reader                                  | File                                                                 | What it reads                                   |
| --------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------- |
| Five governed actions                   | `areas/commerce/server/action-model.ts`, `actions.ts`                | The current record and its revision             |
| Sous Chef commerce proposals            | `areas/commerce/server/actors/harness-commerce-proposal.ts`          | Orders, shipments and variants                  |
| The action routes                       | `areas/commerce/server/control/routes/commerce/actions.ts`           | The record of an action and its related records |
| Activity history                        | `areas/commerce/server/entity-plane/activity.ts`                     | The revisions of a record                       |
| Product description drafts              | `areas/commerce/server/actors/product-description-draft.ts`          | The product                                     |
| Chat configuration drafts               | `surfaces/portal/server/control/routes/chat-configuration-drafts.ts` | The product                                     |
| The low-stock cue                       | `areas/commerce/server/actors/commerce-projection/cues.ts`           | Stock positions and policies                    |
| The paid receipt                        | `areas/commerce/server/paid-receipt.ts`, `paid-placements.ts`        | Canonical order deliveries                      |
| The sync state on the Integrations page | `readCommerceSystemSyncStatus`                                       | `commerce_projection_sync`                      |

The five governed actions are `update_product_description`,
`publish_catalog_listing`, `adjust_offer_price`, `cancel_order` and
`attach_tracking`. Nine other actions are already engine actions
(`areas/commerce/server/engine-action.ts`): the approval signs the revision,
and the engine checks it. That is the pattern for the five.

A Shopify removal alone does not remove the copy, because the engine feed,
the lab and the readers above still use it. It removes one of three sources
and the second graph source. Steps 1 to 5 remove the rest.

### Integrations and Kitchen

- Shopify: 9,500 lines in `areas/integrations/shopify` and
  `integrations/shopify`, 1,000 lines of contracts and 2,500 lines of tests.
  `areas/integrations/shopify/REMOVE.md` (deleted in step 2) lists each step.
- Custom connectors, Airtable, Notion, Dropbox and Discord: about 22,000
  source lines and 8,000 test lines, and the container class
  `CustomConnectorFetchContainer` (up to 10 instances).
- `scripts/bakery-mujoco` holds 31 `build_*_physics.py` builders. Refactor 16
  step 16 replaced them with JSON specs and `appliance_spec_builder.py`. No
  import, no CI job and no journey runs them.
- 93 Kitchen journey files are in no CI set of
  `scripts/production-simulation/journeys.json`. About 12,700 of their lines
  belong to closed plans (70, 42D, 61B, 61D and 81).
- Each journey shard installs MuJoCo and builds the cobot controller for 8
  robot journeys.

## Steps

Each step is one piece of work with its own release. Steps 1 to 5 are a
chain. Steps 6 to 8 and step 11 do not depend on the chain. Steps 9 and 10
wait for D1 and D2.

### Step 1 — Seams Pay proofs and the commerce lab

Remove the code with no live caller first.

- Seams Pay (the deprecated wallet): `foundation/authority/seams/nep413.ts`,
  the `seams_nep413` approval branch, the `seamsPayMissing` text in Slack and
  the `urn:pantry:seams` issuer. `verifyNep413Proof` has only a test caller,
  and its readiness is always "unready". Before the removal, read production
  (read only) for stored approval evidence that names the branch.
- The commerce lab: `areas/commerce/server/commerce-lab`, its admin routes,
  the `lab` source, `packages/commerce-contracts/src/lab-normalizer.ts`,
  `records/lab.ts`, the lab RPCs of `organisation-commerce.ts`
  (`seedCommerceLab`, `resetCommerceLab`, `verifyCommerceLab`), the root
  scripts `lab:*`, `cloudflare:commerce-lab-secret` and `plan9:16:local`, and
  the Platform script `test:commerce-lab`.
- Only lab deliveries carry cue facts (COM-03). Remove the cue-fact path of a
  delivery with the lab. Keep each cue kind that another source makes.
- A D1 patch removes the `commerce_lab_*` tables.
- Update COM-03, ENG-04 (the "Commerce lifecycle" row and the lab commands)
  and `areas/commerce/AGENTS.md`: the rule to run `test:commerce-lab` for a
  commerce change goes. The engine journeys of the verification set replace
  it.

Size: about 7,000 lines with tests.

### Step 2 — Shopify

Follow `areas/integrations/shopify/REMOVE.md` (deleted in step 2), sections 1 to 8.

- Before the removal, read production (read only) for rows with the provider
  `shopify` in `integration_account` and `provider_connection`. If a
  connection is active, disconnect it in the Portal first, so that the
  webhooks at Shopify go.
- Also remove the Shopify files that REMOVE.md does not list: the order
  refresh consumer in `surfaces/webhooks/server/gateway/support.ts`, the
  Shopify cue events and parsers of the cue engine, the Shopify cue
  subscription of onboarding in
  `areas/organisation/server/actors/organisation/activation.ts`, and the
  Shopify parsers in `services/commerce/src/entity-plane/parsers.ts`.
- Remove the graph source kind `provider_backed` and
  `areas/commerce/server/entity-plane/blotter-source.ts`. The graph reader
  then reads the engine only.
- Remove `"shopify"` from the closed unions. The type check then lists each
  place that still names it (about 200 files).
- A D1 patch deletes the stored `shopify` rows. The tables of the Shopify part
  of `OrganisationActor` go in the Actor schema upgrade of step 5.
- The owner removes the callback and the webhook addresses of the app
  `kiji-pantry-16` in the Shopify partner dashboard. Delete the Wrangler
  secrets `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`.

Size: about 14,000 lines, and edits in about 200 files.

### Step 3 — The five governed actions become engine actions

- `update_product_description`, `publish_catalog_listing`,
  `adjust_offer_price`, `cancel_order` and `attach_tracking` join
  `ENGINE_ACTION_KINDS`. The approval signs the engine revision of the record.
  The engine refuses a stale revision (`stale_resource_revision`).
- The receipt settles from the answer of the engine, as for the other engine
  actions. `reconcileCommerceProviderReceipt` reads no projection.
- If the engine has no command for one of the five, add it to the engine
  first, with its spec entry (`lint:commerce-spec`).
- Sous Chef proposals (`harness-commerce-proposal.ts`) and the action routes
  read the order, the shipment and the variant from the engine through
  `@kiji-kinetics/commerce-client`.

Proof: a chat journey. Sous Chef proposes to cancel an order. The person
approves. The engine order is cancelled, and the receipt is settled. A person
without the right is refused. An approval of an old revision is refused.

### Step 4 — The other readers read the engine

- Activity history reads the engine events of the record.
- Product description drafts and chat configuration drafts read the product
  from the engine.
- The low-stock cue comes from the stock facts of the engine feed. The rule
  stays as COM-01 gives it.
- The paid receipt and the paid placements come from the order events of the
  engine feed.
- The sync state on the Integrations page comes from the last drain of the
  engine feed.

Proof: journeys for the low-stock cue in Slack, the paid receipt, a product
description draft that a person publishes, and the sync state.

Gate: steps 3 and 4 run in production, and one real order, one approved
governed action and one low-stock cue pass on the new path before step 5
starts. The old path stays until then.

### Step 5 — Remove the read copy and the second order model

- An Actor schema upgrade of `OrganisationActor` drops `commerce_projection`,
  its tombstones, `commerce_projection_watermark`, `commerce_projection_sync`,
  the relation tables of `commerce-query-schema.ts` and the tables of the
  Shopify part. Keep `commerce_cue_outbox` if the engine cue path still uses
  it.
- Remove `areas/commerce/server/actors/commerce-projection.ts` and its folder,
  `commerce-query-schema.ts`, the mapping in `provider.ts`, the delivery path
  of `outbox-worker.ts`, `contract/server/delivery-intake.ts`,
  `contract/server/observation-identity.ts` and `commerce-wasm.ts`.
- Remove `CanonicalCommerceDelivery`, `CanonicalCommerceObservation` and the
  canonical records of `commerce-records.ts`, and `commerce-canonical.ts`. The
  shared value types (`Money`, `Quantity`, `PaymentEnvironment`,
  `InPersonPaymentMethod`, `CheckoutSource` and the others that the engine
  uses) move to one small file of `packages/commerce-contracts`.
- `packages/commerce-query-sqlite` stays: the engine uses it.

Size: about 15,000 lines. A Platform version from before step 5 cannot read
an Actor after the upgrade, so the release goes forward only.

### Step 6 — The merchant plugins that agents write at run time

- Remove the engine's QuickJS function runtime (`function-runtime.ts`),
  `merchant-plugins.ts`, the install, pause and resume paths, the action
  `install_merchant_plugin`, the tool `commerce_propose_plugin`, the
  capability `commerce.plugin.install` and the plugin tables (engine schema
  upgrade). Only `function-runtime.ts` and `worker.ts` use QuickJS in the
  engine, so the engine's `quickjs-wasi` dependency goes too.
- Keep the built-in plugin registry and each built-in plugin: food service,
  purchasing, production demand, media, customers, discounts, stored value,
  returns, markets, export shipping (`japan_export`) and collections.
- Some plugin commands make discounts and store credit. Keep the built-in
  commands of the discount and stored-value plugins.

Size: about 6,000 source lines and 4,600 test lines.

### Step 7 — B2B companies and draft orders

- Remove the `companies` and `draft_orders` plugins, their API records
  (`api-companies.ts`, `api-draft-orders.ts`), their client methods, their
  state machines in `commerce-machines.ts`, their places in the order and
  checkout code of `commerce-authority` and their spec appendices.
- Keep `customers`: the stored-value plugin (gift cards) needs it
  (`customerIsActive`).
- No kept plugin imports the two. Order edits (`order-edits.ts`) do not use
  draft orders. Returns, discounts, markets, export shipping and gift cards
  stay.

Size: about 1,600 source lines and their tests.

### Step 8 — The API for outside operators

- Remove the merchant API keys and their page (keep the app token that the
  Platform uses), the engine MCP server (`services/commerce/src/mcp-server.ts`),
  merchant webhook subscriptions (keep the `pantry` webhook that feeds the
  Platform), site origins for outside sites, the actions
  `change_webhook_subscription` and `change_storefront_site_origins`, the
  server part of `packages/checkout` and its npm package check
  (`check:packed`), Punter (`scripts/punter`) and
  `commerce:verify-standalone`.
- Keep the payment frame and the storefront: shop.kiji.sh, menu.kiji.sh and
  checkout.kiji.sh.
- Keep the rule of `lint:runtime-boundary` that the engine imports no Platform
  package. It keeps the money path apart. Remove only the checks for a
  standalone product.
- Before the removal, read production (read only) for active API keys and
  webhook subscriptions.

Size: about 14,000 lines with tests.

### Step 9 — Stripe Connect (D1)

- Move `areas/commerce/contract/server/stripe-webhook-signature.ts` to the
  billing module of `areas/organisation` first. Stripe Billing (Plan 95)
  stays.
- Remove `services/commerce/src/payments/stripe`,
  `areas/commerce/server/stripe`, the Stripe entry of the provider catalogue
  for shop payments, the Stripe cue events, the onboarding subscription to
  `stripe.charge_failed` and the smoke journey `stripe-in-commerce`.
- Before the removal, read production (read only) for Stripe payment
  accounts.

Size: about 4,600 lines with tests.

### Step 10 — Custom connectors, Airtable, Notion, Dropbox and Discord (D2)

- Remove the custom connector path: server, routes, Portal drawer, `cc_*`
  tools, `crates/custom-connector-fetch`, `services/custom-connector-fetch`
  and `CustomConnectorFetchContainer`.
- Remove `external-records` (Airtable, Notion), the Dropbox and Discord
  gateway routes, their entries in the provider catalogue, their grants and
  IFC labels, and their tests.
- Keep Square, KOMOJU, Gmail, Google Drive and Sheets, Google Business
  Profile, Slack and WhatsApp.
- The owner removes the OAuth apps and callbacks at Dropbox, Airtable and
  Notion.

Size: about 30,000 lines with tests, and one container class.

### Step 11 — Kitchen files with no caller

- Delete the 31 `build_*_physics.py` builders of `scripts/bakery-mujoco` that
  Refactor 16 replaced, and the gauntlet scripts (`scripts/bakery-mujoco/gauntlet`,
  `crates/bakery-native/gauntlet`), which need a package that no requirements
  file lists. Keep `studio_workcell/`: two Python journeys import it. Keep the
  visual builders: they are the source of the visual meshes.
- Delete the Kitchen journey files of closed plans that are in no CI set.
  Put each other file that is in no CI set into a set, or delete it.
- Run the 8 robot journeys in their own CI lane, so that the other shards do
  not install MuJoCo or build the cobot controller.
- Keep the Google Sheets push and pull of Costs & margins.
- Plan 107 Track B is in production since 2026-12-07. It stays.

Size: about 45,000 lines.

### Step 12 — Documents

- Move `docs/commerce-domain-architecture.md` and `docs/commerce-monorepo.md`
  to `docs/history/`. The COM specs replace them.
- Each step updates its specs and guides in the same commit: COM-01 to
  COM-05, INT-01, ENG-04, the area guides and the root guide.

## Rules for every step

- Work in a worktree from `origin/dev`. Land the step on `dev` when its checks
  pass. Release it before the next step of the chain starts.
- Delete the tests of a removed feature in the same commit. Keep each journey
  that proves an outcome with another provider.
- Update the spec in the same commit (`lint:commerce-spec`,
  `lint:state-machines`).
- A change to a D1 baseline ships with a patch script (`lint:d1-patch`). Apply
  it to each bound database before the release. An engine schema upgrade
  raises `SCHEMA_VERSION` in `services/commerce/src/schema.ts`.
- After a removal, run `node scripts/check-layers.mjs --areas --write`,
  `node scripts/check-unused.mjs --update` and
  `node scripts/check-clones.mjs --update`, and commit the files that they
  change.
- After a step that changes a cron, an alarm, a container or the
  `OrganisationActor` constructor (steps 2, 5 and 10), run the idle-tenant
  cost journey.
- Checks: `pnpm lint:static`, `pnpm --filter @kiji-kinetics/platform
check:types`, `check:test-types`, `pnpm check:packages`, `pnpm test:units`,
  the engine tests and the journeys of the verification set.

## Verification set

These journeys prove that the café keeps each feature. Run them after each
step that changes commerce:

1. A Register sale with cash and with Square Terminal (fake). The order is in
   the order queue.
2. A QR order to the order queue and to pickup.
3. An online gift-box order with KOMOJU (fake) on the storefront.
4. A refund, a return, an order edit, a discount code, a gift-card payment and
   an export shipping rate at checkout.
5. Sous Chef proposes to cancel an order. The person approves in chat. A
   person without the right is refused.
6. A low-stock cue in Slack, and a supplier payout request.

Some of these journeys exist, for example
`services/commerce/tests/komoju-card-journey.test.ts` and
`market-shipping-journey.test.ts`. If a journey of the set does not exist,
the first step that needs it adds it.

## Not in this refactor

- WhatsApp, the Vault items and the 1Password store Worker: the owner keeps
  them.
- Returns, discounts, gift cards, order edits, export shipping, supplier
  payouts, markets, buyer accounts and collections: the owner keeps them, or a
  kept feature needs them.
- Jev and the AI routes: the owner has not decided.
- The workspace executor. It turns a video that a person sends into a few
  still pictures that the model can read. It is small, and it costs nothing
  when nobody sends a video.
- Moves of an Organisation between cells. A cell is one regional database and
  the region where its Durable Objects run. Production has one cell
  (`production-apac`). The move code stays, because restore uses the same
  machine.
- The second Kitchen scheduler (KIT-01, about 45,000 lines). It repeats
  `engine.ts` for the financier shift. Its removal is a separate plan, after
  the "Deferred" item of Refactor 16.
- Google Docs and Google Sheets connectors: new work for a separate plan.
- The cleanup of test quality: the `mail-inbox` journey and the 43 unit files
  that mock Pantry's own modules. A separate plan.

## Order

1. Step 1, then step 2: low risk, and each one removes a source of the copy.
2. Steps 3 and 4, then the production gate, then step 5.
3. Steps 6, 7 and 8 at any time. Each one is an engine release.
4. Steps 9 and 10 after D1 and D2.
5. Step 11 at any time. It touches no commerce file.

## Progress

The owner ordered the whole plan on 2026-12-07, with D1 and D2 answered
"yes". All steps are on `dev` and live. Steps 1 to 4 and 6 to 12 are live
since 2026-12-07 14:56 UTC (see "Release"). Step 5 is live since 2026-12-09
04:41 UTC (see "State on 2026-12-09").

| Step | State on `dev`                                                                                                                                                                                                     | Deviations from the plan                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Done. D1 patch `commerce-lab-d1-patch.sql`                                                                                                                                                                         | The cue-fact path of a delivery stayed (unused) until step 5                                                                                                                                                                                                                                            |
| 2    | Done. D1 patches `shopify-removal-d1-data-patch.sql` and `shopify-removal-global-d1-data-patch.sql`                                                                                                                | The Shopify column and the CHECK values of the D1 tables stay until step 5: a table rebuild would break the old Platform during the release. About 2,000 more lines of dead code went with Shopify                                                                                                      |
| 3    | Done                                                                                                                                                                                                               | A cancellation checks the revisions of the order, its payment and its fulfilment, not the merchant revision: before, any change in the shop refused an approved cancellation                                                                                                                            |
| 4    | Done. Engine schema 103 (`event_resource`)                                                                                                                                                                         | Activity reads a new engine read of the events of a record. The sync state reads the feed cursor of Pantry in the engine                                                                                                                                                                                |
| 5    | Done. Organisation Actor schema 11 (plan `commerce_cue` 1). D1 patches `refactor-19-provider-checks-regional-d1-patch.sql` and `refactor-19-provider-checks-global-d1-patch.sql` (after the upload)                | It also rebuilds the D1 tables whose CHECK lists named removed providers, and drops the unused `thread_file_watch`. `commerce-records.ts` stays: the engine uses its records. Kitchen keeps the counter pieces of the bake levels in `bake_counter_memory`; the upgrade carries them from the read copy |
| 6    | Done. Engine schema 99, D1 patch `refactor-19-merchant-plugin-capability-d1-data-patch.sql`                                                                                                                        | None                                                                                                                                                                                                                                                                                                    |
| 7    | Done. Engine schema 100                                                                                                                                                                                            | None                                                                                                                                                                                                                                                                                                    |
| 8    | Done. Engine schema 101                                                                                                                                                                                            | The npm package setup of `packages/checkout` went too. Schema 101 deletes the API keys and each webhook subscription except `pantry`                                                                                                                                                                    |
| 9    | Done. Engine schema 102, D1 patches `refactor-19-stripe-connect-regional-d1-patch.sql` and `refactor-19-stripe-connect-global-d1-patch.sql`                                                                        | Stripe Billing (Plan 95) stays; its webhook signature check moved to the billing module. Apple Pay and Google Pay of the online checkout went with Stripe: KOMOJU and Square take the online payments                                                                                                   |
| 10   | Done. D1 patches `refactor-19-integrations-regional-d1-patch.sql` (before the upload), `refactor-19-integrations-regional-drop-d1-patch.sql` (after the upload) and `refactor-19-integrations-global-d1-patch.sql` | The empty `custom_connector` table stays: two foreign keys name it. The action ledger still parses stored `custom_connector` entries and admits no new one                                                                                                                                              |
| 11   | Done                                                                                                                                                                                                               | `verify-store-layout-browser.js` stays (a new shop room needs it). The other journeys with no CI set are in new sets; the three long browser sets run with `kitchen-long` (only in the tier `affected`)                                                                                                 |
| 12   | Done                                                                                                                                                                                                               | None                                                                                                                                                                                                                                                                                                    |

The engine upgrades from schema 98 through 99 to 103 in order. The schema
rehearsal from 98 to 103 passes: the 15 tables that steps 6 to 9 drop were
empty in its fixture.

### Release

On 2026-12-07 the release ran in this order:

1. The production read found nothing to delete.
2. The engine `pantry-commerce` went live first. Its one shop merchant then
   opened at schema 103. The engine cannot go back below 103.
3. One guarded script applied the seven D1 data patches (19 rows), the
   capability backfill and the schema check, then uploaded the Platform.
4. After the upload, the script applied `commerce-lab-d1-patch.sql` and
   `refactor-19-integrations-regional-drop-d1-patch.sql`. The schema check
   then matched both databases with no extra object.

The release source was `dev` `20b676eae` plus three commits that other
sessions had released while this one waited for CI. A Platform rollback is
not clean, because the drop patches removed tables that the old Platform
reads. Fix forward instead.

### Release steps that remain

1. Closed on 2026-12-10: the owner removes the Shopify app `kiji-pantry-16`
   (callbacks and webhooks) and the OAuth apps of Dropbox, Airtable and Notion
   in their own time. No session waits for it or asks for it again.
2. Delete the Wrangler secrets that no code reads now. On `pantry`:
   `AIRTABLE_OAUTH_CLIENT_SECRET`, `DROPBOX_OAUTH_CLIENT_SECRET`,
   `NOTION_OAUTH_CLIENT_SECRET`, `SHOPIFY_CLIENT_ID`,
   `SHOPIFY_CLIENT_SECRET` and the four `STRIPE_CONNECT_*` secrets. On
   `pantry-commerce`: `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET`.
3. The gate of step 5: one real order, one approved governed action and one
   low-stock cue pass in production on the new path. Then rebase, check and
   release `refactor-19-step-5`. Its Platform opens each Organisation Actor at
   schema 11, which a Platform from before cannot start, so that release goes
   forward only. Apply its two D1 patches after the Platform upload: the
   Platform before it still purges `thread_file_watch`.

State on 2026-12-08:

- Step 1 is the owner's.
- Step 2 is done: the 12 secrets were deleted at 22:31 to 22:32 UTC on
  2026-12-07, after a search showed that no code on `dev`, in the live
  engine source or on `refactor-19-step-5` reads them.
- Step 3 passed in the café's production shop on 2026-12-08:
  - The real order passed. The café had no way to take an order (no counter
    policy, no terminal, no card account), so the owner chose to publish its
    first counter policy (`pos_configuration_cafe_counter`, cash on) through
    the control API. One ¥680 cash sale (`order_refactor-19-gate-cash-2`,
    pickup Z-431) went through the engine, and the Today page read it.
  - The governed action passed: `cancel_order` covers only an online
    checkout order, so a counter sale cannot prove it. The owner chose a
    description change of the Black sesame latte instead. Sous Chef proposed
    it, the owner approved it after a fresh sign-in, and the engine holds the
    new text as product revision 2.
  - The low-stock cue passed: a count of oat milk below its reorder point
    (7,800 ml) wrote the cue at 01:47 UTC. The owner checks the post in
    #cafe-ops. The count went back to 8,000 ml.
  - The clean-up: the test sale is refunded in cash (¥680), and the counter
    policy is at revision 2 with cash off. The refunded order stays in the
    pickup queue, because a refund leaves the pickup open (see the fourth
    fault).
- Step 5 is no longer blocked by the gate.

The gate found four faults:

- Every Register cash sale failed with 422 `idempotency_key_invalid`: the
  key `counter-cash:<checkout id>:<quote digest>` had about 138
  characters, and the control API takes 128. The terminal collection and
  the Square handoff keys had the same fault. The Register now makes each key
  from a digest of its parts, and the Register journey sends the Portal's own
  calls with real checkout ids.
- Sous Chef could not propose a cancellation: the tool text did not describe
  `cancel_order`, and its `reason` took any text while the engine takes
  three codes. The tool text lists the codes, the server checks them with
  one constant, and the text says that Sous Chef cannot cancel a counter
  sale. The reason field stays free text, because a price change can fill it
  and must get the server's own refusal (`slack-offer-price-change`).
- The Portal has no way to publish a counter policy or to turn cash on: the
  Register's link "Turn on cash or add a terminal" opens Counters & payments,
  which only adds a Square counter. This gap belongs to Plan 90 and is open.
- The Portal cannot cancel a counter sale before pickup. The order page
  offers "Cancel order", but the governed cancel takes only an online order,
  so it fails with `commerce_action_invalid`. The Register refunds a sale
  only from the counter sale view, which no Portal page mounts. A refund
  leaves the pickup open, so the order stays in the barista's queue; the
  engine's `cancel_order` closes it and releases the stock. This gap belongs
  to Plan 90. Plan 90 Phase 6 builds the path (9 December 2026, not released):
  see that phase for the step that clears Z-431.

### Follow-up after the release

A sweep of `dev` after the release removed three dead paths:

- The turn-tools hook: no area adds a tool to a turn from data since step 10.
  The catalog digest keeps its empty `customConnectorPins` key, so pinned
  Sessions keep their digest.
- The supplied-secret rotation command, its table `credential_rotation`, its
  two Vault alerts and the hidden Portal form. Every request was refused since
  the last providers that took a supplied secret went. The integration detail
  page no longer reads the credential inventory; the Vault page still does.
- The applied D1 patch scripts. Production matches both baselines, so they
  are history; two of them would have added Shopify rows back if run again.

The Kitchen sets of step 11 failed on the CI runners, while each journey
passed on a Mac. A runner draws with SwiftShader, and a step that takes 15 s
on a Mac took 100 to 600 s there. The follow-up fixed the journeys:

- No journey lowers the 120 s wait of the browser harness now, and
  `pnpm lint:journey-index` refuses a journey that does.
- The short waits of positive checks went. A journey records a short state
  (a running job), compares a 3D view only after it settles, and counts the
  frames of a paused scene only after the last frame of the run ends.
- The sets `ci-5` and `ci-6` took 28 and 35 minutes on a runner. They are now
  four sets, `ci-5`, `ci-6`, `ci-10` and `ci-11`.

Fixed: with SwiftShader on a Mac, `chat-production-browser` showed a frame of
the recording scene without its equipment after the door step. The scene did
not miss a redraw; it drew the frame late. The scene host made each frame wait
as long as the last frame took. The first frame of a new renderer waits about
7 s for its shaders to compile, so the frame with the loaded models waited 7 s
more, and the journey took its two shots in that time. A frame sent while the
GPU still drew a frame with new shaders blocked the page for 10 to 12 s, and a
camera change then waited as long. Now a frame waits until the GPU has drawn
the last one (a WebGL fence), and then as long as the shorter of the last two
frames took (`FramePace`). The oven view spaces its updates with the same
module. On the Mac GPU, the playback frame rates did not change.

The follow-up went live on 2026-12-08 (Platform only, without the Menu
Designer commits of `dev`). After the upload,
`refactor-19-credential-rotation-drop-d1-patch.sql` dropped the empty table
`credential_rotation`; both databases match their baselines. CI run
47875064219 passed every Kitchen set with the fixed journeys.

The commerce provider port and the action ledger's `custom_connector` kind
waited for the step 5 gate.

### State on 2026-12-09

Step 5 is live. The owner ordered it on 2026-12-09.

- The step 5 commit was rebased onto `dev` (three conflicts: two documents and
  one import list) and landed as `98bd82abb`. The type checks, the Platform
  unit suites and the five journeys of the change passed on the rebased
  commit. CI run 48228572540 passed the type checks, the unit suites, the
  eight Edge journey shards and the robot journeys. Its Lints job failed on
  unused exports of `@kiji-kinetics/ui` and of the Brain contract, which step
  5 does not touch.
- Both D1 patches were rehearsed on a copy of the `dev` baselines: each result
  equals the step 5 baseline. A read of production before the release showed
  that the patches delete no row.
- The release was Platform only, at 04:41 UTC: the live source `77c206f52`
  plus the step 5 commit, as `pantry` `b1391e43`. It did not hold the Edit
  scenario mode of `dev` (PR 29). The engine `pantry-commerce` did not change.
- After the upload, the café's Today, Orders, Products and Stock levels pages
  showed the same records as before, with no failed request. Then the regional
  patch (79 statements) and the global patch (6 statements) ran. Both
  databases match their baselines (global 53 objects, regional 367). The row
  counts of the rebuilt tables did not change, and `thread_file_watch` is
  gone.
- Not checked in production after the release: a new order, a new low-stock
  cue and a Slack turn on the new path.
- The release goes forward only. A Platform from before cannot start an
  Organisation Actor at schema 11.
- `provider_connection`, `integration_account` and the empty
  `custom_connector` table keep their old CHECK values: 30 tables refer to
  `integration_account`, and a rebuild of them is not planned.
- Step 1 of "Release steps that remain" is still the owner's.
