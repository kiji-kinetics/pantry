# Commerce Spec

Status (2026-10-23): first version. This spec is the contract for what
Commerce does and how its API behaves. Plan 76
and Plan 76A keep the history and
the reasons for each decision; this spec keeps the result.

## 1. How to use this spec

- Commerce is a headless commerce backend. Shopify's Admin and Storefront
  APIs are the reference product. Parity means that a merchant can do the
  same work. It does not mean the same API shapes, names or limits.
- Each section names the Shopify area that it covers, the records, the
  operations, the rules, the gaps and a status. Appendix A lists every HTTP
  route with its access and its section.
- A change in behavior changes this spec in the same commit as the code. A
  plan proposes the change; this spec states the result.
- `pnpm lint:commerce-spec` fails when the code has a route, a scope or an
  event kind that the appendices do not list, when the appendices list one
  that the code does not have, when a route's access differs, or when a
  journey that the spec names does not exist.
  `node scripts/check-commerce-spec.mjs --write` rewrites the appendices
  from the code. It keeps the section of each known entry. A new entry gets
  `?`, and the check fails until a person gives it a section.
- Status words:
  - **Built**: in the code and proven by an end-to-end journey.
  - **Partial**: built, with the gaps that the section lists.
  - **Planned**: accepted and not built; the section names the plan.
  - **Deferred**: the owner stopped the work. It starts again only on the
    owner's word.
  - **Not planned**: a non-goal (section 23).
- Release state (production or local dev) is not part of this spec. The
  plans record it.

## 2. Principles

These rules apply to every section.

Timestamp admission must return a refusal when UTC conversion exceeds the
supported date range. It must not stop the runtime. Commerce timestamp
validation uses `invalid_timestamp`; entity-plane cursor validation maps that
refusal to `invalid_date`.

1. **One writer for each merchant.** The records of a merchant live in one
   SQLite-backed Durable Object (`CommerceMerchantDO`). Only that object
   writes them, so two requests for one merchant never write at the same
   time.
2. **Commands, not field writes.** Every change is a typed command with
   the expected revision of each record that it changes (or the expected
   merchant revision). On an admin route that takes a command (Appendix A
   names its version), the body carries only the command's own fields. The
   path names the merchant and the other records, the `Idempotency-Key`
   header (1 to 255 characters) names the attempt, and the merchant's clock
   gives the time of the request. A body that names `schemaVersion`,
   `organisationId`, `idempotencyKey`, `actionNonce`, `requestedAt` or a
   path field is refused with 400 and that `field`; so is a missing key. A
   repeated command with the same key and the same body returns the first
   receipt, whatever the order of its fields; the same key with another
   body is refused with `idempotency_conflict`. Two merchants may use the
   same key. A command with a stale revision is refused with
   `stale_resource_revision` or `stale_merchant_revision`. A buyer
   command keeps its own version and idempotency key in the body (Plan 80
   D10); it names no owner and no time.
3. **One transaction.** A command commits the domain change, its signed
   receipt (`commerce.mutation-receipt.v2`) and its signed delivery
   (`commerce.commerce-delivery.v2`) in one SQLite transaction. Both name
   the merchant and the idempotency key, and no owner or action nonce
   (Plan 80 step 2). Receipts and deliveries of version 1, which also named
   the owner as `organisationId`, stay stored as they were signed, and every
   reader takes both versions
   (`src/commerce-authority/ledger.ts`). A refund reservation commits a
   delivery with no receipt; its resolution records the receipt.
4. **Money.** Amounts are integers in minor units with an ISO 4217 code
   (`CURRENCY_MINOR_UNITS` in `@kiji-kinetics/commerce-client`). A cart, a checkout and
   an order have one currency. A conversion uses a stored rate with its time
   and source.
5. **Accepted records do not change in place.** A placed order keeps its
   accepted snapshot. An edit, a later payment, a return or an exchange is
   an order change that points to it. A quote freezes titles, prices and
   revisions, so a catalog edit never changes an order.
6. **No personal data in events and receipts.** Events, receipts, webhook
   posts and logs carry identifiers and non-personal fields. Customer fields
   are sealed for each customer, and erasure deletes the key (section 16).
   Gift card codes are kept only as digests (section 17).
7. **Old data stays as it is.** A new feature applies to records made after
   it ships. Commerce does not convert old records. An old record that
   blocks a new path is refused with a clear error.
8. **Contracts first.** Record and command types live in
   `packages/commerce-contracts` (TypeBox schemas and their parsers)
   and `packages/commerce-client` (`@kiji-kinetics/commerce-client`, the
   parsers). There is no second hand-made copy.
9. **Boundary.** Commerce imports no Pantry package. Pantry reaches
   Commerce only through `@kiji-kinetics/commerce-contracts`, `@kiji-kinetics/commerce-client` or
   the built Worker. Commerce's source names Cloudflare runtime APIs only
   in its adapter files (`worker.ts`, `durable-object-database.ts`,
   `catalog-snapshots.ts`), so that another host stays possible. Both rules
   are checked by `pnpm lint:runtime-boundary`.
10. **Storage tiers.** The working set stays in the merchant's SQLite.
    Finished orders and old events move to R2 files that never change
    (section 19). Production storage is in Asia Pacific.
11. **Proof.** Each feature has one end-to-end journey in
    `services/commerce/tests/` on the real HTTP API and SQLite store, with
    fakes only for outside services. A journey writes a repeatable evidence
    file. New work adds journeys, not unit tests.
12. **Plugins.** Each built-in plugin keeps its code in
    `src/plugins/<plugin>/`, and other code reaches it only through its
    `index.ts` (section 21).
13. **State machines.** Every lifecycle (checkout profiles, discounts,
    checkouts, payment attempts, payments, disputes, orders,
    fulfillments, shipments, refund attempts, returns, customers, stored
    value accounts and webhook subscriptions) is data in the contracts
    (Appendix D). Every planner asks `commerceTransition` before it moves a
    record. A move that the machine forbids is refused with
    `invalid_transition`, which names the machine, the state and the event.
    Two answers differ: a buyer who enters an inactive discount code or a
    disabled gift card sees the same refusal as for a code that does not
    apply, and the checkout profile routes keep `invalid_lifecycle` with the
    state that the event needs.

## 3. Merchants, access and apps

Shopify: shops, Admin API access tokens, custom apps and access scopes.
Status: **Partial**.

Records: `merchant` (one for each Durable Object) and API credentials (app
installations, with secrets kept only as SHA-256 hashes). Refactor 19 step 8
removed the API keys, the MCP server and the sites of a storefront, which
served operators outside Kiji; schema 101 deleted their rows. The
operator sets a merchant's `externalReference` once, at provisioning
(`commerce.provision-merchant.v2`): its own name for the merchant's
owner, such as a Pantry organisation. Snapshots name the merchant only by
`merchantId`. A merchant id has 3 to 80 lowercase letters, digits, `_` or
`-`; the Worker routes no other id. The entity-plane routes are Pantry's own
integration routes: their `organisationId` is the merchant's external
reference.

- The operator token (`COMMERCE_SERVICE_TOKEN`) opens every route of every
  merchant. Only the operator token opens the `operator` routes:
  provisioning, the migration inventory, app installations, archive runs
  and the internal routes.
- An app installation token `uca_<id>_<secret>` opens the admin routes of
  its scopes on one merchant. The token is derived from the operator token,
  the app and the installation's external reference, so a new operator token
  stops every earlier app token at once. Pantry is an installed app. An
  install of an app that is installed changes its scopes and keeps its
  token. An install after a revoke makes a new credential with a random
  nonce in its token (`commerce.app-token.v2`), so the revoked token stays
  refused and only the install answer shows the new one. The operator reads
  the token of an active installation with `GET …/app-installations/:appId`
  and its `externalReference`; a revoked installation, or another reference,
  answers 404. Pantry reads it when its derived token is refused, so an
  operator's install after a revoke lets Pantry in again, and an uninstall
  keeps it out.
- Each installation has a state (machine `credential`, Appendix D):
  `active`, then `revoked`. `revokedBy` is `operator` or
  `merchant_closure`.
- Merchant closure: `POST …/closure` (operator) closes a merchant whose
  owner ended, such as an Organisation that Pantry purges. It revokes every
  credential, removes every outbound webhook subscription with its pending
  deliveries, removes the KOMOJU account, and revokes the Square
  connection at Square or, when Square cannot, forgets its tokens and
  locations. A closed merchant refuses a new app installation, webhook
  subscription or provider link with 409 `merchant_closed`. A repeated close
  answers the first closure.
- The merchant's object checks a credential in its own database, so a
  credential of merchant A never opens merchant B. Every secret compare runs
  in constant time.
- Every admin route needs one scope (Appendix A). Appendix B lists the
  scopes.

Rules:

1. An installation whose external reference is not the merchant's
   `externalReference` is refused.
2. A buyer route never takes an admin credential (section 7).

- Each receipt of version 2 names its `actor`: the operator or the app
  (`appId`). A receipt from before schema 101 can name an API key
  (`credentialId`). An app may add the person it acts for, as its own opaque
  reference of 1 to 200 characters, in the `Commerce-Actor` header; the
  operator token that sends it is refused with 400. Work that no request
  started (the alarm) names no actor.

Not planned: staff accounts with passwords (the operator keeps its members)
and a directory across merchants (the operator keeps its own map).

Proof: `api-access-journey.test.ts`,
`credential-lifecycle-journey.test.ts` (a revoked app token stays refused
after a reinstall, and a closed merchant refuses its installations and posts
no webhook), and on Platform
`tests/e2e/purged-organisation-commerce.test.ts` (a purge closes the
Organisation's merchant).

## 4. Locations, storefronts and checkout profiles

Shopify: locations, sales channels and publications, checkout settings, POS
locations. Status: **Partial**.

Records: `location`, `sales_channel`, `storefront`, `checkout_profile` with
its revisions and its activation on a storefront, the point-of-sale
configuration of a counter, and the shop location of a merchant.

- A storefront serves one sales channel and one fulfillment kind: pickup at
  a location with a ready lead time, or shipping from an origin location
  with a shipping profile.
- A checkout profile is a versioned set of policies: currency, buyer
  (`guest` or `guest_or_account`, the required contact and saved addresses),
  cart, pricing, fulfillment, tax, payment (a provider binding for each
  method, see section 12),
  after-sale (cancellation and refund policies and refund governance) and
  presentation. Staff edit a draft, publish it, and activate one published
  revision on a storefront.
- The presentation policy can hold the `design` of the checkout page: the
  accent, the corners, the font, the pictures of the order, the fill from
  the postal code, what an address problem does (`ignore`, `warn`, `block`),
  the track button, the field for a discount code and `gift` (`off`,
  `message` or `message_and_noshi`: what a buyer can add to a gift, section
  11 rule 10). A profile without it keeps the default design and
  its digest. An accent needs a contrast of 4.5:1 with white. A design that
  was stored before `discountCode` or `gift` existed reads with their
  defaults, `false` and `off`.
- Refund governance, in a checkout profile and in a counter policy, is
  `approval_required` only: every refund waits for a merchant approval.
  Schema 93 rewrote each stored `automatic_up_to` (a threshold under which a
  refund could run without approval) to `approval_required`.
- The first storefront of a merchant gets a template profile, published and
  activated by `system_storefront_template`. It routes `card` to the binding
  of a working account (a linked Square location or a KOMOJU account), or to
  `payment_binding_primary_online` when there is none yet.
- When a payment account links and is active (`link_square_account`,
  `link_komoju_account`), each storefront whose active profile the template
  published, and whose binding no working account charges, moves to a new
  template profile `checkout_profile_<storefront>_<binding>` on the linked
  binding, in one transaction. Only a route of a method that the linked
  account takes moves (Square: `card`; KOMOJU: its `methods`), and
  a profile of the old kind becomes a `card` route. A profile that staff
  published does not move.
- Publication and activation of a profile with `method_routes` check each
  route: its binding must charge now and take the route's method. A refusal
  answers 400 `invalid_profile` with the field
  `configuration.paymentPolicy.routes.<n>.paymentProviderBindingId`. A
  revision of the old kind has no routes, so this check does not apply.
- A point-of-sale configuration publishes a counter's terminal and payment
  binding for one location.
- A storefront's tax is a percentage or a provider quote.
  `update_storefront_tax` changes it and gives the storefront a new
  revision. A percentage is `added` on top of the subtotal (the default) or
  `included` in the listed prices, as Japan requires; then the buyer pays
  the subtotal and the tax is the part above the net amount, rounded half
  up. Only a pickup storefront takes an included percentage. Its quotes and
  orders carry `taxIncluded: true`: their total is the subtotal with duty
  and shipping, and each line still records its share of the tax. A refund
  of such an order returns line amounts only; tax named on top is refused
  (`refund.relationships`), because the line amounts hold it.
- A storefront may hold one shop name, such as `nuki`, which a shop site
  serves at `nuki.menu.<domain>` (Plan 40B phase 2).
  `set_storefront_shop_name` takes a name; `read_storefront_shop_name`
  reads the current name and the earlier ones. `GET
/v1/public/shop-names/:name` answers the merchant and storefront of a
  name without a session, or 404 when no shop holds it.
- Only Kiji's own pages (`KIJI_SITE_ORIGINS`) may embed the payment frame
  of a storefront and send buyer requests from a browser. Refactor 19 step 8
  removed the sites that a storefront listed for other pages (Plan 98);
  schema 101 dropped their table.
- The checkout origin (`CHECKOUT_ORIGIN`, `https://checkout.kiji.sh`) serves
  the payment frame and nothing else of the engine but the buyer routes:
  `/frame/:merchantId/:storefrontId/` and its `return` page, the frame's
  script `/assets/checkout-frame.js` (the asset that `packages/checkout`
  builds) and the theme of KOMOJU's card fields
  (`/assets/komoju-theme.css?accent&radius&font`, with safe values only). The
  frame's document has a strict Content-Security-Policy: scripts of the
  checkout origin and KOMOJU Fields, calls to the engine and KOMOJU, and
  `frame-ancestors` with Kiji's own pages, read for each document
  (`packages/checkout/src/frame-origin.ts`).
- Shop location (Plan 170 phase 4). A merchant is one shop, and it can say
  where a buyer picks an order up: one record beside the others (table
  `shop_location`; schema 108), `commerce.shop-location.v1` with `revision`,
  `updatedAt` and `location`. A location is `address`, the text that the shop
  writes for buyers, and `position`: null, or a `latitude` and a `longitude`.
  The page of a pickup shows the address, and its map searches for the
  address; a shop gives a position only when the map puts the pin in the
  wrong place, and then the map shows the position. `read_shop_location`
  reads the record: revision 0 and `location: null` for a shop that never
  gave one. `set_shop_location` (`PUT`, with `expectedRevision` and
  `location`) replaces it, and `location: null` removes it; rules 7 to 9
  apply. The location is public data of the shop. It is in no quote, no
  price, no order and no event: a buyer's page reads the location that the
  shop has now (sections 7 and 13). The record is not a `location` resource,
  which names a place of stock and of fulfillment. A merchant closure
  (section 3) removes the location, and a closed merchant refuses a new one
  with 409 `merchant_closed`.

Rules:

1. A published profile revision never changes. A change is a new revision.
2. A buyer session pins the storefront revision and the profile revision. A
   session made before a storefront change is refused.
3. A shop name has 3 to 30 lowercase letters, digits and single hyphens. It
   starts with a letter and ends with a letter or a digit. Names of the
   services themselves, such as `www`, `api` and `menu`, and the folders of the
   order page site, `assets`, `products` and `health`, are reserved.
4. One object holds each name, so one name has one storefront. A name never
   leaves its storefront: after a change, an earlier name opens the same
   storefront with `current: false` and names the current one, so a printed
   QR code never opens another shop. A storefront holds at most five names
   in all; taking an earlier name again does not count.
5. A refused name is an answer, not an error: the change answers 200 with
   `outcome: "refused"` and the reason `invalid`, `reserved`, `taken` or
   `limit`.

6. A buyer request that names a page is answered only for the engine's own
   host or a page of Kiji: the page in `Origin`, and the page that embeds the
   frame in `x-kiji-checkout-parent`. Any other page gets 403
   `site_origin_refused`. Only a page of Kiji can read the answer in a
   browser (CORS), and the preflight allows the buyer routes only.
   A request with neither header, such as one of a merchant's server, has no
   page. The merchant's own object makes this check, so also a refused request
   of another page is a request of that object. A product image has no session, and any page may show it.
7. The engine stores one form of a shop location. The `address` is in NFC,
   with `\n` for each line end, no space at the end of a line and none
   around the text; it has 1 to 200 characters (Unicode code points) on at
   most 4 lines, and no control character. A `position` has both numbers:
   a latitude from -90 to 90 and a longitude from -180 to 180, each rounded
   to 6 decimal places. A body with no `position` means `position: null`.
8. A location of the wrong form is refused with 400 `shop_location_invalid`,
   and nothing is stored. The answer names the first wrong `field`:
   `address`, `position`, `position.latitude` or `position.longitude`; a key
   that a location does not have, such as `phone` or `position.altitude`;
   or `expectedRevision`, `location` or `body` for the body itself. It also
   gives a `reason`: `invalid`, `empty`, `too_long`, `too_many_lines`,
   `control_character`, `out_of_range` or `unknown_field`.
9. A change names the revision that it read. The same location again writes
   nothing and answers `set` with the record as it stands. Another location
   at an older revision answers 200 with `outcome: "stale"` and
   `actualRevision`, as a stale order-ahead policy does (section 11 rule 7).
   A removed location keeps its row, so its revision still counts up.

Gaps (Planned): more than one fulfillment kind for each storefront; a
shop's own domain for its shop name; giving a name back so another shop may
take it.

Proof: `checkout-profile-http.test.ts`,
`included-tax-journey.test.ts`, `template-payment-follow-journey.test.ts`,
`komoju-routing-journey.test.ts`, `checkout-origin-journey.test.ts`,
`shop-location-journey.test.ts`.

## 5. Catalog: products, variants, offers and media

Shopify: products, variants, options, media, prices and compare-at prices,
publications, bulk editing. Status: **Partial**.

Records:

- `product`: title, description, handle (unique in the merchant), product
  type, vendor, tags and status `draft`, `active` or `archived`.
- `sellable_variant`: SKU (unique in the merchant), title, options (name and
  value pairs), media, barcode and status `active` or `archived`. Its
  shipping specification (weight, dimensions and customs facts) has its own
  revision.
- `offer`: one price and an optional compare-at price for a variant on one
  sales channel, with lifecycle `prepared`, `listed` or `archived`. An
  optional price policy caps automatic price changes.
- `media`: an image (JPEG, PNG, WebP, AVIF or GIF, checked by its first
  bytes, at most 20 MB) kept in R2 under its SHA-256, with alt text. A
  product keeps an ordered media list; each item is for every variant or for
  some.

Operations: `prepare_catalog_listing` makes a product, a variant and an offer
in one command; `place_channel_listing` and `publish_catalog_listing` list
it; `update_product`, `update_variant` and `update_offer` change fields, and
fields that a command omits stay as they are; `adjust_offer_price` changes a
listed price within the price policy; `delete_product` removes a product that
was never sold; media upload, create, update, delete and `set_product_media`.
The merchant's own app reads one library image's bytes with
`read_media_content` (`catalog:read`, never cached); the public storefront
route still serves only the images that its catalog shows.

Rules:

1. Only an active product with a listed offer appears in a storefront.
2. A variant that was sold is archived, never deleted. An image that is
   still on a product cannot be deleted.
3. A catalog edit never changes a placed order. A quoted checkout whose
   offer revision changed must be refreshed before payment
   (`checkout_refresh_required`).
4. A cart line keeps its variant and shows the current price at the next
   read. `delete_product` removes the lines of its variants from every cart.
5. The entity plane shows an offer's `price` (amount and currency). An offer
   with a price policy also shows `price_policy` (`enabled` or `disabled`)
   and `price_policy_revision`; an enabled policy adds `price_minimum` and
   `price_maximum`, the range that it allows now. An `adjust_offer_price`
   command binds the offer revision and the policy revision that a read
   shows; a stale one is refused with `stale_resource_revision` (kind
   `offer` or `offer_price_policy`). An offer write, a price change and a policy change update these
   values in the same commit.

6. `delete_product` removes the product, its variants, offers, price policies,
   consumption plans, shipping specifications, sold-out marks, collection
   memberships and media links in one transaction. A finished good that no
   other product consumes becomes `inactive`, and its stock ledger stays. The
   image stays in the media library. The command is refused with
   `product_delete_refused` and a reason: `sold` for any line of a live order,
   also a cancelled one, or of an accepted checkout, which stays after its order
   moves to the archive; `on_menu` for an active entry of a published menu;
   `open_checkout` for a payment that is pending or a quote that has not
   expired; `reserved_stock` for a held or allocated quantity of a finished good
   that it retires; `price_list` for a market price list; `discount` for a
   discount rule;
   `linked_record` for an active list entry or relationship. Archive is the end
   for a product with a refusal.

Gaps (Planned): a `sold` check of the lines that an order edit added to an
order that has since moved to the archive, because no live record keeps them;
product-level option records; commands to add and archive a variant;
`bulk_update_catalog`; image sizes from Cloudflare Images; video and 3D
models; catalog command schemas in the contracts.

Proof: `catalog-editing-journey.test.ts`, `media-journey.test.ts`.

## 6. Collections

Shopify: manual and automated collections. Status: **Partial**.

Records: `collection` (handle, title, description, one sales channel, sort
order manual, title, price up, price down or newest, and status) and its
stored members.

- A manual collection keeps a staff order. An automated collection keeps a
  rule that matches all or any of tag, product type, vendor, title text and
  price on its channel.
- Every command that writes products, variants or offers recomputes the
  automated members in its own transaction, so the edit and the member
  change share one receipt.
- Buyers list the collections of a storefront and read one by handle in
  pages, with tag, price and availability filters. A product that is not
  active or not on sale stays a member but is not shown.

Gaps (Planned): images; more than one channel; a
`collection.membership_changed` event; the cost of recomputing every
automated collection on each catalog write for large catalogs.

Proof: `collection-journey.test.ts`.

## 7. Storefront reads and buyer sessions

Shopify: the Storefront API catalog queries, search and buyer identity.
Status: **Built**.

- A buyer session is a signed token for one storefront revision and its
  checkout profile, as a `guest` or an `identified_customer` (section 16). It
  lasts 30 minutes.
- The Worker answers catalog reads, catalog searches and guest sessions from
  a snapshot of the storefront that the merchant's object builds. The Cache
  API keeps the snapshot for 2 seconds (`src/catalog-snapshots.ts`). The
  Worker checks the session token itself. A token that the snapshot cannot
  confirm (a customer session, another storefront revision, an expired or a
  forged token) goes to the merchant's object, which decides.
- A snapshot can show an item as available for up to 2 seconds after it
  sold out. The cart or the checkout refuses it, so a snapshot never
  oversells.
- Search: every term must match. A term in the title counts most, then the
  variant title, then the SKU, handle and options, then the description.
  Available listings come first. Text is compared in NFKC form, in lower
  case, with katakana as hiragana. A search gives 20 results by default and
  50 at most.
- The Worker serves an image without a session only while the storefront's
  catalog shows it, with an ETag and a one-hour cache.
- The catalog of a pickup storefront carries `shopHours`, the shop's opening
  hours from the shop's today on, when the shop set them and its food
  service plugin runs (section 21). An older client that reads the catalog
  as a closed object refuses the field, so a storefront page that reads it
  deploys before a shop sets its hours.
- The catalog of a pickup storefront carries `shopLocation`, the location of
  the shop (section 4), from the time that the shop gives one, and with it
  `shopMapKey` when the engine has a key. The key is the Google Maps Embed
  API key of the platform, which Google makes for a browser and which its
  owner limits to Kiji's pages: the page draws the map of the location with
  it. The engine reads it from the optional Worker variable
  `GOOGLE_MAPS_EMBED_KEY`, without the white space at its ends. With no
  variable, or an empty one, no answer has `shopMapKey`, and the page shows
  the address with no map. The key is in these two fields of a buyer's
  answer only (here and in the order view, section 13): in no log, no admin
  read and no error. A shop with no location, and the catalog of a shipping
  storefront, have neither field. As for `shopHours`, an older client
  refuses the fields, so a storefront page that reads them deploys before a
  shop gives its location. The Worker's snapshot shows a new location after
  at most 2 seconds.

Proof: `flash-sale-journey.test.ts` (in workerd), `catalog-search-journey.test.ts`,
`shop-location-journey.test.ts` (the second journey runs in workerd with the
variable set).

## 8. Inventory

Shopify: inventory items, inventory levels at locations, adjustments and
transfers. Status: **Partial**.

Records: `inventory_item` (merchant code, base unit, category, aggregate or
lot tracking), `inventory_position` (one item at one location, with on hand,
allocated and available), a ledger of stock movements, lots with expiry, and
`inventory_allocation` (stock held for a checkout line, then for an order
line).

Operations: create an item, open a position, receive stock (with an
optional purchase link), reconcile a count, and read the stock snapshot.

Rules:

1. Available stock never goes below zero. A quoted checkout holds its
   stock, a placed order keeps it allocated, and fulfillment consumes it.
2. The merchant's alarm expires a quoted online checkout whose quote has
   lapsed and that has no payment under way. Its stock comes back, and the
   feed shows `checkout.expired`.
3. A restocked return is a stock receipt that names the return.
4. A menu, a catalog listing, a checkout and an order edit count only the
   stock that a sale can consume: for a lot-tracked item, the unexpired lots
   less the stock already allocated. A lot that expires after a sale holds
   that order's preparation until a fresh lot arrives, or until staff cancel
   the order (section 15).
5. The merchant's alarm runs a `lot_expiry` pass when a lot's expiry passes.
   It writes each lapsed lot off with the reconcile command that staff send:
   one `waste` decrease for the lot (`lot_expiry_<lotId>_<lotRevision>`), so
   on hand drops and the feed shows `inventory.updated`. The lot moves to
   `expired`. On hand never drops below the stock that open allocations
   hold, so the pass writes off only the free part of a position; the rest
   goes in the pass after an allocation ends or fresh stock arrives. A count
   or an adjustment of a lot past its expiry also moves it to `expired`.
   Schema 90 adds the `stock_lot_expiry` index that the pass reads.
6. Each allocation moves through the `inventory_allocation` machine, and its
   one writer checks the move and the revision that the commit read. A
   refreshed quote keeps the holds of the lines it keeps (`refresh`) and
   releases the others. Each lot moves through the `stock_lot` machine.

Gaps (Planned): transfers between locations; a return disposition stock
movement.

Proof: `lapsed-hold-journey.test.ts`, `purchasing-replenishment.test.ts`,
`expired-lot-journey.test.ts` (a lapsed lot written off as waste; a paid
made-to-order latte whose lot lapsed, cancelled and refunded).

## 9. Markets and currencies

Shopify: Markets. Status: **Partial** (pickup and shipping checkouts).

Records: `market`, with countries, a currency, its storefronts and a price
mode: a fixed price list, or the shop price times a rate that the merchant
sets (kept with its time and source), rounded half up to an increment.

Rules:

1. A buyer checkout names its market. The quote is in the market currency
   and keeps the market revision, the rate and the shop subtotal. An open
   checkout keeps the rate that it quoted.
2. Refunds are in the order currency.
3. KOMOJU and Square take only the account currency and refuse another
   before any payment. Since Stripe went (Refactor 19), no binding charges a
   market currency other than the shop's: a buyer can quote in it, and pays
   in it only when an account of that currency is linked.
4. A shipping checkout takes a market with a converted rate (`marketId` on
   `create-buyer-shipping-checkout.v1`); a price list is refused
   (`checkout.market`), because the carrier, tax and duty quote in the
   shop currency. The quote's lines, tax, duty and shipping are each the
   shop amount converted at the rate and rounded; the totals add up the
   converted amounts. The carrier, tax and duty quotes stay in the shop
   currency, and the buyer's quote names the market (`market`: id,
   currency, shop currency, rate, rounding increment), so a reader can
   convert each quote and match it with its total. The stored market keeps
   the rounding increment. The shipping quote sees shop amounts.

