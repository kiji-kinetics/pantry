# Plan 120 — The importer of a shop's menu

Status: proposed. Nothing is built.

## Goal

A new bakery or café already has its menu online: on its own website, on BASE, STORES or
Shopify, or on Tabelog or Google Maps. A person who types 40 products with prices,
options, photos and hours by hand needs hours, and some shops stop there.

With this plan, an owner pastes one to three public links. Pantry shows the products, the
prices, the sections, the options, the photos and the opening hours that it found. The
owner corrects the rows and presses **Import into shop**.

## Rules

- **A person reviews everything.** Each name, text, price and image address of a public
  page is content from outside the Organisation (FND-07). No part of it enters the shop
  before an owner or an admin reviews the exact rows and applies them.
- **One catalog.** The commerce engine is the one authority for products (COM-01). The
  preview is a record that ends after 7 days, not a second catalog.
- **The scraper is a service outside the Platform Worker.** It gets the public links and
  nothing else: no tenant secret, no database and no commerce credential. The fetcher of
  the repository (`crates/message-link-fetch`) uses plain HTTP and runs no JavaScript, so
  it cannot read most shop pages.
- **No hotlink.** Pantry copies each approved photo, checks it against
  `MEDIA_CONTENT_TYPES` and `MEDIA_MAX_BYTES`, and stores it as its own media.
- **A repeat adds nothing.** The idempotency key of each engine command comes from the job
  and the row. A second apply finishes a partial one. An import never changes the price of
  an existing product and never deletes a product.
- **No idle cost.** No cron trigger, no alarm and no poll. An Organisation with no import
  has no row.

## What exists

- **Set up Kiji Checkout** (`builtin_commerce.set_up`) starts a shop with the example
  products of a café. It has no import and no empty start. An import needs the empty start.
- The engine has the commands `commerce.publish-catalog-listing.v1`,
  `commerce.create-inventory-item.v1`, `commerce.create-media.v1` and
  `commerce.create-modifier-group-revision.v1`. No operation and no route of Pantry makes
  many products at one time.
- The operation `menu_draft.edit` writes the shared menu draft, at most 20 changes in one
  call. `shop_hours.change` saves the opening hours. Use both: add no second way to write
  them.
- The draft holds at most 20 sections, 200 items, and 20 option groups of 12 options, with
  4 groups on one item (`packages/menu-draft-crdt`).

## Design

1. **Start.** An owner or an admin gives one to three public HTTPS links. Pantry makes one
   job row in the regional database and sends the links to the scraper with the job id.
2. **Extract.** The scraper first reads structured data: schema.org data, the product data
   of the shop system, the menu table of Tabelog. If a page has only free text, one model
   call with no tools and a closed output shape sorts it.
3. **Return.** The scraper calls Pantry back with a signed request. Pantry checks the shape
   and the limits of the draft above, stores the preview in R2 and marks the job as ready.
   A value that the model guessed has the mark `needsReview`.
4. **Review.** One sheet shows the hours beside the hours of the shop, and the products as
   rows that the person can edit. A row with no price or with `needsReview` is at the top.
   A row with the name of an existing product starts as "skip".
5. **Apply.** Pantry makes the chosen products with a listed offer in the café channel and
   an active consumption plan, then the photos, the option groups, the sections of the
   menu draft and the hours. A photo that fails gives a warning and does not stop the rest.
   The receipt says what Pantry made and links to the menu, which the person publishes.

Sous Chef can start an import from links that the person gives, and can read the summary of
the preview as outside-written content. The apply stays with a person on the page.

The purge of an Organisation erases the job rows and the previews.

## Phases

1. Products, prices, sections and hours, from the shop's own site (BASE, STORES, Shopify,
   other sites), Tabelog and Google Maps.
2. Photos, option groups, and the English and Japanese texts of the menu.
3. Delivery menus (Uber Eats, Wolt), a PDF or a photo of a menu, and the import of new
   items only.

Before phase 1, check the terms of each site for automated reads. No document records
such a check.

The journey uses a fake scraper. It proves that an operator cannot start or apply an
import, that Pantry refuses a private address and an unsigned callback, and that an edited
preview gives exactly the chosen products, the menu draft and the hours. It also proves
that a second apply gives no second product.

Not in this plan: old orders, customer lists, gift cards, a continuous sync with another
shop system, and recipes or ingredient costs.

## Decisions for the owner

- **Does the apply publish the menu?** Recommendation and default: no. It stops at the menu
  draft and offers a button to publish, because a new menu often needs a correction first.
- **How does an imported product count its stock?** Recommendation and default:
  `untracked`, with a choice of `direct` for each row. The shop can sell at once and add
  recipes later.
- **Photos from Tabelog, Google Maps or a delivery app?** Recommendation and default: they
  start not selected, and the owner confirms the right to use them. Photos of the shop's
  own site start selected.
- **How does the scraper answer?** Recommendation and default: a signed callback, and one
  status check when the person opens a job that still waits.
- **Which tax applies if a page names none?** Recommendation and default: the price
  includes tax, because Japan requires the total price on a price display. The row gets
  `needsReview`.
