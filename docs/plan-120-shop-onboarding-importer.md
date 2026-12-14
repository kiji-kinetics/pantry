# Plan 120 — Zero-friction shop onboarding (menu and catalog importer)

Status: proposed, 14 December 2026. Nothing is built. The facts are from `HEAD`
`ec9bb1315`.

Owner: three parts. Organisation (`areas/organisation`) owns the onboarding entry point
and the `shop_import_job` store. Commerce (`areas/commerce`) and Café (`areas/cafe`) own
the idempotent apply path into Kiji Checkout, the shared menu draft and `shop_hours`. The
external scraper service owns page fetching and site-specific extraction behind a
versioned HTTP contract.

## Goal

A new bakery or café already has its menu online—on its own website, BASE, STORES,
Shopify, Tabelog, Google Maps, or a delivery platform. Typing 40 products, prices,
descriptions, option groups, photos and opening hours by hand slows down activation and
causes drop-off during onboarding.

With this plan, an owner pastes one or more public links for their shop. The scraper
extracts the shop profile, opening hours, menu sections, products, prices, option groups
and photos. The owner reviews and edits the extracted rows in one sheet, then clicks
**Import into shop**. Pantry writes the products, offers, photos and option groups to Kiji
Checkout, fills the shared menu draft (CAFE-01) and saves the opening hours (Plan 102)—so
a shop moves from sign-up to a working Register, QR order page and menu board in minutes.

## Economics

- **Shop value.** Cuts initial setup from 2–4 hours of manual data entry to under 5
  minutes, and removes the biggest hurdle between creating an Organisation and taking a
  first order.
- **Shop cost.** None. Included in onboarding for every plan.
- **Model cost.** Deterministic extraction (JSON-LD, store APIs, DOM rules) handles clean
  sources at ¥0. A single structured-normalization pass on messy HTML or menus costs about
  ¥1–¥5 per import.
- **Platform cost.** An idle shop costs $0. One import of 60 products writes one job row
  in regional D1, up to 60–180 engine commands (one-time) and one R2 payload during
  preview—well under $0.01 per shop.

## Rules

- **Outside-written content (Plan 89).** Every scraped page, title, description, price and
  image URL is outside-written content. Nothing from the scraper writes to Kiji Checkout,
  the menu draft or `shop_hours` automatically. An owner or admin reviews the exact
  preview and clicks **Import into shop**.
- **One commerce authority (COM-01).** Pantry keeps no second catalog. The preview lives
  in a short-lived staging record (7-day TTL, purged on apply or expiry). Applying writes
  only through `commerce-client` to the commerce engine.
- **Clean scraper boundary.** The dedicated scraper service runs outside the Platform
  Worker. It knows no Pantry database, no tenant secrets and no commerce credentials.
  Platform calls it over authenticated HTTPS with a bounded job request and receives a
  strictly validated `ShopImportExtractV1` payload.
- **Safe photo ingestion.** Pantry never hotlinks external image URLs onto menu boards or
  storefronts. Approved photos are fetched, checked against `MEDIA_CONTENT_TYPES` and
  `MEDIA_MAX_BYTES`, hashed (SHA-256) and stored via `commerce.create-media.v1`. Photos
  from third-party aggregators (Tabelog, Google Maps, delivery apps) start unchecked until
  the owner confirms image rights.
- **Idempotent and additive apply.** Each created product, variant, offer, media item and
  modifier group derives its command idempotency key from `(jobId, extractedItemKey)`.
  Retries finish partial runs without creating duplicates. Re-importing on an existing
  shop never overwrites live prices or deletes existing products without explicit row
  selection.
- **No idle background load.** No cron, no alarm and no Durable Object loop when no import
  is running.

## Facts from the code (`ec9bb1315`)

- **Onboarding today (`ORG-01`, `areas/organisation/server/control/routes/onboarding.ts`):**
  Creates the Organisation and binds a Kiji Checkout merchant
  (`areas/commerce/server/control/routes/commerce/system.ts`). The only pre-populated
  option is the demonstration profile `cafe_patisserie`
  (`services/commerce/src/demo-fixtures.ts`). There is no real-shop catalog importer.