Gaps (Planned): edits and balances in a market; prices that include tax in a market currency; a market from the buyer's country; reports
in the shop currency; fixed-amount discounts in a market currency.

Proof: `market-journey.test.ts`, `market-shipping-journey.test.ts`.

## 10. Discounts

Shopify: discounts (amount off products, amount off order, buy X get Y,
free shipping). Status: **Partial** (pickup and shipping checkouts).

Records: `discount` (title; method `code` with its codes or `automatic`;
rule `amount_off_products` or `amount_off_order` with a percentage or a
fixed amount, or `free_shipping` with the countries that it ships to;
conditions: minimum subtotal, start and end, a total use
limit and one use for each customer; status `active` or `inactive`) and its
redemptions.

Rules:

1. A discount is published as created. It can only be turned off.
2. Codes match in any case. Each code is unique in the merchant.
3. Product discounts apply first, then order discounts on what is left.
   Each discount spreads over its lines in whole minor units, with the
   remainders in a fixed order, so the same cart always gives the same
   result. Tax is computed on the discounted amounts. At a shipping
   checkout the discounted lines go to the shipping quote, so tax and duty
   are on what the buyer pays.
4. A checkout holds its uses until it is paid or its quote expires;
   placement redeems them. Because the merchant has one writer, two buyers
   cannot pass a use limit together.
5. An order line keeps its discount, so a refund of the line is capped at
   the discounted amount.
6. Free shipping applies only when the order ships to one of its countries. A
   code for it is refused at a pickup, at the counter and for another country
   with `discount.code.conditions`. The buyer pays 0 for the carrier rate, so
   tax is on the lines only. The quote keeps the carrier's price as
   `waivedShipping` (shop currency), which is also the amount of the use. One
   free shipping applies to an order, the buyer's code first.
7. One use for each customer counts a guest by email. The checkout of a new
   guest makes the customer, and the held uses then belong to that customer,
   so a second open checkout of the same guest is refused.

8. A refresh of a quote can name its codes (`discountCodes`): they replace
   the codes that the quote holds, and an empty list removes them. A refresh
   that names none keeps them. A refused code leaves the quote as it was.

Gaps (Planned): buy X get Y; order edits through the
evaluator; collection and customer scopes; combination classes. A
counter sale takes discount codes (`discountCodes`) and holds their uses
like an online checkout.

Proof: `discount-journey.test.ts`, `free-shipping-journey.test.ts`,
`shipping-tenders-journey.test.ts`.

## 11. Carts and checkout

Shopify: carts, checkout and POS checkout. Status:
**Partial**.

Records: `cart` (lines, `active` or `submitted`), `checkout` (lifecycle
`quoted`, `payment_pending`, `accepted` or `expired`) with its quote
snapshot (lines with frozen titles, prices and revisions; totals;
fulfillment; expiry; an optional market, stored value and gift), and counter
sales.

Checkout kinds:

- Online pickup: a buyer's cart for a pickup storefront, or a pickup
  checkout that staff make.
- Online shipping: the buyer validates an address (or names a saved one);
  Commerce quotes the carrier rate, tax and duty and keeps each quote
  attempt.
- Balance: a checkout with one `order_balance` line pays the outstanding
  balance of an order (section 13).
- In person: a counter checkout paid on a Square Terminal.

The address check: for Japan the engine compares the postal code with the
prefecture, the city and the town, from Japan Post's public list, which the
Worker keeps in its assets. It compares names without their way of writing
(wide digits, ケ and ヶ, 大字, kanji numbers). A small error answers
`correction_required` with the corrected address. A code that the list does
not have, or the code of another place, answers `correction_required` with
the entered address: a problem, and no correction. An address in Latin
letters has no town check. The buyer can keep the entered address
(`accepted_as_entered`), so the check warns and stops no order. When the
active profile's design has `addressProblem: "block"`, the engine refuses to
keep an address with a problem. A saved
address that needs a correction is typed again. No address goes to an
outside service. `GET …/postal-codes/:postalCode` gives the places of a
code, with no session and from no merchant object.

Rules:

1. A quote expires after the storefront's quote time. Payment starts only
   before expiry. A refresh makes a new quote revision and keeps the held
   discount codes and stored value.
2. A quote holds stock, discount uses and stored value. An expired checkout
   releases them. A `payment_pending` checkout keeps them until its payment
   attempt resolves, also after the quote expires: a konbini voucher or a bank
   transfer can wait until the provider's deadline (section 12).
3. A payment provider collects the quote total less stored value
   (`amountDue` in `src/commerce-authority/checkout-shared.ts`).
4. A buyer route accepts only the buyer session that made the cart or the
   checkout.
5. Pickup, shipping and counter checkouts run the same stages in
   the same order (`src/commerce-authority/checkout-pipeline.ts`): the
   lines and their prices, discounts, tax (and for shipping the carrier
   rate and duty), the total, and stored value against the total. Each
   stage returns its part of the quote and the holds that it takes. A
   counter sale runs the lines,
   discount and tax stages, so discount codes apply at the counter; it
   takes no stored value.
6. A pickup is ready after the storefront's lead time, or at the time that
   the buyer chooses (`pickupAt`): at least the lead time after the request
   and at most 60 days ahead, else `checkout.pickupAt` is refused. A
   refresh keeps a chosen time and checks it again. A refresh can name a
   new time (`pickupAt`), or `null` for as soon as possible.
7. Order ahead (Plan 104). A pickup storefront has one policy beside its
   record (table `storefront_pickup_ahead`; schema 96), so a change ends no
   buyer session: `state` (`off` or `on`), `daysAhead` (0 to 14),
   `slotMinutes` (5, 10, 15, 20, 30 or 60), `slotCapacity` (1 to 500 orders,
   or no limit), `cutoff` (a time of the day, or none) and `pausedUntil`.
   `set_storefront_pickup_ahead` replaces it at the revision that was read
   (a stale revision answers `stale`; a body of the wrong form, or a
   storefront that ships, gets 400 `pickup_ahead_invalid`), and
   `read_storefront_pickup_ahead` reads it. A storefront that never set one
   has `state: off` at revision 0. With `off`, rule 6 is the only rule. With
   `on`, a chosen time must also be: on a day from today to `daysAhead` on
   the shop's clock; before the `cutoff` of today when the day is tomorrow;
   inside a slot of the serving hours of a menu of the storefront (the
   `schedule` of a published menu of its sales channel and location; the
   first such menu gives the shop its time zone); and in a slot that has
   fewer open pickup orders with a chosen time than `slotCapacity`. A full
   slot refuses `checkout.pickupFull`; each other case, a pause and a shop
   with no serving hours refuse `checkout.pickupAt`. A slot starts at the
   start of the serving hours and repeats every `slotMinutes`. For a chosen
   time, the menu hours and the sold-out mark of each line are checked at
   that time, not at the time of the order; the stock is still held now.
   `read_buyer_pickup_times` gives a buyer session the offered days, each
   with its slots (`open` or `full`), and `state`: `off`, `paused`,
   `unscheduled` (no menu has serving hours) or `open`. With `on`, the buyer
   catalog keeps a menu that does not serve now, with `serving: "later"`.
   The count takes placed orders, so two buyers who pay at the same moment
   can pass the capacity by one. Proof: `order-ahead-journey.test.ts`.
8. A buyer's new pickup checkout outside the shop's opening hours is
   refused with `shop_closed`, which names the next opening on the shop's
   clock after the chosen pickup time (rule 7), or after now for a pickup as
   soon as possible, or null when the shop opens in none of the next 60 days (section
   21). A repeat of a checkout that the shop took while it was open answers
   as before. A staff pickup checkout and a shipping checkout are not
   refused, and a shop with no hours takes every pickup.
9. Delivery dates (Plan 190). A shipping storefront has one policy beside its
   record (table `storefront_delivery_schedule`; schema 107): `state` (`off`
   or `on`), `preparationDays` (0 to 14, default 1), `cutoff` (a time of the
   day, default 12:00, or none), `shipWeekdays` (0 is Monday; null is each day
   that the shop is open), `daysAhead` (1 to 60, default 30),
   `shipDayCapacity` (1 to 500 orders, or no limit) and `timeSlots`.
   `set_storefront_delivery_schedule` replaces it as rule 7 does (400
   `delivery_schedule_invalid`), and `read_storefront_delivery_schedule`
   reads it. With `off`, a checkout has no ship day and a date is refused.
   - The first ship day: today on the shop's clock, plus one day at or after
     the `cutoff`, plus the preparation days, then the next day that the shop
     ships. A special day that closes the shop (section 21) ships nothing.
     `shipWeekdays` replaces the weekly closing days. The clock is the time
     zone of the shop hours, or of the carriers when no hours are set.
   - A checkout with no date ships on the first ship day with a free place.
     Its `estimatedDelivery` counts from that day.
   - A checkout can name `delivery` (`date`, and `slot` or null). The parcel
     ships the carrier's longest transit before the date, or on the last ship
     day before that. The date must be within `daysAhead`, its ship day must
     not be before the first one, and the carrier must hold the parcel that
     long (Yamato: 7 days after the ship day). Else `checkout.deliveryDate` is
     refused; a slot that the service does not have, `checkout.deliverySlot`;
     a full ship day, `checkout.deliveryFull`. Only the services inside Japan
     take a date. `estimatedDelivery` is then that day.
   - The shipping quote keeps `deliveryPlan` (`shipOn`, `date`, `slot`), so the
     quote digest covers it and the order, its fulfillment and the buyer's
     order read have it. `expectedBy` is the end of the chosen date. A refresh
     keeps a chosen date and checks it again; it can name a new date, or null
     for as soon as possible. The plan is checked at the quote: a payment that
     takes longer does not move the ship day.
   - The order has the attributes `ship_on`, `delivery_date` and
     `delivery_slot` (the hours, such as `14-16`) in the entity plane. A label purchase gives the carrier
     the chosen date and slot (`requestedDelivery`).
   - `read_buyer_delivery_dates` (`countryCode`, `serviceCode`) gives a buyer
     session `soonest`, the slots and the days (`open` or `full`), and
     `state`: `off`, `no_dates` or `open`. The capacity counts placed orders
     that are not cancelled, so two buyers who pay at the same moment can pass
     it by one. Proof: `delivery-date-journey.test.ts`.
10. Gifts (Plan 190). A buyer's pickup or shipping checkout can name
    `orderDetails.gift`: `message`, the text of a card or null, and `noshi`,
    null or `omotegaki` (the words above the bow: `plain`, `orei`, `oiwai`,
    `uchiiwai`, `ochugen`, `oseibo`, `onenga` or `soshina`) with `name`, a
    text or null. Both null is a gift with wrapping only. No `gift` is an
    order that is not a gift. A staff checkout, a counter sale and a balance
    checkout take no gift.
    - The text. The engine keeps the message and the name as NFC text with
      `\n` for each line end, with no space at the end of a line and none
      around the text; an empty text becomes null
      (`normalizeOrderGift` in `records/order-details.ts`, which a page calls
      too). A message has at most 200 characters (code points) and 8 lines; a
      name at most 20 characters on one line. A longer text, a control
      character other than the line end, an unknown `omotegaki` or an unknown
      field is refused with 400, as each command of the wrong form. Both
      texts are text that the buyer wrote: a reader treats them as data.
    - The offer. The `gift` field of the checkout design of the session's
      profile says what the shop takes: `off` refuses each gift and `message`
      refuses a gift with a `noshi`, both with `checkout.gift`. The default
      is `off`.
    - The quote keeps `orderDetails`, so the quote digest covers it, and the
      buyer's quoted checkout, payment result and order read have it. A
      refresh keeps it and checks the offer again. It can name another
      `orderDetails`, or null for an order that is not a gift; the digest of
      the refresh request covers the change. Placement copies it to the order
      (section 13).
    - A parcel gets the noshi under the wrapping (内のし) and a pickup on it
      (外のし); `noshiPlacement` gives the rule, and no record stores it. A
      gift and a noshi are free.
      Proof: `gift-journey.test.ts`.

Gaps (Planned): stored value at the counter; a buy-now checkout with its lines inline (one request
instead of two), when a production sale keeps the merchant's object busy
more than half the time (Plan 76 phase 7 decision).

Proof: `checkout-persistence.test.ts`,
`plan33-core-acceptance.test.ts`, `flash-sale-journey.test.ts`,
`lapsed-hold-journey.test.ts`, `shipping-tenders-journey.test.ts`,
`order-ahead-journey.test.ts` (chosen pickup times),
`delivery-date-journey.test.ts` (chosen delivery dates),
`gift-journey.test.ts` (gifts),
`shop-hours-journey.test.ts` (opening hours).

## 12. Payments

Shopify: Shopify Payments, payment apps and disputes. Status: **Partial**.

- A checkout profile's payment policy names provider bindings:
  `square_online`, `komoju_online` or `gmo_pg_online` online, and `square_terminal` or `gmo_stera` (`lan_gateway` via the shop
  gateway) in person. Since Plan 98 Slice 3 the policy is
  `{kind: "method_routes", routes: [{method, paymentProviderBindingId}]}`:
  each method has at most one route, so a card can go to Square and konbini
  to KOMOJU in one checkout. The template and the Portal write only this
  kind. A published revision never changes, so the engine still reads the old
  kind `{kind: "external_provider", paymentProviderBindingId}`, which sends
  every method to its one binding.
- The buyer's payment session takes the binding of its method's route. A
  method with no route is refused before any provider call
  (`resource_relationship_invalid`, `buyerCheckout.paymentMethod`), as is a
  method that the routed binding does not take.
- The buyer's checkout read (`GET …/checkouts/:checkoutId`,
  `commerce.buyer-checkout-recovery.v1`) has `paymentMethods`: each method
  that the profile routes to a binding that charges now and takes it, in the
  order of the method list. A method that waits for the buyer is left out
  when it cannot be due before the pickup. The storefront draws its method
  list from it.
- Online methods (Plan 98): `card`, `konbini`, `bank_transfer`, `pay_easy`,
  `paypay`, `rakuten_pay`, `merpay`, `au_pay`, `d_barai` and `paidy`. The
  buyer's payment session (`commerce.create-buyer-payment-session.v1`) names
  a `method` (default `card`) and, for some methods, a `payer` (family and
  given name, their kana, email, phone, `konbiniStore`). A Square binding
  takes `card` only; a `komoju_online` binding lists its `methods`.
  The attempt keeps the method, so the same idempotency key with another
  method is an idempotency conflict. Commerce passes the payer to the
  provider on the first start and stores none of it. Before any provider
  call, a first start is refused when the binding does not take the method
  (`buyerCheckout.paymentMethod`), when the method waits for the buyer and the
  pickup is ready before the end of tomorrow in Japan
  (`buyerCheckout.paymentMethod.pickupTooSoon`),
  or when a payer field that the method needs is missing
  (`invalid_command`, `payer.<field>`). Each refusal leaves the checkout
  quoted, so the buyer can pay another way.
- A reload of the payment session for an open attempt (`pending`,
  `processing` or `indeterminate`) asks the gateway again. The gateway reads
  the payment that it made and makes no second one.
- KOMOJU runs inside Commerce with the merchant's own account (Plan 98
  Slice 2). `PUT …/payment-accounts/komoju` (`settings:write`) takes
  `{paymentProviderBindingId, publishableKey, secretKey, webhookSecret,
methods, offlinePaymentDays?}` (1 to 30 days, default 3). It refuses keys in
  the wrong fields, a live key with a test key and a method that KOMOJU does
  not run. KOMOJU has no restricted key, so Commerce seals the secret key and
  the webhook secret with the merchant key of the customer vault, uses them
  only in the KOMOJU gateway and never answers or logs them. The answer, and
  each KOMOJU row of `GET …/payment-accounts`, holds the account in `JP` and
  `JPY`, its methods and the `webhookUrl`
  (`…/v1/providers/komoju/webhooks/<merchant>/<binding>`) that the merchant
  enters in KOMOJU's dashboard. A card pays in a KOMOJU session
  (`embedded_public_session` with `{provider: "komoju_online",
publishableKey, sessionId}`); every other method is a KOMOJU payment that
  Commerce makes on the server, with `tax: 0` and the attempt id as
  `external_order_num`. A konbini or Pay-easy payment answers a `voucher`
  (`payBy`, KOMOJU's instructions page, and the store codes; a 7-Eleven
  voucher has no codes, as KOMOJU asks), a bank transfer answers
  `bank_details`, and an app wallet or Paidy answers `hosted_redirect`. Each
  attempt keeps one `komoju_payment` row, written before the first call.
  When a start's answer was lost, the gateway finds the payment by
  `external_order_num` before it makes anything again, because KOMOJU keeps
  an idempotency key for 24 hours only.
