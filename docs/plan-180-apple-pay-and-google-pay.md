# Plan 180 — Apple Pay and Google Pay, with express checkout

Status: proposed, 18 December 2026. Nothing is built. The facts are from `dev`, `HEAD`
`d9a6365c0`. This plan builds on
[Plan 170](plan-170-full-screen-checkout-and-checkout-builder.md) (the checkout page, the
address check and the builder). Plan 170 must land first.

Owner: two parts. Commerce (`areas/commerce`, `services/commerce`, `apps/storefront`) owns
the wallet methods, the routes, the express flow and the domain registration. Café
(`areas/cafe`) owns nothing new: the builder setting goes into the Plan 170 **Checkout**
tab, which Commerce owns.

## Goal

A guest who pays on a Kiji shop page can pay with Apple Pay or Google Pay. On a phone,
this is one tap and Face ID or a fingerprint. The guest types no card number.

For a shipping order, the guest can start from an express row at the top of the checkout
page. The wallet gives the name, the email, the phone and the shipping address. The
wallet sheet shows the delivery methods and the total for that address. The Plan 170
address check still runs before the order is placed.

A shop that takes cards through Square gets both wallets with no step. The owner can move
the buttons or turn them off with one setting in the checkout builder.

## Economics

- **Shop value.** More guests finish a phone checkout. The guest types no address and no
  card. Fewer orders have a typing error in the address.
- **Shop cost.** None from Kiji. Square charges a wallet payment at its online card rate.
  The Square fee page shows 3.6% for an online payment in Japan and no separate wallet
  rate (fact 9).
- **Platform cost.** An idle shop costs $0. The domain registration is one platform step,
  or two Square calls when a shop connects (D4). No alarm, poll or cron runs.

## Facts from the code

1. **The methods are a closed list of ten:** `card`, `konbini`, `bank_transfer`,
   `pay_easy`, `paypay`, `rakuten_pay`, `merpay`, `au_pay`, `d_barai`, `paidy`
   (`commercePaymentMethodSchema` and `COMMERCE_PAYMENT_METHODS`,
   `packages/commerce-contracts/src/records/payment-bindings.ts:52-79`). The frame has a
   copy, `FRAME_METHODS` (`packages/checkout/src/shared/methods.ts`). No method is a
   wallet.
2. **A route sends one method to one binding.** `paymentPolicy.method_routes`
   (`packages/commerce-contracts/src/checkout-profile.ts:405-438`) refuses a method with
   two routes. `offeredPaymentMethods` (`services/commerce/src/payments/payment-methods.ts`)
   offers a method only when its route names a binding that takes it. A Square binding
   takes `card` only. A KOMOJU binding takes the methods that the owner gave at connect
   (`methods_json`, `komoju-accounts.ts`).
3. **Square's card fields are on the shop page, not in the frame.** `SquareCardPayment`
   (`apps/storefront/src/square-card.tsx`) loads `square.js` and calls
   `payments(applicationId, locationId).card()`. The engine charges the token as
   `source_id` (`square-payments.ts:415`).
4. **The storefront converts an amount for a provider SDK with `decimalAmount`**
   (`storefront-basket.tsx`). It reads `CURRENCY_MINOR_UNITS`, so ¥1,620 goes to Square
   as "1620". Before 18 December 2026, `square-card.tsx` divided by 100 for each
   currency.
5. **The frame loads KOMOJU only.** Its policy names `multipay.komoju.com` and
   `komoju.com` (`frame-origin.ts`). It mounts `komoju-fields` with
   `payment-type="credit_card"` (`frame/providers.ts`). The theme takes accent, radius,
   buttonHeight and fontFamily (`shared/theme.ts`).
6. **The frame element has no `allow="payment"`.** `createFrame`
   (`packages/checkout/src/client/session.ts:34`) sets the title, the style and the
   source only. COM-04 says that the frame gets this permission. The spec and the code
   differ.
7. **Kiji's shop pages are on two hosts,** `https://shop.kiji.sh` and
   `https://menu.kiji.sh` (`KIJI_SITE_ORIGINS`, `services/commerce/wrangler.jsonc:85`).
   Paths separate the shops. No shop has its own domain: Refactor 19 step 8 removed them.
8. **Square OAuth scopes in use:** `DEVICE_CREDENTIAL_MANAGEMENT`, `DEVICES_READ`,
   `MERCHANT_PROFILE_READ`, `PAYMENTS_READ`, `PAYMENTS_WRITE`, `PAYOUTS_READ`
   (`square-connection.ts:30`).
