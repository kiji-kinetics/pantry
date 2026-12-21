# Plan 190 — Checkout options: delivery date, gift message and noshi, discount code, billing address

Status: proposed, 18 December 2026. Phase 3, the discount code, is built (19 December 2026)
and in production: the engine, the Portal, the agent tools, and the code field of the
checkout page with its setting. Phase 1, the delivery date, is built too
(20 December 2026) and in production: the engine, the Portal, the agent tools and the date field
of the checkout page. Phase 2, the gift message and the noshi, is built too
(21 December 2026) and in production: the engine, the checkout page with its setting, the order
page, the order ticket, the packing slip and the agent's read. Phases 1 and 3 were checked
on 22 December 2026: the release of `dev` `21e336b50` (21 December 2026, 06:30 UTC) holds
them. Phase 2 is live since 21 December 2026, 16:57 UTC: a narrow release of commit
`dd97c6929` from the branch `release-gift-2026-12-22` (`pantry-commerce` `8534a47a` and
`kiji-shop` `4388512d` at 16:45 UTC, `pantry` `331f1cac` at 16:57 UTC), with no D1 patch,
no capability backfill and no secret. The option is off until a shop turns it on. The
release was checked on the live Portal: the demo shows a gift order and its packing slip,
and the Checkout tab of a real shop shows the gift fields in its preview. No gift order
was placed on a live shop. Open: the express row of
Plan 180 must hide when it is built (D21). The facts are from `dev`,
`HEAD` `d9a6365c0`. This plan builds on
[Plan 170](plan-170-full-screen-checkout-and-checkout-builder.md) (the `CheckoutPage`, the
thank-you page and the `checkoutDesignV1` block), which is also not built.

Owner: three parts. Commerce (`services/commerce`, `packages/commerce-contracts`,
`packages/commerce-client`, `apps/storefront`, `areas/commerce`) owns the contracts, the
engine checks, the checkout page and the Portal pages, also the delivery schedule. Café
(`areas/cafe`) owns the order ticket.

## Goal

A buyer who sends a gift box from a Kiji shop can do four things on the checkout page:

1. Name a delivery date and a time slot of the carrier.
2. Mark the order as a gift, write a message card and choose a noshi (のし, the paper band
   of a Japanese gift) with a name.
3. Enter a discount code.
4. (Not built, see Phase 4.) Give a billing address.

The shop sees each choice where it packs and ships the order. The owner turns each option
on in the **Checkout** tab of the Menu Designer (Plan 170). Each option is off until the
owner turns it on, so a shop that changes nothing keeps the Plan 170 page.

## Economics