- Payments that wait. A konbini voucher, a bank transfer and Pay-easy wait in
  KOMOJU's `authorized` state: the attempt is `processing`
  (`awaiting_buyer_payment`) with `reconcileAfter` one hour after KOMOJU's
  deadline. The deadline is the smaller of the account's
  `offlinePaymentDays` and the whole days from the end of today in Japan to
  the pickup's `readyAt`. KOMOJU can end a voucher at the end of a day in
  Japan, so a placed order never promises a time that has passed. A capture
  is taken whenever the money arrives, also before `reconcileAfter`. KOMOJU's
  `expired` and `cancelled` decline the attempt (`payment_expired`,
  `payment_cancelled`), and a voucher still unpaid an hour after its deadline
  is declined as `payment_expired`. An app wallet in `pending` waits as
  `payment_authentication_required`, so the one-hour rule below ends an
  abandoned approval. A failed card in a session is `payment_method_required`.
  The paid amount is KOMOJU's `total` less its
  `payment_method_fee`. No new alarm, cron or poll: a waiting voucher costs
  one read when its quote expires and one at its deadline.
- KOMOJU's webhook (`POST /v1/providers/komoju/webhooks/:merchantId/:bindingId`,
  outside the route table) is only a prompt. The Worker forwards the raw body
  and `x-komoju-signature` to the merchant's object
  (`receive_komoju_webhook`). The object checks the HMAC-SHA256 signature
  with that binding's webhook secret (timing-safe) and answers 400 to a bad
  one. KOMOJU signs no time, so a `payment.*` event only settles the attempt
  that `data.external_order_num` names and that this binding made, and the
  settlement reads the payment from KOMOJU first. A `chargeback_request.*`
  event records a dispute (Slice 3): the object reads the payment that
  `data.payment_id` names from KOMOJU, and its `external_order_num` must name
  an attempt of this binding. The dispute is recorded on that attempt's
  payment (`observe_payment_dispute`, machine
  `payment_dispute`), keyed by KOMOJU's event id, so a repeat changes
  nothing. The amount is `data.amount`, else the payment's; the reason is
  `data.reason`, else `chargeback`. A status or event name of `won` closes the
  dispute as won, of `lost` or `accepted` as lost; an open dispute with a due
  time (`response_due_at`) is `action_required`, else `under_review`. KOMOJU's
  chargeback field names come from its public docs and the old Seams code; no
  KOMOJU test account proved them. Any other event answers 200 and changes
  nothing. A settlement or a KOMOJU read that fails answers 500, so KOMOJU
  sends the event again. This includes the read of a payment that its checkout
  went on without: no alarm reads that one.
- A KOMOJU card or app wallet refund names the refund attempt in KOMOJU's
  `description`, under the attempt's idempotency key; a retry first reads the
  payment's refunds and finds an earlier one by that description. KOMOJU
  refunds konbini, bank transfer and Pay-easy only by hand in its dashboard,
  so such a refund fails as `refund_at_provider_only` with no KOMOJU call.
  Staff record the refund that they made there with `record_provider_refund`
  (section 15).
- A change of method (Plan 98): a buyer whose payment is not paid (card
  fields, a voucher, a bank transfer, a wallet app) sends
  `commerce.cancel-buyer-payment.v1 {paymentAttemptId}` to
  `POST …/checkouts/:checkoutId/payment-cancellations`. The engine asks the
  provider to end the payment first; the payment port has an optional
  `cancel`, and a gateway that has none answers `not_supported`
  (`buyerCheckout.paymentMethodChange`). Square ends a payment while no card
  token came for it, and answers the same afterwards.
  KOMOJU cancels the payment, or the card session. A refusal is read: a paid
  payment stays paid, and an ended one counts as cancelled; a card session
  that KOMOJU still has open does not. A payment that KOMOJU does not find for
  the cancel counts as cancelled too, when its read shows no money. A payment whose start was lost counts
  as cancelled, because nobody has its secret or its codes. After a cancel
  the attempt is declined as `payment_method_changed` (event `cancel`), at any
  time. While the quote lasts, the checkout is `quoted` again (event
  `cancel_payment`): it keeps its holds and its prices, and its revision and
  its quote digest change, so no other attempt binds the same quote. Later the
  checkout expires and its holds go back, and the buyer's page quotes again on
  a new cart. The answer `commerce.buyer-payment-cancellation.v1` is
  `cancelled`. If the buyer had paid, the payment is settled as usual and the
  answer is `placed`. No provider answer gives `unavailable` with
  `retryAfter`. A repeat answers the first result and calls no provider. A
  start whose provider answer comes after another tab ended the payment is
  refused and ended at the provider too, also when another payment placed the
  order. Without an answer to that end, it is asked one more time. A payment that the provider still
  takes after the checkout went on becomes an unplaced capture
  (`checkout_expired`), also when another payment placed the order. While
  staff have such money, the checkout takes no new payment
  (`buyerCheckout.paymentReceived`), and an open payment of it ends at its
  provider. A payment that the buyer ended is not a failed payment (section
  20).
- A start that the provider refuses made nothing (Plan 98): the attempt is
  declined as `payment_start_refused`, the checkout is quoted again at once,
  and the answer is `buyerCheckout.paymentStart`. A start without an answer
  stays open, because the provider can have made it.
- Before the engine declines a payment and gives its holds back, the provider
  ends it (Plan 98), so a page that still shows card fields charges nothing.
  This holds for a due payment, and for a reconciliation that the buyer's page
  asks for: without an answer to the end, that one answers `indeterminate`. If the buyer paid in the last second, the order is placed. Without
  an answer the payment stays `indeterminate` with its holds, and a later pass
  asks again (section 13). From twenty-four hours after the payment was due,
  the next lost end gives the holds back, but never the first one. The attempt
  keeps the time of the first lost end (`endAskedAt`), also when reads are
  lost or the payment is at the bank between the ends. Money that comes later is a staff item. A payment
  that the provider says is paid never ends this way, and one that the
  provider does not show keeps its holds.
- The state of a buyer's payment (Plan 98), which the payment frame reads:
  `GET …/checkouts/:checkoutId/payment` answers
  `commerce.buyer-checkout-payment.v1` in each state of the checkout, with
  its lines, the `charges` that make the amount due of them (tax that is not
  in the prices, shipping, duty, and what stored value paid) and the amount
  due: `open` and `paying` (with the revision, the quote digest and the `methods` with
  their provider; `paying` names the attempt, its method and whether the
  provider has the money), `placed` (with the order and an order recovery
  token) and `ended` (`expired`, also when nobody entered a card or the buyer
  ended the payment; `declined`: the provider declined it; or
  `payment_received`: the money waits for staff). `POST …/checkouts/:checkoutId/payment-refreshes` with
  `commerce.refresh-buyer-payment.v1 {paymentAttemptId}` asks the provider and
  answers the state and what it said: `waiting`, `no_payment` (no card was
  charged, or it was refused, and the same payment takes the next card),
  `ended` (the payment can bring no money, so it ended as a change of method
  does, with the provider's reason), `settled` (the checkout moved) or
  `unavailable`. Only the provider's answer moves the payment.
- Disputes for staff: `GET …/payment-disputes` (`orders:read`) answers
  `commerce.payment-disputes.v1`: the merchant's disputes, `action_required`
  and `under_review` first, then the closed ones, the newest first, at most
  200, with `truncated`.
- Square runs inside Commerce (Plan 77 step 8, Plan 80 step 4). A partner
  connects the merchant's Square account (`PUT …/square/connection`) with an
  authorization code, which Commerce exchanges with its Square
  application's client secret, or with tokens that the same application
  issued. Commerce keeps the tokens sealed with the merchant key of the
  customer vault, refreshes a token in its last day before use, one refresh
  at a time for each merchant, and revokes the tokens at Square when the
  partner disconnects (`POST …/square/connection/revocation`); the locations
  stop taking payments at once. A new seller account replaces the old one and
  its locations. The connection keeps the scopes that Square's token status
  shows (`scopes`, null when Square does not show them) and a `state`:
  `connected`; `scope_missing` when a scope that Commerce uses is not
  granted or Square answers `INSUFFICIENT_SCOPES`; `refresh_failed` when
  Square refuses to refresh the token, which works until it expires; or
  `revoked` when Square answers 401 for a token that has not expired.
  Commerce sends no call with a revoked token. Only a new connection moves
  the state back to `connected`. The partner reads the account's locations and devices, and
  pairs a Square Terminal with a device code (`POST …/square/device-codes`,
  with an `Idempotency-Key` header). A location of the connected account
  takes payments under a binding id (`PUT …/payment-accounts/square`);
  Commerce reads it first and refuses one that cannot take card payments.
  The buyer's browser tokenizes the card with
  Square's Web Payments SDK; Commerce pays from the one-time source token
  in the location's currency and keeps the token until Square answers, so a
  lost answer is asked again under the same idempotency key. A refund names
  its attempt id in Square's reason, so a lost refund answer is found
  before a new refund is asked for.
- Square Terminal runs inside Commerce for a counter sale on a connected
  location. Commerce sends a Terminal checkout to the binding's device,
  with no tip and no partial authorization; a repeated request under the
  same idempotency key reads the same checkout. The counter sale reads the
  checkout, then the payment behind it, and records the capture only for a
  completed payment at that location for the exact amount with no tip, whose
  tender is the payment type that the counter asked for. Square records
  Japanese e-money as a `CARD` payment with the card brand `FELICA` and the
  sub-brand in `electronic_money_details.felica_details.felica_brand`, and a
  QR payment as a `WALLET` payment with `wallet_details.brand`. The merchant's
  alarm reads a waiting Terminal checkout every five seconds for ten
  minutes, then once a minute for an hour, and places the order when the
  card is paid; reads that find the checkout still waiting write nothing.
- A `square_terminal` binding with `transport: "client_app_handoff"` hands a
  counter payment to the Square Point of Sale app on the Register's iPad,
  which takes it on a Square Reader. The collection answers with a
  `client_app_handoff` session: the application id, the location, the amount,
  the tender types (`CREDIT_CARD`, which includes e-money in Japan, or
  `PAYPAY`) and a 40-character `handoffReference` that the app returns as its
  `state`. `record_counter_sale_handoff_result` (`POST
/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/handoff-result`,
  `orders:write`) keeps the app's first answer for the open attempt: the same
  answer again is a retry, and another reference, another answer or a
  transaction id that another handoff used is refused with 409. The answer is
  a hint. Commerce reads the order (`GET /v2/orders/:transactionId`) and its
  one tender's payment, and records the capture only for a completed payment
  of that order at the binding's location, for the exact amount, with no tip,
  with no `reference_id`, made after the handoff started, and taken by no
  other handoff. A `payment_canceled` answer declines the attempt. An answer
  with no transaction id (the app's Offline Mode), and a payment that fails a
  check, leave the attempt indeterminate for staff. No alarm reads a handoff.
- A dispute names the order's checkout and matches its card payment, also
  after an edit or a later payment (a balance checkout's card or a manual
  payment, each with its order change).
- A payment attempt starts for the amount due, is captured, and then placed
  (section 13). A declined attempt expires the checkout and releases its
  holds.
- When a notification places the order while the buyer's own check waits for
  the provider, the check answers with that order.
- An online payment that Commerce runs is due when its quote expires, and
  a slow or lost answer not before its `reconcileAfter`. A capture is taken
  at any time while the attempt is open. Before that, a provider
  notification that is not a capture writes nothing: the buyer can
  still try another card on the same session, and the checkout keeps its
  holds. The merchant's alarm runs a `payment_due` pass that reads each due
  payment from the provider. A capture places the order, as a notification
  does. A decline expires the checkout and releases its stock holds and
  discount uses, so a buyer who leaves after a declined card or a failed
  card check holds nothing. After a lost or a slow answer, each wait is as
  long as all the time since the payment was due (`dueSince` of the attempt),
  from a minute to a day, so a provider that is away for long costs a few
  calls and rows. Square sends no notification, so on the first day a wait for
  it is at most five minutes, and a buyer who asks is answered by Square at
  any time. A card check that the provider still waits for an hour
  after the quote expired is declined as `payment_authentication_abandoned`;
  a card that nobody confirmed counts as one. A due payment of KOMOJU whose
  start got no answer, and that nobody started again, is declined as
  `payment_not_started`. After a lost answer of
  Square, or a 409, only its refusal of the card is a decline.
  A payment that is at the bank (`payment_processing`) keeps its holds.
- A capture with no order: when the provider took the money but the capture
  record or the placement is refused, or the checkout had already expired,
  also in the buyer's own reconciliation, Commerce opens a staff item in the `capture_unplaced` state (machine
  `unplaced_capture`, Appendix D). It keeps the amount, the provider's
  payment reference and the reason. Commerce does not refund it by itself.
  `GET …/unplaced-captures` lists the open items first.
  `POST …/unplaced-captures/:paymentAttemptId/resolution` with
  `{schemaVersion: "commerce.resolve-unplaced-capture.v1",
expectedRevision, resolution, note?}` records what staff did: `refunded`
  on the provider, or `placed_by_hand`. A stale revision answers 409 with the
  current item, and a resolved item answers `invalid_transition`. The
  notification of a payment with an item answers 200 and changes nothing.
- Failed payments: `GET …/reports/failed-payments?start=&end=` lists the
  declined attempts of a window, the most recent first and at most 200 runs.
  A decline has no order and expires its checkout, so a later attempt counts
  as its retry when it has the same buyer session, which lasts 30 minutes. A
  run ends at a captured attempt. A run belongs to the window of its first
  decline. A counter sale has no buyer
  session, so its decline stands alone. Each step has the amount, the provider's
  reason, the lines, and the pickup code of a placed order. It names no buyer
  and no session.
- Payments: `GET …/reports/payments?start=&end=` lists every card payment that
  the provider answered in a window, paid or declined, the most recent first and
  at most 500 runs. A step has the shape of a failed-payments step. A run is a
  decline with the tries that follow it, joined as in the failed-payments read,
  or one payment that no decline came before. A refund does not change its
  payment. Each online step names its `method`. A voucher or a bank transfer
  that waits for the buyer is listed apart in `waiting` (at most 200, the
  nearest deadline first), with its method, amount, lines and `payBy`: the
  deadline that the engine read from the provider when the quote expired, or
  null before that read. It names no buyer and no session.
- A payment (`CommercePaymentV1`) that an online checkout placed has the
  `method` of its attempt (`card` for an attempt from before methods). Cash,
  a bank transfer, stored value and a card reader have none.
- Bank payouts: `GET …/reports/bank-payouts?start=&end=` lists the money that
  Square sends to the merchant's bank, with an arrival day in a window
  of calendar days, the latest first and at most 200. Each read asks each
  connected account and location again and keeps the answer in `bank_payout`,
  because a provider can still fail a payout that it reported as paid. A payout
  that the provider did not change writes no row. The answer has the
  `merchantRevision` of the read. A payout
  has its amount, which is negative when the provider takes money back, its
  status (`on_its_way`, `arrived`, `failed`, `cancelled`), its arrival day, when
  the provider sent it, and the first and last sale that it pays out. Square
  fixes the entries of a payout when it makes the payout, so the engine reads
  every entry of a kept payout once (`GET /v2/payouts/{id}/payout-entries`,
  each page in order, at most 50 pages of 100), for at most 32 payouts in one
  read; the next read goes on. A payout whose read fails, or that has more
  pages, stays unread for the next read. The `CHARGE` entries give the first
  and last sale, so a refund or a fee does not move them. Schema 106 keeps a
  sum for each entry type in `bank_payout_entry_type` (one writer): the count,
  the gross, the fee and the net (the gross less the fee) in the minor unit
  of the payout; `bank_payout.sales_read` says that the entries are read, and
  the step marks each earlier payout unread, so that its entries are read
  once. With `entries=1`, each read payout carries `entries`, one sum for
  each type with its `kind`: `charge` (`CHARGE`), `refund` (`REFUND`), `fee`
  (`FEE`, `PROCESSING_FEE`, `PROCESSING_FEE_REFUND`,
  `UNDO_PROCESSING_FEE_REFUND`), `dispute` (`OPEN_DISPUTE`, `DISPUTE`), `hold`
  (`HOLD_ADJUSTMENT`, `RELEASE_ADJUSTMENT`), or `other` for each other type,
  which keeps Square's own name in `type` (the ActivityType enum of the
  Payouts API, version 2026-11-18). The field is optional: a reader that does
  not ask, and a payout that is not read yet, has none. The read runs only
  when a reader asks; no cron, alarm or queue reads payouts. `sources`
  says for each provider how the read went: `read`, `needs_permission` when the
  provider refuses the key or the token, or `unavailable`. For Square, a refused
  read names the connection's state instead: `scope_missing`, `refresh_failed`
  or `revoked`. The kept payouts stay in the answer in each case. Square needs
  the `PAYOUTS_READ` permission, so a connection made before it must connect
  again. No webhook feeds this record.
  It names no bank account.
- The merchant's alarm reads again a refund that a provider reports as
  pending or whose answer was lost. It also reads a refund that is still
  `requested` five minutes after its command, because the object stopped
  before it recorded an answer. The gateway looks for the earlier refund before
  it asks for a new one. The object sets the alarm for its next due work after
  it answers a request. If it stops before that, its next request does the due
  work and sets the alarm: Pantry reads the event feed every five minutes. One
  pass of due work runs at a time. If the same refund runs two times at once,
  both commands answer the receipt of the first one.
- A refund that is still `requested` 24 hours after its command is not sent
  again by the alarm or by due work, because KOMOJU keeps an idempotency key
  for 24 hours. Commerce opens a staff item for it in the list of unplaced
  captures, with the reason `refund_unanswered`. The `paymentAttemptId` of the
  item is the id of the refund attempt, and its amount is the refund's. Staff
  look for the refund on the provider, make it there if it is missing, and
  resolve the item as `refunded`; `placed_by_hand` answers 422. The resolution
  ends the refund attempt as succeeded with the reference
  `provider:<refundAttemptId>`. If staff send the refund command again and the
  provider answers, the item goes away. The payment has an order, so the shop
  day and the buyer's checkout do not read the item.
- Square's documentation does not name the answer to a repeated idempotency key
  while the first request is in progress. So a 409, `IDEMPOTENCY_KEY_REUSED` or
  `REFUND_ALREADY_PENDING` leaves a Square refund `indeterminate`, and the
  alarm reads it again. It is no refusal.
- No payment runs outside Commerce. A `gmo_pg_online` binding, and a
  merchant with no Square location or KOMOJU account, are refused as
  unavailable: no payment session starts, and a counter sale cannot
  collect. The `payments:record` routes let an app that runs its own
  provider record captures, resolutions and disputes.
- A counter policy (`point_of_sale_configuration`, section 4) names its
  `catalogScope` (`supported_items` or `{ kind: "published_menu", menuId,
maxQuantityPerLine }`) and whether `cashEnabled` is active. When
  `published_menu` is active, `create_in_person_checkout` accepts menu lines
  and modifiers through the same menu, serving-hours, sold-out and recipe-lot
  checks as online pickup. A cash-enabled counter may open an in-person
  checkout with `terminalAssignmentRevision: null`.
- `record_counter_cash_payment` (`POST
/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/cash-payment`,
  `orders:write`) settles a quoted cash-enabled counter checkout: it verifies
  `cashReceived >= amountDue`, records `manual_tender` (`method: "cash"`,
  `cashReceivedMinor`, `changeDueMinor`), places the `point_of_sale` order
  with `terminalId: null`, opens pickup fulfillment and emits `order.created`.
- Manual tender: staff record cash, or a bank transfer with its reference,
  when they record an order's balance (section 13) or settle a counter cash
  sale. The payment is captured at once, and its `manual_tender` row names
  the method. A refund of a manual payment asks no provider: Commerce
  resolves it in the same request, and staff return the money in the same way.
- Square Terminal in-person collection accepts `paymentMethod: "card" |
"felica" | "qr_code"` (default `"card"`), sending `CARD_PRESENT`,
  `FELICA_ALL` or `QR_CODE` to Square `/v2/terminals/checkouts`. Reconciliation
  verifies `GET /v2/payments/:id` tender evidence (`CARD`, `FELICA` with
  `felica_details`, or `WALLET` with `wallet_details`), stores the verified
  `tenderBrand` on the captured attempt, and marks `providerRefundable: false`
  on FeliCa captures.
- `record_counter_manual_cash_refund` (`POST
/v1/admin/merchants/:merchantId/orders/:orderId/manual-cash-refunds`,
  `orders:write`) refunds a non-provider-refundable counter capture (such as
  FeliCa) in cash without calling the provider's Refunds API, recording a
  `manual_cash_refund` outflow and emitting `refund.succeeded` while preserving
  provider payout figures. Normal `refund_order` refuses provider dispatch when
  `providerRefundable: false`.
- Every amount that a payment paid, settled, reserved or can still refund
  comes from one payment position (`src/payments/position.ts`), for each
  tender: card, stored value or manual.

Gaps (Planned): GMO PG inside Commerce; Square's payment notifications; a
KOMOJU account is not checked with KOMOJU when it links, so the first payment
proves its keys.

Proof: `komoju-konbini-journey.test.ts`, `komoju-after-sale-journey.test.ts`,
`komoju-card-journey.test.ts` and `komoju-connect-journey.test.ts` (konbini
paid days later and expired, the pickup promise, PayPay and its refunds, the
konbini refund, KOMOJU cards and reloads, the account; fake KOMOJU),
`komoju-routing-journey.test.ts`, `komoju-method-change-journey.test.ts` and
`komoju-dispute-journey.test.ts` (Slice 3: a provider for each method, a
change of method, KOMOJU disputes; fake KOMOJU),
`checkout-payment-state-journey.test.ts` and the browser journeys of
`tests/browser` (Slice 4: the payment frame in Chromium and WebKit, with fake
KOMOJU Fields),
`bank-payouts-journey.test.ts` (fake Square; the second journey reads the
entries of a payout with charges, refunds, fees, a chargeback held and
given back, of a payout below zero and of one with an unknown type, page by
page, once), `failed-payments-journey.test.ts`,
`online-payment-due-journey.test.ts` (a declined card with no buyer action
releases its holds after the due time; a capture after the checkout expired
is a staff item; fake KOMOJU),
`square-connection-journey.test.ts` (connection, pairing, alarm-read
Terminal sale, one refresh, revoke; fake Square),
`square-journey.test.ts` (real Square sandbox, online and Terminal; it
skips without a token), `counter-register-cash-journey.test.ts` (counter menu,
modifiers, sold-out refusal, included tax, cash tender with change, stock
deduction and idempotent cash refund), `square-japan-tenders-journey.test.ts`
(Square Terminal `CARD_PRESENT`, `FELICA_ALL`, `QR_CODE`, FeliCa manual cash
refund and cancel-to-cash switch).