- **Commerce write commands exist:** The engine already supports
  `commerce.publish-catalog-listing.v1` (creates/updates Product, Variant and Offer),
  `commerce.create-inventory-item.v1`, `commerce.create-media.v1`
  (`areas/commerce/server/control/routes/product-photos.ts`),
  `commerce.create-modifier-group-revision.v1` and `commerce.publish-menu.v1`
  (`services/commerce/src/http-routes.ts`).
- **Existing catalog routes:** `areas/commerce/server/control/routes/product-catalog.ts`
  handles `edit`, `status` and `delete` for existing products under owner/admin receipts,
  but has no bulk creation or import route.
- **Menu draft (CAFE-01):** Lives in the `OrganisationActor` CRDT room and holds sections,
  items, Plan 108 option groups (at most 20 groups, 12 options per group, 4 groups per
  item) and Plan 103 translations. Publishing a menu requires each item to have a `listed`
  offer in the café sales channel and an `active` consumption plan.
- **Shop hours (Plan 102):** Stored in regional D1 (`shop_hours`, `shop_special_day`) via
  `areas/cafe/server/control/routes/shop-hours.ts`.
- **In-repo fetcher limits:** `services/message-link-fetch` (`crates/message-link-fetch`)
  is intentionally plain-HTTP, unauthenticated, no-JS, 5 MB max response and 10 s
  deadline. It cannot render JS-heavy storefronts or multi-page menus; the dedicated
  external scraper service handles extraction instead.

## Design

### 1. Scraper boundary (`ShopImportExtractV1`)

Platform talks to the dedicated scraper service through one authenticated adapter
(`areas/integrations/server/provider-adapters/shop-scraper.ts`), configured via
`SHOP_SCRAPER_BASE_URL` and `SHOP_SCRAPER_TOKEN` (Wrangler secrets).

```text
Portal (owner enters 1..3 URLs)
  ──► POST /v1/control/organisations/:id/onboarding/import
        ──► creates shop_import_job (status: extracting)
        ──► POST <scraper>/v1/jobs/shop-catalog  { jobId, urls, localeHint, callbackUrl }
                                │
                 (scraper crawls & extracts)
                                │
  ◄── signed callback POST /v1/webhooks/shop-scraper/import-ready  (or poll fallback)
        ──► validates ShopImportExtractV1 schema & hard bounds
        ──► stores normalized preview in R2, sets status: ready
```

Hard bounds enforced on `ShopImportExtractV1` (in `packages/contracts`):

| Field | Limit | Notes |
| --- | --- | --- |
| `urls` | 1 to 3 | Public HTTP(S) URLs only |
| `sections` | at most 20 | Ordered menu sections (`ja` / `en` titles) |
| `items` | at most 200 | Name, optional English/Japanese pair, section key, `amountMinor`, `currency`, `taxMode` (`included` \| `excluded` \| `unknown`), description (max 1,000 chars), option group keys, confidence flag |
| `optionGroups` | at most 20 | At most 12 options each (matches CAFE-01 / Plan 108) |
| `photos` | at most 3 per item | Source URL, source origin (`first_party` \| `third_party`), alt text |
| `shopHours` | 7 weekdays | Open/close slots compatible with Plan 102 `shop_hours` |
| `shopProfile` | 1 object | Display name, address, phone, public website URL |

### 2. Source coverage (owned by the scraper service)

Prioritized for Japan bakeries and cafés:

1. **First-party shop sites & Japan e-commerce:** BASE, STORES, Shopify, Wix, Squarespace
   and general bakery websites (structured `schema.org` JSON-LD + DOM extraction).
2. **Japan local discovery listings:** Tabelog (食べログ) menu/hours pages and Google Maps
   place listings.
3. **Delivery menus (Phase 3):** Uber Eats JP and Wolt storefronts.

When multiple URLs are supplied (for example, a BASE online shop for packaged gifts plus a
Tabelog link for café drinks and hours), the scraper returns items tagged with their
source URL and deduplicates obvious exact-name matches; the owner resolves any remaining
duplicates in the review sheet.