- **Shop value.** A gift box arrives on the day that the buyer chose, with a card and the
  correct noshi, and without a price in the box. Fewer phone calls and emails to ask for a
  date or a noshi. A discount code lets the owner run a seasonal offer (お歳暮, Mother's Day)
  without a price change.
- **Shop cost.** None. It is in every plan. A discount and free shipping are the owner's
  own cost.
- **Platform cost.** An idle shop costs $0. No new alarm, cron or poll. Each option adds a
  few fields to rows that the checkout and the order already write.

## Facts from the code

1. **The discount engine exists; nothing uses it.** The `discounts` built-in plugin
   (`services/commerce/src/plugins/discounts/`, contract
   `packages/commerce-contracts/src/records/api-discounts.ts`, spec section 10) has:
   - method `code` (3 to 40 letters, digits, `-`, `_`; any case) or `automatic`;
   - rule `amount_off_order` or `amount_off_products`, with `percentage` (basis points) or
     `fixed_amount`;
   - conditions: minimum subtotal, start, end, total use limit, one use for each customer;
   - holds: a quote holds its uses until payment or expiry, placement redeems them, and the
     merchant's one writer stops two buyers from passing a limit together;
   - order lines keep their discount, so a refund stops at the discounted amount.

   The buyer checkout commands accept `discountCodes` (at most 5,
   `api-storefront.ts:213`), and quote totals have an optional `discount`. The admin routes
   `create_discount`, `list_discounts` and `deactivate_discount` exist. But the storefront
   has no code field, the Portal has no discount page, and no agent tool exists. The
   merchant agent skill says "coupons … do not exist yet"
   (`areas/commerce/server/data/merchant-agent-skills.ts:204`).

2. **Two gaps in the discount engine** (both closed, see Phase 3). Free shipping did not
   exist. "One use for each customer" already counts a guest by email
   (`buyer-checkout/base.ts`, `customerIdOf`), but a new guest with two open checkouts
   could hold the code twice.
3. **No gift message, noshi, order note, delivery date or billing address exists** in the
   contracts, the engine, the storefront or the Portal. "Gift" in the code means gift cards
   (the `stored-value` plugin) and the gift box products of the sample shop.
4. **Delivery today.** A storefront has one fulfilment kind, `pickup` or `shipping`
   (spec section 4). A shipping quote has `estimatedDelivery` (`kind: "window"`, earliest and
   latest) from the carrier rate (`plugins/japan-export/carrier-rates.ts`: Yamato Takkyubin
   1 to 2 days, Yamato Priority 1 day). The carriers are test fixtures. A label purchase
   (`shipping-gateway.ts`) sends the shipment, the service and the rate, and no date.
5. **Pickup time exists** (Plan 104, spec section 11 rules 6 to 8): `pickupAt`, the policy
   `storefront_pickup_ahead` beside the storefront record (days ahead, slot length, slot
   capacity, cut-off, pause), `read_buyer_pickup_times`, and `PickupTimeField`. The policy
   sits beside the record so that a change ends no buyer session.
6. **Shop hours exist** (CAFE-01): `shop_hours` for each weekday and `shop_special_day` for a
   closed date; `shopHoursOn` gives the hours of a date.
7. **Tax.** A storefront has one percentage rule (`storefrontPercentageTax`,
   `percentage-tax.ts`), added or included. Totals have one `tax` and `taxIncluded`. Tax is
   computed after the discount, on the discounted lines. The adapter for 8% and 10% is
   "Planned" (spec section 14).
8. **Where the shop sees an order.** Café › Order queue shows pickup tickets (`OrderTicket`)
   with lines and modifiers, and no price on the full screen. Today has an "orders to pack"
   row that opens the order page of the entity plane. Labels and tracking go through
   governed actions and the operations workbench. No packing list and no packing slip exist.
9. **Payment.** KOMOJU's frame (`packages/checkout`) or Square card fields
   (`apps/storefront/src/square-card.tsx`). The engine passes the payer details of
   `COMMERCE_PAYER_FIELDS` to KOMOJU. No code asks for a billing address.

### Carrier facts (public pages, read on 18 December 2026)

| Carrier               | Slots                                                | Furthest date                             | Label data                                                                     |
| --------------------- | ---------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
| Yamato 宅急便         | 午前中, 14–16, 16–18, 18–20, 19–21 (no 12–14) [1]    | 7 days from the day after shipping [2]    | B2クラウド: date `YYYY/MM/DD`, slot `0812`, `1416`, `1618`, `1820`, `1921` [3] |
| Sagawa 飛脚宅配便     | 午前中, 12–14, 14–16, 16–18, 18–20, 18–21, 19–21 [4] | 14 days after shipping in e飛伝Ⅲ [5]      | e飛伝Ⅲ takes a date and a slot [5]; its slot codes not checked                 |
| Japan Post ゆうパック | 午前中, 12–14, 14–16, 16–18, 18–20, 19–21 [6]        | 10 days after the usual delivery date [7] | ゆうパックプリントR has a slot field [8]                                       |

- Sagawa offers slots only to homes, and it says that a missed slot gives no claim [4].
  Japan Post calls times a guide [9]. Yamato's page gives no such statement (not
  confirmed).
- No carrier wraps a parcel or puts on a noshi; the shop does it [10].
- Each limit counts from the ship day or later, and the shop ships on `shipOn` (D8), so a
  `daysAhead` of 60 stays inside each limit.