## 13. Orders and order edits

Shopify: orders and order editing. Status: **Partial**.

Records: `commerce_order` (origin, buyer, lines with their tax and discount,
totals, adjustments, lifecycle, `placedAt` and an optional `orderDetails`),
`payment` (one or more for each order),
`order_change` (each edit, exchange and later payment; no two changes start
from the same order revision).

- Placement: a captured payment for the amount due, stored value that pays
  everything, or a manual tender that staff record, turns an accepted
  checkout into an order, its payments, a fulfillment and allocated stock in
  one transaction. The order copies the quote, never the live catalog.
- Placed time: `placedAt` is the time that the checkout was accepted. Every
  later revision keeps it, while `occurredAt` moves with each edit. An order
  stored before 25 November 2026 has no `placedAt`.
  The entity plane gives each order `placed_at` (for an older order, the time
  that its checkout was accepted) and `total` beside `lifecycle`.
- Gift: `orderDetails` is the gift of the accepted quote (section 11 rule
  10). Every later revision keeps it. The order read, the order snapshot and
  the feed event of each order revision have it, and so has the pickup queue
  (section 21). The entity plane gives a gift order `gift` (true),
  `gift_message`, `gift_noshi` (the `omotegaki` code) and `gift_noshi_name`;
  an attribute with no value is absent, and an order that is not a gift has
  none of them. No command changes the gift of a placed order.
- Lifecycle: `fulfillment_pending`, then `fulfilled` or `cancelled`; an
  exchange opens a fulfilled order again (Appendix D.4).
- Edits of pickup orders: change the quantity of a line, remove a line or
  add a catalog line, until the pickup is ready. Stock, pickup lines and tax
  change in the same transaction. A higher total blocks `ready_for_pickup`
  until the balance is paid: by the buyer through a balance checkout, or by
  staff who record cash or a bank transfer for exactly the outstanding amount
  at the order's revision (`record_order_manual_payment`, `POST
…/orders/:orderId/manual-payment`, event `order.paid`). The record is a
  captured payment with its manual tender and a payment change that names no
  checkout; a refund or a cancellation returns it inside Commerce. It is
  refused while the buyer's card payment of a balance is in progress, and a
  balance checkout from an earlier order revision cannot start a payment
  (`checkout_refresh_required`). A lower total shows as `refundDue`, and
  staff refund it.
- Reads: the order (live or archived), its changes and its balance
  (`outstanding` and `refundDue`), and the buyer's order view through the
  buyer session or an order recovery token (90 days). With
  `?include=summary` the buyer's view adds `summary`: the lines (title,
  modifiers, quantity, total before a discount, picture), the totals of the
  paid quote, the delivery service and the design of the checkout page. It
  holds no contact and no address.
  Without the parameter the answer is as before, because an older client
  refuses an unknown field. The view of a gift order has `orderDetails` with
  and without the parameter; only a page that knows the field makes a gift.
  The view of a pickup order has `shopLocation`, and `shopMapKey` when the
  engine has a key (section 7), with and without the parameter, from the time
  that the shop gives its location: an order page that a buyer opens by its
  link on another device draws the shop with no other request. The view
  shows the location that the shop has now, also for an order from before
  it, and neither field after the shop removes it. The view of a parcel
  order never has them.

- Orders by their code: `GET …/orders?code=&limit=` (`orders:read`) answers
  `commerce.order-list.v1`: the live orders that staff call by one code, such
  as `F-062`, newest first, each as the record of `GET …/orders/:orderId`.
  The code comes from the order's ID alone (`commercePickupCode`), so two
  orders can share one, and the answer then holds both. `code` takes the code
  as a person writes it (`f-062`, `F062`, full-width characters); another
  text answers 422. Without `code` the answer is the newest live orders.
  `limit` is from 1 to 20, and 10 when absent. `truncated` says that the
  merchant has more such orders. The search reads the IDs of the 20,000
  newest live orders and parses only the orders that it returns, so its cost
  does not grow with the lines of an order. An archived order is not in the
  answer (section 19).

Gaps (Planned): edits of shipping orders and food-service lines; custom
lines; balance collection in person; partial pickups and split shipments (the
order machine has `partially_fulfilled`, which no flow reaches yet); the
buyer's view of an order with a balance payment (it answers 404).

Proof: `order-edit-journey.test.ts`, `order-manual-balance-journey.test.ts`,
`gift-journey.test.ts` (the gift of an order),
`shop-location-journey.test.ts` (the shop on the page of a pickup order),
and Platform's `tests/e2e/reads-orders.test.ts` (the orders of one code).

## 14. Fulfillment and shipping

Shopify: fulfillment orders, fulfillments, shipping labels, tracking and
shipping zones. Status: **Partial**.

- Pickup: one fulfillment for an order (more after an exchange), `requested`,
  then `ready_for_pickup`, then `completed`. Ready and completion hand over
  one fulfillment at a time.
- Shipping: one first-party shipment for an order, with a label rate quote,
  label purchase, a tracking attachment and carrier tracking events. A
  tracking attachment names the merchant revision and the revisions of the
  shipment and its fulfillment; a stale one is refused with
  `stale_merchant_revision` or `stale_resource_revision`.
- Shipping from Japan is the `japan_export` built-in plugin (section 21):
  Yamato within Japan,
  Japan Post to Singapore, and zones for Australia, the United States and
  the 27 EU countries, with EMS and Air Parcel test rates, tax and duty
  rules, address checks for each country, and delivery dates in the
  destination's time zone. A merchant who pauses the plugin ships nothing:
  each shipping storefront closes to buyers and a shipping checkout is
  refused (`buyerCheckout.shippingServiceAvailability`), while placed
  orders keep their shipments, labels and tracking.

Gaps (Planned): real carrier adapters (the carriers are test fixtures); a
tax adapter (Japan's 8% and 10% rates and invoice rounding for each rate);
fulfillment orders across locations and split shipments; reduced EU food VAT
rates; food import rules.

- Order times: `GET …/reports/order-times?start=&end=` lists the orders placed
  in a window, the most recent first and at most 200. Each order has its pickup
  code, its lines (each with its `variantId`, for the photo of the product),
  its total, when it was placed (`placedAt`; for an older order,
  when its checkout was accepted), the earliest time
  that a fulfillment promised, and its stage: preparing, ready, finished or
  cancelled, with when that stage began. A pickup that is handed over keeps only
  the hand-over time, so a finished pickup does not say when it was ready. It
  names no buyer. Each order has its `channel`. With `channels=1` (Plan 110
  phase 2) it is one of `counter`, `online`, `marketplace` and `agent`, by the
  one channel rule of the shop day (`orderChannelOf` of
  `@kiji-kinetics/commerce-contracts/records/order-channel`). Without the
  parameter a marketplace or agent order is `counter`, as a reader before the
  four parses; an engine before it ignores the parameter. So the engine and its
  readers release in either order.

- Sales timeline: `GET …/reports/sales-timeline?start=&end=&channels=` adds
  the orders placed in a window for each half hour, in the order of time: how
  many orders, how many of them online, and the sum of their totals, with one
  row for each currency. With `channels=1` (Plan 110 phase 2) each row also
  gives `marketplaceOrders` and `agentOrders`, counted by the one channel rule
  of the shop day (`orderChannelOf`); the counter orders are the rest. Without
  the parameter a row has no such key, because the objects of the answer are
  strict and a reader before Plan 110 phase 2 refuses a key that it does not
  know. An engine before it ignores the parameter and answers without the
  keys, which the optional fields accept. So the engine and its readers release
  in either order, by the `productCurves=1` rule of the sell-outs. A cancelled
  order is no sale. An order counts at its `placedAt`, by the rule of the order
  times. The read takes five values of each order and no fulfillment, and it
  looks at the 20,000 newest orders at most; `truncated` says when the window
  held more. It holds no order, no line and no buyer.

- SKU demand timeline (Plan 107 phase 1A):
  `GET …/reports/sku-demand-timeline?locationId=&timeZone=&start=&end=&mode=&bucketMinutes=`
  reads one location's non-cancelled order lines newest first (at most 60,000
  orders) using the same location rule as `sell-outs` (section 21). In `buckets`
  mode (default, window at most 57 days, `bucketMinutes` `15`, `30` or `60`),
  it totals whole pieces and distinct orders by local date, weekday, local
  bucket start minute, `variantId` and channel. In `exact` mode (window at most
  48 hours), it returns anonymized second offsets from `start` by `variantId`
  and channel. It computes no sell-outs and holds no `orderId` or buyer.

Proof: `order-times-journey.test.ts`, `sku-demand-timeline-journey.test.ts`,
`plan33-core-acceptance.test.ts`, `market-shipping-journey.test.ts`,
`japan-export-pause-journey.test.ts`.

## 15. Cancellations, refunds, returns and exchanges

Shopify: order cancellation, refunds, returns and exchanges. Status:
**Partial**.

- Cancellation: for the whole order, before its hand-over. An online order
  and a counter sale use the same command. A pickup that is `requested` or
  `ready_for_pickup` can be cancelled; a shipping fulfillment only while it
  is `requested`. It refunds every payment of the order and releases its
  stock. A made-to-order order can be cancelled until its preparation ends:
  its preparation tickets move to `cancelled` in the same commit, and the
  stock that they held comes back. An order with a completed ticket is
  refused with `invalid_transition` (`preparation_ticket`, `completed`,
  `cancel`): its stock was used. An order that was handed over is refused
  with `invalid_transition` (`order`, `fulfilled`, `cancel`).
- A refund moves the payment to `partially_refunded` or `refunded` and keeps
  its `capturedAt` (Plan 110 phase 2), so the day close counts the sale on
  the day of its capture. A payment refunded before then has no
  `capturedAt`.
- A cancellation names the revisions of the order, its payment and its
  fulfillment, and a stale one is refused with `stale_resource_revision`. It
  does not compare its `expectedMerchantRevision`, so another change in the
  shop after the proposal does not refuse it. The refund and the stock come
  from the records as they are at the cancellation.
- The refund way of a cancellation (Plan 90 Phase 6) is the optional field
  `refund` of `commerce.cancel-order.v1`:
  - With no `refund`, what is left of the named payment goes back in the
    payment's own way: through the provider, to the stored-value account, or
    as the cash or bank transfer of a manual payment (a counter cash sale).
    A capture that the provider cannot refund (`providerRefundable: false`,
    FeliCa and transit IC) is refused with `resource_relationship_invalid`
    (`payment.providerRefundable`) before anything changes.
  - `"manual_cash"` is only for a counter sale with one payment, whose
    capture the provider cannot refund (else `payment.manualCashRefund`). Commerce calls no
    provider: it records the refund attempt as succeeded with the reference
    `manual_cash_<refundAttemptId>` and a manual cash refund of the payment,
    as `record_counter_manual_cash_refund` does.
  - `"none"` closes an order that is refunded in full. Every payment of the
    order must have nothing left to refund and no refund that waits (else
    `cancellation.refundOutstanding`), so this command never keeps a buyer's
    money. One commit moves the order and its fulfillment to `cancelled`,
    cancels the open tickets and releases the stock that the order still
    holds. A completed ticket stays `completed` and its used stock stays
    used. Commerce makes no refund attempt and calls no provider;
    `refundAttemptId` only names the order's cancellation record. The
    receipt names the order (`commerce_order`), where the other ways name
    the refund attempt. Without this command a refunded pickup order could
    not leave the pickup queue: a refunded payment refuses the hand-over.
- Refund: money spread over lines, tax, duty and shipping, through one
  payment. A refund first reserves its attempt, then the provider answers,
  then the resolution records the receipt. A refund to store credit, or of a
  manual payment, makes no provider refund (sections 12 and 17).
- A refund that only the provider can make (Plan 98 Slice 3):
  `record_provider_refund` (`POST …/orders/:orderId/provider-refunds`,
  `orders:write`, the same scope as a refund) takes
  `commerce.record-provider-refund.v1`: the fields of
  `commerce.record-counter-manual-cash-refund.v1` and
  `providerRefundReference`, the provider's refund id (1 to 128 characters,
  no white space). It is only for a payment whose attempt was a KOMOJU
  `konbini`, `bank_transfer` or `pay_easy` payment (else
  `resource_relationship_invalid`, `payment.providerRefund`). Commerce calls
  no provider: it reserves the refund attempt and records it at once as
  succeeded with the reference `provider:<reference>`, and the order and the
  payment become partly or fully refunded as with any refund. One reference
  is one refund: a second record of it, under any idempotency key, changes
  nothing and answers the first record's receipt.
- Split refund (`tender-refunds`): one refund over all the payments of an
  order. Named tenders take the amounts given, in that order; with none
  named, card and manual payments come first, then gift cards and store
  credit, each up to what it can still refund. The allocation is cut in the
  same order. Each part is an ordinary refund of one payment, with the
  attempt `<refundId>_<digest of paymentId>`. A refused part stops the parts
  after it, and the same request again replays the parts that ran and
  resumes there. A refund larger than the payments can return is refused
  before any part runs.
- Returns: requested by the buyer (with the order recovery token) or by
  staff; authorized or rejected by line; received with a disposition by line
  (a restock happens in the same transaction); and closed by the refund or
  the exchange that settled it. States: `requested`, `authorized`,
  `rejected`, `received` and `closed`. A request is refused
  (`return.window`) later than the returns plugin's `returnWindowDays`
  after fulfillment: 30 days unless staff set 0 to 365 (section 21).
- Exchanges of pickup orders: received units leave their lines, new catalog
  lines join with stock held for them and a new pickup fulfillment, and the
  balance decides a payment or a refund.

Gaps (Planned): a return window and a returnable flag for each variant;
restocking fees; refund lines with quantities; return labels; exchanges of
shipping orders and exchanges that the buyer chooses; refunds and disputes
on archived orders.

Proof: `return-journey.test.ts`, `exchange-journey.test.ts`,
`komoju-after-sale-journey.test.ts`, `tender-refund-journey.test.ts`,
`plugin-settings-journey.test.ts`, `komoju-provider-refund-journey.test.ts`,
`counter-sale-cancel-journey.test.ts`, `square-japan-tenders-journey.test.ts`.

## 16. Customers and notifications

Shopify: customers, customer accounts, marketing consent, data requests and
order notifications. Status: **Partial**.

- `customer`: email, name, phone, note, tags, email and SMS consent and
  saved addresses, sealed with AES-GCM under the customer's own key. That
  key is wrapped by a merchant key from a root key that the merchant's
  object makes and keeps. Lookup by email uses an HMAC with a merchant
  lookup key.
- A guest checkout with an email finds or makes the merchant's customer for
  that email, so a buyer who signs in later sees the guest orders.
- Sign-in is a six-digit email code (10 minutes, five tries, one use). It
  gives a 30-day customer access token; a buyer session made from it is
  `identified_customer`.
- Staff create, update, export and erase a customer. Erasure deletes the
  key, the lookup value and the sealed profile, and drops queued email.
- Emails (order confirmation, ready for pickup, shipped with tracking,
  refunded, sign-in code) go from an outbox after the commit, through a
  `NotificationGateway`. A failed email never rolls back a command.

Gaps (Planned): merge of two customers; session refresh; order recovery
tokens that survive storefront changes; the production email binding.

Proof: `customer-account-journey.test.ts`, `saved-address-journey.test.ts`.

## 17. Gift cards and store credit

Shopify: gift cards and store credit accounts. Status: **Partial** (slice 1).
Further work is **Deferred** (owner, 2026-10-23).

- An account is a gift card (found by its code) or the store credit of one
  customer, in one currency. Its balance is the sum of its entries: credits
  and refunds add; a checkout's hold and an order's redemption take away.
  The balance never goes below zero.
- The merchant's own system makes a gift card code and sends it with
  `issue_gift_card`. Commerce keeps only a SHA-256 digest and the last four
  characters. Codes match in any case, with or without hyphens, and in
  full-width form.
- At a pickup or shipping checkout, gift cards pay in the order that the
  buyer entered them, then store credit pays, after tax (and shipping and
  duty). The card pays only the amount due. A quote that stored value pays
  in full is placed through the stored-value placement route with no
  provider, and a payment session for it is refused.
- Each tender becomes a payment of the order. Cancellation returns each
  stored-value payment to its account in the refund's transaction. A card
  refund can go to the customer's store credit (`destination:
"store_credit"`).
- The liability report gives the unused balances at one moment, for the
  base dates of Japan's Payment Services Act (31 March and 30 September). A
  gift card that has expired by then counts nothing.

Deferred: selling gift cards online with email delivery; counter sales;
Pantry screens and the two new scopes on Pantry's
installation; the legal status of store credit from a refund.

Proof: `gift-card-journey.test.ts`, `shipping-tenders-journey.test.ts`.

## 18. Events, webhooks and the feed

Shopify: webhooks and their topics. Status: **Partial**.

- Every commit stores one signed delivery (Ed25519). The event feed
  (`GET …/events`) reads deliveries in merchant revision order after a cursor
  that the client keeps; reading changes nothing. Each event has a kind from
  the command receipt that made it (Appendix C). A delivery with no receipt,
  or a command with no named kind, is `<resource>.updated`.
- The history of one record (`GET …/events/:resourceKind/:resourceId`)
  lists, newest first, at most 100 live events whose delivery observed the
  record, each with its kind and the record's revision. The resource kind is
  the kind of the feed's `resources` (`order`, `product`, `inventory_position`
  and the others). Schema 103 indexes each delivery by its records when it is
  stored (`event_resource`); the index row goes with the delivery to the
  archive, and this read leaves out archived events. Pantry's Activity
  section of a record reads it.
- The changes of the merchant (`GET …/changes?from=&to=&limit=`) list, newest
  first, at most 100 commands of a window: the event kind, the time, the
  records and the actor of the signed receipt. An app names the person whom it
  acts for in `Commerce-Actor`, so this read answers who changed a price.
  `person` keeps one person. `resourceKind` keeps one type of record, and `resourceId` one record; a
  product also gives its variants, and both give their prices. Without a
  record, the commands of a sale are not in the list, because the orders and
  the payments have them. `more` says that older changes exist. The read
  leaves out archived events. Pantry's `activity_read` reads it.
- A feed consumer can keep its cursor in Commerce
  (`…/feed-consumers/:consumerId`). Pantry reads the feed this way, with the
  consumer `pantry`. A delivery counts as acknowledged when the slowest
  consumer has passed it. While Pantry is installed and has not moved its
  cursor yet, Pantry is the slowest, so it starts at the first event that
  nobody acknowledged, whatever other consumers read.
- A webhook subscription names topics (`*`, `order.*` or exact kinds) and a
  public HTTPS address. Pantry keeps the subscription `pantry`; schema 101
  deleted the subscriptions of the merchants (Refactor 19 step 8). Private,
  loopback and local addresses are refused. A post carries identifiers only,
  with `x-commerce-signature: v1=` HMAC-SHA256 over the timestamp and the
  canonical JSON body. A failed post
  is tried again after 1, 5, 15 and 30 minutes, then after 1 to 12 hours. The
  first retry after an event has failed for 48 hours makes the event dead,
  and the subscription becomes `failing` (the `fail` move, Appendix D): it
  gets no posts and its cursor stops.
- The merchant's object runs one webhook pass at a time, so an event is
  posted once for each try, also when many requests end at once. A request
  that ends during a pass asks for one more pass after it. After 10 passes
  in a row (`WEBHOOK_PASSES_PER_RUN`), the alarm continues one second later.
- One pass queues at most 2,000 events for each subscription
  (`FAN_OUT_PAGES_PER_PASS`, 20 pages of 100) and posts at most 50
  deliveries (`POST_BATCH`). The rest goes with the next alarm.
- Staff restart a `failing` subscription (`…/:subscriptionId/restart`).
  Every event that it did not deliver, dead or pending, gets a new 48-hour
  window, and the events that came while it failed follow from its cursor.
  A delivery whose event the archive moved (section 19) cannot be posted
  again: the restart, or the next pass, ends it as `gone`. A `gone`
  delivery is terminal, is not due again, and counts in `failedEvents`;
  the consumer reads the event from the feed. Schema 86 adds `gone`.
- The Worker arms its alarm for the next retry at least one second ahead,
  so a delivery that stays due cannot spin the alarm.
- Staff rotate the secret (`…/:subscriptionId/secret-rotations`). The answer
  holds the new secret once; a replay answers null. For
  `keepPreviousSecretSeconds` (at most 24 hours) after the rotation, a post
  carries two signatures, `v1=<new>,v1=<previous>`, so the endpoint can
  change its secret without refusing a post. An endpoint accepts a post when
  one signature matches. The list shows `previousSecretExpiresAt` while the
  previous secret signs.
- The list keeps `secretUnshown`, which is always false since Refactor 19
  step 8 removed the secret display of Plan 98.
- Staff delete a subscription (`DELETE …/:subscriptionId`). The record and
  its deliveries go; the feed keeps the events. A new subscription can take
  the same id; it starts after the newest event.
- Restart, rotation and delete name the subscription's revision, and a
  stale one is refused.
- Some writes are Pantry's own (`refusePantryWrite`, `src/http/admission.ts`).
  Only Pantry's app installation and the operator token make them. Any other
  credential gets 403 `reserved_for_pantry`, whatever scopes it holds. The
  check is before the command, so a replay is refused too. They are:
  - each write of the subscription `pantry` (add, restart, rotation and
    delete), also while no such subscription exists;
  - a move of the cursor of the feed consumer `pantry`;
  - an acknowledgement of a delivery, because a delivery is settled once for
    every reader. Other readers move their own consumer's cursor.
- Pantry marks a delivery that can never apply as rejected through the
  acknowledgement route.

Gaps (Planned): delivery through Queues; Pantry as a webhook subscriber.

Proof: `webhook-journey.test.ts`, `webhook-lifecycle-journey.test.ts`,
`webhook-owner-journey.test.ts` and `pantry-feed-journey.test.ts` (Pantry's own
writes),
`archive-journey.test.ts` (a `gone` delivery), and
Platform's `tests/e2e/commerce-feed-catch-up.test.ts`.

## 19. Archive

Shopify: none (Shopify keeps all records). Status: **Partial**.

- An order moves to R2 when it is cancelled or fulfilled, has no open
  refund attempt, dispute or return, and its last change is older than 180
  days. Events move when they are older than 90 days, acknowledged and not
  needed by a webhook. Files never change:
  `merchants/<merchant>/<kind>/<yyyy-mm>/<sequence>.ndjson.gz`, with an index
  of offsets, lengths and SHA-256 digests.
- A stop between the R2 write and the commit repeats nothing: the next run
  finds the same file with the same digest.
- `GET …/orders/:orderId` reads an order from either place and says which.
  The event feed reads the archive first, then the live outbox.

Gaps (Planned): command receipts; compaction; the Cache API in front of
range reads; a history of public signing keys; refunds and disputes on an
archived order; customer order history from the archive.

Proof: `archive-journey.test.ts`.

## 20. Reports, snapshots and the entity plane

Shopify: analytics reports, metafields, metaobjects and bulk queries.
Status: **Partial**.

- The product sales report gives sales by product for a time window. Like the
  sales timeline, the order times and the sell-out report, it scans the orders
  newest first and stops at the first order older than the window
  (`scanNewestFirst`), so the merchant's older orders cost nothing. An order
  counts when its checkout was accepted in the window, so the scan starts one
  day before the window. Above 20,000 orders in the scan, or 10,000 lines in
  the window, it answers `population_limit`. The merchant snapshot returns
  every live record.
- A caller that sends a command reads the merchant revision
  (`commerce.merchant-revision.v1`), not the snapshot. A screen that shows
  what the shop sells reads the merchant catalog
  (`commerce.merchant-catalog.v1`): the snapshot's locations, sales
  channels, products, variants, inventory items, offers and stock positions,
  each variant's consumption plans and each position's usable quantity, with
  no order, payment, fulfillment or shipment. Neither read grows with the
  merchant's sales.
- A command reads only the orders, payments, fulfillments and shipments that
  it names, and a write of one of them refreshes only the relationships of
  its order. A command's cost does not grow with the merchant's sales.
- The entity plane is Commerce's form of metafields and metaobjects:
  custom entities and relationships, system extensions with 12 value kinds,
  Commerce Lists and saved views, queried only through validated query
  plans.
- System records carry fixed attributes beside their extensions: a
  lifecycle, and fields such as an offer's price and price policy
  (section 5).

Gaps (Planned): reports from R2 tables that the event feed fills; reports in
the shop currency.

Proof: `entity-plane.test.ts`, `product-sales-http.test.ts`.

## 21. Extensions and plugins

Shopify: apps that add features. Status: **Partial**.

Each built-in plugin keeps its code in `src/plugins/<plugin>/` behind an
`index.ts`; `pnpm lint:runtime-boundary` refuses a deeper import, also from
a test. The core takes food service, purchasing and production demand
through `src/plugins/built-in-ports.ts`; pausing one of these plugins
closes its routes, and a paused food service also shows no menu and sells
no menu line, also on the refresh of an earlier quote. The Worker passes Japan export shipping in with its carrier key
(the `shipping` option); without it a core ships nothing, and a merchant
who paused the plugin ships nothing either.

- Food service: preparation stations, modifier groups, recipes, stock
  policies, menus, preparation tickets and production batches. A ticket
  moves through the `preparation_ticket` machine: `queued`, `preparing`,
  then `completed`, or `cancelled` when staff cancel its order first. A published
  menu is replaced by publishing it again with `expectedMenuRevision`, the
  revision it replaces; the replacement becomes the next revision, and a
  stale revision is refused. A buyer's menu entry shows the live offer's
  `price` and its `compareAtPrice` (null when the offer has none), so a
  price or a deal that `update_offer` sets shows on every menu without a new
  publication. A menu entry does not bind the offer revision.
- Modifier group revisions (Plan 108): `create_modifier_group_revision`
  without `expectedRevision` makes a new group, and it is refused with
  `resource_already_exists` when the group exists. With `expectedRevision`,
  the latest revision, it adds the next revision; any other value is refused
  with `stale_resource_revision`. A menu entry pins one revision of each
  group, and a publication pins the latest one. The buyer menu, checkout and
  the food service resources use the pinned revision, so a new revision
  changes nothing for a buyer until a publication pins it. The resources list
  the latest revision of each group and each older revision that a published
  menu pins. An order line keeps the revision, name and price of each option.
  Square's catalog, the reference for a café counter, also versions a
  modifier list; Shopify has no modifier object.
- Menu languages (Plan 103): a menu can name its `sourceLanguage` (`en` or
  `ja`), up to three translation `languages`, and the `translations` of its
  name. A section can carry the translations of its name, and a menu entry
  its own `name` and `description` with their `translations`. Each
  translation is in one of the menu's `languages`, once for each record; a
  menu with translations names its source language, and the source language
  is not a translation language. Any other menu is refused with
  `resource_relationship_invalid`. The buyer catalog carries every
  language of a menu: a buyer page shows each translation in the buyer's
  language, and the source text for a field that has none. The publisher
  sends only the translations of the current source text, so a buyer never
  reads an old translation. A menu entry without `name` shows the product
  title. Shopify reads one language for each request
  (`@inContext(language:)`); here the buyer page chooses, so one cached
  catalog serves every language and a change of language reads nothing.
  A modifier group and each of its options can carry the `translations` of
  their names, at most one in each language, or the command is refused with
  `resource_relationship_invalid`. A group has no languages of its own: its
  names are in the source language of the menus that use it, and a buyer
  page shows the translation in the buyer's language when the menu has that
  language. A group revision does not change, so its translations always
  translate its names. An order line keeps the source name of each option.
- Pickup queue: `GET …/food-service/pickup-queue` lists the open pickups,
  oldest first in each stage: `preparing` (`requested`) and `ready`
  (`ready_for_pickup`). Each entry has the order's pickup code, its lines and
  modifiers, the revisions and the payment that staff commands need, and the
  state of its preparation ticket. It also has `placedAt`, when the buyer
  placed the order, `expectedBy`, the promise of the fulfillment, and
  `pickupChosen`, which is true when the buyer chose that time. Its `channel`
  follows the rule of the order times: the four channels with `channels=1`,
  else `online` and `counter`. An order with a
  chosen time waits: it takes its place 15 minutes before the time, and not
  before it entered the queue. The answer is `commerce.pickup-queue.v2`. Its
  objects are open, and the client still reads version 1. A line can name its
  `variantId`, so an app shows the photo of the product beside the line. The
  queue names no buyer. The entry of a gift order has `orderDetails`, with the
  card message and the noshi that staff prepare. The pickup code comes
  from the order's ID (`commercePickupCode`), so a buyer's page and a staff
  screen agree; two open orders can share a code, about once in 26,000 pairs.
- Sold out today: `POST …/food-service/sold-out-marks` marks one variant as
  sold out at one location until the next midnight in the time zone that the
  command names, or clears the mark. It holds on every menu of that location
  and for a catalog line of the variant. The menu shows the item as
  `unavailable`, and a cart or a checkout refuses it (`checkout.soldOut`), also
  on the refresh of an earlier quote. The mark does not change a stock count.
  A checkout that was already quoted keeps its stock and can still be paid. The
  mark is not in the feed. `GET …/food-service/sold-out-marks` lists the marks
  that are active now.
- Sell-outs (Plan 106): each mark also opens a period off sale; a cleared mark
  closes it, and the next midnight ends one that no one clears. A second mark
  while a period is open opens no new period.
  `POST …/food-service/sell-out-asks` (`commerce.record-sell-out-ask.v1`)
  records one customer who asked for a product off sale (`asked`, with the
  client's `askId`, the location, the variant and `counter` or `agent`), or
  takes an ask back (`withdrawn`). It holds no customer data. The command
  refuses a variant that a menu serving now at the location can sell
  (`resource_relationship_invalid`, field `ask.onSale`), an `askId` that
  exists, and an unknown location or variant. It is not in the feed.
  `GET …/food-service/reports/sell-outs?locationId=&timeZone=&start=&end=`
  gives one row for each local day and variant with a sale, a period off
  sale, an ask or waste: the pieces sold, the periods off sale (`mark`, or
  `stock` when an order took the available count of the counted item of the
  variant's direct plan below one piece, until the next change that brings it
  back on the same day), the pieces sold up to the first period, the asks,
  and the waste and damage pieces of the counted item. The read walks back
  from the position's available count now: an order takes its pieces when it
  is placed, every other movement except a sale moves the count when it
  occurs. So a sell-out writes no row. It also gives, for each weekday, the orders of
  each local half hour from the 8 weeks that end at `end` (`orderCurves`).
  With `productCurves=1` it also gives, for each variant and weekday, the
  pieces of each local half hour from the days of the same 8 weeks on which the
  variant sold a piece and had no period off sale, `mark` or `stock`
  (`productCurves`, with the `days` and the `soldPieces`). A period belongs to
  the day on which it starts. A variant and weekday with no such day has no
  curve. Without the parameter the answer has no `productCurves` key, because
  the objects of the answer are strict and a reader before Plan 106 D6 refuses
  a key that it does not know. An engine before D6 ignores the parameter and
  answers without the key, which the field's reader accepts. So the engine and
  its readers release in either order. An
  order counts at the location when it is a Register sale there, when another
  order, such as a QR pickup order, has a fulfillment there, or when the
  merchant has one location. `ordersWithoutLocation` counts the orders with no
  location and no fulfillment. The window is at most 57 days.
  The read writes nothing. Proof: `sell-out-journey.test.ts`.
- Shop hours (Plan 102): `PUT …/food-service/shop-hours` replaces the
  opening hours of the merchant's shop: an IANA time zone, seven days from
  Monday (each `closed`, or an opening and a closing minute of the day), and
  special days that change one date, such as a holiday, with a reason.
  Pantry owns the hours and sends them after each save, so the last set
  wins. The merchant keeps the special days from the shop's today on; the
  same hours again write nothing and answer `unchanged`, and a change
  answers `set` with the next revision. `GET …/food-service/shop-hours`
  reads them (revision 0 and null hours: never set). The buyer catalog
  carries them, and a buyer's pickup checkout outside them is refused with
  `shop_closed` (section 11): at the chosen pickup time under order ahead,
  else now. Order ahead offers no pickup time when the shop is closed, for
  example on a holiday. The table is `food_service_shop_hours` (schema 98).
  The hours are not in the feed. A paused plugin
  shows no hours and refuses no checkout. Proof: `shop-hours-journey.test.ts`.
- Shop day close (Plan 110 phase 2): a day of the shop runs from the close
  of the day before, or from midnight in the time zone of the shop hours
  when that day had no close, to now. So a day with no close runs from
  midnight to midnight, a sale after a close goes into the next day, and no
  sale counts in two days. A sale belongs to the day of its capture: the
  payment's `capturedAt`, which a refunded payment keeps since this change
  (section 15), or else the `recorded_at` of its cash or bank transfer. An
  order counts in a day when every captured payment of it falls in the
  window. `GET …/food-service/shop-days/open` gives the open day: the sales
  for each channel (`counter`, `online`, `marketplace`, `agent`, from the
  order's origin) and rate (0, 8 or 10 %, from each line's tax and price with
  the rule of the counter receipt, `lineTaxRateBasisPoints`) and `export`,
  with tax included and the sum of the line taxes; the order charges
  (shipping with the order's tax beyond its lines, duty, `foreign_tax`,
  service fee, tip, rounding), each with `export`. An order whose checkout's
  shipping quote has a `destinationCountry` that is not `JP` (the
  `japan_export` plugin) is an export: each line counts at 0 % with
  `export: true`, its amount after its discounts without the foreign tax and
  tax 0; its shipping is a charge with `export: true` and no tax; and the
  order's whole tax (`totals.tax`, the foreign tax of the lines and the
  shipping) is the charge `foreign_tax`, so the sales and the charges still
  add up to the total. The
  tenders (`cash` or `bank_transfer` from the manual tender, `stored_value`,
  or `provider` with the `payment_provider` of the captured payment attempt
  of the order's checkout, `square_pos` for a Point of Sale handoff, and the
  method when known); the refunds whose attempt succeeded in the window or
  whose manual cash refund was recorded in it, one time each (cash for a
  manual cash refund, else the tender of its payment), with the rate of the
  order when it has one and the tax that went back (the tax of each line that
  went back whole, the part of a line's tax rounded down, and the tax that the
  refund names apart; a cash refund with no attempt takes the tax in its
  amount at the order's rate, rounded down), so a refund takes back the tax
  of its receipt; the cash (the float that the close before left, the
  cash sales, the cash refunds); the `disputes`, one row for each payment
  dispute that opened in the window and one for each that was won or lost in
  it (one dispute can give two rows in one day), with `disputeId`, `orderId`,
  `change` (`opened`, `won`, `lost`), the `provider` and the `method` of the
  disputed payment as its tender gives them (null when unknown) and the
  `amount`; the `unplacedCaptures`, one row for each capture with no order
  that opened in the window (`opened_at`) and one for each that staff
  resolved in it (`resolvedAt` of `capture_json`), with `paymentAttemptId`,
  `change` (`opened`, `refunded`, `placed_by_hand`), the `provider` of the
  attempt's binding (`square_pos` for a handoff; null when the attempt is
  not known) and the `amount`; and the exceptions. An order with an
  exception adds no sales and no tenders: `capture_time_unknown`,
  `order_paid_across_days`, `currency_mismatch`, `payment_kind_unknown`,
  `rate_unknown` and `order_totals_unmatched` (its sales and charges do not
  add up to its total). A refund of an order with several rates keeps no
  rate and gives `refund_rate_unknown`. Every sum is an integer in minor
  units. The read answers 409 `shop_hours_not_set` with no hours, and 409
  `shop_currency_unknown` for a shop with no offer and no close.
  `POST …/food-service/shop-days/close` (`commerce.close-shop-day.v1`, body
  `countedCash`, `cashPaidOut`, `nextFloat`, and `openingFloat` only on the
  shop's first close: the float that the drawer started with, else 0)
  computes the day at the command's time and keeps it in `shop_day_close`
  (schema 104): the window,
  the time zone, the float, the cash sales and refunds, the cash paid out,
  the expected cash (float + cash sales − cash refunds − cash paid out), the
  counted cash, the difference (counted − expected), the next float and the
  frozen summary. The close id comes from the idempotency key, so a repeat
  answers the first close. It refuses `shop_hours_not_set`,
  `day_already_closed` (with the `businessDate` and the `closeId`) for a
  second close of the shop's local date, and `resource_relationship_invalid`
  for money in another currency than the day, or (field `openingFloat`) for
  an `openingFloat` after the shop's first close. The feed gives
  `shop_day.closed` with the resource `shop_day_close`.
  `GET …/food-service/shop-days/closes/:closeId` reads one close, and
  `GET …/food-service/shop-days?from=&to=` lists the closes of those local
  dates, newest first, at most 100. Schema 104 also indexes each payment by
  its `capturedAt` (`payment_captured_at`), so the day reads only its own
  payments. Schema 105 gives `payment_dispute` the columns `opened_at` (the
  first observation) and `resolved_at` (set when the dispute is won or lost,
  and only then), written by its one writer as UTC with milliseconds and
  backfilled from `dispute_json` (`observedAt`, else `resolvedAt`; and
  `resolvedAt`), with an index on each, so the day reads only the disputes
  of its window. The reads write nothing; a close writes one row and one
  event. Proof: `shop-day-close-journey.test.ts` and
  `shop-day-payments-journey.test.ts`.
- Menu hours: a menu's `validity` is `always`, one `window`, or a repeating
  `schedule`: an IANA time zone and 1 to 28 slots. Each slot names its days and
  a start and an end (`HH:MM`, `24:00` for the end of a day) on that day; a slot
  that passes midnight is two slots. Outside its slots a buyer does not see the
  menu, and a cart or a checkout refuses its lines, except under order ahead
  (section on checkout, rule 7). A catalog snapshot can show
  the old state for up to 2 seconds, as for a sold-out item (section on
  storefront reads). Proof: `sold-out-and-slots-journey.test.ts`.
- Purchasing: the purchasing preset of the entity plane (`supplier_directory`,
  `replenishment_queue` and `supply_cost_terms` pack prices and 7-day volume
  tiers on `inventory_item`) and the replenishment reconciler. A purchase
  request's `status` moves through the `purchase_request` machine. Staff
  move it to `requested` and `expected`; `partial`, `late` and `received`
  come from the receipts that name the request and from its expected
  delivery. A list patch that moves the status where the machine or that
  evidence does not allow is refused with `invalid_attribute_value`
  (`status`). A receipt that names a request that receipts already cover is
  refused (`purchase.entryId`), also before the reconciler runs.
  The `supplier_directory` list is at revision 2
  (`SUPPLIER_DIRECTORY_LIST_REVISION`): revision 2 adds the optional
  `invoice_registration_number` (a short text of at most 14 characters, the
  supplier's T-number). A publication of a preset gives a merchant the next
  revision of a list when the next revision only adds optional attributes;
  any other difference is still refused as drift (409). The entries keep
  their revision. A `patch_commerce_list_entry` replaces each value of an
  entry and checks it against the current revision of the list, so the
  patch also moves the entry to that revision.
- Production demand uses the production request list. Each request moves from
  `requested` to `accepted`, then `scheduled` and finally `completed`. A completed
  request keeps its history and accepts no more batches. Completion does not
  change inventory. Schema 109 adds the completed option to existing lists.
- Japan export shipping: section 14.

Proof: `checkout-persistence.test.ts`, `purchasing-replenishment.test.ts`,
`plan33-core-acceptance.test.ts`.

Plugins (Plan 77 step 3):

- The plugin contract is TypeScript data (`packages/commerce-contracts/src/plugin-definitions.ts`):
  identity, the plugins that it depends on, and its contributions (routes,
  checkout pipeline steps and settings). `src/commerce-plugins.ts` lists
  the built-in plugins. A route that two plugins own, an unknown dependency
  or a circular one fails
  `pnpm --filter @kiji-kinetics/commerce-contracts commerce-data:check`; a
  plugin route that the route table does not have stops Commerce at start.
- Built-in plugins: collections, media, markets, discounts, customers,
  returns and exchanges, gift cards and store credit, food service,
  purchasing, production demand and Japan export shipping. Each is active for every
  merchant until the merchant pauses it.
- `GET …/plugins` lists them with each merchant's state and revision. A
  preview of a pause or a resume names the routes that close or open, the
  checkout steps, the refusal if any, and what the plugin's data leaves:
  open gift card and store credit balances and the checkouts that hold
  some, or active discounts and their held uses. It changes nothing.
- A pause (`plugin` machine, Appendix D) closes the plugin's routes with
  404 `plugin_paused` and skips its checkout steps: discount codes and gift
  card codes are ignored, and a market is refused. Its data stays, and a
  resume restores it as it was. A plugin that an active plugin depends on
  cannot pause (`plugin.dependents`), and a plugin cannot resume while one
  that it needs is paused. No built-in plugin depends on another now.
- A built-in plugin's settings: `PUT …/plugins/:pluginId/settings`
  (`configure_plugin`, `plugin.configured`) sets all of them with the
  plugin's revision; a setting that the command leaves out goes back to
  the plugin's default. A key that the definition does not name, a value of
  another kind or one that the plugin refuses is refused
  (`plugin.settings.<key>`). The list shows each setting with the defaults
  filled in, and a pause or a resume keeps them. Schema 79 adds the
  settings to the plugin state. The returns plugin's `returnWindowDays` is
  the first setting (section 15).
- Merchant plugins, which an agent wrote for one merchant and which ran in
  QuickJS, are removed (Refactor 19 step 6). Schema 99 drops their tables
  (versions, installations, failures, fields, entity type owners, handlers
  and actions) and the plugin state rows of plugins that are not built in.
  The entity types that they added stay in the entity plane with their
  records. A quote from before schema 99 can still name the merchant plugin
  runs that checked it (`pluginRuns`), and its digest covers them; no new
  quote has them.

Proof: `plugin-journey.test.ts`, `plugin-settings-journey.test.ts`,
`food-service-pause-journey.test.ts`, `japan-export-pause-journey.test.ts`.

A plugin returns no operations; only the core changes data.

### Recipe revisions

`POST /v1/admin/merchants/:merchantId/food-service/recipes` creates the next
active revision of the given recipe ID. A new recipe starts at revision 1.
Each write requires the current merchant revision and an idempotency key.
A stale merchant revision refuses the write. A retry returns its original receipt.
A revision can hold a `method`: at most 60 steps, each a `text` of at most 600
characters and an optional `detail` of at most 60 characters. In a text,
`@{inventoryItemId}` names an ingredient. A write without `method` keeps the steps
of the revision before it; an empty list removes them.
Earlier recipe revisions remain immutable. Snapshots return the latest revision.
Menus, preparation and production resolve their explicitly selected revision,
so a recipe edit does not change an existing menu or production request.

## 22. Not built yet

| Area                                   | Shopify reference             | Status                      | Owner           |
| -------------------------------------- | ----------------------------- | --------------------------- | --------------- |
| Bulk CSV import and export             | Bulk operations, CSV import   | Planned                     | Plan 76 phase 8 |
| Subscriptions                          | Selling plans                 | Planned                     | Plan 76 phase 8 |
| Selling gift cards online              | Gift card products            | Deferred                    | Plan 76 phase 8 |
| Tax adapter                            | Shopify Tax                   | Planned; needs its own plan | none yet        |
| Fulfillment orders and stock transfers | Fulfillment orders, transfers | Planned; needs its own plan | none yet        |
| Bundles                                | Bundles                       | Planned; needs its own plan | none yet        |
| Shopify import tool                    | none                          | Planned; a separate plan    | none yet        |

## 23. Non-goals

- Themes, an online store editor, blogs and pages. Commerce is headless.
- An app store or a public extension marketplace.
- Holding buyer funds. The payment provider holds funds.
- Shopify API compatibility. The API shapes and names are Commerce's own.
- Commerce state with more than one writer. Each merchant keeps one writer.

## Appendix A. API index

Every route of `src/http-routes.ts`, with its access: a scope (Appendix B),
`operator` (the operator token only), or `buyer` (a storefront route, which
takes a buyer session where it needs one). The Worker also answers
`GET /health`, `POST /v1/providers/komoju/webhooks/:merchantId/:bindingId`,
and `GET /v1/public/shop-names/:name` (§4) outside the route table.

<!-- commerce-spec:routes:start -->

| Method   | Path                                                                                                         | Route kind                                 | Access             | Command                                          | Section |
| -------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------ | ------------------------------------------------ | ------- |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/sessions`                                        | `create_buyer_session`                     | buyer              |                                                  | §7      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/catalog`                                         | `read_buyer_catalog`                       | buyer              |                                                  | §7      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/catalog/search`                                  | `search_buyer_catalog`                     | buyer              |                                                  | §7      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/pickup-times`                                    | `read_buyer_pickup_times`                  | buyer              |                                                  | §7      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/delivery-dates`                                  | `read_buyer_delivery_dates`                | buyer              |                                                  | §11     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/carts`                                           | `create_buyer_cart`                        | buyer              |                                                  | §11     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/carts/:cartId`                                   | `read_buyer_cart`                          | buyer              |                                                  | §11     |
| `PUT`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/carts/:cartId`                                   | `replace_buyer_cart`                       | buyer              |                                                  | §11     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/address-validations`                             | `validate_buyer_shipping_address`          | buyer              |                                                  | §11     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/postal-codes/:postalCode`                        | `read_postal_code`                         | buyer              |                                                  | §11     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts`                                       | `create_buyer_checkout`                    | buyer              |                                                  | §11     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId`                           | `read_buyer_checkout`                      | buyer              |                                                  | §11     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/payment-sessions`          | `create_buyer_payment_session`             | buyer              |                                                  | §12     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/payment-cancellations`     | `cancel_buyer_payment`                     | buyer              |                                                  | §12     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/payment`                   | `read_buyer_checkout_payment`              | buyer              |                                                  | §12     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/payment-refreshes`         | `refresh_buyer_payment`                    | buyer              |                                                  | §12     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/reconcile`                 | `reconcile_buyer_payment`                  | buyer              |                                                  | §12     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/refresh`                   | `refresh_buyer_checkout`                   | buyer              |                                                  | §11     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/order`                     | `read_buyer_order`                         | buyer              |                                                  | §13     |
| `GET`    | `/v1/admin/merchants/:merchantId/counter-sales/:checkoutId`                                                  | `read_counter_sale`                        | orders:read        |                                                  | §11     |
| `POST`   | `/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/reconciliation`                                   | `reconcile_counter_sale_payment`           | orders:write       |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/handoff-result`                                   | `record_counter_sale_handoff_result`       | orders:write       |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/refund-reconciliation`                            | `reconcile_counter_sale_refund`            | orders:write       |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/point-of-sale-configurations`                                               | `list_point_of_sale_configurations`        | settings:read      |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/point-of-sale-configurations`                                               | `publish_point_of_sale_configuration`      | settings:write     |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/point-of-sale-configurations/:pantryLocationId`                             | `read_point_of_sale_configuration`         | settings:read      |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/checkout-profiles`                                                          | `list_checkout_profiles`                   | settings:read      |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/checkout-profiles`                                                          | `create_checkout_profile`                  | settings:write     |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/checkout-profile-activations`                                               | `list_checkout_profile_activations`        | settings:read      |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts`                                                                | `list_storefronts`                         | settings:read      |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId`                                                  | `read_storefront`                          | settings:read      |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/shop-name`                                        | `read_storefront_shop_name`                | settings:read      |                                                  | §4      |
| `PUT`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/shop-name`                                        | `set_storefront_shop_name`                 | settings:write     |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/pickup-ahead`                                     | `read_storefront_pickup_ahead`             | settings:read      |                                                  | §4      |
| `PUT`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/pickup-ahead`                                     | `set_storefront_pickup_ahead`              | settings:write     |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/delivery-schedule`                                | `read_storefront_delivery_schedule`        | settings:read      |                                                  | §11     |
| `PUT`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/delivery-schedule`                                | `set_storefront_delivery_schedule`         | settings:write     |                                                  | §11     |
| `GET`    | `/v1/admin/merchants/:merchantId/shop-location`                                                              | `read_shop_location`                       | settings:read      |                                                  | §4      |
| `PUT`    | `/v1/admin/merchants/:merchantId/shop-location`                                                              | `set_shop_location`                        | settings:write     |                                                  | §4      |
| `PUT`    | `/v1/admin/merchants/:merchantId/checkout-profiles/:checkoutProfileId/draft`                                 | `replace_checkout_profile_draft`           | settings:write     |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/checkout-profiles/:checkoutProfileId/publication`                           | `publish_checkout_profile`                 | settings:write     |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/checkout-profiles/:checkoutProfileId/retirement`                            | `retire_checkout_profile`                  | settings:write     |                                                  | §4      |
| `PUT`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/checkout-profile-activation`                      | `activate_checkout_profile`                | settings:write     |                                                  | §4      |
| `GET`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/checkout-profile-activation`                      | `read_active_checkout_profile`             | settings:read      |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/list-entry`                                                    | `entity_plane_list_entry`                  | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/query`                                                         | `entity_plane_query`                       | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/query-plan`                                                    | `entity_plane_query_plan`                  | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/capability-metadata`                                           | `entity_plane_capability_metadata`         | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/published-resources`                                           | `entity_plane_published_resource_metadata` | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/export-preset`                                                 | `entity_plane_export_preset`               | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/relationship-step`                                             | `entity_plane_relationship_step`           | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/commands`                                                      | `entity_plane_command`                     | entity_plane:write |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/entity-plane/changes`                                                       | `entity_plane_changes`                     | entity_plane:read  |                                                  | §20     |
| `POST`   | `/v1/internal/merchants/:merchantId/entity-plane/system-extensions`                                          | `entity_plane_system_extensions`           | entity_plane:read  |                                                  | §20     |
| `PUT`    | `/v1/admin/merchants/:merchantId`                                                                            | `provision_merchant`                       | operator           |                                                  | §3      |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/product-sales`                                                      | `read_product_sales`                       | orders:read        |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/failed-payments`                                                    | `read_failed_payments`                     | orders:read        |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/payments`                                                           | `read_payments`                            | orders:read        |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/unplaced-captures`                                                          | `list_unplaced_captures`                   | orders:read        |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/payment-disputes`                                                           | `list_payment_disputes`                    | orders:read        |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/unplaced-captures/:paymentAttemptId/resolution`                             | `resolve_unplaced_capture`                 | orders:write       |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/order-times`                                                        | `read_order_times`                         | orders:read        |                                                  | §14     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/sales-timeline`                                                     | `read_sales_timeline`                      | orders:read        |                                                  | §14     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/sku-demand-timeline`                                                | `read_sku_demand_timeline`                 | orders:read        |                                                  | §14     |
| `GET`    | `/v1/admin/merchants/:merchantId/reports/bank-payouts`                                                       | `read_bank_payouts`                        | orders:read        |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/snapshot`                                                                   | `read_snapshot`                            | orders:read        |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/revision`                                                                   | `read_merchant_revision`                   | catalog:read       |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/catalog`                                                                    | `read_merchant_catalog`                    | catalog:read       |                                                  | §20     |
| `GET`    | `/v1/admin/merchants/:merchantId/migration-inventory`                                                        | `read_migration_inventory`                 | operator           |                                                  | §3      |
| `POST`   | `/v1/admin/merchants/:merchantId/locations`                                                                  | `create_location`                          | settings:write     | `commerce.create-location.v1`                    | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/catalog/listings`                                                           | `prepare_catalog_listing`                  | catalog:write      | `commerce.prepare-catalog-listing.v1`            | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/products/:productId/description`                                            | `update_product_description`               | catalog:write      | `commerce.update-product-description.v1`         | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/products/:productId`                                                        | `update_product`                           | catalog:write      | `commerce.update-product.v1`                     | §5      |
| `DELETE` | `/v1/admin/merchants/:merchantId/products/:productId`                                                        | `delete_product`                           | catalog:write      | `commerce.delete-product.v1`                     | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/variants/:variantId`                                                        | `update_variant`                           | catalog:write      | `commerce.update-variant.v1`                     | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/offers/:offerId`                                                            | `update_offer`                             | catalog:write      | `commerce.update-offer.v1`                       | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/storefronts/:storefrontId/tax`                                              | `update_storefront_tax`                    | settings:write     | `commerce.update-storefront-tax.v1`              | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/edits`                                                      | `edit_order`                               | orders:write       | `commerce.edit-order.v1`                         | §13     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/manual-payment`                                             | `record_order_manual_payment`              | orders:write       | `commerce.record-order-manual-payment.v1`        | §13     |
| `GET`    | `/v1/admin/merchants/:merchantId/notifications`                                                              | `list_notifications`                       | customers:read     |                                                  | §16     |
| `GET`    | `/v1/admin/merchants/:merchantId/events`                                                                     | `read_events`                              | events:read        |                                                  | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/events/:resourceKind/:resourceId`                                           | `read_resource_events`                     | events:read        |                                                  | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/changes`                                                                    | `read_changes`                             | events:read        |                                                  | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/feed-consumers/:consumerId`                                                 | `read_feed_consumer`                       | events:read        |                                                  | §18     |
| `PUT`    | `/v1/admin/merchants/:merchantId/feed-consumers/:consumerId`                                                 | `advance_feed_consumer`                    | events:read        |                                                  | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/payment-accounts`                                                           | `list_payment_accounts`                    | settings:read      |                                                  | §12     |
| `PUT`    | `/v1/admin/merchants/:merchantId/payment-accounts/square`                                                    | `link_square_account`                      | settings:write     |                                                  | §12     |
| `PUT`    | `/v1/admin/merchants/:merchantId/payment-accounts/komoju`                                                    | `link_komoju_account`                      | settings:write     |                                                  | §12     |
| `PUT`    | `/v1/admin/merchants/:merchantId/square/connection`                                                          | `connect_square`                           | settings:write     |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/square/connection`                                                          | `read_square_connection`                   | settings:read      |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/square/connection/revocation`                                               | `disconnect_square`                        | settings:write     |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/square/locations`                                                           | `list_square_locations`                    | settings:read      |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/square/devices`                                                             | `list_square_devices`                      | settings:read      |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/square/device-codes`                                                        | `create_square_device_code`                | settings:write     |                                                  | §12     |
| `GET`    | `/v1/admin/merchants/:merchantId/square/device-codes/:deviceCodeId`                                          | `read_square_device_code`                  | settings:read      |                                                  | §12     |
| `POST`   | `/v1/internal/merchants/:merchantId/komoju-webhooks/:paymentProviderBindingId`                               | `receive_komoju_webhook`                   | operator           |                                                  | §12     |
| `GET`    | `/v1/internal/merchants/:merchantId/storefronts/:storefrontId/catalog-snapshot`                              | `read_catalog_snapshot`                    | operator           |                                                  | §7      |
| `GET`    | `/v1/internal/merchants/:merchantId/storefronts/:storefrontId/frame-ancestors`                               | `read_frame_ancestors`                     | operator           |                                                  | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/closure`                                                                    | `close_merchant`                           | operator           |                                                  | §3      |
| `PUT`    | `/v1/admin/merchants/:merchantId/app-installations/:appId`                                                   | `install_app`                              | operator           |                                                  | §3      |
| `GET`    | `/v1/admin/merchants/:merchantId/app-installations/:appId`                                                   | `read_app_installation`                    | operator           |                                                  | §3      |
| `POST`   | `/v1/admin/merchants/:merchantId/app-installations/:appId/revocation`                                        | `uninstall_app`                            | operator           |                                                  | §3      |
| `GET`    | `/v1/admin/merchants/:merchantId/orders`                                                                     | `list_orders`                              | orders:read        |                                                  | §13     |
| `GET`    | `/v1/admin/merchants/:merchantId/orders/:orderId`                                                            | `read_order_record`                        | orders:read        |                                                  | §13     |
| `POST`   | `/v1/admin/merchants/:merchantId/archive-runs`                                                               | `run_archive`                              | operator           |                                                  | §19     |
| `POST`   | `/v1/admin/merchants/:merchantId/webhook-subscriptions`                                                      | `create_webhook_subscription`              | webhooks:write     | `commerce.create-webhook-subscription.v1`        | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/webhook-subscriptions`                                                      | `list_webhook_subscriptions`               | events:read        |                                                  | §18     |
| `POST`   | `/v1/admin/merchants/:merchantId/webhook-subscriptions/:subscriptionId/restart`                              | `restart_webhook_subscription`             | webhooks:write     | `commerce.restart-webhook-subscription.v1`       | §18     |
| `POST`   | `/v1/admin/merchants/:merchantId/webhook-subscriptions/:subscriptionId/secret-rotations`                     | `rotate_webhook_secret`                    | webhooks:write     | `commerce.rotate-webhook-secret.v1`              | §18     |
| `DELETE` | `/v1/admin/merchants/:merchantId/webhook-subscriptions/:subscriptionId`                                      | `delete_webhook_subscription`              | webhooks:write     | `commerce.delete-webhook-subscription.v1`        | §18     |
| `GET`    | `/v1/admin/merchants/:merchantId/orders/:orderId/changes`                                                    | `read_order_changes`                       | orders:read        |                                                  | §13     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/order/balance-checkouts`   | `open_buyer_order_balance`                 | buyer              |                                                  | §13     |
| `GET`    | `/v1/admin/merchants/:merchantId/plugins`                                                                    | `list_plugins`                             | settings:read      |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/plugins/:pluginId/previews`                                                 | `preview_plugin_change`                    | settings:read      |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/plugins/:pluginId/pause`                                                    | `pause_plugin`                             | settings:write     | `commerce.pause-plugin.v1`                       | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/plugins/:pluginId/resume`                                                   | `resume_plugin`                            | settings:write     | `commerce.resume-plugin.v1`                      | §21     |
| `PUT`    | `/v1/admin/merchants/:merchantId/plugins/:pluginId/settings`                                                 | `configure_plugin`                         | settings:write     | `commerce.configure-plugin.v1`                   | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/channel-listings`                                                           | `place_channel_listing`                    | catalog:write      | `commerce.place-channel-listing.v1`              | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-storefronts`                                                         | `configure_pickup_storefront`              | settings:write     | `commerce.configure-pickup-storefront.v1`        | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/shipping-storefronts`                                                       | `configure_shipping_storefront`            | settings:write     | `commerce.configure-shipping-storefront.v1`      | §4      |
| `POST`   | `/v1/admin/merchants/:merchantId/in-person-checkouts`                                                        | `create_in_person_checkout`                | orders:write       | `commerce.create-in-person-checkout.v1`          | §11     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts`                                                           | `create_pickup_checkout`                   | orders:write       | `commerce.create-pickup-checkout.v1`             | §11     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/payment-attempts`                              | `begin_checkout_payment`                   | orders:write       | `commerce.begin-checkout-payment.v1`             | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/payment-attempts/in-person-collections`        | `collect_in_person_checkout_payment`       | orders:write       | `commerce.collect-in-person-checkout-payment.v1` | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/counter-sales/:checkoutId/cash-payment`                                     | `record_counter_cash_payment`              | orders:write       | `commerce.record-counter-cash-payment.v1`        | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/payment-attempts/:paymentAttemptId/captures`   | `record_checkout_payment_capture`          | payments:record    | `commerce.record-checkout-payment-capture.v1`    | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/payment-dispute-observations`                                               | `observe_payment_dispute`                  | payments:record    |                                                  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/payment-attempts/:paymentAttemptId/placements` | `place_paid_checkout`                      | orders:write       | `commerce.place-paid-checkout.v1`                | §13     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/pickup-fulfillments/:fulfillmentId/ready`                   | `mark_pickup_ready`                        | orders:write       | `commerce.mark-pickup-ready.v1`                  | §14     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/pickup-fulfillments/:fulfillmentId/complete`                | `complete_pickup`                          | orders:write       | `commerce.complete-pickup.v1`                    | §14     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/cancellations`                                              | `cancel_order`                             | orders:write       | `commerce.cancel-order.v1`                       | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/refunds`                                                    | `refund_order`                             | orders:write       | `commerce.refund-order.v1`                       | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/manual-cash-refunds`                                        | `record_counter_manual_cash_refund`        | orders:write       | `commerce.record-counter-manual-cash-refund.v1`  | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/provider-refunds`                                           | `record_provider_refund`                   | orders:write       | `commerce.record-provider-refund.v1`             | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/tender-refunds`                                             | `refund_order_tenders`                     | orders:write       | `commerce.refund-order-tenders.v1`               | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/payment-attempts/:paymentAttemptId/resolution` | `resolve_checkout_payment`                 | payments:record    | `commerce.resolve-checkout-payment.v1`           | §12     |
| `POST`   | `/v1/admin/merchants/:merchantId/pickup-checkouts/:checkoutId/expiration`                                    | `expire_checkout`                          | orders:write       | `commerce.expire-checkout.v1`                    | §11     |
| `POST`   | `/v1/admin/merchants/:merchantId/shipments/:shipmentId/label-rates`                                          | `quote_shipment_label_rate`                | orders:write       | `commerce.quote-shipment-label-rate.v1`          | §14     |
| `POST`   | `/v1/admin/merchants/:merchantId/shipments/:shipmentId/labels`                                               | `purchase_shipping_label`                  | orders:write       | `commerce.purchase-shipping-label.v1`            | §14     |
| `POST`   | `/v1/admin/merchants/:merchantId/shipments/:shipmentId/tracking`                                             | `record_shipping_tracking`                 | orders:write       | `commerce.record-shipping-tracking.v1`           | §14     |
| `GET`    | `/v1/admin/merchants/:merchantId/offers/:offerId/price-policy`                                               | `read_offer_price_policy`                  | catalog:read       |                                                  | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/offers/:offerId/price-policy`                                               | `set_offer_price_policy`                   | catalog:write      |                                                  | §5      |
| `DELETE` | `/v1/admin/merchants/:merchantId/offers/:offerId/price-policy`                                               | `disable_offer_price_policy`               | catalog:write      |                                                  | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/offers/:offerId/price`                                                      | `adjust_offer_price`                       | catalog:write      | `commerce.adjust-offer-price.v1`                 | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/shipments/:shipmentId/tracking-attachment`                                  | `attach_fulfillment_tracking`              | orders:write       | `commerce.attach-fulfillment-tracking.v1`        | §14     |
| `GET`    | `/v1/admin/merchants/:merchantId/inventory/snapshot`                                                         | `read_stock_snapshot`                      | inventory:read     |                                                  | §8      |
| `POST`   | `/v1/admin/merchants/:merchantId/actions/publish-catalog-listing`                                            | `publish_catalog_listing`                  | catalog:write      | `commerce.publish-catalog-listing.v1`            | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/inventory/items`                                                            | `create_inventory_item`                    | inventory:write    | `commerce.create-inventory-item.v1`              | §8      |
| `POST`   | `/v1/admin/merchants/:merchantId/inventory/positions`                                                        | `open_inventory_position`                  | inventory:write    | `commerce.open-inventory-position.v1`            | §8      |
| `POST`   | `/v1/admin/merchants/:merchantId/inventory/receipts`                                                         | `receive_inventory`                        | inventory:write    | `commerce.receive-inventory.v3`                  | §8      |
| `POST`   | `/v1/admin/merchants/:merchantId/inventory/reconciliations`                                                  | `reconcile_inventory`                      | inventory:write    | `commerce.reconcile-inventory.v1`                | §8      |
| `POST`   | `/v1/admin/merchants/:merchantId/deliveries/:deliveryId/acknowledgements`                                    | `acknowledge_delivery`                     | events:read        |                                                  | §18     |
| `POST`   | `/v1/admin/merchants/:merchantId/collections`                                                                | `create_collection`                        | catalog:write      | `commerce.create-collection.v1`                  | §6      |
| `GET`    | `/v1/admin/merchants/:merchantId/collections`                                                                | `list_collections`                         | catalog:read       |                                                  | §6      |
| `PUT`    | `/v1/admin/merchants/:merchantId/collections/:collectionId`                                                  | `update_collection`                        | catalog:write      | `commerce.update-collection.v1`                  | §6      |
| `POST`   | `/v1/admin/merchants/:merchantId/collections/:collectionId/deletion`                                         | `delete_collection`                        | catalog:write      | `commerce.delete-collection.v1`                  | §6      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/collections`                                     | `list_buyer_collections`                   | buyer              |                                                  | §6      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/collections/:handle`                             | `read_buyer_collection`                    | buyer              |                                                  | §6      |
| `POST`   | `/v1/admin/merchants/:merchantId/customers`                                                                  | `create_customer`                          | customers:write    | `commerce.create-customer.v1`                    | §16     |
| `PUT`    | `/v1/admin/merchants/:merchantId/customers/:customerId`                                                      | `update_customer`                          | customers:write    | `commerce.update-customer.v1`                    | §16     |
| `POST`   | `/v1/admin/merchants/:merchantId/customers/:customerId/erasure`                                              | `erase_customer`                           | customers:write    | `commerce.erase-customer.v1`                     | §16     |
| `GET`    | `/v1/admin/merchants/:merchantId/customers/:customerId`                                                      | `read_customer`                            | customers:read     |                                                  | §16     |
| `GET`    | `/v1/admin/merchants/:merchantId/customers/:customerId/export`                                               | `export_customer`                          | customers:read     |                                                  | §16     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/customer-sign-ins`                               | `request_customer_sign_in`                 | buyer              |                                                  | §16     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/customer-sign-ins/:challengeId/verification`     | `verify_customer_sign_in`                  | buyer              |                                                  | §16     |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/customer`                                        | `read_buyer_customer`                      | buyer              |                                                  | §16     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/customer/addresses`                              | `save_customer_address`                    | buyer              |                                                  | §16     |
| `POST`   | `/v1/admin/merchants/:merchantId/discounts`                                                                  | `create_discount`                          | discounts:write    | `commerce.create-discount.v1`                    | §10     |
| `GET`    | `/v1/admin/merchants/:merchantId/discounts`                                                                  | `list_discounts`                           | discounts:read     |                                                  | §10     |
| `POST`   | `/v1/admin/merchants/:merchantId/discounts/:discountId/deactivation`                                         | `deactivate_discount`                      | discounts:write    | `commerce.deactivate-discount.v1`                | §10     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/preparation-stations`                                          | `create_preparation_station`               | orders:write       | `commerce.create-preparation-station.v1`         | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/modifier-groups`                                               | `create_modifier_group_revision`           | catalog:write      | `commerce.create-modifier-group-revision.v1`     | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/recipes`                                                       | `create_recipe_revision`                   | inventory:write    | `commerce.create-recipe-revision.v1`             | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/stock-policies`                                                | `configure_stock_policy`                   | inventory:write    | `commerce.configure-stock-policy.v1`             | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/menus`                                                         | `publish_menu`                             | catalog:write      | `commerce.publish-menu.v1`                       | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/snapshot`                                                      | `read_food_service_snapshot`               | catalog:read       |                                                  | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/preparation-tickets/:ticketId`                                 | `read_preparation_ticket`                  | orders:read        |                                                  | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/pickup-queue`                                                  | `read_pickup_queue`                        | orders:read        |                                                  | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/sold-out-marks`                                                | `read_sold_out_marks`                      | catalog:read       |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/sold-out-marks`                                                | `mark_sold_out`                            | inventory:write    | `commerce.mark-sold-out.v1`                      | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/shop-hours`                                                    | `read_shop_hours`                          | settings:read      |                                                  | §21     |
| `PUT`    | `/v1/admin/merchants/:merchantId/food-service/shop-hours`                                                    | `set_shop_hours`                           | settings:write     |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/sell-out-asks`                                                 | `record_sell_out_ask`                      | inventory:write    | `commerce.record-sell-out-ask.v1`                | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/reports/sell-outs`                                             | `read_sell_out_report`                     | orders:read        |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/shop-days/close`                                               | `close_shop_day`                           | orders:write       | `commerce.close-shop-day.v1`                     | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/shop-days/open`                                                | `read_shop_day`                            | orders:read        |                                                  | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/shop-days/closes/:closeId`                                     | `read_shop_day_close`                      | orders:read        |                                                  | §21     |
| `GET`    | `/v1/admin/merchants/:merchantId/food-service/shop-days`                                                     | `list_shop_day_closes`                     | orders:read        |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/preparation-tickets`                                           | `manage_preparation_ticket`                | orders:write       | `commerce.manage-preparation-ticket.v1`          | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/food-service/production-batches`                                            | `complete_production_batch`                | inventory:write    | `commerce.complete-production-batch.v1`          | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/markets`                                                                    | `create_market`                            | settings:write     | `commerce.create-market.v1`                      | §9      |
| `GET`    | `/v1/admin/merchants/:merchantId/markets`                                                                    | `list_markets`                             | settings:read      |                                                  | §9      |
| `PUT`    | `/v1/admin/merchants/:merchantId/markets/:marketId`                                                          | `update_market`                            | settings:write     | `commerce.update-market.v1`                      | §9      |
| `GET`    | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/media/:mediaId`                                  | `read_storefront_media`                    | buyer              |                                                  | §7      |
| `POST`   | `/v1/admin/merchants/:merchantId/media-uploads`                                                              | `upload_media`                             | catalog:write      |                                                  | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/media`                                                                      | `create_media`                             | catalog:write      | `commerce.create-media.v1`                       | §5      |
| `GET`    | `/v1/admin/merchants/:merchantId/media`                                                                      | `list_media`                               | catalog:read       |                                                  | §5      |
| `GET`    | `/v1/admin/merchants/:merchantId/media/:mediaId/content`                                                     | `read_media_content`                       | catalog:read       |                                                  | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/media/:mediaId`                                                             | `update_media`                             | catalog:write      | `commerce.update-media.v1`                       | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/media/:mediaId/deletion`                                                    | `delete_media`                             | catalog:write      | `commerce.delete-media.v1`                       | §5      |
| `PUT`    | `/v1/admin/merchants/:merchantId/products/:productId/media`                                                  | `set_product_media`                        | catalog:write      | `commerce.set-product-media.v1`                  | §5      |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/production-demand-preset`                                      | `publish_production_demand_preset`         | entity_plane:write |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/purchasing-preset`                                             | `entity_plane_purchasing_preset`           | entity_plane:write |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/entity-plane/purchasing-reconcile`                                          | `entity_plane_purchasing_reconcile`        | entity_plane:write |                                                  | §21     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/returns`                                                    | `request_return`                           | orders:write       | `commerce.request-return.v1`                     | §15     |
| `GET`    | `/v1/admin/merchants/:merchantId/orders/:orderId/returns`                                                    | `list_order_returns`                       | orders:read        |                                                  | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/orders/:orderId/exchanges`                                                  | `exchange_order_lines`                     | orders:write       | `commerce.exchange-order-lines.v1`               | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/returns/:returnId/authorization`                                            | `authorize_return`                         | orders:write       | `commerce.authorize-return.v1`                   | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/returns/:returnId/receipt`                                                  | `receive_return`                           | orders:write       | `commerce.receive-return.v1`                     | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/returns/:returnId/closure`                                                  | `close_return`                             | orders:write       | `commerce.close-return.v1`                       | §15     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/order/returns`             | `request_buyer_return`                     | buyer              |                                                  | §15     |
| `POST`   | `/v1/admin/merchants/:merchantId/gift-cards`                                                                 | `issue_gift_card`                          | stored_value:write | `commerce.issue-gift-card.v1`                    | §17     |
| `POST`   | `/v1/admin/merchants/:merchantId/store-credit`                                                               | `credit_store_credit`                      | stored_value:write | `commerce.credit-store-credit.v1`                | §17     |
| `POST`   | `/v1/admin/merchants/:merchantId/stored-value-accounts/:accountId/disable`                                   | `disable_stored_value_account`             | stored_value:write | `commerce.disable-stored-value-account.v1`       | §17     |
| `GET`    | `/v1/admin/merchants/:merchantId/stored-value-accounts`                                                      | `list_stored_value_accounts`               | stored_value:read  |                                                  | §17     |
| `GET`    | `/v1/admin/merchants/:merchantId/stored-value-liability`                                                     | `read_stored_value_liability`              | stored_value:read  |                                                  | §17     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/gift-card-balances`                              | `read_gift_card_balance`                   | buyer              |                                                  | §17     |
| `POST`   | `/v1/public/merchants/:merchantId/storefronts/:storefrontId/checkouts/:checkoutId/stored-value-placement`    | `place_buyer_stored_value_checkout`        | buyer              |                                                  | §17     |

<!-- commerce-spec:routes:end -->

## Appendix B. Scopes

<!-- commerce-spec:scopes:start -->

| Scope                | Opens                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `catalog:read`       | Read products, variants, offers, media, collections, the merchant catalog and revision, and the food-service snapshot.          |
| `catalog:write`      | Change the catalog: listings, products, variants, offers, prices, media, collections, menus and modifier groups.                |
| `inventory:read`     | Read the stock snapshot.                                                                                                        |
| `inventory:write`    | Change stock: items, positions, receipts, counts, recipes, stock policies and production batches.                               |
| `orders:read`        | Read orders, their changes and returns, counter sales, the snapshot and the product sales report.                               |
| `orders:write`       | Make checkouts for staff, place, edit, exchange, cancel and refund orders, and run fulfillment and returns.                     |
| `customers:read`     | Read and export customers, and read the notification outbox.                                                                    |
| `customers:write`    | Create, update and erase customers.                                                                                             |
| `discounts:read`     | Read discounts.                                                                                                                 |
| `discounts:write`    | Create and turn off discounts.                                                                                                  |
| `stored_value:read`  | Read gift card and store credit accounts and the liability report.                                                              |
| `stored_value:write` | Issue gift cards, credit store credit and disable accounts.                                                                     |
| `settings:read`      | Read storefronts, checkout profiles, markets, counter configurations, payment accounts and shop hours.                          |
| `settings:write`     | Change locations, storefronts, checkout profiles, markets, counter configurations, payment accounts and shop hours.             |
| `events:read`        | Read the event feed, keep a feed cursor, list webhook subscriptions; acknowledge deliveries (Pantry only, section 18).          |
| `webhooks:write`     | Create, restart and delete webhook subscriptions, rotate and show their secrets; not Pantry's own (section 18).                 |
| `entity_plane:read`  | Query the entity plane and read its changes.                                                                                    |
| `entity_plane:write` | Run entity-plane commands and publish presets.                                                                                  |
| `payments:record`    | Record provider results that Commerce does not check: captures, resolutions and disputes. Only an app installation may hold it. |

<!-- commerce-spec:scopes:end -->

## Appendix C. Event kinds

The kind of each event comes from the command that made it.

<!-- commerce-spec:events:start -->

| Event kind                            | Command kind                        | Section |
| ------------------------------------- | ----------------------------------- | ------- |
| `checkout.created`                    | `create_in_person_checkout`         | §11     |
| `checkout.created`                    | `create_pickup_checkout`            | §11     |
| `checkout.created`                    | `create_shipping_checkout`          | §11     |
| `checkout.created`                    | `open_order_balance`                | §13     |
| `checkout.expired`                    | `expire_checkout`                   | §11     |
| `checkout.payment_resolved`           | `resolve_checkout_payment`          | §12     |
| `checkout.payment_started`            | `begin_checkout_payment`            | §12     |
| `collection.created`                  | `create_collection`                 | §6      |
| `collection.deleted`                  | `delete_collection`                 | §6      |
| `collection.updated`                  | `update_collection`                 | §6      |
| `customer.created`                    | `create_customer`                   | §16     |
| `customer.erased`                     | `erase_customer`                    | §16     |
| `customer.updated`                    | `update_customer`                   | §16     |
| `discount.created`                    | `create_discount`                   | §10     |
| `discount.updated`                    | `deactivate_discount`               | §10     |
| `dispute.updated`                     | `observe_payment_dispute`           | §12     |
| `fulfillment.completed`               | `complete_pickup`                   | §14     |
| `fulfillment.label_purchased`         | `purchase_shipping_label`           | §14     |
| `fulfillment.ready`                   | `mark_pickup_ready`                 | §14     |
| `gift_card.created`                   | `issue_gift_card`                   | §17     |
| `inventory_item.created`              | `create_inventory_item`             | §8      |
| `inventory.updated`                   | `open_inventory_position`           | §8      |
| `inventory.updated`                   | `receive_inventory`                 | §8      |
| `inventory.updated`                   | `reconcile_inventory`               | §8      |
| `location.created`                    | `create_location`                   | §4      |
| `market.created`                      | `create_market`                     | §9      |
| `market.updated`                      | `update_market`                     | §9      |
| `media.created`                       | `create_media`                      | §5      |
| `media.deleted`                       | `delete_media`                      | §5      |
| `media.updated`                       | `update_media`                      | §5      |
| `offer.updated`                       | `adjust_offer_price`                | §5      |
| `offer.updated`                       | `update_offer`                      | §5      |
| `order.cancelled`                     | `cancel_order`                      | §15     |
| `order.created`                       | `place_paid_checkout`               | §13     |
| `order.created`                       | `place_stored_value_checkout`       | §17     |
| `order.created`                       | `record_counter_cash_payment`       | §12     |
| `order.edited`                        | `edit_order`                        | §13     |
| `order.exchanged`                     | `exchange_order_lines`              | §15     |
| `order.paid`                          | `place_paid_checkout`               | §13     |
| `order.paid`                          | `record_order_manual_payment`       | §13     |
| `payment.captured`                    | `record_checkout_payment_capture`   | §12     |
| `plugin.configured`                   | `configure_plugin`                  | §21     |
| `plugin.paused`                       | `pause_plugin`                      | §21     |
| `plugin.resumed`                      | `resume_plugin`                     | §21     |
| `product.deleted`                     | `delete_product`                    | §5      |
| `product.listed`                      | `place_channel_listing`             | §5      |
| `product.media_updated`               | `set_product_media`                 | §5      |
| `product.published`                   | `publish_catalog_listing`           | §5      |
| `product.updated`                     | `update_product`                    | §5      |
| `product.updated`                     | `update_product_description`        | §5      |
| `refund.succeeded`                    | `record_counter_manual_cash_refund` | §12     |
| `refund.succeeded`                    | `record_provider_refund`            | §15     |
| `refund.succeeded`                    | `refund_order`                      | §15     |
| `refund.updated`                      | `refund_order`                      | §15     |
| `return.authorized`                   | `authorize_return`                  | §15     |
| `return.closed`                       | `close_return`                      | §15     |
| `return.received`                     | `receive_return`                    | §15     |
| `return.requested`                    | `request_return`                    | §15     |
| `shipment.updated`                    | `attach_fulfillment_tracking`       | §14     |
| `shipment.updated`                    | `record_shipping_tracking`          | §14     |
| `shop_day.closed`                     | `close_shop_day`                    | §21     |
| `store_credit.credited`               | `credit_store_credit`               | §17     |
| `stored_value_account.disabled`       | `disable_stored_value_account`      | §17     |
| `storefront.updated`                  | `update_storefront_tax`             | §4      |
| `variant.updated`                     | `update_variant`                    | §5      |
| `webhook_subscription.created`        | `create_webhook_subscription`       | §18     |
| `webhook_subscription.deleted`        | `delete_webhook_subscription`       | §18     |
| `webhook_subscription.restarted`      | `restart_webhook_subscription`      | §18     |
| `webhook_subscription.secret_rotated` | `rotate_webhook_secret`             | §18     |

<!-- commerce-spec:events:end -->

## Appendix D. State machines

Each lifecycle is written once as data in
`packages/commerce-contracts/src/commerce-machines.ts`. Every planner moves
a record through `commerceTransition(machine, from, event)`. An event that a
machine does not allow in the record's state is refused with
`invalid_transition`, which names the machine, the state and the event. A
guard is a check that the planner makes before the move; a refused guard
keeps its own error. The By column names who usually causes a move;
`commerceTransition` does not check it, so the guards decide. A staff list
patch can make a `system` move of a purchase request only when the receipts
and the expected delivery prove it. An external state comes only from records read from
another platform, or from older rows that no command writes now; its meaning
says which. A diagram leaves out the events that keep the state; the
table lists them. `pnpm lint:commerce-spec` checks that this appendix
equals the generated tables.

Proof: `state-machine-journey.test.ts` (checkouts, payment attempts,
payments, disputes, orders, pickup fulfillments and refund attempts) and
`lifecycle-machine-journey.test.ts` (returns, customers, discounts and
stored value accounts) ask for every move that a buyer or staff
can ask for in each state that they reach, and list the cells that they do
not reach with the journey that drives them; `plugin-journey.test.ts` does
the same for plugins, and `online-payment-due-journey.test.ts` resolves an
unplaced capture and asks again. An Exit column names how a state that is
not terminal ends: the alarm pass that reads it again, or the staff surface
where a person acts on it. The delivery loop moves a
webhook subscription to `failing` through `commerceTransition`, with an
update that holds the machine's source state in its condition.

<!-- commerce-spec:machines:start -->

### D.1 `checkout_profile` (§4)

States of `CheckoutProfileLifecycle`:

| State       | Kind         | Meaning                                   |
| ----------- | ------------ | ----------------------------------------- |
| `draft`     | initial      | Staff can replace it with a new revision. |
| `published` | intermediate | A storefront can activate it.             |
| `retired`   | terminal     | No storefront can activate it again.      |

| Event      | From        | To          | By           | Guards       |
| ---------- | ----------- | ----------- | ------------ | ------------ |
| `replace`  | `draft`     | `draft`     | staff        | none         |
| `publish`  | `draft`     | `published` | staff        | none         |
| `retire`   | `published` | `retired`   | staff        | `not_active` |
| `activate` | `published` | `published` | staff        | none         |
| `use`      | `published` | `published` | buyer, staff | none         |
| `use`      | `retired`   | `retired`   | buyer, staff | none         |

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published: publish
  published --> retired: retire
  retired --> [*]
```

