# Plan 180 — Apple Pay and Google Pay, with express checkout

Status: proposed. Nothing is built. The provider facts are from 18 December 2026: check them
again in phase 0.

Owner: Commerce (`areas/commerce`, `services/commerce`, `apps/storefront`).

## Goal

A guest pays on a Kiji shop page with Apple Pay or Google Pay, and types no card number. For
a parcel, the guest can start from an express row at the top of the checkout page: the wallet
gives the name, the contact and the address. A shop that takes cards through Square gets both
wallets with no step.

## Facts from the code

- The methods are a closed list of ten (`COMMERCE_PAYMENT_METHODS`,
  `packages/commerce-contracts/src/records/payment-bindings.ts`). None is a wallet. The frame
  has its own list (`packages/checkout/src/shared/methods.ts`).
- A profile has at most one route for each method, and `offeredPaymentMethods`
  (`services/commerce/src/payments/payment-methods.ts`) offers a method only when the binding
  of its route takes it. A Square binding takes `card` only.
- Square's card fields are on the shop page and not in the frame
  (`apps/storefront/src/square-card.tsx`). The engine charges the token (`sourceToken`) as
  Square's `source_id`, for the amount of the quote.
- The frame loads KOMOJU only, and its element has no `allow="payment"`
  (`packages/checkout/src/client/session.ts`).
- The shop pages are on two hosts, `shop.kiji.sh` and `menu.kiji.sh`. Paths separate the
  shops, and no shop has its own domain.
- The engine asks Square for six OAuth scopes (`SQUARE_SCOPES_IN_USE`,
  `square-connection.ts`). None is for Apple Pay domains.

## Facts from the providers

"Not confirmed" marks a fact that no official page states.