[1]: https://faq.kuronekoyamato.co.jp/app/answers/detail/a_id/1249/
[2]: https://faq.kuronekoyamato.co.jp/app/answers/detail/a_id/1631/
[3]: https://bmypage.kuronekoyamato.co.jp/bmypage/pdf/new_exchange1.pdf
[4]: https://www.sagawa-exp.co.jp/business/send/service/option/nichiji/
[5]: https://e-hiden3.sagawa-exp.co.jp/help_nsx/qa-all.html
[6]: https://www.post.japanpost.jp/question/187.html
[7]: https://www.post.japanpost.jp/service/send/domestic/delivery/yu-pack/
[8]: https://www.post.japanpost.jp/yu-packprint-r/member/download/tool/20-21haishi.pdf
[9]: https://www.post.japanpost.jp/send/domestic/attention/
[10]: https://faq.kuronekoyamato.co.jp/app/answers/detail/a_id/3200/

## Decisions

### Shared

- **D1. Each choice rides on the quote.** The quote digest covers it, a refresh keeps it,
  and placement copies it to the order. The delivery date is a part of the shipping quote
  (`fulfillment.quote.deliveryPlan`: `shipOn`, `date`, `slot`), because the carrier service
  decides which dates are possible. The command takes `delivery: { date, slot }`. The gift
  and the order note of Plan 170 (D11) use one `orderDetails` block, `{ note?, gift? }`.
- **D2. Buyer text is outside-written content** (Plan 89). A card message, a noshi name and
  a note pass the IFC boundary as buyer text. The agent reads them as data. The engine
  stores NFC text, trims it and refuses control characters.
- **D3. One switch for each option,** all default off. The gift (`off`, `message`,
  `message_and_noshi`) and the discount code are in the checkout design, and the Checkout
  tab shows them with the live preview. The delivery date has no design field: its one
  switch is the `state` of the storefront's schedule (D7). The schedule changes often and
  must end no buyer session, and two switches for one field could disagree.
- **D4. Both languages.** Each label, hint, refusal and slot name is in English and Japanese
  (`cafe-copy.ts` for the storefront, `defineMessages` for the Portal). The noshi words stay
  in Japanese on both pages, with an English gloss.
- **D21. Express pay.** [Plan 180](plan-180-apple-pay-and-google-pay.md) adds an express row
  at the top of the page, and its sheet cannot ask for a date or a gift. A shipping checkout
  hides the express row when the delivery schedule or `gift` is on, and a pickup checkout
  hides it when `gift` is on. The same wallets stay in the Payment section, below these fields. A
  discount code does not hide the row: the sheet quote reads the applied code. Table orders
  do not change.

### Delivery date and time slot

- **D5. Slots are carrier-neutral codes:** `morning`, `12_14`, `14_16`, `16_18`, `18_20`,
  `18_21`, `19_21`. Each carrier service lists the codes that it takes, beside its rate
  (see "Carrier facts"). "No slot" is always a choice. Japanese names: 午前中, 12〜14時 and
  so on. The page says that a slot is a wish of the carrier, not a promise.
- **D6. Earliest date.** The engine starts from now on the shop's clock. It adds one day
  after the cut-off hour, then the preparation days, then moves to the next ship day. A
  ship day is a day that `shopHoursOn` opens and that the schedule does not close. Then it
  adds the service's `latestDeliveryDays`. **Latest date:** today plus `daysAhead`.
- **D7. The schedule is a storefront policy beside the record,** as `storefront_pickup_ahead`:
  `storefront_delivery_schedule` with `state` (`off`, `on`), `preparationDays` (0 to 14,
  default 1), `cutoff` (default 12:00), `shipWeekdays` (default the open days),
  `daysAhead` (1 to 60, default 30) and `shipDayCapacity` (orders, default no limit).
  `set_storefront_delivery_schedule` writes it at the read revision.
- **D8. Ship date.** The engine stores the chosen date, the slot and `shipOn` (the date
  minus `latestDeliveryDays`, moved back to a ship day). The shipment keeps them. The label
  purchase sends `requestedDelivery` to the gateway; the test fixture records it, and a
  real carrier adapter maps the code to its own value.
- **D9. Only for shipping.** A pickup order keeps its pickup time (Plan 104). A refresh
  checks the date again; a date that is no longer free answers `checkout.deliveryDate`, and
  a full ship day answers `checkout.deliveryFull`.

### Gift message and noshi