### D.2 `discount` (§10)

States of `DiscountStatus`:

| State      | Kind     | Meaning                                   |
| ---------- | -------- | ----------------------------------------- |
| `active`   | initial  | Its codes and its automatic rule apply.   |
| `inactive` | terminal | Turned off. New checkouts do not take it. |

| Event        | From     | To         | By    | Guards                                      |
| ------------ | -------- | ---------- | ----- | ------------------------------------------- |
| `apply`      | `active` | `active`   | buyer | `within_window`, `uses_left`, `minimum_met` |
| `deactivate` | `active` | `inactive` | staff | none                                        |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> inactive: deactivate
  inactive --> [*]
```

### D.3 `checkout` (§11)

States of `CheckoutLifecycle`:

| State             | Kind         | Meaning                                                                                                             | Exit               |
| ----------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `quoted`          | initial      | Priced. It holds stock, discount uses and stored value until the quote expires.                                     | none               |
| `payment_pending` | intermediate | A payment attempt is open for the amount due. When the quote expires, Commerce reads the payment from the provider. | due: `payment_due` |
| `accepted`        | terminal     | Paid and placed. The order exists.                                                                                  | none               |
| `expired`         | terminal     | The quote ran out, or the payment was declined or cancelled after the quote's time. The holds are released.         | none               |

| Event                     | From              | To                | By                     | Guards                                                                   |
| ------------------------- | ----------------- | ----------------- | ---------------------- | ------------------------------------------------------------------------ |
| `refresh`                 | `quoted`          | `quoted`          | buyer                  | `no_staff_prices`, `revisions_match`                                     |
| `begin_payment`           | `quoted`          | `payment_pending` | buyer, staff           | `quote_digest_matches`, `quote_not_expired`                              |
| `record_capture`          | `payment_pending` | `payment_pending` | provider               | none                                                                     |
| `record_progress`         | `payment_pending` | `payment_pending` | provider, system       | none                                                                     |
| `place`                   | `payment_pending` | `accepted`        | buyer, staff, provider | `payment_captured`                                                       |
| `place_with_stored_value` | `quoted`          | `accepted`        | buyer                  | `quote_digest_matches`, `quote_not_expired`, `stored_value_covers_total` |
| `place_manually`          | `quoted`          | `accepted`        | staff                  | `quote_not_expired`, `revisions_match`, `no_stored_value`                |
| `decline`                 | `payment_pending` | `expired`         | provider               | none                                                                     |
| `cancel_payment`          | `payment_pending` | `quoted`          | buyer, provider        | `quote_not_expired`                                                      |
| `expire`                  | `quoted`          | `expired`         | system, staff          | `quote_time_passed`                                                      |

```mermaid
stateDiagram-v2
  [*] --> quoted
  quoted --> payment_pending: begin_payment
  payment_pending --> accepted: place
  quoted --> accepted: place_with_stored_value
  quoted --> accepted: place_manually
  payment_pending --> expired: decline
  payment_pending --> quoted: cancel_payment
  quoted --> expired: expire
  accepted --> [*]
  expired --> [*]