- **Square in Japan** lists both wallets
  ([card support by country](https://developer.squareup.com/docs/payment-card-support-by-country)).
  A forum post of September 2025 reports "not available in this merchant country". Not
  confirmed.
- **Shipping in the sheet.** A Square payment request can ask for the shipping contact and give
  shipping options. `shippingcontactchanged` and `shippingoptionchanged` update the total. Apple
  Pay hides a part of the address until the guest pays
  ([payment requests](https://developer.squareup.com/docs/web-payments/payment-requests)).
- **Apple Pay domain.** The Square application registers each host, and the host serves
  Square's file at `/.well-known/apple-developer-merchantid-domain-association`. Kiji needs no
  Apple merchant id ([Apple Pay](https://developer.squareup.com/docs/web-payments/apple-pay)).
  Not confirmed: if a platform must call
  [`POST /v2/apple-pay/domains`](https://developer.squareup.com/reference/square/apple-pay-api/register-domain)
  for each seller, and which scope it needs.
- **Apple registers hosts, not paths**
  ([environment](https://developer.apple.com/documentation/applepayontheweb/configuring-your-environment)).
  One host cannot belong to two Apple team ids.
- **Frames.** Square staff wrote on 7 October 2026 that the SDK cannot do Apple Pay in a
  cross-origin iframe
  ([forum](https://developer.squareup.com/forums/t/apple-pay-in-a-cross-origin-iframe-fails-with-payment-not-completed/28121)).
- **Google Pay.** Not confirmed: that Square registers Kiji's hosts with Google
  ([Google Pay](https://developer.squareup.com/docs/web-payments/google-pay)).
- **Fees.** Square's online rate in Japan is 3.6%, with no other rate for a wallet
  ([pricing](https://developer.squareup.com/docs/payments-pricing)).
- **KOMOJU** gives Apple Pay to corporations only, with a step in the dashboard of each shop
  ([eligibility](https://docs.komoju.com/en/docs/integration-guides/apple-pay/eligibility-criteria)),
  and Google Pay only on its Hosted Page
  ([Google Pay](https://docs.komoju.com/en/docs/integration-guides/google-pay/using-google-pay)).

## Design

- **D1. Square gives both wallets.** KOMOJU wallets are owner decision 1.
- **D2. The buttons are on the shop page, not in the frame,** because of the frame facts above.
  The policy of the frame does not change.
- **D3. Two new methods, `apple_pay` and `google_pay`,** in the method list, the contracts and
  the payment records, so that an order, a refund and a report name the wallet. A Square
  binding takes both. The frame leaves them out of its list.
- **D4. A wallet with no route of its own follows the route of `card`,** when that binding takes
  the wallet. A published profile then needs no new revision.
- **D5. Kiji registers its own two hosts one time,** in the sandbox and in production. If Square
  needs a call for each seller, the engine makes it at the connect and keeps the result on the
  binding. A binding offers `apple_pay` only after that.
- **D6. The express row** is at the top of the left column of `checkout-page.tsx`: the wallets
  that the device has, then an "or" divider (または). The same wallets are also in the Payment
  section. A device with no wallet sees no row. The buttons keep the styles of Apple and Google.
- **D7. An express parcel order:**
  1. The sheet opens with the total of the basket and asks for the shipping contact.
  2. At `shippingcontactchanged` the page sends the postal code, the prefecture and the city to
     a new read of the engine, the **sheet quote**. It checks them against the postal data, and
     answers the delivery methods with their fees and the total. It writes nothing. An unknown
     code, or an address outside Japan, is an error in the sheet.
  3. At `shippingoptionchanged` the same read answers the new total.
  4. When the guest pays, the page fills the contact and the address, runs the address check
     and refreshes the quote.
  5. For `accepted` or `indeterminate`, with a quote total equal to the sheet total, the payment
     starts with the token.
  6. For `correction_required`, the page shows the hint and a button "Pay ¥…" with the same
     token. With `addressProblem: "block"` the button waits for a valid address.
  7. If the total changed, or the check answers `unserviceable`, the page drops the token and
     says why. A guest pays only the total that the sheet showed.
- **D8. Pickup, table and kiosk.** For a pickup, the sheet asks only for the contact that the
  profile needs, and the pickup time stays on the page, above the row. For a table order the
  sheet asks for nothing. A kiosk (`readKioskMode`) has no wallet button, because its wallet is
  the shop's.
- **D9. When the row hides.** The sheet cannot ask for a delivery date or a gift. A parcel
  checkout hides the row when the shop has a delivery schedule or the design offers a gift. A
  pickup checkout hides it when the design offers a gift. A discount code does not hide it,
  because the sheet quote reads the applied code.
- **D10. One setting in the checkout builder.** `presentationPolicy.design` gets `expressPay`:
  `top_and_payment` (default), `payment_only` or `off`. A design without it reads with the
  default, as `discountCode` does (`LATER_FIELDS`, `checkout-design.ts`).
- **D11. Amounts and words.** The sheet uses `decimalAmount`, as the card fields do. New texts
  are in English and Japanese. Apple and Google translate their own buttons.
- **D12. Agents.** `commerce_propose_checkout_design` takes the setting, and
  `commerce_propose_payment_routes` takes the two methods. No new capability.

An idle shop costs nothing: there is no timer, no poll and no stored row.

## Phases

0. **A spike in the Square Sandbox.** Register a test host, and pay with Apple Pay on an iPhone
   and Google Pay in Chrome for a Japanese seller. Answer the "not confirmed" points of Square.
   If Square refuses Japan, stop and ask the owner.
1. **The wallets in the Payment section:** D2 to D5.
2. **The express row:** D6 to D9.
3. **The setting:** D10 and D12.

Correct COM-04 and the commerce spec in each phase.

## Proof

- `pnpm commerce:test` with a fake Square: a card route to Square offers both wallets, and one
  to KOMOJU offers none. The sheet quote gives the fee for Tokyo and for Okinawa. A changed
  total drops the token.
- A browser test calls the sheet handlers of the page with a recorded event, because no browser
  opens a real sheet in a test.
- A manual check on an iPhone and an Android phone, on both hosts and in both languages.

## Not in this plan

Saved cards, other methods in the express row, a discount code or a gift in the sheet, and
wallets at the counter (a Square Terminal takes a phone tap already).

## Decisions for the owner

1. **KOMOJU wallets for shops without Square.** Default: no. A shop that wants wallets connects
   Square.
2. **The express row.** Default: on, at the top and in the Payment section.
3. **A shop with cards on KOMOJU and Square connected.** Default: the Checkout page offers one
   button, "Add Apple Pay and Google Pay through Square". The other option moves the wallets to
   Square with no step.
4. **If Square refuses wallets for Japan.** Default: stop, and choose between decision 1 and no
   wallets.