9. **A kiosk is a shop device.** `readKioskMode` (`storefront.tsx:286`) marks it. It
   keeps no "usual" order, because many guests use it.
10. **Agent tools for routes exist:** `commerce_payment_routes_read` and
    `commerce_propose_payment_routes`
    (`areas/commerce/server/agent-tools/commerce/payment-routes.ts`).

## Facts from the providers' public documents

Checked on 18 December 2026. "Not confirmed" marks a fact that no official page states.

- **Square, Japan.** The country table lists Apple Pay and Google Pay for Japan
  ([card support by country](https://developer.squareup.com/docs/payment-card-support-by-country),
  [regional differences](https://developer.squareup.com/docs/international-development/regional-differences)).
  A forum post of September 2025 reports the error "not available in this merchant
  country". Not confirmed: we read only a search summary of it.
- **Square, shipping in the sheet.** A payment request can ask for the shipping contact
  and give shipping options. The events `shippingcontactchanged` and
  `shippingoptionchanged` update the total. Apple Pay hides part of the address in the
  event; the full address comes with the token
  ([payment requests](https://developer.squareup.com/docs/web-payments/payment-requests)).
- **Square, Apple Pay domain.** The application registers each domain in the Developer
  Console, and the site serves Square's file at
  `/.well-known/apple-developer-merchantid-domain-association`. Square makes the Apple
  validation, so Kiji needs no Apple merchant id
  ([Apple Pay](https://developer.squareup.com/docs/web-payments/apple-pay)).
  `POST /v2/apple-pay/domains` lets a platform activate Apple Pay for its sellers
  ([register domain](https://developer.squareup.com/reference/square/apple-pay-api/register-domain)).
  Not confirmed: if a platform must call it for each seller with the seller's token, and
  which OAuth scope it needs.
- **Square in a cross-origin frame.** Square staff wrote on 7 October 2026 that the Web
  Payments SDK cannot do Apple Pay in a cross-origin iframe, and gave no date for a fix
  ([forum](https://developer.squareup.com/forums/t/apple-pay-in-a-cross-origin-iframe-fails-with-payment-not-completed/28121)).
  This is a forum answer, not a document.
- **Square, Google Pay.** Square's Google Pay page names no Google console step. Not
  confirmed: that Square registers Kiji's domains with Google
  ([Google Pay](https://developer.squareup.com/docs/web-payments/google-pay)).
- **Square fees.** The online rate in Japan is 3.6%. The page shows no separate wallet
  rate ([payments pricing](https://developer.squareup.com/docs/payments-pricing)).
- **Apple, many shops.** Each top-level host that shows the button must be registered and
  verified. One host cannot belong to two Apple team ids
  ([configuring your environment](https://developer.apple.com/documentation/applepayontheweb/configuring-your-environment),
  [Web Merchant Registration API](https://developer.apple.com/documentation/applepaywebmerchantregistrationapi)).
  Not confirmed: that a path such as `/shops/<id>` needs no step of its own. Not
  confirmed: that one host cannot serve Apple Pay for both Square and KOMOJU (each
  provider has its own file at the same path).
- **Apple Pay in a frame.** Safari 17 allows it in a cross-origin iframe with
  `allow="payment"`
  ([Safari 17 notes](https://developer.apple.com/documentation/safari-release-notes/safari-17-release-notes)).
  Apple then validates the top-level host, not the host of the frame (Apple Pay Platform
  Integration Guide, section "iframes").
- **Google Pay in a frame** needs `allow="payment"` on each frame
  ([tutorial](https://developers.google.com/pay/api/web/guides/tutorial),
  [MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy/payment)).
- **KOMOJU, Apple Pay.** Only a corporation in Japan can turn it on, not a sole
  proprietor. The merchant turns it on in its own dashboard
  ([eligibility](https://docs.komoju.com/en/docs/integration-guides/apple-pay/eligibility-criteria)).
  With Hosted Fields, the merchant serves KOMOJU's file on each host and registers each
  host in its dashboard. The Hosted Page needs no domain step
  ([using Apple Pay](https://docs.komoju.com/en/docs/integration-guides/apple-pay/using-apple-pay)).
  The fee is 3.25%
  ([Apple Pay](https://en.komoju.com/payment-methods/japan/smartphone-payments/apple-pay/)).
- **KOMOJU, Google Pay.** Only on the Hosted Page, at the card rate
  ([using Google Pay](https://docs.komoju.com/en/docs/integration-guides/google-pay/using-google-pay),
  [changelog](https://docs.komoju.com/en/changelog/google-pay-hosted-page-and-woocommerce)).
- **KOMOJU, shipping in the sheet.** No KOMOJU page names a shipping contact or shipping
  options in the wallet sheet. Not confirmed either way.

## Decisions

- **D1. Square gives both wallets.** Square takes Apple Pay and Google Pay in Japan, does
  the Apple validation, updates the sheet for shipping, and needs no step from a shop
  that has Square. KOMOJU gives Apple Pay to corporations only, needs a domain step in
  each shop's dashboard, and gives Google Pay only on its own page. Default: Square only.
  KOMOJU wallets are a decision for the owner (item 1).
- **D2. The buttons are on the shop page, not in the frame.** Apple validates the
  top-level host, and the Square SDK fails in a cross-origin iframe. The Square card
  fields are on the page already (fact 3). The frame keeps KOMOJU only, and its policy
  does not change.
- **D3. Two new methods, `apple_pay` and `google_pay`.** They join the method list, the
  contract schema and the payment records, so that an order, a refund and a report name
  the wallet. A Square binding takes `card`, `apple_pay` and `google_pay`. The frame
  leaves both out of its list (the page draws them).
- **D4. A wallet with no route of its own follows the route of `card`,** when that
  binding takes the wallet. A published profile then needs no new revision: each shop
  whose cards go to Square gets both wallets. A profile can still route a wallet on its
  own. A shop whose cards go to KOMOJU and that has Square connected gets one offer on
  the Checkout page: "Add Apple Pay and Google Pay through Square". Default: yes.
- **D5. Kiji registers its own hosts once.** `shop.kiji.sh` and `menu.kiji.sh` serve
  Square's domain file, and Kiji's Square application registers both hosts, in sandbox
  and in production. If Square needs a call for each seller, the engine calls
  `POST /v2/apple-pay/domains` for each host when a seller connects, and keeps the result
  on the binding. A binding offers `apple_pay` only after this succeeds. Phase 0 finds
  out which case applies.
- **D6. The express row.** The Plan 170 `CheckoutPage` gets a row at the top of the left
  column: the wallet buttons that the device has, then an "or" divider. The same wallets
  are also methods in the Payment section, beside the card. A device without a wallet
  sees no row and no divider. The buttons use Apple's and Google's own button styles,
  not the shop accent.
- **D7. Express shipping order:**
  - The page opens the sheet with the basket total and asks for the shipping contact.
  - On `shippingcontactchanged`, the page sends the partial address (postal code,
    prefecture, city) to a new engine read, the **sheet quote**. The read checks that the
    postal code and the prefecture agree (the Plan 170 D5 data). It answers the delivery
    methods of the profile with their fees, and the total. It writes nothing. A postal
    code outside Japan or an unknown one gets an address error in the sheet.
  - On `shippingoptionchanged`, the same read answers the new total.
  - When the guest pays, the token comes with the full contact. The page fills the
    contact and the address fields, and runs the Plan 170 check (D6). Then it refreshes
    the quote as usual.
  - If the check answers `accepted` or `indeterminate`, and the quote total equals the
    sheet total, the page starts the payment with the token. The guest sees the
    thank-you page.
  - If the check answers `correction_required` or asks for a block number, the page
    shows the hint in place (Plan 170 D7), and a button "Pay ¥…" that uses the same
    token. In warn mode (Plan 170 D8) the guest can pay at once. In block mode the button
    waits for a valid address.
  - If the address changes the total, the page drops the token and asks the guest to pay
    again. A guest pays only the total that the sheet showed.
  - If the check answers `unserviceable`, the page drops the token and says why.
- **D8. Pickup, table and kiosk.**
  - Pickup: the sheet asks for the name, the email and the phone that the profile needs.
    It asks for no address. The pick-up time stays on the page, above the express row,
    with the earliest time selected.
  - Table order (the guest's own phone, from the QR code): the sheet asks for nothing,
    and the express row shows. The order goes to the table as today.
  - Kiosk (`?kiosk=1`): no wallet button. The device belongs to the shop, so its wallet
    is the shop's wallet.
- **D9. One builder setting.** The Plan 170 `design` block (`checkoutDesignV1`) gets
  `expressPay`: `top_and_payment` (the default), `payment_only` or `off`. The Checkout tab
  shows it as "Express pay buttons" in the Payment group, with the preview. With `off`,
  the shop page shows no wallet; the routes stay.
- **D10. One amount helper.** The wallet sheet and its updates use `decimalAmount`, as
  the card fields do (fact 4).
- **D11. The engine checks the token amount.** A wallet payment start sends the method
  and the token through the current Square path (`sourceToken`). The engine charges the
  amount of the quote, never an amount from the browser, as today.
- **D12. Languages.** New text in English and Japanese: the "or" divider (または), the
  sheet line labels (小計, 送料, 合計), the address errors in the sheet, and the builder
  setting. Apple and Google translate their own buttons; the page passes the locale.
- **D13. Agent access.** The builder setting goes through the Plan 170 tool
  `commerce_propose_checkout_design`. Wallet routes go through `commerce_propose_payment_routes`,
  whose method list grows. No new tool and no new capability. A guest payment has no
  agent path.

## Phases

0. **Spike in the Square Sandbox (one or two days).** Register a test host, serve the
   file, and pay with Apple Pay on an iPhone and with Google Pay in Chrome, for a Japanese
   sandbox seller. Find out if a seller call (D5) and a new scope are needed. If Square
   refuses Japan, stop and report to the owner.
1. **Wallets in the Payment section.** The methods (D3), the route rule (D4), the domain
   registration and file (D5), the buttons in the Payment section
   of `CheckoutPage`, both languages. Correct the COM-04 sentence about `allow="payment"`
   (fact 6).
2. **Express row.** The row and divider (D6), the sheet quote read (D7), the address
   check after the token, the pickup and table forms (D8).
3. **Builder setting.** `expressPay` in the design block (D9), the preview, the agent tool
   field (D13). Update COM-04 and CAFE-01.
4. **Options, each on the owner's decision.** KOMOJU wallets for shops without Square.

## Proof

- Phase 0: a short record in `docs/evidence/` with the sandbox payment ids, the device
  and the browser.
- Phases 1 and 2: `pnpm commerce:test` with a fake Square that records the token, the
  amount and the method. Journeys: a card route to Square offers both wallets; a card
  route to KOMOJU offers none; the sheet quote answers the fee for Tokyo and for Okinawa;
  a changed total drops the token.
- Storefront E2E (`pnpm --filter @kiji-kinetics/storefront test`): the express row shows
  for shipping, pickup and table orders, and not for a kiosk. A browser cannot open a
  real wallet sheet, so the test calls the page's sheet handlers with a recorded
  `shippingcontactchanged` event.
- A manual check on real devices against the Square Sandbox: Apple Pay on an iPhone in
  Safari and Google Pay on Android in Chrome, on `shop.kiji.sh` and
  `menu.kiji.sh/<shop name>/`, in both languages. Save the screen recordings and the
  order ids as the artifact.
- Phase 3: Platform E2E: set `payment_only`, see the preview, publish, see no express
  row on the shop page.
- Each phase: `pnpm lint:static` and `pnpm lint:commerce-spec`.

## Cost of each tenant

- Idle shop: $0. No timer, no poll and no stored row.
- Shop connect: at most two Square calls and one row write, one time (D5).
- One express checkout: one sheet quote read for each address or option change, with no
  write. Then the usual quote, validation attempt and payment rows.

## Not in this plan

- Saved cards, and the Google Pay list of saved cards inside the button.
- KOMOJU wallets (owner item 1), PayPay or Paidy in the express row.
- A discount code, a gift message or a billing address in the sheet. Plan 190 owns these
  fields on the page; the sheet total includes a discount that the page applied.
- Apple Pay on a shop's own domain: no shop has one (fact 7).
- Wallets at the counter. A Square Terminal takes a phone tap already.
- Apple Pay Later, recurring payments and subscriptions.

## Decisions for the owner

1. **KOMOJU wallets for shops without Square.** The KOMOJU Hosted Page gives Apple Pay
   (corporations only) and Google Pay, without express and with a step in the shop's
   KOMOJU dashboard. Default: no. A shop that wants wallets connects Square.
2. **Express row.** Default: on, at the top and in the Payment section (D9).
3. **Wallets for shops with cards on KOMOJU and Square connected.** Default: offer one
   button on the Checkout page (D4). The other option: move the wallets to Square without
   a step.
4. **Kiosk.** Default: no wallet button on a shop device (D8).
5. **If Square refuses wallets for Japan in phase 0.** Default: stop, and decide between
   KOMOJU wallets (item 1) and no wallets.
