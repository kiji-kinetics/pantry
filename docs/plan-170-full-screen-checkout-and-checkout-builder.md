# Plan 170 — Full-screen checkout, address check and checkout builder

Status: phases 1 to 3 are built (19 December 2026): the checkout page, the order page,
the address check for Japan, the design in the profile, the builder and the agent tool
`commerce_propose_checkout_design`. They are in COM-04, COM-05, CAFE-01, FND-09 and the
commerce spec (sections 4 and 11). The builder has no logo (no upload for it), no note
to the shop (an order has no such field) and no name order (the address has one name
field). Phases 1 to 3 are in production (checked on 22 December 2026: the release of
`dev` `21e336b50`, 21 December 2026, 06:30 UTC, holds them). The map of phase 4 is in
production since 22 December 2026 (commit `1b13d01be`, branch
`release-shop-map-2026-12-22`), without the key `GOOGLE_MAPS_EMBED_KEY`: until the engine
has the key, the order page shows the address and the link with no map. The second
provider for addresses outside Japan is not built. The facts below are from before phase 1,
from `dev`, `HEAD` `3abca094f`. The mockups are in
[reference/checkout-builder/mockups.html](reference/checkout-builder/mockups.html).

Owner: two parts. Commerce (`areas/commerce`, `services/commerce`, `apps/storefront`) owns
the checkout page, the address check and the design contract. Café (`areas/cafe`) owns the
Menu Designer, which gets the new **Checkout** tab.

## Goal

A guest who pays on a Kiji shop page sees a full-screen checkout with two columns. The
left column holds the contact, the address, the delivery method and the payment. The right
column holds the order with pictures, quantities and totals. After the payment, a
thank-you page shows the order number, the status, the order details and the order lines.

The address fields help the guest. The postal code fills the prefecture, the city and the
town. The check suggests a correction for a small error and asks for a missing block
number.

The owner sets the look and the fields of the checkout in the Menu Designer, with a live
preview. The design in the mockups is the default. A shop that changes nothing gets it.

## Economics

- **Shop value.** Fewer orders with a wrong address. A checkout page that looks like the
  shop, not like a form.
- **Shop cost.** None. It is in every plan.
- **Platform cost.** An idle shop costs $0. The postal data is a static file set. A lookup
  is one static read. No new alarm, poll or cron runs for a shop.

## Facts from the code

1. **No full-screen checkout exists.** `StorefrontApp` (`apps/storefront/src/storefront.tsx:197`)
   is a state machine. The basket is a `CartDrawer` (`shop-parts.tsx:156-198`). The review
   page and the order page are single-column cards (`CheckoutView`,
   `storefront-views.tsx:376`; `OrderView`, `:749`).
2. **Two fulfilment kinds exist:** `pickup` and `shipping`
   (`packages/commerce-client/src/storefront-client.ts:183-188`). Table and kiosk orders use
   the pickup order page with `?kiosk=1`.
3. **The shipping address form is on the catalog page**
   (`storefront-catalog-views.tsx:636-918`). A separate screen shows a correction
   (`:920-972`).
4. **The address check has its structure, but no real check.**
   `services/commerce/src/shipping-address-validation.ts` has the
   `AddressValidationProvider` interface and the states `accepted`, `correction_required`,
   `unserviceable` and `indeterminate`. The only provider,
   `localAddressValidationProvider` (`:251-322`), removes extra spaces and does nothing
   more. The route is `POST …/address-validations`.
5. **No lookup or map code exists:** no postal-code lookup, no geocoder, no map library.
6. **Payment** is the Kiji Checkout frame (KOMOJU, `packages/checkout`) or Square card
   fields (`square-card.tsx`). The frame theme takes accent, radius, buttonHeight and
   fontFamily (`shared/theme.ts`). Apple Pay and Google Pay are open work in COM-04.
7. **The order read is thin.** `CommerceBuyerOrderV1` returns a total, not the lines, and
   no pictures. Totals have one tax amount.
8. **The owner already has a Checkout page** for checkout profiles
   (`areas/commerce/ui/features/checkout-profiles/`): fulfilment, contact, payment routes,
   terms. Its lifecycle is draft → published → activated. It has no preview and no design
   settings.
9. **The storefront has no shop branding.** It uses `packages/frontend-theme.css`. The
   board style tokens of the Menu Designer do not reach it.
10. **Languages.** Storefront copy is in typed records (`cafe-copy.ts`). The shipping
    storefront and the address-correction screen are English only.

## Decisions

- **D1. One page, three forms.** A new `CheckoutPage` replaces `CheckoutView` for all
  orders. Shipping shows contact, address, delivery method, payment. Pickup shows contact,
  pick-up time, payment. Table and kiosk show the order and the payment only. The state
  machine and the engine calls stay.
- **D2. The basket drawer stays.** Its button opens the checkout page. The address form
  moves from the catalog page to the checkout page.
- **D3. Phone layout.** One column. The order becomes a "Show order" bar with the total at
  the top.
- **D4. The payment section embeds the current frame or Square fields.** The page passes
  the accent, the corners and the font to the frame theme. This plan adds no payment
  method.