### 3. Normalization pass

- Deterministic parsers run first on structured data (Shopify/BASE/STORES JSON, JSON-LD,
  Tabelog menu tables).
- For unstructured HTML menus, a single bounded LLM normalization step maps raw text into
  `ShopImportExtractV1`, splitting prices (`¥480 (税込)` → `amountMinor: 480`,
  `taxMode: "included"`), grouping sections and extracting drink modifiers (e.g., Hot/Iced,
  Oat milk +¥100).
- Every field extracted by inference carries a `needsReview: true` flag so the Portal
  highlights uncertain prices, missing tax modes or guessed sections.

### 4. Storage (regional D1 + R2)

One table in regional D1, `shop_import_job` (patch script
`workers/platform/scripts/plan-120-shop-import-d1-patch.sql`):

| Column group | Columns |
| --- | --- |
| Identity | `job_id`, `organisation_id`, `created_by_user_id`, `created_at`, `updated_at`, `expires_at` |
| Input | `source_urls_json`, `locale_hint` |
| State | `status` (`extracting` \| `ready` \| `applying` \| `applied` \| `failed` \| `expired`), `error_code`, `error_detail` |
| Payload | `preview_r2_key`, `summary_json` (counts: sections, items, photos, warnings), `apply_result_json` |

- `purge-entries.ts` deletes `shop_import_job` rows and their R2 objects when an
  Organisation is purged.
- Preview payloads expire 7 days after creation.

### 5. Portal review and apply flow

Entry points:
1. **Onboarding step (`ORG-01`):** Right after Kiji Checkout is bound, the setup flow
   offers three choices: **Import from your website or menu link** (recommended), **Start
   with sample café**, or **Start empty**.
2. **Products & Menus pages:** An **Import menu** action for existing shops (owner or
   admin only).

Review sheet (built with `foundation/ui` `CrmTable` / `SheetGrid`, English and Japanese):
- **Shop profile & hours card:** Shows extracted name and weekly opening hours side by
  side with current Pantry values, with checkboxes to apply or skip.
- **Items table:** Editable cells for include checkbox, photo thumbnail (with rights
  checkbox), section, name (JA / EN), price (`¥`), tax-included toggle, description and
  option groups. Rows with `needsReview` or missing prices sort to the top with a warning
  pill.
- **Match handling (for existing shops):** If an extracted name matches an existing Kiji
  Checkout product, the row defaults to `Skip (already exists)` with an option to create
  as new.
- **Apply button:** **Import N items into shop**.

### 6. Idempotent apply pipeline

When the owner confirms the edited preview:

1. **Merchant readiness check:** Verify the Organisation has a bound Kiji Checkout
   merchant, default location, café sales channel and café storefront (creating the empty
   café baseline if the shop started empty).
2. **Catalog & stock plans:** For each selected item, run
   `commerce.publish-catalog-listing.v1` (Product + SellableVariant + `listed` Offer in
   the café channel) and create an active stock item + consumption plan (mode
   `untracked` or `direct` per owner choice) so the item is immediately sellable on the
   Register and Café Menu (CAFE-01).
3. **Photos (Phase 2):** For each approved photo, fetch bytes through the safe fetcher
   boundary, verify `MEDIA_CONTENT_TYPES` and `MEDIA_MAX_BYTES`, upload via
   `commerce.create-media.v1` and attach to the product. Failures on individual photos
   record a warning without aborting the product import.
4. **Menu draft & options:** Write the imported sections, item order, Plan 103
   translations and Plan 108 option groups into the Organisation's shared menu draft CRDT
   as one atomic update.
5. **Shop hours:** If approved, save weekly opening hours to `shop_hours` (Plan 102).
6. **Receipt & hand-off:** Record a mutation receipt, mark `shop_import_job` as `applied`,
   and show next actions: **Open Menus to publish**, **Open Products**, or **Open Costs &
   margins** (to add recipe ingredients).

### 7. Routes