```

### D.4 `payment_attempt` (§12)

States of `CheckoutPaymentAttemptLifecycle`:

| State           | Kind         | Meaning                                                                                                                                                                                              | Exit               |
| --------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `pending`       | initial      | Created for the amount due. The provider has not answered. Commerce reads it when the quote expires.                                                                                                 | due: `payment_due` |
| `processing`    | intermediate | The provider is working, or waits for a buyer who pays later at a store or a bank. Commerce reads it again after `reconcileAfter`, and not before the quote expires. A capture is taken at any time. | due: `payment_due` |
| `indeterminate` | intermediate | The answer was lost. Commerce reads it again after `reconcileAfter`, and not before the quote expires. A capture is taken at any time.                                                               | due: `payment_due` |
| `captured`      | terminal     | The provider took the money.                                                                                                                                                                         | none               |
| `declined`      | terminal     | The provider refused the payment, or the buyer ended it to pay another way.                                                                                                                          | none               |

| Event                  | From                                     | To              | By               | Guards              |
| ---------------------- | ---------------------------------------- | --------------- | ---------------- | ------------------- |
| `capture`              | `pending`, `processing`, `indeterminate` | `captured`      | provider         | none                |
| `report_processing`    | `pending`, `processing`, `indeterminate` | `processing`    | provider         | `answer_time_valid` |
| `report_indeterminate` | `pending`, `processing`, `indeterminate` | `indeterminate` | provider, system | `answer_time_valid` |
| `decline`              | `pending`, `processing`, `indeterminate` | `declined`      | provider         | `answer_time_valid` |
| `cancel`               | `pending`, `processing`, `indeterminate` | `declined`      | buyer, provider  | none                |

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> captured: capture
  processing --> captured: capture
  indeterminate --> captured: capture
  pending --> processing: report_processing
  indeterminate --> processing: report_processing
  pending --> indeterminate: report_indeterminate
  processing --> indeterminate: report_indeterminate
  pending --> declined: decline
  processing --> declined: decline
  indeterminate --> declined: decline
  pending --> declined: cancel
  processing --> declined: cancel
  indeterminate --> declined: cancel
  captured --> [*]
  declined --> [*]
```

### D.5 `payment` (§12)

States of `PaymentLifecycle`:

| State                | Kind         | Meaning                                                      |
| -------------------- | ------------ | ------------------------------------------------------------ |
| `pending`            | external     | A payment read from another platform that is not authorized. |
| `authorized`         | external     | A payment read from another platform that is authorized.     |
| `failed`             | external     | A payment read from another platform that failed.            |
| `captured`           | initial      | Paid at placement, by a provider or by stored value.         |
| `partially_refunded` | intermediate | Part of the amount went back.                                |
| `refunded`           | terminal     | All of the amount went back. A dispute can still arrive.     |