- **D5. Postal lookup uses Japan Post's public postal code data, stored by Kiji.** A script
  builds the CSV (about 124,000 rows) into small JSON files, one for each three-digit
  prefix. The shop Worker serves them. The guest's address goes to no outside service.
  Default: yes.
  - Not chosen: the Japan Post "郵便番号・デジタルアドレス API". It is free, but it needs
    registered source IP addresses and has an unpublished rate limit. A Worker has no fixed
    source address. (From Japan Post's FAQ and a third-party article; not tested.)
- **D6. A real provider for Japan behind the current interface.**
  `japanAddressValidationProvider` uses the same data. It checks that the postal code, the
  prefecture, the city and the town agree. It normalises the notation (full-width digits,
  丁目・番・号). A close town name returns `correction_required` with a proposed address. A
  town without a block number returns a field hint. An unknown postal code returns
  `indeterminate`.
- **D7. The correction shows on the checkout page,** below the field, with "Use suggested"
  and "Keep mine". The separate correction screen goes away.
- **D8. A problem warns; it does not stop the order.** The owner can change this to
  "Block" in the builder. Default: warn.
- **D9. The thank-you page is the order page, rebuilt in the two-column layout.** The
  order read gets the lines (name, quantity, price, picture). The full address comes from
  the receipt in the guest's browser, not from the public order read. The tracking number
  becomes a "Track this order" button to the carrier's page.
- **D10. The design is part of the checkout profile.** `presentation` gets a `design`
  block (`checkoutDesignV1`). It uses the current lifecycle and revisions. No second draft
  store. A profile without the block gets the default design.
- **D11. The design is a small set of options, not a free canvas:**
  - Branding: logo, accent colour, corners (square, soft, round), font.
  - Sections: contact (email, or email and phone), name order, note to the shop, product
    pictures in the order.
  - Address check: fill from the postal code, suggest corrections, warn or block.
  - Thank-you page: track button, map (phase 4).
  - Policies and legal links, languages (these exist in the profile; the builder shows
    them).
- **D12. The builder is a fourth sheet of the Menu Designer,** `?tab=checkout`. The
  component lives in `areas/commerce/ui/features/checkout-builder/`, and the Portal surface
  mounts it, so that Café does not import Commerce. The current Checkout page keeps the
  rules (fulfilment, payment routes). Both edit the same profile draft.
- **D13. The preview is the real checkout page** in an iframe, with a sample basket and
  the draft design. The builder sends each change with `postMessage`. Desktop and phone
  sizes.
- **D14. Styles go in a new `checkout.css`.** `styles.css` has 2,694 of 3,000 lines.
- **D15. All new text is in English and Japanese.** The English-only shipping and
  correction text gets Japanese in the same change.
- **D16. One agent tool,** `commerce_propose_checkout_design`, with its capability-catalogue entry.

## Phases

1. **Checkout page and thank-you page, default design.** `CheckoutPage`, the phone layout,
   the order lines in the order read, the track button, both languages. No builder. Each
   shop gets the new page.
2. **Address check for Japan.** The data build script, the lookup route, the provider, the
   inline hint and correction. Update `services/commerce/docs/spec.md`.
3. **Checkout builder.** The `design` block in the contract, the builder sheet with the
   preview, publish through the profile lifecycle, the agent tool. Update COM-04 and
   CAFE-01.
4. **Options, each on the owner's decision.** A map on the thank-you page. A second
   provider for addresses outside Japan.

## Proof

- Phase 1: storefront E2E for a pickup order, a shipping order and a kiosk order, at
  desktop and phone widths, in both languages
  (`pnpm --filter @kiji-kinetics/storefront test`). The payment step:
  `pnpm --filter @kiji-kinetics/commerce-worker test:browser`.
- Phase 2: `pnpm commerce:test` for the four states with real postal codes; storefront E2E
  for fill, correction and missing block number.
- Phase 3: Platform E2E: change the accent, see it in the preview, publish, see it on the
  shop page (`pnpm --filter @kiji-kinetics/platform test:e2e`).
- Each phase: `pnpm lint:static`, and a manual check in Chrome.

## Cost of each tenant

- Idle shop: $0. No timer and no stored row until the owner changes the design.
- One checkout: one or two static reads for the postal code, one validation attempt row
  (this exists today).
- The postal data is a file in the repository. To refresh it, get the list from Japan
  Post, run `packages/checkout/scripts/build-postal-codes.mjs` and release. No job does
  this by itself. The list has no codes of single companies, so such a code warns.

## Not in this plan

- Apple Pay and Google Pay: see [Plan 180](plan-180-apple-pay-and-google-pay.md). Saved
  cards stay open work in COM-04.
- Discount codes, a gift message, noshi, a delivery date and time slot, a billing address:
  see [Plan 190](plan-190-checkout-options.md).
- The 8% and 10% tax split (the tax adapter is planned in the commerce spec).
- Local delivery by the shop.

## Decisions for the owner

The owner accepted the five defaults on 19 December 2026.

1. **Place of the builder.** Default: a new tab in the Menu Designer (D12). The other
   option: add the design settings to the current Checkout page.
2. **Address problem.** Default: warn and let the guest continue (D8).
3. **Google Address Validation.** It checks to the house number and covers other
   countries. It costs about US$17 for 1,000 checks after a free monthly amount, and the
   guest's address goes to Google. Default: do not use it; Kiji's own data is enough for
   Japan.
4. **Map on the thank-you page.** Decided on 22 December 2026: the Google Maps Embed API,
   for the place of the shop on a pickup order. It is free with no limit and has the best
   labels in Japan. It needs a Google Cloud project with billing and a key that is limited
   to the shop pages. A parcel order shows no map, because each embedded map sends the
   buyer's home to another company.
5. **Default accent colour.** Default: the accent that the storefront has today. The blue
   in the mockups is a placeholder.