- **D10. Fields.** `gift: { message, noshi }`. `message`: at most 200 characters and 8 lines,
  or null. `noshi`: null, or `{ omotegaki, name }`. `omotegaki` (the words above the bow)
  is one of 無地 (plain), 御礼, 御祝, 内祝, 御中元, 御歳暮, 御年賀, 粗品. `name`: at most 20
  characters, or null. Each noshi is the red and white bow (蝶結び) for gifts that can
  repeat. Wedding and condolence noshi are not offered.
- **D11. Inside or outside.** A shipped gift gets 内のし (under the wrapping). A pickup gift
  gets 外のし (on the wrapping). The buyer does not choose. The gift and the noshi are free.
- **D12. A gift hides prices in the box.** The packing slip of a gift order shows the
  lines and quantities, without prices. The receipt goes to the buyer on the thank-you page
  and by email, not in the box.
- **D13. The shop sees the gift** on the order page, on the Order queue ticket ("Gift ·
  御礼 · Tanaka"), and on the new packing slip with a "Print card" button (a card-size page).

### Discount code

- **D14. The smallest useful set** is what the engine has, plus free shipping:
  percentage, fixed amount, free shipping; order or chosen products; minimum subtotal;
  start and end; total use limit; one use for each customer. The page takes one code. An
  automatic discount still applies with it.
- **D15. Free shipping** is the rule `free_shipping` with a list of countries and the same
  conditions. The buyer pays 0 for shipping. The quote keeps the carrier's price as
  `waivedShipping`, which the shop pays. The Portal offers Japan only, because free
  shipping abroad can cost more than the order earns.
- **D16. One use for each guest.** The held use of a new guest goes to the customer that the
  checkout makes from the email. A second open checkout is then refused.
- **D17. Totals and tax.** Order: subtotal, discount (with the code), shipping, total, then
  "of which tax". Tax stays on the discounted lines (fact 7). When the 8% and 10% adapter
  comes, the existing spread over lines gives each rate its share of the discount, and the
  receipt shows each rate after the discount. Free shipping removes the shipping charge and
  its 10% tax.
- **D18. Safety against repeated use** is the engine's: holds, one writer, redemption at
  placement, release at expiry or decline. This plan adds no limit on wrong codes: a buyer
  session is free to open, so a count on it stops nobody. The use limit bounds the loss. The
  Portal suggests a use limit for each code.
- **D19. The owner makes a code** on the new Products › Discounts page (list, create, turn
  off), and through the agent.

### Billing address

- **D20. Do not build it.** KOMOJU, Square and 3-D Secure in Japan do not need it, and a
  retail receipt in Japan does not name the buyer's address (Phase 4 gives the sources). A
  field that nobody reads only makes the checkout longer.

## Phases

The order is the value for a bakery that ships gift boxes: the date first, because a gift
is for a day and the shop bakes for the ship date; then the gift; then the code.

### Phase 1 — Delivery date and time slot

- **Contract and engine (built on 20 December 2026, in production).** `delivery: { date,
slot }` on the shipping checkout commands and `deliveryPlan` on the quote (D1); the
  `storefront_delivery_schedule` table (schema 107) and its two routes; the slot lists in
  `carrier-rates.ts`; D6 to D9; the buyer read `delivery-dates` (days with `open` or
  `full`, and the slots of the chosen service); `requestedDelivery` on the label purchase.
- **Checkout page (built).** In the delivery method section, below the carrier choice:
  a date field with the free days, and the slot choices of that carrier. The default is
  "As soon as possible", with the earliest date in the text. The page shows the field when
  the buyer read answers `state: "open"`.
- **Thank-you page (built).** "Sun 20 Dec 14:00–16:00" (12月20日(日) 14〜16時) in place of
  the estimated window, also at the payment.
- **Shop (built).** An order has the ship day, the delivery date and the time slot, on its
  page and as columns of the list. The Pack row of Today names the parcel that ships first.
- **Setting (built).** Orders › **Delivery dates**
  (`areas/commerce/ui/features/orders/delivery-schedule.tsx`), for an admin of a shop that
  ships. Default off. No Portal page makes a storefront that ships yet; a setup script does.
- **Agent (built).** `delivery_schedule_read` and `delivery_schedule_set`. The change needs
  the capability `commerce.delivery_schedule.manage` and an admin. Apply
  `scripts/capability-policy-backfill-sql.mjs` before the release.
- **Specs.** `services/commerce/docs/spec.md` section 11 and the route table, COM-04, PRT-01.

### Phase 2 — Gift message and noshi

- **Contract and engine (built on 21 December 2026, in production).** `orderDetails.gift`
  (D10, D11) on the pickup and shipping checkout commands, the quote and the order
  (`packages/commerce-contracts/src/records/order-details.ts`). The order read, the feed
  event of the order, the entity-plane attributes and the pickup queue entry have it. The
  engine refuses a gift that the design of the buyer session does not offer
  (`checkout.gift`). A session keeps the design that it started with, as it does for the
  other design fields.
- **Checkout page (built).** After the address (shipping) or the contact (pickup): "This is a
  gift". It opens the card message with a count of characters and lines, then the noshi
  choice and the name (with `message_and_noshi`). A preview of the card shows the text as
  the shop prints it, and a small drawing shows the noshi.
- **Thank-you page (built).** A gift panel with the message and the noshi, also at the payment.
- **Shop (built).** The Gift section of the order page, the Gift column of Orders, the gift
  line of the `OrderTicket`, and the packing slip page (`/orders/:id/packing-slip`, print
  CSS for A4, "Print card" at 100 mm × 148 mm). The server removes each price from the slip
  of a gift.
- **Setting (built).** `design.gift`, default `off`, in the Checkout tab ("Gift options").
- **Agent (built).** No new tool: `commerce_entity_context` and `order_queue_read` give the
  gift. A read with the card message or the noshi name records the writer `outside` (D2).
  `commerce_propose_checkout_design` sets the option.
- **Specs.** Commerce spec sections 4, 11, 13 and 21, COM-04, CAFE-01, PRT-01 (the new page,
  納品書 in `page-names.ts`), FND-07.

### Phase 3 — Discount code

- **Engine (built on 19 December 2026, in production).**
  `free_shipping` (D15) and the guest fix (D16), with commerce spec section 10.
- **Checkout page (built).** A "Discount code" field with **Apply** in the right column,
  above the totals; on a phone, above the pay button. An applied code shows as a chip that
  the buyer can remove. A refused code shows one sentence in the steps. The quote refresh
  takes the codes, so a code works at the payment too.
- **Thank-you page (built).** The discount line. It does not name the code.
- **Portal (built).** Products › Discounts (`areas/commerce/ui/features/discounts/`): the
  list with the limits, the state and the number of orders, a drawer that makes a
  discount, and **Turn off**. The drawer makes discounts for the whole order; the agent can
  also name products. When a live checkout page has no field for a code, the drawer
  says so for a new code and links to Menu Designer › Checkout, where the owner turns the
  field on (21 December 2026).
- **Release.** Release the page with the code field of the checkout page, or after it. Before
  that, a buyer has no place for a code. An automatic discount works at once.
- **Setting (built).** `design.discountCode`, default off, in the Checkout tab and in
  `commerce_propose_checkout_design`.
- **Agent (built).** `discounts_read`, `discount_create` and `discount_turn_off`. The two
  changes need the capability `commerce.discount.manage` and an admin. Apply
  `scripts/capability-policy-backfill-sql.mjs` before the release.
- **Specs.** Commerce spec section 10 and the route table; COM-04 (agents table); COM-05
  (the new page); PRT-01.

### Phase 4 — Billing address: not built

No code. The public pages (read on 18 December 2026) give no need for it:

- **KOMOJU.** The card fields are the number, the month, the year, and optionally the name
  and the security code. No address field exists [11]. 3-D Secure takes the email and the
  name [12]. The fraud details take the IP address, the email and the phone, and no
  address [13].
- **Square.** The postal code field "isn't supported for Japan" [14]. Buyer verification
  marks no billing field as required [15]. A rule for Japan is only in a forum post (not
  confirmed).
- **3-D Secure in Japan.** Guideline 6.1 makes EMV 3-D Secure the rule for online shops
  [16]. Its implementation guide names the billing address only as an example. It
  recommends the IP address, the phone or the email, and the name [17]. The checkout
  already asks for the email, and the phone by the profile. The start date (end of March 2025) was not confirmed on an official page.
- **Invoices.** A qualified invoice names the buyer, not the buyer's address. A retailer
  or a restaurant can give a simplified invoice without the buyer's name [18].

Build it only when a payment provider of a Kiji shop asks for the address (for example a
provider outside Japan), with a plan of its own.

[11]: https://docs.komoju.com/en/docs/integration-guides/direct-integrations/payments-api/payment-details
[12]: https://docs.komoju.com/en/docs/integration-guides/direct-integrations/payments-api/3ds
[13]: https://docs.komoju.com/en/docs/integration-guides/direct-integrations/payments-api/fraud-details
[14]: https://developer.squareup.com/docs/web-payments/overview
[15]: https://developer.squareup.com/docs/web-payments/quickstart/add-sca
[16]: https://www.j-credit.or.jp/security/pdf/Creditcardsecurityguidelines_6.1_published.pdf
[17]: https://www.j-credit.or.jp/security/pdf/secure_installation_guide.pdf
[18]: https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/54.pdf

A smaller step comes first if shops ask: a "receipt name" (宛名) on the receipt, which a
company buyer often asks for. It is not in this plan.

## Proof

- Phase 1: `pnpm commerce:test` with a new `delivery-date-journey.test.ts`: a cut-off at
  12:00, a closed special day, a full ship day, a refresh after the date passed, and the
  `requestedDelivery` that the label fixture records. Platform E2E
  `delivery-schedule.test.ts`: the owner and the agent change the schedule, and staff see
  the ship day. Both are built. Storefront E2E (built,
  `checkout-page.browser.ts`, Chromium and WebKit): choose a date and a slot, learn that the
  date is gone, choose another, pay, see it on the thank-you page; the next buyer finds that
  day full. In both languages, at desktop and phone width.
- Phase 2 (built): `gift-journey.test.ts` places a pickup gift and a shipped gift and reads
  both orders. Platform E2E `order-gift.test.ts`: the ticket shows the gift, the packing
  slip of a gift has no price, and an instruction in a card message does not move the
  agent. Storefront E2E `gift.browser.ts` (Chromium and WebKit). The PDF of the print page
  comes from `scripts/frontend-foundation/browser-journeys.mjs --packing-slip`.
- Phase 3: `free-shipping-journey.test.ts` (Japan, Singapore, pickup, a new quote, an
  automatic offer) and `discount-journey.test.ts` (a new guest with two open checkouts).
  Platform chat journey: the agent creates a code, a buyer uses it, and a person without
  `commerce.discount.manage` stays refused.
- Each phase: `pnpm lint:static`, `pnpm lint:commerce-spec`, and a manual check in Chrome.

## Cost of each tenant

- Idle shop: $0. No timer. A schedule row exists only after the owner saves one.
- One checkout: the new fields ride on the checkout, quote and order rows that exist. A free
  delivery day list is one read of the open orders of each ship day in the window.
- A wrong discount code writes one counter on the buyer session.

## Not in this plan

- A fee for gift wrap or noshi; wedding and condolence noshi; a printed noshi with the
  shop's printer.
- Delivery by the shop's own staff; a date for pickup (Plan 104 has it).
- Production demand by ship date. The `production-demand` board lists production requests,
  each with its own `neededBy`. No order makes a request from its ship date.
- Buy X get Y, stacking classes, codes in bulk, codes for one customer.
- The 8% and 10% tax adapter; real carrier adapters (both "Planned" in the commerce spec).
- A billing address and a receipt name (Phase 4).

## Decisions for the owner

1. **Order of the phases.** Default: date, then gift, then code. The other option: the code
   first, because the engine is ready and the phase is the smallest.
2. **Preparation and cut-off.** Default: 1 preparation day and a 12:00 cut-off, so an order
   before noon ships the next ship day.
3. **Noshi list.** Default: 無地, 御礼, 御祝, 内祝, 御中元, 御歳暮, 御年賀, 粗品, all with the
   bow knot, free of charge.
4. **Prices in a gift box.** Default: never; the receipt goes to the buyer only (D12).
5. **Billing address.** Default: do not build it (D20).