| Event            | From                             | To                   | By               | Guards                     |
| ---------------- | -------------------------------- | -------------------- | ---------------- | -------------------------- |
| `request_refund` | `captured`                       | `captured`           | staff            | `amount_within_refundable` |
| `request_refund` | `partially_refunded`             | `partially_refunded` | staff            | `amount_within_refundable` |
| `refund_part`    | `captured`, `partially_refunded` | `partially_refunded` | provider, system | none                       |
| `refund_rest`    | `captured`, `partially_refunded` | `refunded`           | provider, system | none                       |
| `record_dispute` | `captured`                       | `captured`           | provider         | none                       |
| `record_dispute` | `partially_refunded`             | `partially_refunded` | provider         | none                       |
| `record_dispute` | `refunded`                       | `refunded`           | provider         | none                       |

```mermaid
stateDiagram-v2
  [*] --> captured
  captured --> partially_refunded: refund_part
  captured --> refunded: refund_rest
  partially_refunded --> refunded: refund_rest
  refunded --> [*]
```

### D.6 `payment_dispute` (§12)

States of `PaymentDisputeLifecycle`:

| State             | Kind         | Meaning                                      |
| ----------------- | ------------ | -------------------------------------------- |
| `action_required` | initial      | The merchant must answer by `responseDueAt`. |
| `under_review`    | intermediate | The bank reviews the answer.                 |
| `won`             | terminal     | The bank decided for the merchant.           |
| `lost`            | terminal     | The bank decided for the buyer.              |

| Event                    | From                              | To                | By       | Guards              |
| ------------------------ | --------------------------------- | ----------------- | -------- | ------------------- |
| `report_action_required` | `action_required`, `under_review` | `action_required` | provider | `later_observation` |
| `report_under_review`    | `action_required`, `under_review` | `under_review`    | provider | `later_observation` |
| `win`                    | `action_required`, `under_review` | `won`             | provider | `later_observation` |
| `lose`                   | `action_required`, `under_review` | `lost`            | provider | `later_observation` |

```mermaid
stateDiagram-v2
  [*] --> action_required
  under_review --> action_required: report_action_required
  action_required --> under_review: report_under_review
  action_required --> won: win
  under_review --> won: win
  action_required --> lost: lose
  under_review --> lost: lose
  won --> [*]
  lost --> [*]
```

### D.7 `order` (§13)

States of `OrderLifecycle`:

| State                  | Kind         | Meaning                                                        |
| ---------------------- | ------------ | -------------------------------------------------------------- |
| `pending_confirmation` | external     | An order read from another platform that is not confirmed.     |
| `confirmed`            | external     | An order read from another platform that is confirmed.         |
| `fulfillment_pending`  | initial      | Placed. At least one fulfillment is open.                      |
| `partially_fulfilled`  | intermediate | Some fulfillments are complete and some are open.              |
| `fulfilled`            | intermediate | Every fulfillment is complete. An exchange can open a new one. |
| `cancelled`            | terminal     | Cancelled before fulfillment. Its refunds still resolve.       |

| Event                  | From                  | To                    | By               | Guards                                             |
| ---------------------- | --------------------- | --------------------- | ---------------- | -------------------------------------------------- |
| `edit`                 | `fulfillment_pending` | `fulfillment_pending` | staff            | `pickup_not_ready`                                 |
| `open_balance`         | `fulfillment_pending` | `fulfillment_pending` | buyer            | `balance_outstanding`                              |
| `pay_balance`          | `fulfillment_pending` | `fulfillment_pending` | buyer            | `balance_outstanding`                              |
| `ready_pickup`         | `fulfillment_pending` | `fulfillment_pending` | staff            | `balance_paid`                                     |
| `prepare`              | `fulfillment_pending` | `fulfillment_pending` | staff            | none                                               |
| `complete_pickup`      | `fulfillment_pending` | `fulfilled`           | staff            | `payments_paid`, `last_open_fulfillment`           |
| `complete_pickup_part` | `fulfillment_pending` | `partially_fulfilled` | staff            | `payments_paid`                                    |
| `deliver`              | `fulfillment_pending` | `fulfilled`           | provider         | `handed_to_carrier`, `last_open_fulfillment`       |
| `deliver_part`         | `fulfillment_pending` | `partially_fulfilled` | provider         | `handed_to_carrier`                                |
| `cancel`               | `fulfillment_pending` | `cancelled`           | staff            | `preparation_not_completed`, `payments_refundable` |
| `close_refunded`       | `fulfillment_pending` | `cancelled`           | staff            | `payments_refunded`, `no_handed_over_fulfillment`  |
| `resolve_cancellation` | `cancelled`           | `cancelled`           | provider, system | none                                               |
| `exchange`             | `fulfilled`           | `fulfillment_pending` | staff            | `return_received`                                  |
| `request_return`       | `fulfilled`           | `fulfilled`           | buyer, staff     | none                                               |
| `refund`               | `fulfillment_pending` | `fulfillment_pending` | staff            | `amount_within_refundable`                         |
| `refund`               | `partially_fulfilled` | `partially_fulfilled` | staff            | `amount_within_refundable`                         |
| `refund`               | `fulfilled`           | `fulfilled`           | staff            | `amount_within_refundable`                         |
| `refund`               | `cancelled`           | `cancelled`           | staff            | `amount_within_refundable`                         |

```mermaid
stateDiagram-v2
  [*] --> fulfillment_pending
  fulfillment_pending --> fulfilled: complete_pickup
  fulfillment_pending --> partially_fulfilled: complete_pickup_part
  fulfillment_pending --> fulfilled: deliver
  fulfillment_pending --> partially_fulfilled: deliver_part
  fulfillment_pending --> cancelled: cancel
  fulfillment_pending --> cancelled: close_refunded
  fulfilled --> fulfillment_pending: exchange
  cancelled --> [*]
```

### D.8 `pickup_fulfillment` (§14)

States of `PickupFulfillmentLifecycle`:

| State              | Kind         | Meaning                                                                       |
| ------------------ | ------------ | ----------------------------------------------------------------------------- |
| `requested`        | initial      | Waits for staff to make it ready.                                             |
| `preparing`        | external     | A fulfillment read from another platform uses it; Commerce does not write it. |
| `blocked`          | external     | A fulfillment read from another platform uses it; Commerce does not write it. |
| `ready_for_pickup` | intermediate | Ready. The buyer may collect it.                                              |
| `completed`        | terminal     | Handed to the buyer.                                                          |
| `cancelled`        | terminal     | Cancelled with its order.                                                     |

| Event      | From                            | To                 | By    | Guards                       |
| ---------- | ------------------------------- | ------------------ | ----- | ---------------------------- |
| `edit`     | `requested`                     | `requested`        | staff | `no_handed_over_fulfillment` |
| `prepare`  | `requested`                     | `requested`        | staff | none                         |
| `ready`    | `requested`                     | `ready_for_pickup` | staff | `balance_paid`               |
| `complete` | `ready_for_pickup`              | `completed`        | staff | `payments_paid`              |
| `cancel`   | `requested`, `ready_for_pickup` | `cancelled`        | staff | none                         |

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> ready_for_pickup: ready
  ready_for_pickup --> completed: complete
  requested --> cancelled: cancel
  ready_for_pickup --> cancelled: cancel
  completed --> [*]
  cancelled --> [*]
```

### D.9 `shipping_fulfillment` (§14)

States of `ShippingFulfillmentLifecycle`:

| State               | Kind     | Meaning                                                                       |
| ------------------- | -------- | ----------------------------------------------------------------------------- |
| `requested`         | initial  | Waits for the carrier.                                                        |
| `preparing`         | external | A fulfillment read from another platform uses it; Commerce does not write it. |
| `blocked`           | external | A fulfillment read from another platform uses it; Commerce does not write it. |
| `handed_to_carrier` | terminal | The carrier has the parcel. The shipment records the delivery.                |
| `cancelled`         | terminal | Cancelled with its order.                                                     |

| Event       | From                | To                  | By              | Guards            |
| ----------- | ------------------- | ------------------- | --------------- | ----------------- |
| `hand_over` | `requested`         | `handed_to_carrier` | staff, provider | `label_purchased` |
| `deliver`   | `handed_to_carrier` | `handed_to_carrier` | provider        | none              |
| `cancel`    | `requested`         | `cancelled`         | staff           | none              |

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> handed_to_carrier: hand_over
  requested --> cancelled: cancel
  handed_to_carrier --> [*]
  cancelled --> [*]
```

### D.10 `shipment` (§14)

States of `FirstPartyShipmentLifecycle`:

| State             | Kind         | Meaning                             |
| ----------------- | ------------ | ----------------------------------- |
| `ready`           | initial      | Placed. No label is bought yet.     |
| `label_purchased` | intermediate | The label is bought.                |
| `in_transit`      | intermediate | The carrier has scanned the parcel. |
| `delivered`       | terminal     | The carrier delivered the parcel.   |

| Event            | From              | To                | By              | Guards                    |
| ---------------- | ----------------- | ----------------- | --------------- | ------------------------- |
| `quote_label`    | `ready`           | `ready`           | staff           | none                      |
| `purchase_label` | `ready`           | `label_purchased` | staff           | `rate_quote_current`      |
| `hand_over`      | `label_purchased` | `in_transit`      | staff, provider | `tracking_number_matches` |
| `deliver`        | `in_transit`      | `delivered`       | provider        | `scan_after_handover`     |

```mermaid
stateDiagram-v2
  [*] --> ready
  ready --> label_purchased: purchase_label
  label_purchased --> in_transit: hand_over
  in_transit --> delivered: deliver
  delivered --> [*]
```

### D.11 `refund_attempt` (§15)

States of `RefundAttemptLifecycle`:

| State           | Kind         | Meaning                                                                                                                                            |
| --------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requested`     | initial      | Reserved before Commerce asks the provider. After five minutes with no answer, the merchant's alarm asks again; after 24 hours, staff get an item. |
| `processing`    | intermediate | The provider is working. The merchant's alarm reads it again.                                                                                      |
| `indeterminate` | intermediate | The answer was lost. The merchant's alarm reads it again.                                                                                          |
| `succeeded`     | terminal     | The money went back, to the card or to stored value.                                                                                               |
| `failed`        | terminal     | The provider refused the refund.                                                                                                                   |

| Event                  | From                                       | To              | By               | Guards |
| ---------------------- | ------------------------------------------ | --------------- | ---------------- | ------ |
| `ask_provider`         | `requested`                                | `requested`     | staff, system    | none   |
| `ask_provider`         | `processing`                               | `processing`    | staff, system    | none   |
| `ask_provider`         | `indeterminate`                            | `indeterminate` | staff, system    | none   |
| `succeed`              | `requested`, `processing`, `indeterminate` | `succeeded`     | provider, system | none   |
| `report_processing`    | `requested`, `processing`, `indeterminate` | `processing`    | provider         | none   |
| `report_indeterminate` | `requested`, `processing`, `indeterminate` | `indeterminate` | provider, system | none   |
| `fail`                 | `requested`, `processing`, `indeterminate` | `failed`        | provider         | none   |

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> succeeded: succeed
  processing --> succeeded: succeed
  indeterminate --> succeeded: succeed
  requested --> processing: report_processing
  indeterminate --> processing: report_processing
  requested --> indeterminate: report_indeterminate
  processing --> indeterminate: report_indeterminate
  requested --> failed: fail
  processing --> failed: fail
  indeterminate --> failed: fail
  succeeded --> [*]
  failed --> [*]
```

### D.12 `return` (§15)

States of `ReturnState`:

| State        | Kind         | Meaning                                             |
| ------------ | ------------ | --------------------------------------------------- |
| `requested`  | initial      | Asked for by the buyer or by staff.                 |
| `authorized` | intermediate | Staff accepted some of its lines.                   |
| `rejected`   | terminal     | Staff refused every line.                           |
| `received`   | intermediate | The units are back, each line with its disposition. |
| `closed`     | terminal     | A refund or an exchange settled it.                 |

| Event       | From         | To           | By    | Guards             |
| ----------- | ------------ | ------------ | ----- | ------------------ |
| `authorize` | `requested`  | `authorized` | staff | none               |
| `reject`    | `requested`  | `rejected`   | staff | none               |
| `receive`   | `authorized` | `received`   | staff | none               |
| `close`     | `received`   | `closed`     | staff | `refund_succeeded` |
| `exchange`  | `received`   | `closed`     | staff | none               |

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> authorized: authorize
  requested --> rejected: reject
  authorized --> received: receive
  received --> closed: close
  received --> closed: exchange
  rejected --> [*]
  closed --> [*]
```

### D.13 `customer` (§16)

States of `CustomerState`:

| State    | Kind     | Meaning                                      |
| -------- | -------- | -------------------------------------------- |
| `active` | initial  | Its sealed profile can be read.              |
| `erased` | terminal | Its key is deleted, so no field can be read. |

| Event    | From     | To       | By           | Guards |
| -------- | -------- | -------- | ------------ | ------ |
| `update` | `active` | `active` | staff, buyer | none   |
| `erase`  | `active` | `erased` | staff        | none   |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> erased: erase
  erased --> [*]
```

### D.14 `stored_value_account` (§17)

States of `StoredValueAccountStatus`:

| State      | Kind     | Meaning                                                            |
| ---------- | -------- | ------------------------------------------------------------------ |
| `active`   | initial  | Pays at checkout until it expires.                                 |
| `disabled` | terminal | Staff turned it off. It keeps its balance and still takes refunds. |

| Event     | From       | To         | By            | Guards                         |
| --------- | ---------- | ---------- | ------------- | ------------------------------ |
| `apply`   | `active`   | `active`   | buyer         | `not_expired`, `same_currency` |
| `credit`  | `active`   | `active`   | staff, system | none                           |
| `credit`  | `disabled` | `disabled` | staff, system | none                           |
| `disable` | `active`   | `disabled` | staff         | none                           |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> disabled: disable
  disabled --> [*]
```

### D.15 `webhook_subscription` (§18)

States of `WebhookSubscriptionState`:

| State     | Kind         | Meaning                                                                               |
| --------- | ------------ | ------------------------------------------------------------------------------------- |
| `active`  | initial      | Receives posts.                                                                       |
| `failing` | intermediate | An event still failed 48 hours after its first post. No posts until staff restart it. |

| Event           | From      | To        | By     | Guards                |
| --------------- | --------- | --------- | ------ | --------------------- |
| `fail`          | `active`  | `failing` | system | `failed_for_48_hours` |
| `restart`       | `failing` | `active`  | staff  | none                  |
| `rotate_secret` | `active`  | `active`  | staff  | none                  |
| `rotate_secret` | `failing` | `failing` | staff  | none                  |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> failing: fail
  failing --> active: restart
```

### D.16 `plugin` (§21)

States of `PluginState`:

| State    | Kind         | Meaning                                                                   |
| -------- | ------------ | ------------------------------------------------------------------------- |
| `active` | initial      | Its routes answer and its pipeline steps run.                             |
| `paused` | intermediate | Its routes answer 404 and its pipeline steps are skipped. Its data stays. |

| Event    | From     | To       | By    | Guards                 |
| -------- | -------- | -------- | ----- | ---------------------- |
| `pause`  | `active` | `paused` | staff | `no_active_dependents` |
| `resume` | `paused` | `active` | staff | `dependencies_active`  |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> paused: pause
  paused --> active: resume
```

### D.17 `unplaced_capture` (§12)

States of `UnplacedCaptureLifecycle`:

| State              | Kind     | Meaning                                                                                                                                | Exit                             |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `capture_unplaced` | initial  | The provider took the money, and Commerce placed no order, or a refund got no answer for 24 hours. Commerce sends no refund by itself. | staff: `admin_unplaced_captures` |
| `resolved`         | terminal | Staff refunded the buyer on the provider, or made the order by hand.                                                                   | none                             |

| Event     | From               | To         | By    | Guards |
| --------- | ------------------ | ---------- | ----- | ------ |
| `resolve` | `capture_unplaced` | `resolved` | staff | none   |

```mermaid
stateDiagram-v2
  [*] --> capture_unplaced
  capture_unplaced --> resolved: resolve
  resolved --> [*]
```

### D.18 `credential` (§3)

States of `CredentialState`:

| State     | Kind     | Meaning                                                            |
| --------- | -------- | ------------------------------------------------------------------ |
| `active`  | initial  | Opens the routes of its scopes on its merchant.                    |
| `revoked` | terminal | Refused. The operator uninstalled the app, or the merchant closed. |

| Event    | From     | To        | By            | Guards |
| -------- | -------- | --------- | ------------- | ------ |
| `revoke` | `active` | `revoked` | staff, system | none   |

```mermaid
stateDiagram-v2
  [*] --> active
  active --> revoked: revoke
  revoked --> [*]
```

### D.19 `preparation_ticket` (§21)

States of `PreparationTicketLifecycle`:

| State       | Kind         | Meaning                                                                  |
| ----------- | ------------ | ------------------------------------------------------------------------ |
| `queued`    | initial      | Staff opened it for a paid made-to-order pickup.                         |
| `preparing` | intermediate | Staff started it. The order's stock is still allocated, not used.        |
| `completed` | terminal     | Staff made it. Its stock left the lots that were fit to use.             |
| `cancelled` | terminal     | Staff cancelled the order before preparation ended. Its stock came back. |

| Event      | From                  | To          | By    | Guards            |
| ---------- | --------------------- | ----------- | ----- | ----------------- |
| `start`    | `queued`              | `preparing` | staff | none              |
| `complete` | `preparing`           | `completed` | staff | `lots_fit_to_use` |
| `cancel`   | `queued`, `preparing` | `cancelled` | staff | none              |

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> preparing: start
  preparing --> completed: complete
  queued --> cancelled: cancel
  preparing --> cancelled: cancel
  completed --> [*]
  cancelled --> [*]
```

### D.20 `inventory_allocation` (§8)

States of `InventoryAllocationLifecycle`:

| State                | Kind     | Meaning                                                                                                            | Exit                    |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `held`               | initial  | A quoted checkout line holds the stock until its quote expires.                                                    | due: `lapsed_checkouts` |
| `allocated_to_order` | initial  | A placed order line, or a line that an order edit added, keeps the stock until fulfillment or preparation uses it. | none                    |
| `committed`          | terminal | A stock movement used it.                                                                                          | none                    |
| `released`           | terminal | The stock came back: the checkout ended, the order was cancelled, or an edit changed the line.                     | none                    |
| `expired`            | external | Older rows only. A lapsed hold is now released with the reason `checkout_expired`.                                 | none                    |

| Event      | From                         | To                   | By                   | Guards                 |
| ---------- | ---------------------------- | -------------------- | -------------------- | ---------------------- |
| `refresh`  | `held`                       | `held`               | buyer                | none                   |
| `allocate` | `held`                       | `allocated_to_order` | buyer, staff, system | none                   |
| `commit`   | `allocated_to_order`         | `committed`          | staff, provider      | `position_can_commit`  |
| `release`  | `held`, `allocated_to_order` | `released`           | buyer, staff, system | `position_can_release` |

```mermaid
stateDiagram-v2
  [*] --> held
  [*] --> allocated_to_order
  held --> allocated_to_order: allocate
  allocated_to_order --> committed: commit
  held --> released: release
  allocated_to_order --> released: release
  committed --> [*]
  released --> [*]
```

### D.21 `stock_lot` (§8)

States of `InventoryLotLifecycle`:

| State         | Kind         | Meaning                                                                                      | Exit              |
| ------------- | ------------ | -------------------------------------------------------------------------------------------- | ----------------- |
| `available`   | initial      | A sale can use it until its expiry. When its expiry passes, the merchant's alarm expires it. | due: `lot_expiry` |
| `depleted`    | intermediate | Nothing is left in it. A count can find stock in it again.                                   | none              |
| `expired`     | terminal     | Its expiry passed. No sale uses it; what is left in it leaves on hand as waste.              | none              |
| `quarantined` | external     | Reserved for a hold by staff. No command writes it, and no sale uses a lot in it.            | none              |

| Event       | From                    | To          | By                   | Guards                |
| ----------- | ----------------------- | ----------- | -------------------- | --------------------- |
| `draw`      | `available`             | `available` | buyer, staff, system | none                  |
| `deplete`   | `available`, `depleted` | `depleted`  | buyer, staff, system | none                  |
| `restock`   | `depleted`              | `available` | staff                | none                  |
| `expire`    | `available`             | `expired`   | staff, system        | `expiry_passed`       |
| `write_off` | `expired`               | `expired`   | staff, system        | `stock_not_allocated` |

```mermaid
stateDiagram-v2
  [*] --> available
  available --> depleted: deplete
  depleted --> available: restock
  available --> expired: expire
  expired --> [*]
```

### D.22 `purchase_request` (§21)

States of `PurchaseRequestStatus`:

| State          | Kind         | Meaning                                                                       |
| -------------- | ------------ | ----------------------------------------------------------------------------- |
| `needs_review` | initial      | The reconciler opened it because stock fell below the reorder point.          |
| `requested`    | intermediate | Staff asked the supplier for it.                                              |
| `expected`     | intermediate | The supplier confirmed a delivery.                                            |
| `late`         | intermediate | Its expected delivery passed with no receipt.                                 |
| `partial`      | intermediate | Receipts that name it cover part of its quantity.                             |
| `received`     | terminal     | Receipts that name it cover its quantity. A receipt that names it is refused. |

| Event          | From                                                       | To          | By     | Guards                          |
| -------------- | ---------------------------------------------------------- | ----------- | ------ | ------------------------------- |
| `request`      | `needs_review`                                             | `requested` | staff  | none                            |
| `expect`       | `needs_review`, `requested`, `late`                        | `expected`  | staff  | `delivery_not_passed`           |
| `run_late`     | `needs_review`, `requested`, `expected`                    | `late`      | system | `delivery_passed`, `no_receipt` |
| `receive_part` | `needs_review`, `requested`, `expected`, `late`, `partial` | `partial`   | system | `receipts_below_quantity`       |
| `receive`      | `needs_review`, `requested`, `expected`, `late`, `partial` | `received`  | system | `receipts_cover_quantity`       |

```mermaid
stateDiagram-v2
  [*] --> needs_review
  needs_review --> requested: request
  needs_review --> expected: expect
  requested --> expected: expect
  late --> expected: expect
  needs_review --> late: run_late
  requested --> late: run_late
  expected --> late: run_late
  needs_review --> partial: receive_part
  requested --> partial: receive_part
  expected --> partial: receive_part
  late --> partial: receive_part
  needs_review --> received: receive
  requested --> received: receive
  expected --> received: receive
  late --> received: receive
  partial --> received: receive
  received --> [*]
```

<!-- commerce-spec:machines:end -->