| Route | Who |
| --- | --- |
| `POST /v1/control/organisations/:id/onboarding/import` | admin or owner |
| `GET /v1/control/organisations/:id/onboarding/import/:jobId` | admin or owner |
| `POST /v1/control/organisations/:id/onboarding/import/:jobId/apply` | admin or owner |
| `DELETE /v1/control/organisations/:id/onboarding/import/:jobId` | admin or owner |
| `POST /v1/webhooks/shop-scraper/import-ready` | scraper service (HMAC-signed) |

### 8. Sous Chef access

- `shop_import_read`: Read-only tool returning the latest preview summary and warnings
  (labeled `outside`-written per Plan 89).
- `shop_import_start`: Starts an extraction job from user-supplied URLs.
- Sous Chef never calls `apply` directly; applying a bulk catalog import stays an explicit
  Portal action by an owner or admin.

## Phases

1. **Core importer (text, prices, sections, hours).** Build the `ShopImportExtractV1`
   contract, HMAC webhook + poll fallback, `shop_import_job` table, scraper adapters for
   first-party sites (BASE, STORES, Shopify, general HTML) plus Tabelog and Google Maps,
   the Portal review table, and the idempotent apply path into Kiji Checkout + shared menu
   draft + `shop_hours`.
2. **Photos, options and bilingual menus.** Add safe photo ingestion with third-party
   rights confirmation, Plan 108 option group import, and Plan 103 Japanese/English
   translation import.
3. **Delivery menus and fallback inputs.** Add Uber Eats JP / Wolt extractors, menu PDF /
   photo upload fallback (for shops without a website), and incremental re-import ("import
   new seasonal items").

Each phase delivers standalone value.

## Proof

One E2E journey, `workers/platform/tests/e2e/shop-onboarding-import.test.ts`, running
against a fake scraper HTTP server:

- A staff operator or viewer cannot start or apply an import.
- Submitting a private/non-public URL is refused before calling the scraper.
- An invalid or unsigned scraper webhook is refused.
- A valid `ShopImportExtractV1` with 2 sections, 6 items (including 1 missing price and 1
  third-party photo), 1 option group and weekday hours lands in `ready` with `needsReview`
  flags preserved.
- Editing a price, unchecking 1 item and clicking Apply creates exactly 5 sellable
  products in Kiji Checkout, populates the shared menu draft and saves `shop_hours`.
- Replaying the same `apply` request returns the first receipt and creates zero duplicate
  products.
- Deleting/purging the Organisation removes the `shop_import_job` row and R2 preview.

## Not in this plan

- Importing historical orders, customer lists, gift cards or accounting balances.
- Continuous two-way sync with Shopify, BASE, STORES or Uber Eats (Kiji Checkout remains
  the single commerce authority per COM-01).
- Automatic scraping or importing of recipes and ingredient costs (handled separately by
  ingredient indicator pricing / Costs & margins).

## Decisions for the owner

- **D1. Should Apply publish the live café menu automatically, or stop at the menu draft?**
  Recommendation and default: **stop at the shared menu draft** and offer a one-click
  **Publish menu now** button after review. A newly imported menu often needs quick
  layout/photo tweaks before going live on `/menu/<shop>`.
- **D2. Default stock tracking mode for imported products?**
  Recommendation and default: `untracked` consumption plans by default (with a per-row
  toggle for `direct` counted stock). Most new shops want the Register and QR menu working
  immediately and add batch/ingredient recipes later in Kitchen.
- **D3. Third-party aggregator photos (Tabelog, Google Maps, delivery apps)?**
  Recommendation and default: show them in preview **unchecked by default** with a clear
  "I have rights to use these photos" checkbox; first-party website photos default to
  checked.
- **D4. Scraper transport: webhook callback or Platform polling?**
  Recommendation and default: **HMAC-signed webhook callback** from the scraper service
  with a manual/UI poll fallback (`GET` triggers a status check if still `extracting` after
  15 s). Zero idle alarms and instant UI completion.
- **D5. Tax mode when a Japan site omits 税込/税別?**
  Recommendation and default: assume **tax-included (`税込`)** per Japan's mandatory
  総支払額表示 (total price display) rule, and flag the row `needsReview` when no explicit
  tax marker was found.
