# COM-04 — Checkout and payments

Checkout and payments is how a buyer pays for an order of Kiji Checkout. A merchant
publishes a checkout profile without code, and activates one revision on each storefront.
The profile names one payment binding. The commerce engine collects the payment through
Square or the merchant's own KOMOJU account, records each attempt, and places the
order only after the provider confirms the capture. A konbini voucher or a bank transfer
can wait days for the buyer. At a counter, the engine sends the exact amount to a Square
Terminal that Pantry assigned to the location. Pantry connects the payment accounts,
assigns the terminals and shows the payments, but no Square or KOMOJU payment runs
outside the engine. A `gmo_stera` collection runs through the Platform `DeviceFleetActor`
(Plan 90). A retry never makes a second charge or a second order.

## What it does

### Checkout profiles

- A checkout profile is a closed set of policies, with no merchant code:

  | Policy               | Values                                                                                                                                                                                                               |
  | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `currencyPolicy`     | `fixed`, with one currency                                                                                                                                                                                           |
  | `buyerPolicy`        | `guest`, or `guest_or_account` with a saved-address policy (`disabled`, `enabled`). Required contact: `email_required`, `email_required_phone_optional`, `email_and_phone_required`                                  |
  | `cartPolicy`         | `single_fulfillment`, with `minimumLines`, `maximumLines` and `maximumTotalQuantity`                                                                                                                                 |
  | `pricingPolicy`      | `published_offers` of one sales channel                                                                                                                                                                              |
  | `fulfillmentPolicy`  | `pickup_only`, `shipping_only` or `buyer_choice`, each with policy ids                                                                                                                                               |
  | `taxPolicy`          | `merchant_inclusive` or `provider_quoted`                                                                                                                                                                            |
  | `paymentPolicy`      | `method_routes`: for each method at most one route `{method, paymentProviderBindingId}`. Published revisions of the old kind `external_provider` (one binding for every method) still work; nothing writes that kind |
  | `afterSalePolicy`    | A cancellation policy, a refund policy, and refund governance: `approval_required`, so every refund waits for a merchant approval                                                                                    |
  | `presentationPolicy` | Locale, merchant display name, terms and privacy policy ids, support contact                                                                                                                                         |

- `presentationPolicy.design` is optional: `accentColor` (`#rrggbb` or null), `corners`
  (`square`, `soft`, `round`), `font` (`sans`, `serif`, `rounded`), `orderPictures`,
  `postalCodeFill`, `addressProblem` (`ignore`, `warn`, `block`), `trackButton`,
  `discountCode` (default off) and `gift` (`off`, `message` or `message_and_noshi`;
  default `off`). The engine refuses a gift that the design does not offer
  (`checkout.gift`). A
  profile without it has `DEFAULT_CHECKOUT_DESIGN`
  (`packages/commerce-contracts/src/checkout-design.ts`), and its digest stays the same.
  A design from before `discountCode` or `gift` reads with their defaults.
  The parser refuses an accent on which white text has a contrast below 4.5:1.
- The parser (`parseCheckoutProfileConfiguration`) refuses an unknown key, a method
  with two routes, and a cart policy where `maximumLines` or `maximumTotalQuantity` is
  below `minimumLines`. `paymentPolicyBindingId(policy, method)` gives the binding of a
  method (or null), and `paymentPolicyBindingIds(policy)` each binding once.
- The engine publishes and activates a `method_routes` profile only when each route
  names a binding that charges now and takes the route's method (Square: `card`;
  KOMOJU: its `methods`). Otherwise it answers 400 `invalid_profile` with the
  field `configuration.paymentPolicy.routes.<n>.paymentProviderBindingId`. The template
  profile routes `card` only; when an account links, only a route of a method that the
  account takes moves to it.
- A profile is `draft`, `published` or `retired` (machine `checkout_profile`). A draft
  replacement makes a new revision. A published revision never changes. A storefront
  activates one published revision. A retired profile cannot be activated again.
- The engine refuses to retire a revision that a storefront has active
  (`profile_active`). An activation of the revision that is already active returns the
  current activation and writes nothing.
- A buyer session (`commerce.buyer-session.v4`) pins the storefront revision, the
  profile reference and its whole configuration. A new activation changes new sessions
  only. A session made before a storefront change is refused.
- The **Checkout** page of the Portal lists the versions. An admin creates a draft from
  the settings of a published revision, edits it, and publishes and activates it after
  a review panel. The editor sends each method to one binding that takes it, from the
  `paymentBindings` of the profile list (PRT-01), and writes only `method_routes`: a
  create or a draft replace of the old kind answers `checkout_profile_request_invalid`
  (422). Pantry publishes or activates a profile only when each route names an `active`
  payment account that takes its method (`checkout-payment-routing.ts`). Otherwise the
  answer is `checkout_payment_account_inactive` or `checkout_payment_route_invalid`
  (409), with a `detail` that names the method and the account. The agent's approved
  routing change runs the same check (COM-05).
- **Each change of a profile is an operation (FND-12).** The page and the checkout
  builder send the six operations of
  `areas/commerce/server/operations/checkout-profiles.ts`. An admin or the owner asks
  for each one. The agent has four of them, with the capability
  `commerce.checkout_profile.change`: it prepares a draft, and it never publishes or
  activates a profile.

  | Operation                    | Level | Who can call it   | Who decides for the agent    | What it does                                                              |
  | ---------------------------- | ----: | ----------------- | ---------------------------- | ------------------------------------------------------------------------- |
  | `checkout_profile.create`    |     2 | A page, the agent | The person who asked         | A draft as a copy of a published profile, with other design fields or not |
  | `checkout_profile.edit`      |     1 | A page, the agent | Nobody                       | The changes of one request in a draft, by field. A new revision           |
  | `checkout_profile.edit_undo` |     1 | A page, the agent | Nobody                       | The draft as it was before one edit                                       |
  | `checkout_profile.publish`   |     3 | A page only       | The agent has no such step   | Publishes a draft, after the payment check                                |
  | `checkout_profile.activate`  |     3 | A page only       | The agent has no such step   | Makes a published profile the checkout of a storefront                    |
  | `checkout_profile.retire`    |     3 | A page, the agent | Each owner and admin, a card | Retires a published profile that no storefront uses                       |
  - **A publication and an activation are for people only** (`humanOnly: approval`). A
    profile decides how the shop takes money, so only the press of an owner or an admin
    on the Checkout page or in the checkout builder runs them. An agent changes the live
    checkout through a proposal of the action ledger
    (`commerce_propose_checkout_design`, `commerce_propose_payment_routes`), which an
    owner or an admin approves with a step-up (COM-05). The answer of a draft step tells
    the agent so (`next`).
  - **A draft has no effect on a buyer.** The engine changes only a profile in the state
    `draft`, a storefront activates only a published revision, and a published revision
    never changes. So no edit reaches a buyer before a person publishes and activates
    the profile, also not an edit of the payment routes.
  - **A retirement leaves the live checkout as it is.** The operation and the engine
    refuse a profile that a storefront uses (`checkout_profile_active`). A session of a
    buyer that names a retired profile goes on with it (the event `use` of the machine),
    and a new session gets the live profile. So a retirement changes no checkout.
  - **A change by field.** An agent names what a person says: `name`, `shop_name`,
    `support_contact`, `required_contact`, `cart_limits`, `payment_routes` (the whole new
    list of routes) and `design` (only the fields that change). The page sends the whole
    draft as the field `configuration`, which only a press on a page may use. Either each
    change of a call is made, or none.
  - **The payment check.** An edit that gives a draft new payment routes, a publication
    and an activation are refused when a route names an account that is not active or
    does not take the method. The answer has the sentence of the page in `detail.reason`.
  - **The undo of an edit** names the revision that the edit made and the one that it
    replaced. It runs only while the draft is at the revision of the edit, so a later
    change of a person stays, and a draft that has the values of before changes nothing.
    The undo of an activation is the activation of the profile that the storefront had,
    by a press on a page.
  - **In a private chat** the edit of a draft waits on one card of the person who asked,
    because the name of a profile, the shop name and the support contact are text that
    each member reads. The undo holds two revision numbers and runs at once.
  - **A repeated call.** A create makes its id from the key of the call, and the page
    gives its own id: the same call again finds its profile. Each other operation writes
    nothing when the profile has the state or the values already.
  - The answer of an operation holds ids, revisions and states. The page reads the list
    of profiles one time after a change, in place of the whole profile in the answer.
  - `checkout_profiles_read` is the read (FND-12): the profiles with their states, the
    live profile of each storefront, the payment accounts with their methods, and one
    profile in full when the caller names it. It names no key.
  - A new visitor gets the profile of an activation after two seconds at most: the
    guest session comes from the storefront snapshot of the engine
    (`CATALOG_SNAPSHOT_SECONDS`).

### Online checkout and payment

1. The buyer opens a session, fills a cart and makes a checkout. The checkout is
   `quoted` and holds stock, discount uses and stored value until the quote expires.
2. A refresh makes a new quote revision. A shipping quote keeps the carrier rate, the
   tax, the duty and the address check of each quote attempt. COM-02 owns the stages.
3. The buyer starts a payment session. The payment attempt binds the checkout revision,
   the quote digest, the amount due, the binding and an idempotency key. The checkout
   is `payment_pending`. Each provider takes only the account currency, so a quote in
   another currency (a market of a buyer abroad, COM-02) matches no binding, and the
   buyer cannot pay it.
4. The buyer pays in the payment frame (below): the card fields of KOMOJU, a voucher,
   bank details or an app. Only Square's
   card is on the storefront's own page. Then the frame, or the storefront for Square,
   asks the engine to read the payment.
5. The engine reads the payment from the provider. Only a confirmed capture places the
   order. A decline expires the checkout and releases its holds.
6. The buyer reads the order with an order recovery token after a reload.

| Record             | States                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `checkout`         | `quoted`, `payment_pending`, `accepted`, `expired`                                                                           |
| `payment_attempt`  | `pending`, `processing`, `indeterminate`, `captured`, `declined`                                                             |
| `payment`          | `captured`, `partially_refunded`, `refunded` (and `pending`, `authorized`, `failed` for payments read from another platform) |
| `refund_attempt`   | `requested`, `processing`, `indeterminate`, `succeeded`, `failed`                                                            |
| `unplaced_capture` | `capture_unplaced`, `resolved`                                                                                               |

- The buyer names a method: `card` (the default), `konbini`, `bank_transfer`,
  `pay_easy`, `paypay`, `rakuten_pay`, `merpay`, `au_pay`, `d_barai` or `paidy`.
  Square takes `card` only; a KOMOJU binding lists the methods of its account. The
  payment goes to the binding of the method's route, so a card can go to Square and
  konbini to KOMOJU in one checkout. The
  engine passes the buyer's payer details to KOMOJU on the first start and keeps none.
  It refuses a method before any provider call when the profile has no route for it,
  when the binding does not take it, when
  a payer field is missing, or when the method waits for the buyer and the pickup is
  ready before the end of tomorrow in Japan. Each refusal leaves the checkout quoted, so a card still
  works.
- The buyer's checkout read lists `paymentMethods`: each routed method whose binding
  charges now and takes it, without a method that waits and cannot be due before the
  pickup. The payment frame reads the same list with the provider of each method, and
  asks for the payer details that the chosen method needs (`COMMERCE_PAYER_FIELDS`).
- **A change of method.** A buyer whose payment is not paid (card fields, a voucher, a
  bank transfer or an app) can pay another way
  (`POST …/checkouts/:checkoutId/payment-cancellations`). The engine asks KOMOJU to
  cancel the payment first. After the cancel, the attempt is declined as
  `payment_method_changed`. While the quote lasts, the same checkout is quoted again: it
  keeps its stock and its prices. Later the checkout ends, its holds go back, and the
  page quotes again on a new cart. If the provider refuses because the buyer paid, the
  payment is taken as usual and the order is placed. A payment that the provider did not
  cancel and that is paid later becomes an unplaced capture, also when another payment
  placed the order. A payment that the buyer ended is not a failed payment.
- **Payments that wait.** A konbini voucher, a bank transfer or Pay-easy keeps the
  checkout `payment_pending` and its stock holds until KOMOJU's deadline: the smaller of
  the account's days (1 to 30, default 3) and the whole days from the end of today in
  Japan to the pickup (KOMOJU can end a voucher at the end of a day).
  The attempt is `processing` until one hour after the deadline. When KOMOJU reports the
  money (its signed webhook, or the alarm's read at the deadline), the engine places
  the order, also before `reconcileAfter`. With no money, the alarm declines the attempt
  as `payment_expired` and releases the holds. The alarm reads a waiting voucher once
  when its quote expires and once at its deadline.
- A repeated payment session or reconciliation with the same idempotency key returns
  the same attempt and the same order. A reload of the session for an open attempt
  reads the provider's payment again and makes no second one. The same key with
  another method is an idempotency conflict. A lost provider answer leaves the attempt
  `indeterminate`. The engine reads it again after its `reconcileAfter`.
- The merchant's alarm runs a `payment_due` pass. It reads each due payment from the
  provider after the quote expires, at most 20 in one pass. Before it gives the stock
  back, the provider ends the payment. After a lost answer each wait doubles, up to a
  day. From 24 hours after the payment was due, the next lost end (never the first one)
  gives the stock back. A payment that the provider does not show, or that is at the
  bank, keeps its stock. A start without an answer ends when its quote does. A card
  check that waits one hour after the quote expired is declined as
  `payment_authentication_abandoned`.
- The alarm's `lapsed_checkouts` pass expires each `quoted` online checkout whose quote
  lapsed, 20 at a time, and releases its stock holds.
- The KOMOJU webhook (`POST /v1/providers/komoju/webhooks/:merchantId/:bindingId`) is
  only a prompt too. The merchant's object checks its HMAC signature with that binding's
  webhook secret and answers 400 to a bad one. A `payment.*` event settles the attempt
  that it names, and the settlement reads the payment from KOMOJU first. A
  `chargeback_request.*` event records a dispute on the order's payment: the engine reads the payment that the event names from KOMOJU to find the
  attempt, and KOMOJU's event id keys the record, so a repeat changes nothing.
  `GET …/payment-disputes` lists the merchant's disputes, the open ones first.
- The provider can take the money when the engine places no order. Then the engine opens
  an `unplaced_capture` item. The item keeps the amount, the provider reference and the
  reason. The engine does not refund by itself. Staff resolve the item as `refunded` or `placed_by_hand`.
- A refund can get no recorded answer, because the engine stopped. The engine sends it
  again for 24 hours only. Then the same list has an item with the reason
  `refund_unanswered`. Staff look for the refund in the provider's dashboard, make it
  there if it is missing, and resolve the item as `refunded`. That ends the refund.
- **Orders › Needs review (Pantry).** The Orders page lists the open unplaced captures, the refunds with no answer and
  the open disputes (`GET …/commerce/needs-review`, operator). An owner or admin sends a
  resolution (`resolve_unplaced_capture`, verb `commerce.unplaced_capture.resolve`) through
  `POST …/commerce/actions`. The route reads the capture now and freezes its revision and
  money. The resolution waits for an approval with a step-up, as a refund does. On
  approval the Platform calls `resolveUnplacedCapture` with that revision; a stale revision
  is refused. A lost answer is settled by a read of the capture. Code:
  `unplaced-capture-action.ts`, `order-review.ts`, `control/routes/order-review.ts`,
  `control/routes/commerce/engine-proposals.ts`.
- A checkout can end (declined or expired) before the provider reports a capture. If
  the provider later reports the capture, the item has the reason `checkout_expired`.

### The payment frame

The payment frame is one document of the checkout origin (`https://checkout.kiji.sh`,
the Worker `pantry-commerce`). `apps/storefront` and the other pages of Kiji show it
through `@kiji-kinetics/checkout` (`packages/checkout`). Card numbers stay in the fields
of the provider, and no script of a provider runs on the page.

- **Who may show it.** Only Kiji's own pages (`KIJI_SITE_ORIGINS`): the document's
  `frame-ancestors` names them, read for each document. The engine also refuses a buyer
  request of any other page (`site_origin_refused`, 403), so a wrong policy opens nothing.
  Refactor 19 step 8 removed the sites that a storefront listed for a shop's own site.
- **Its policy.** Scripts come only from the checkout origin and KOMOJU Fields. Calls
  go only to the engine and KOMOJU. No analytics, no font file and
  no form target. Permission to pay with the device (`allow="payment"`) goes to the
  checkout origin only.
- **Its messages.** The page and the frame talk with `postMessage`. Each side takes a
  message only from the exact window, at the exact origin and for the exact request. The
  frame takes only the exact form. The page takes what it knows of it, because the frame
  can be newer than the package of the page. The page sends the buyer's token to the
  checkout origin only. Each document of the frame gets a new request.
- **Only the engine's answer moves a payment.** What a provider says in the browser is a
  hint: the frame asks the engine, which reads the payment from the provider
  (`payment-refreshes`). A lost answer is never shown as a refusal. The frame reads the
  payment state again and again only while the buyer has it open and can see it.
- **A payment is one payment.** The key of a start is the checkout revision and the
  method. A reload and a second tab get the payment that exists. Other payer details, or
  another method, end the old payment at its provider first.
- **The buyer pays what the screen shows.** A start names the order that the buyer saw.
  When another tab or the page gave the checkout other lines, the frame starts nothing
  and shows the new order. Headless sends it as the event `order` with the error
  `order_changed`, and opens the card fields for it.
- **There is always a way on.** A start that the provider refused leaves the details open
  for a correction. A payment that the provider cannot show, or a bank's check that never
  ends (after 8 seconds), leaves the other methods. A provider's own page in the dialog
  gets a close button of the page. While a submitted payment has no answer, the result is
  `pending`, also from the method list.
- **What it draws:** the order, the methods as a list, an accordion or tabs, in the
  page's order and subset; the payer fields; the card fields; a voucher with its codes
  and deadline; bank details; an app to open in its
  own tab; the receipt; and each error. English and Japanese. Card fields open when the
  buyer selects the card. Every other method starts at the pay button, because a start
  issues a voucher or opens an app payment.
- **One theme** (`accent`, `radius`, `buttonHeight`, `fontFamily`) colours Kiji's
  screens and KOMOJU's stylesheet, which the checkout origin
  serves. A value of another form is dropped, so a page cannot put CSS into the frame.
- **The SDK.** `/client`: `createCheckout` with `open` (a dialog), `mount` (inline) and
  `headless` (the page draws the list, and `mountCardFrame` holds the fields and starts it). `/react`:
  `CheckoutHost`. `/server`: `createCommerceServer` (the Commerce API with a key, and
  the buyer routes without one) and `verifyWebhook`. A browser result is `paid`,
  `pending`, `cancelled` or `failed`, and the shop's server learns the order from the
  engine or a signed webhook.
- **The checkout page** (`checkout-page.tsx`, `storefront-checkout-views.tsx`). "Checkout"
  in the basket opens a full-screen page with two columns: the steps on the left, and
  the order with pictures and totals on the right. On a phone the order is a bar that
  opens. The buyer gives the contact, then the pickup time, or the address and the
  delivery method. "Continue to payment" makes the quote and opens the payment on the
  same page, under the answers. "Change" opens an answer again. A checkout keeps its
  contact, so a new contact makes a new checkout with the same basket. The browser's
  Back leads to the menu, but not while a payment waits. For Japan the postal
  code fills the prefecture, the city and the town. The page asks one time for a missing
  block number. A correction shows under the address, and the buyer uses it or keeps the
  entered address: a problem warns and stops no order. With `addressProblem: "block"`
  the buyer cannot keep it, and the engine refuses it too; with `"ignore"` the page says
  nothing. When the engine refuses a step, the page moves to the reason. All of it is
  in English and Japanese.
- **The discount code** (design field `discountCode`). The page takes one code: in the
  order, and on a phone in the steps. Before the payment the engine checks it when the
  buyer continues. At the payment, a code that the buyer applies or removes ends the
  payment that is not paid and refreshes the quote, so the total changes at once. A
  refused code goes away, with the reason, and the quote stays as it was.
- **The delivery date** (`delivery-date.tsx`). When the shop has a delivery schedule and
  the chosen carrier service takes dates, the delivery method has a date field: "As soon
  as possible" with the day of arrival, or a free day. A full day shows and cannot be
  chosen. A chosen day opens the time slots of the carrier. The page reads the days for
  each service, and again after each step. A day that the engine refuses goes away, with
  the reason. If each ship day is full, the buyer cannot go on. The payment step and the
  order page show the chosen day and time in place of the estimate. The schedule is the
  only switch: the design has no field for it.
- **The gift** (`gift.tsx`, design field `gift`). Where the design offers a gift, the page
  has "This is a gift" after the address of a parcel, or after the contact of a pickup.
  The shop's tablet (kiosk) has none. The box opens the card message, with a count
  against 200 characters and 8 lines and a preview of the card that keeps the buyer's
  lines. With `message_and_noshi` it also opens the noshi: "No noshi" or one of the eight
  words, which stay in Japanese, with their meaning on the English page; then a drawing
  of the noshi and the name below the bow (20 characters). The page says that the gift
  wrap and the noshi are free, that the box has no prices, and where the shop puts the
  noshi (`noshiPlacement`: under the wrapping of a parcel, on the wrapping of a pickup).
  The page counts and checks with the engine's rule (`normalizeOrderGift`). A text that
  breaks it shows the problem at its field, and "Continue to payment" moves there and
  sends nothing. The stored basket keeps the gift over a reload. A new checkout names
  the gift, and a refresh names it, or null after the buyer unchecks the box, so a
  "Change" at the payment reaches the quote. A page whose design offers no gift names
  nothing. The payment step shows the gift of the quote, and the order page the gift of
  the order. A refused gift (`checkout.gift`) leads back to the form with one sentence:
  the page takes the noshi off the gift, or the gift off the order when it has no
  noshi, and offers that part no more. The engine holds a session to the design that it
  started with, so only a page with another design than its session meets this.
- **The checkout builder** (`areas/commerce/ui/features/checkout-builder/`) sets the design
  in the Menu Designer (CAFE-01). Only an owner or an admin can change it. Publish makes a
  new profile from the live one with the design, publishes it and activates it; a retry
  goes on from the last step. "Gift options" is a list: not offered, a card message, or
  a card message and a noshi. The preview is the shop's own page in a frame with
  `?checkout-preview` (`checkout-preview.tsx`): it shows the shop's menu with a sample
  order and the design that the Portal posts. Its controls are off, so a design with a
  gift shows the gift fields with a sample card and noshi, also on the sample order
  page. It makes no cart, checkout or payment, and it keeps and reads nothing in the
  browser.
- **The order page** (`order-page.tsx`, `storefront-order-views.tsx`) has the same two
  columns: the status and the order details, then the lines and the totals. Another
  device reads the lines from the engine (`include=summary`). The contact and the
  address show only on the device that placed the order, and a kiosk keeps neither. A
  parcel of Yamato or Japan Post links to the carrier's page (`carrier-tracking.ts`).
- **The place of the shop** (`shop-place.tsx`). The pickup step of the checkout page and
  the order page of a pickup order show the address that the shop gave. The order page
  adds a map and "Open in Google Maps" until the buyer has the order; a kiosk shows
  neither. The map is a frame of the Google Maps Embed API, so the page runs no script of
  Google. It searches for the address, or for the plus code of the position when the shop
  set one. Google gets the place, the language, the platform's map key, the buyer's IP
  address and the origin of the page. It never gets the private order link or a fact of
  the order. The key is the optional variable `GOOGLE_MAPS_EMBED_KEY` of
  `pantry-commerce`; without it the page shows the address and the link with no map.
- **The storefront** (`storefront-payment.tsx`, `payment-view.tsx`) shows the frame in
  its payment step. If the payment cannot open, the page says why beside "Pay securely"
  and holds the quote. After a reload it shows the payment again, or the order that a
  notification placed meanwhile. "Edit order" ends a payment that is not paid. A shop
  whose cards go to Square gets a button "Pay by card" beside the frame, with Square's
  fields on the page (`square-card.tsx`). While a payment waits, both buttons say that
  they cancel it. A payment of Square that waits comes back at its fields. A session that
  ended opens the shop again, with the basket.

### Cancellation and refunds

- A cancellation is for the whole order, before its hand-over: an online order and a
  counter sale alike. It refunds what each payment can still return and releases the
  stock. A capture that the provider cannot refund (FeliCa, transit IC) goes back as
  cash from the drawer (`refund: "manual_cash"`), and a counter sale that is refunded in
  full closes with no refund (`refund: "none"`). A refund goes through one payment, or through all payments of an
  order as a split refund (`tender-refunds`). COM-02 owns these rules.
- A refund first reserves its `refund_attempt`, then asks the provider. A gateway reads
  the refund of an earlier try (`earlierTry`) before it asks for a new one, so a lost
  answer gives one refund. A Square refund names its attempt id in the reason, and a
  KOMOJU refund in its description. KOMOJU refunds konbini, bank transfer and Pay-easy
  only by hand in its dashboard: the engine fails such a refund as
  `refund_at_provider_only` and calls nothing.
- **A refund that only KOMOJU can make.** Staff refund a konbini, bank transfer or
  Pay-easy payment in KOMOJU's dashboard and record it with
  `commerce.record-provider-refund.v1` (`POST …/orders/:orderId/provider-refunds`, scope
  `orders:write`, as a refund), which names KOMOJU's refund id. The engine calls nothing
  and records a succeeded refund attempt with the reference `provider:<id>`; the order
  becomes partly or fully refunded. One id is one refund: a second record of it, under
  any key, changes nothing and answers the first result. Any other payment is refused
  (`payment.providerRefund`).
- **The record in Pantry.** The order page shows each payment's method and the KOMOJU
  refunds that staff recorded (`GET …/commerce/orders/:orderId/payments`, operator). For a
  konbini, bank transfer or Pay-easy payment, an owner or admin sends "Record a refund
  made in KOMOJU": the amount and KOMOJU's refund id (`record_provider_refund` through
  `POST …/commerce/actions`). The route reads the order now and spreads the amount over the
  lines, as the engine spreads a refund. The proposal is a `refund_order` action with the
  refund id and the verb `commerce.order.record_provider_refund`; it waits for the same
  approval as a refund, and on approval the Platform calls `recordProviderRefund`
  (`order-refund-action.ts`). A card or app payment does not take it.
- **Payments that wait.** The Payments page lists the konbini vouchers and bank transfers
  that wait for the buyer (`waiting` of `…/commerce/payments`), with the method and the
  deadline. Each payment step names its method.
- The alarm's `refunds_due` pass reads each `processing` or `indeterminate` refund
  attempt again after its `reconcileAfter`, 20 at a time. It replays the cancel or
  refund command that reserved the attempt, so it gets the receipt of a retry.
- The governed cancellation (`cancel_order`) of Pantry reads an online order's pinned
  profile and refunds the order total (execution `commerce_full_refund`). For a counter
  sale (Plan 90 Phase 6) it reads the sale's tender and signs the refund way and the
  amount (execution `commerce_counter_sale`, way `provider`, `cash`, `manual_cash` or
  `none`). It always waits for a merchant approval. A cancellation signed before this
  rule carries `refund_governance` in its path: the parser reads that key and drops it.
  COM-05 owns the action flow.

### Payment accounts

| Provider | How it connects                                                                                                                                                                                                                                                                                                                   | Account states                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| KOMOJU   | The merchant's own keys through the KOMOJU card of the Integrations page, which Pantry passes to `PUT …/payment-accounts/komoju` of the engine under `payment_binding_komoju`. The engine seals the secret key and the webhook secret, and answers the webhook URL for KOMOJU's dashboard. Pantry stores, logs and answers no key | A connected account is `active` |
| Square   | Square OAuth through the Integrations page. The engine exchanges the code with its Square application secret and keeps the tokens. Pantry links each location that takes card payments under `square_<locationId>`                                                                                                                | A linked location is `active`   |

- KOMOJU has no platform product and no restricted key. The engine refuses swapped keys
  and a live key with a test key, uses the secret key only in its KOMOJU gateway, and
  never answers or logs it.
- Pantry keeps no Square token. Its Vault credential is a delegation record: the
  merchant id and the Square account id (FND-08).
- The Square connection is `connected`, `scope_missing`, `refresh_failed` or `revoked`
  (machine `square_connection`). A new connection, or a refresh with every scope in use
  (or with no scope list from Square), moves it back to `connected`. A revoked
  connection is never refreshed, so only a new connection ends `revoked`. The engine
  sends no call with a revoked token. It refreshes a token in its last day, one refresh
  at a time for each merchant.
- The provider check of a Square connection confirms that the engine holds the
  connection for the same Square account. The check then links the card locations again
  and lists the devices.

### Counter payments on a Square Terminal

- A counter checkout has the source `point_of_sale`: the Pantry location, the point of
  sale configuration revision, the operator, the terminal assignment revision (or
  `null`) and the buyer (`anonymous` or `identified_customer`). The branches share no
  field, so an online checkout cannot carry a terminal, and a counter sale needs no
  storefront, profile or buyer session. A `point_of_sale` checkout makes a
  `point_of_sale` order.
- The point of sale configuration of a location (`point_of_sale_configuration`) is
  `draft`, `published` or `retired`. One revision is published for each location. It
  holds the items, the quote time, the tax, the pickup lead time, the after-sale policy
  and the presentation policy.
- A terminal assignment binds one Pantry location to one terminal target at one Square
  location. It is `active` or `retired` (`replaced`, `revoked`, `connection_removed`).
  One location has at most one active assignment. A new assignment retires the old one
  in the same batch. A Square payment attempt keeps its own binding, so it stays
  recoverable after a retirement. The record of a `gmo_stera` capture or decline on the
  sale reads the active assignment, so no one can retire a `lan_gateway_device`
  counter while its last collection is unresolved: the terminal still collects, its
  result is unknown, or the sale does not record the result yet. An admin cannot
  replace it with a Square target either (the Sandbox, pairing and Point of Sale app
  paths): the new assignment would retire it. `counterCollectionRefusal`
  (`areas/cafe/server/terminal-retirement.ts`) holds the rule for each path. The
  refusal (`terminal_collection_unresolved`, 409) tells the operator to finish or
  cancel the collection first. When Pantry cannot read the collection, the refusal is
  `terminal_collection_unverifiable` (503).

| Target               | Environment   | How Pantry makes it                                                                                                                                                                                                                                      |
| -------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sandbox_simulated`  | `development` | An admin selects one of three Square Sandbox test devices: successful payment, buyer cancels, checkout times out                                                                                                                                         |
| `paired_physical`    | `production`  | An admin asks Square for a device code. Square names the device after the pairing. Pantry keeps no copy of the code. A code is `open`, `paired` or `expired`                                                                                             |
| `square_pos_app`     | `production`  | An admin selects the Square Point of Sale app for a counter and a Square location. The transport is `client_app_handoff`. The engine keeps the app's handoff result from the browser, then reads the payment from Square. Plan 90 owns the Register flow |
| `lan_gateway_device` | See Plan 90   | Plan 90 owns it                                                                                                                                                                                                                                          |

- Pantry, not the request, resolves the binding from the active assignment of the
  location. A collection binds the checkout revision, the quote digest, the amount and
  the binding.
- The engine sends one Terminal checkout with no tip, no partial authorization and
  `autocomplete`. A repeated request under the same Square idempotency key reads the
  same checkout. The request sends no deadline, so Square applies its default deadline.
  The collection session records the quote expiry as its `expiresAt`.
- The engine reads the checkout, then its first payment. It records a capture only for a
  `COMPLETED` payment at the binding's location. The amount and the currency must be
  exact, the tip must be zero, and the tender must be the one that the counter asked
  for. A mismatch leaves the attempt `indeterminate`. A `CANCELED` checkout declines the attempt.
- The merchant's alarm reads a waiting Terminal checkout every 5 s for 10 minutes, then
  every 60 s, until it is one hour old. A read that finds the checkout still waiting
  writes nothing.
- The **Counters & payments** page shows each counter as one row: its target, the
  credential health, Ready, Not ready or Retired, and a warning when the counter is not
  linked for payments, does not report its health or has an old configuration. A counter
  with a Square terminal is Ready only when its Square account is connected and Commerce
  has linked its location. A terminal on the shop gateway needs no Square account: only a
  retired assignment stops it. One function gives this answer (`counterCardBlock`) to
  this page, to the Register and to the reads of the agent, so the three agree. An admin or owner confirms "Stop taking
  payments" in place. Operators can request a stop in chat. One counter sale (`?counterSale=`) is under the list. The
  page does not show the Square location, the assignment revision or the webhook state.
- An admin adds a counter, or replaces what a counter uses, in the **Add a counter**
  drawer. Its one choice is the target: a Square Terminal or the Square app on an iPad
  in `production`, a Square Sandbox test device in `development`. It starts on the
  first counter that takes no payments, asks for the Square location only when there
  are several, and fills in the counter name as the name of a new Terminal. The pairing
  code is a modal in place of the drawer, and it stays valid while the modal is closed. When Kiji Checkout, a counter policy, a
  Square location or a Sandbox test device is missing, the page says so in place of the
  button. The Point of Sale callback URL belongs to Kiji's Square application, so the
  page does not show it to the shop.

### Discounts

- `GET …/commerce/discounts` lists the discounts of the shop, the newest start first.
  The operations `discount.create` and `discount.turn_off` make one and turn one off
  (`areas/commerce/server/operations/discounts.ts`, FND-12). The page, the agent, a script
  and a schedule use them. "Stop the discount WELCOME10" also turns one off by voice. Each
  change records a commerce mutation receipt.
- Pantry has the short form of a discount (`ShopDiscount`): one code or none, and one
  offer, which is a percent, an amount in yen or free shipping inside Japan. The engine
  has more (its spec, section 10).
- A discount works at once and nobody can edit it. A code belongs to one discount for
  ever, also when the discount is off (`discount_code_taken`, 409).
- The idempotency key names the discount, so a repeated request makes no second one. "From
  now" is a new start time in each request, so Pantry compares a repeat with the stored
  discount in place of the engine's own check.
- The form of Products › Discounts warns when a live checkout page has no field for a
  code (`design.discountCode` off): a buyer cannot enter the new code there. The warning
  names each such shop and links to Menu Designer › Checkout. It reads the checkout
  profiles each time the form opens, and says nothing when that read fails.
- An amount comes off the listed prices. If the shop adds tax to its prices, the tax
  falls too.

### Delivery dates

- A shop that ships has one delivery schedule: on or off, the days to prepare an order,
  the cut-off, the days that the shop ships, how many days ahead a buyer can choose, the
  orders of one ship day, and the time slots. The engine owns the rule (its spec,
  section 11, rule 9). The default is off.
- `GET …/commerce/delivery-schedule` gives the schedule, or `schedule: null` for a shop
  with no active storefront that ships.
- `delivery_schedule.set` is the operation of a change (FND-12), for the form and for the
  agent tool `delivery_schedule_set`. An admin asks for it. Each field is a value or
  null, and a null field keeps its value. A page also gives the revision that it read. A
  change by another person answers 409 `delivery_schedule_changed`, and a shop that does
  not ship 409 `delivery_no_shipping`. Each storefront that ships gets the same schedule,
  and a storefront that has it already gets no write
  (`areas/commerce/server/delivery-schedule.ts`).
- For an agent, the change waits on a card of the person who asked, with each value
  before and after. The answer holds the schedule of before, and the undo gives it back.
- Orders › **Delivery dates** opens the form. Only an admin of a shop that ships sees the
  button. After a refused save the form keeps its values and its revision.
- An order that ships has `ship_on`, and `delivery_date` and `delivery_slot` (such as
  `14-16`) if the buyer chose them. A changed schedule does not move a placed order.

### The location of the shop

- A shop has one location ([Plan 170](../../../plan-170-full-screen-checkout-and-checkout-builder.md)
  phase 4): the address as buyers read it, in 4 lines and 200 characters at most, and the
  position of the pin when the map puts the pin of the address in the wrong place. The
  engine owns the rule and keeps the location (its spec, section 4). No quote and no order
  holds it, so a change shows on the page of a placed order too.
- `GET …/commerce/shop-location` gives `shopLocation` with its `revision` and its
  `location`, or `location: null`. Each member reads it, as each member reads the shop
  hours.
- `shop_location.set` is the operation of a change (FND-12), for the form and for the
  agent tool `shop_location_set`. An admin asks for it. `set` writes the address and the
  position that the input names, `clear_position` removes the pin, and `remove` removes
  the location. A page also gives the revision that it read. A change by another person
  answers 409 `shop_location_changed`. A wrong value answers 422 `shop_location_invalid`
  with the field in `detail`, such as `position.latitude`. A shop that has the location
  already gets no write (`areas/commerce/server/shop-location.ts`).
- For an agent, the change waits on a card of the person who asked. The address is text
  of a person: the card shows it, and the agent gets the card without it. The operation
  has no undo, because its answer holds no address.
- The card **Shop location** of the Hours & roster page shows it (PRT-01).

### Gift orders in Pantry

- A gift order ([Plan 190](../../../plan-190-checkout-options.md) phase 2) has the order
  attributes `gift` (true), `gift_message` (the card), `gift_noshi` (the code of the words
  of the noshi, such as `oseibo`) and `gift_noshi_name`. An order with `gift` alone gets
  wrapping only. The card message and the name are text that the buyer wrote.
- Staff read the gift as `OrderGiftView` (`packages/control-api/src/order-gift.ts`): the
  message, and for a noshi its words as the shop prints them (御歳暮), what they mean in
  English, the name and where the noshi goes. `presentOrderGift`
  (`areas/commerce/contract/server/order-gift.ts`) makes it from the engine's
  `orderDetails.gift`: a parcel gets the noshi under the wrapping (`inside`, 内のし), and
  each other order on the wrapping (`outside`, 外のし). The Order queue entry carries it
  (CAFE-01), and `orders/order-gift.ts` of the commerce contract words it for each page,
  in English and Japanese.
- `GET …/commerce/orders/:orderId/packing-slip` (operator; a viewer is refused) gives
  the packing slip of one order (`areas/commerce/server/order-packing-slip.ts`,
  `OrderPackingSlip`): the `code` of the order (the number on the buyer's order page,
  `commercePickupCode`), the shop name of the order's storefront, when the buyer placed
  it, the parcel (`shipOn`, `date` and the hours of the `slot`) or the pickup (its
  time), the lines with their quantities and choices, and the gift. For an order
  that is no gift, each line has its unit price and its total, and `totals` has the
  subtotal, the discount, the shipping, the tax and the total. For a gift order each
  line `price` and `totals` are null, so no price reaches the paper that goes into the
  box (D12). An unknown order answers 404 `commerce_order_not_found`. PRT-01 describes
  the page.
- The agent has no gift tool. `commerce_entity_context` gives the gift attributes of an
  order when the request names them. A read that returns `gift_message` or
  `gift_noshi_name` records its observation with the writer `outside`
  (`entity-plane/buyer-text.ts`, FND-07), so a later step of that Session that changes
  something asks the person who asked. `order_queue_read` gives a gift as
  `{ noshi, card, noshiName }`, with no text of the buyer, so the read gives the turn no
  text from outside. Start and Ready normally run immediately. Hand-over needs confirmation.
  If the agent has read text from a buyer, the queue move waits for the person who asked.
  The card explains that the chat contains outside text (FND-12). The merchant skill "Pricing and promotions" says what a gift order is, and
  that the packing slip of a gift has no price.

### Receipts and payment reads

- For each paid online order of a feed delivery, Pantry posts one Slack receipt to the
  operations channel (`paid_receipt`): the payment, the order, the total, the lines and
  the fulfillment. The receipt comes from the engine's order event: the order, the
  captured payment and the requested fulfillment of the delivery, each at revision 1
  (`paid-placements.ts`). It names them by Pantry's canonical ids. A receipt is `pending`, `sent`, `failed` or `abandoned`. The
  `paid_receipts` pass tries a due receipt again from 1 minute, doubled up to
  15 minutes, for one day. The Connector key gives Slack one message.
- The **Payments** page lists the card payments of a window, paid and declined. A try
  after a decline joins its run. The **Payouts** page lists the bank payouts of
  Square. Neither names a buyer.
- **Today** reads `GET …/commerce/sales-timeline?from=&to=`: what the shop sold for each
  half hour of a window of 32 days at most, from the engine's sales timeline, with the
  online, marketplace and agent orders apart and `timeZone`, the zone of the shop hours.
  The Sales today card starts the shop's day at midnight in that zone (PRT-01). It holds
  no order and no buyer. An operator may read it, and a viewer may not.

### Agents

| Tool                      | Capability                          | Effect    | What it does                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ----------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payments_read`           | `commerce.entity_plane.context`     | Read      | The payments of a window of at most 32 days, with a count of runs: paid first try, recovered after a decline, not recovered. The person who asked must be an operator or higher                                                                                                                                                                                                                |
| `sales_read`              | `portal.pages.read`                 | Read      | The sales of a window of at most 32 days, as the Sales today and Busy hours cards of Today count them: the orders that are not cancelled, in total and for each half hour, at the counter, online, from a marketplace and by an agent (`ordersByChannel`). The day of the shop starts at midnight in the zone that `shop_hours_read` gives. The person who asked must be an operator or higher |
| `bank_payouts_read`       | `portal.pages.read`                 | Read      | The bank payouts of Square that arrive in a window of at most 32 calendar days, as the Payouts page lists them, with a total of the payouts on their way and of the payouts that arrived. The engine asks the providers at the call. The person who asked must be an operator or higher                                                                                                        |
| `discounts_read`          | `portal.pages.read`                 | Read      | The discounts as the discounts route gives them: the code, the offer, the limits, the state and how many orders used each. It names no buyer                                                                                                                                                                                                                                                   |
| `discount_create`         | `commerce.discount.manage`          | Operation | Makes one discount that works at once. The person who asked must be an admin or the owner, and confirms it                                                                                                                                                                                                                                                                                     |
| `discount_turn_off`       | `commerce.discount.manage`          | Operation | Turns off one discount, after the person who asked confirms it. Nobody can turn it on again                                                                                                                                                                                                                                                                                                    |
| `delivery_schedule_read`  | `commerce.entity_plane.context`     | Read      | The delivery schedule, or null for a shop that does not ship. It names no buyer                                                                                                                                                                                                                                                                                                                |
| `delivery_schedule_set`   | `commerce.delivery_schedule.manage` | Operation | Changes the named parts of the delivery schedule. The person who asked must be an admin or the owner, and confirms the change on a card                                                                                                                                                                                                                                                        |
| `shop_location_read`      | `commerce.entity_plane.context`     | Read      | The location of the shop, or null. The turn needs the product read, because buyers read the location with the catalog                                                                                                                                                                                                                                                                          |
| `shop_location_set`       | `commerce.shop_location.manage`     | Operation | Sets the address or the position, clears the position, or removes the location. The person who asked must be an admin or the owner, and confirms it on a card                                                                                                                                                                                                                                  |
| `product_price_change`    | `commerce.product_price.change`     | Operation | Changes the price of one product, as the Products page does (COM-05). The person who asked must be an admin or the owner, and an owner or an admin confirms each price on a card                                                                                                                                                                                                               |
| `commerce_propose_refund` | `commerce.action.propose`           | Proposal  | Stages a refund of a whole order, of named lines, or of an amount of an order with one line. `orders_read` gives the id of each order line (COM-01), and a refusal also lists the lines with their ids. An owner or an admin approves the exact amount on its card, with a step-up                                                                                                             |

`sales_read`, `bank_payouts_read` and `discounts_read` are reads (FND-12): the page of the
person who asks and the agent get them through one gate.

`checkout_profiles_read` reads the checkout profiles, and four of the operations above
prepare a draft or retire a profile. No agent tool publishes or activates a profile. No agent tool reads a key of a payment account or changes a payment account.
An agent can request a terminal change. No agent tool starts a collection.

## Contracts

- `packages/commerce-contracts`: `src/records/checkout-profile.ts` and
  `src/checkout-profile.ts` (the profile and its parser),
  `src/records/payment-bindings.ts` (the bindings), `src/records/terminal.ts` and
  `src/terminal-assignment.ts` (targets, assignments, pairing and health),
  `src/records/point-of-sale-configuration.ts`, and `checkoutSourceSchema` and
  `orderOriginSchema` in `src/records/commerce-records.ts`.
- Bindings: online `square_online`, `komoju_online` (with its `methods`) and
  `gmo_pg_online`. In person: `square_terminal` with `transport`
  `server_terminal` (a `deviceId`) or `client_app_handoff`, and `gmo_stera`
  (`lan_gateway`).
- The engine (`services/commerce`): `checkout-profile-service.ts`,
  `checkout-profile-persistence.ts`, `point-of-sale-configuration-service.ts`,
  `commerce-authority/buyer-checkout/payment-stage.ts`,
  `commerce-authority/families/payments.ts`, `payments/provider.ts` (the port
  `PaymentProvider` and `InPersonCollectionGateway`), `payments/payment-methods.ts`,
  `payments/square/` and `payments/komoju/`. `UnavailablePaymentGateway` ends the chain and refuses every other
  binding.
- Tables of the merchant object (`services/commerce/src/schema.ts`):
  `checkout_profile_revision`, `storefront_checkout_profile_activation`,
  `point_of_sale_configuration`, `checkout_payment_attempt`, `payment`, `refund_attempt`,
  `checkout_capture_unplaced`, `square_connection`, `square_payment_account`, `square_payment`,
  `square_terminal_checkout`, `komoju_payment_account` and `komoju_payment`.
- Engine routes: [the API contract](../../../../services/commerce/docs/spec.md), sections
  4, 11, 12 and 15. Profiles and accounts need `settings:read` or `settings:write`.
  Payments need `orders:read` or `orders:write`. `payments:record` records results of an
  app that runs its own provider. An app installation can hold it, and the engine's
  operator token passes every scope check.
- Regional D1 (`workers/platform/migrations-regional/0001_current_schema.sql`):
  `cafe_terminal_assignment` (module `areas/cafe` in `scripts/layers.json`) and
  `paid_receipt`.
- Agent tools: `areas/commerce/server/agent-tools/commerce/payments.ts` and
  `proposals.ts`.

The control routes are under `/v1/control/organisations/:id/commerce`:

| Route                                                                      | Role     | Purpose                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /checkout-profiles`; `GET /checkout-profiles/:id/revisions/:revision` | Viewer   | List the profiles, the activations and the payment bindings; read a revision                                                                                                                      |
| `GET /payment-accounts`                                                    | Admin    | Read the Square and KOMOJU accounts                                                                                                                                                               |
| `PUT /payment-accounts/komoju`                                             | Admin    | Connect the shop's KOMOJU account, or replace its keys. The answer is the account with its webhook URL, and no key; a refusal of the engine answers `komoju_account_invalid` (422) with the field |
| `GET /terminal-operations`                                                 | Viewer   | The counters, the Square accounts and locations, and the Sandbox test devices                                                                                                                     |
| `POST /terminal-operations/pairings`, `GET …/pairings/:deviceCodeId`       | Admin    | Start and read a Terminal pairing (production only). The answer holds the code that a person types on the Terminal                                                                                |
| `GET /payments`, `GET /failed-payments`, `GET /bank-payouts`               | Operator | The payment reads                                                                                                                                                                                 |

Each other change of a counter terminal is an operation (FND-12), for the page and for
the agent. The domain functions are in `areas/cafe/server/counter-terminal-changes.ts`
and `terminal-retirement.ts`, and the definitions in
`areas/cafe/server/operations/counter-terminals.ts`.

| Operation                            | Who asks | What it does                                                                            |
| ------------------------------------ | -------- | --------------------------------------------------------------------------------------- |
| `counter_terminal.sandbox_set`       | Admin    | A test device of the Square sandbox takes the cards of a counter (development only)     |
| `counter_terminal.square_app_assign` | Admin    | The Square Point of Sale app on a tablet takes the cards of a counter (production only) |
| `counter_terminal.pair`              | Admin    | The Square Terminal that a person paired takes the cards of a counter. For people only  |
| `counter_terminal.retire`            | Operator | An admin or owner must approve. The last LAN collection must be resolved.               |

- Assignments use level 2. The person who asked confirms. A stop uses level 3.
  An admin or owner decides. The card names the counter, what
  takes its cards before and after, and the Square location. The agent needs the
  capability `commerce.counter_terminal.change`.
- A counter that has the terminal already keeps its assignment and its revision, and the
  answer says `changed: false`.
- `terminals_read` gives the ids that the steps take: the place of a counter, each Square
  account with its locations, and the test devices of a development Organisation.
- The pairing has no tool: a person starts it on the page, types the code on the
  Terminal, and the page then sends `counter_terminal.pair` with the id of the pairing.
  That answer names the counter and its terminal, and it holds no code.
- The journey `counter-terminal-agent` proves the steps through the gate with the chat
  agent; `counter-register-journey`, `reads-cafe` and `square-in-commerce` prove them
  for the page.

Each change of a profile goes through the gate of the operations (FND-12), which keeps
its receipt and its activity line. Each terminal mutation has an `Idempotency-Key`, and
its receipt is in the Organisation's database (`recordCommerceMutationReceipt`). The main Platform files are
`control/routes/checkout-profiles.ts`, `commerce-payment-accounts.ts`,
`terminal-operations.ts`, `provider-workflows/square-connection.ts`,
`commerce/contract/square-link.ts`, `data/terminal-assignment-store.ts`,
`data/terminal-operations-readback.ts`, `commerce/paid-receipt.ts` and
`commerce/payments-read.ts`. The Portal features are `checkout-profiles/`,
`payment-accounts/`, `payments/`, `bank-payouts/` and `terminals/`.

## Rules and limits

| Action                                                                 | Viewer | Operator | Admin and owner                 | Agent                                                                                                                                                                         |
| ---------------------------------------------------------------------- | ------ | -------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read checkout profiles and activations                                 | Yes    | Yes      | Yes                             | `checkout_profiles_read`                                                                                                                                                      |
| Create or edit a draft of a profile, retire a profile                  | No     | No       | Yes                             | `checkout_profile_create`, `_edit`, `_edit_undo`, `_retire`, if the person is an admin or the owner. A draft change runs at once; a retirement waits for an owner or an admin |
| Publish or activate a profile                                          | No     | No       | Yes                             | No tool. The proposals `commerce_propose_checkout_design` and `commerce_propose_payment_routes`, approved with a step-up                                                      |
| Read payment accounts                                                  | No     | No       | Yes                             | No                                                                                                                                                                            |
| Read the counters and their terminals                                  | Yes    | Yes      | Yes                             | `terminals_read`                                                                                                                                                                       |
| Assign a Sandbox device, pair a Terminal, assign the Point of Sale app | No     | No       | Yes                             | An admin or owner can assign the Sandbox device or app. Pairing requires the page.                                                                                                                                                                            |
| Retire a counter's assignment                                          | No     | Ask      | Yes                             | An admin or owner approves the stop                                                                                                                                                                            |
| Read payments, failed payments and payouts                             | No     | Yes      | Yes                             | `payments_read`, `bank_payouts_read`                                                                                                                                          |
| Read the sales of a window                                             | No     | Yes      | Yes                             | `sales_read`                                                                                                                                                                  |
| Read the discounts                                                     | No     | Yes      | Yes                             | `discounts_read`                                                                                                                                                              |
| Make a discount or turn one off                                        | No     | No       | Yes                             | `discount_create`, `discount_turn_off`, if the person is an admin or the owner, who confirms it                                                                               |
| Read the delivery schedule                                             | No     | Yes      | Yes                             | `delivery_schedule_read`                                                                                                                                                      |
| Change the delivery schedule                                           | No     | No       | Yes                             | `delivery_schedule_set`, if the person is an admin or the owner, who confirms it                                                                                              |
| Read the location of the shop                                          | Yes    | Yes      | Yes                             | `shop_location_read`                                                                                                                                                          |
| Change or remove the location of the shop                              | No     | No       | Yes                             | `shop_location_set`, if the person is an admin or the owner, who confirms it                                                                                                  |
| Approve a refund that an agent proposed                                | No     | No       | Yes, with a step-up             | `commerce_propose_refund`, proposal only                                                                                                                                      |
| Read Orders › Needs review and an order's payments                     | No     | Yes      | Yes                             | `orders_review_read`                                                                                                                                                          |
| Resolve an unplaced capture, record a KOMOJU refund                    | No     | No       | Propose; approve with a step-up | `commerce_propose_capture_resolution`, `commerce_propose_provider_refund`, proposal only                                                                                      |

| Limit                                         | Value                                           | Constant                                                                                                            |
| --------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Buyer session                                 | 30 minutes                                      | `SESSION_LIFETIME_MS` (`buyer-session.ts`)                                                                          |
| Order recovery token                          | 90 days                                         | `ORDER_RECOVERY_LIFETIME_MS`                                                                                        |
| Card check after quote expiry                 | 1 hour                                          | `AUTHENTICATION_ABANDONED_MS` (`payment-stage.ts`)                                                                  |
| KOMOJU offline payment days                   | 1 to 30, default 3, never past the pickup       | `DEFAULT_OFFLINE_PAYMENT_DAYS` (`komoju-accounts.ts`), `offlinePaymentDays` (`payment-methods.ts`)                  |
| Read of an unpaid voucher after its deadline  | 1 hour                                          | `OFFLINE_DEADLINE_GRACE_MS` (`payment-methods.ts`)                                                                  |
| A lost KOMOJU start that KOMOJU does not show | Declined after 10 minutes                       | `LOST_START_MS` (`komoju-payments.ts`)                                                                              |
| Due payments settled in one alarm pass        | 20                                              | `DUE_PAYMENTS_PER_PASS` (`payment-stage.ts`)                                                                        |
| A provider read again after a lost answer     | 60 s                                            | `PROVIDER_RETRY_SECONDS`                                                                                            |
| Terminal read: fast, then slow, then end      | 5 s for 10 minutes, then 60 s, until 60 minutes | `TERMINAL_POLL_SECONDS`, `TERMINAL_FAST_POLL_SECONDS`, `TERMINAL_SLOW_POLL_SECONDS`, `TERMINAL_POLL_WINDOW_SECONDS` |
| Square token refresh                          | In the last day                                 | `REFRESH_BEFORE_MS`                                                                                                 |
| Square refund reason                          | 192 characters                                  | `REASON_LIMIT`                                                                                                      |
| Payments window                               | 32 days                                         | `MAX_WINDOW_MS` (`payments-read.ts`)                                                                                |
| Slack receipt retries                         | 1 to 15 minutes, for 1 day                      | `PAID_RECEIPT_PASS`                                                                                                 |
| Slack receipt pass                            | 20 receipts a page, 60 s lease                  | `PAID_RECEIPT_PASS` (`paid-receipt.ts`)                                                                             |

- **Scopes.** Pantry asks Square for `DEVICE_CREDENTIAL_MANAGEMENT`, `DEVICES_READ`,
  `MERCHANT_PROFILE_READ`, `PAYMENTS_READ`, `PAYMENTS_WRITE` and `PAYOUTS_READ`. It
  asks for no Orders, Catalog, Inventory or Customers scope. A connection without a
  scope that the engine uses is `scope_missing`.
- **One authority.** The engine owns the quote, the order, the stock and the receipt. A
  provider only moves money. No error moves a payment to another binding, device or
  provider.
- **Pinned evidence.** An online order names its profile revision
  (`configuration.kind: "checkout_profile"`). A counter order names its location, its
  checkout and its terminal. A later activation or refresh does not change them.
- **Buyer data.** The checkout keeps the contact only as protected digests. The engine
  keeps addresses. A payment read and a receipt name no buyer.
- **Information flow.** `payments_read` enters the turn through
  `admitCommerceReadObservation`, as COM-01 describes. FND-07 owns the rules.
- **Idle cost.** The `paid_receipts` pass of the every-minute schedule reads only the
  Organisations that have a due receipt, and writes nothing when none is due. The
  Terminal alarm runs only while a Terminal checkout waits, and it ends after one hour.
  KOMOJU adds no cron, alarm or poll: a waiting voucher costs one alarm read when its
  quote expires and one at its deadline, and an idle merchant reads nothing.
- **Out of scope:** marketplace payments and carts of more than one merchant, retail
  returns with a return authorization, tipping, split tender on one card, partial
  authorization and manual card entry.

Neighbours:

- **COM-01** owns the domain records and their states. **COM-02** owns the engine:
  its stages, shipping (`japan_export`), fulfillment, returns, stored value and gift
  cards. **COM-05** owns the governed cancel and refund flows and the failed-payment
  brief in Slack.
- **INT-01** owns the shared provider lifecycle (OAuth start, callback, provider check).
  **FND-08** owns the Vault. **DEV-01** owns `DeviceFleetActor`.
- [Plan 90](../../../plan-90-cafe-pos-checkout.md) stays a plan. It owns the Register,
  counter menu lines, cash, the FeliCa and QR tenders, the Square Point of Sale app, GMO
  `stera`, the receipt printer and the counter routes under `/commerce/counter-sales`.
  Its hardware phases are not built. The open, the cash, the cancel and the check of a
  card payment, the cash refund and the receipt print of a counter sale are operations
  (CAFE-01, "The steps of a counter sale"). The card payment on a terminal and the
  terminals of this page keep their routes.

## Open work

- [Plan 98](../../../plan-98-seams-checkout-joins-purin-checkout.md) merges the
  checkout of the Seams wallet into Kiji Checkout. Built (Slice 2): KOMOJU with its
  methods and payments that the buyer completes days later. Built in the engine
  (Slice 3): a provider for each method, KOMOJU disputes, the record of a refund that
  KOMOJU makes by hand, and a change of method that cancels the old voucher. Built
  (Slice 5): the payment frame and the SDK. Open: saved cards, the buyer's orders in the
  frame, and an optional Seams identity. No test account of KOMOJU proved the frame, the
  cancel or the chargeback fields. No crypto logic enters Kiji.
- Refactor 19 step 9 removed Stripe as a payment provider of a shop. Since then no
  provider charges in a currency other than the account currency, so a buyer in a
  market of another currency gets a quote but cannot pay. The frame has no Apple Pay
  and no Google Pay.
- The Square Terminal path has no lock for one collection on one physical device
  (`terminal_busy`). Only a `gmo_stera` terminal has one (Plan 90).
- The engine has no call to cancel a pending Terminal checkout. The Platform cancel of a
  Square counter collection only reconciles.
- Square payment notifications are not built. No code registers a Square
  `terminal_events` webhook, and the Terminal readback reports no webhook state.
- Terminal health, pairing attempts and payment observations have parsers
  (`records/terminal.ts`), but no production code stores or reads them.
- After its one-hour alarm window, a Terminal checkout is read only on request. The
  30-day Square retention limit and a manual-investigation state are not built.
- `gmo_pg_online` is a binding with no gateway: it is refused as unavailable.
- The alarm does not
  read a refund attempt that stays `requested` again. Only the counter refund
  reconciliation reads it, on request.
- Live certification is not done: the distinct-seller Square check
  and the physical Terminal (Plan 33D, Plan 90 Phase 3C). The carriers are test
  fixtures.

## Sources

- Plan 33,
  Plan 33C and
  Plan 33D. Background:
  [Plan 90](../../../plan-90-cafe-pos-checkout.md) and
  [its hardware runbook](../../../runbooks/plan-90-hardware-acceptance.md). Where they
  differ from the code, this spec follows the code.
- Evidence in the archive:
  [P33B/P33C completion record](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-33BC-completion-record.md),
  [exact-binding evidence](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-exact-binding-20260908.json),
  [exact-binding packet](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-exact-binding-packet-20260908.json),
  [adapter matrix](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-terminal-sandbox-20260906-jp-3.json),
  [Portal canary](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-portal-counter-sale-20260908.json),
  [recovery fixtures](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-recovery-gaps-20260908.md)
  and
  [runtime evidence](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/square-post-refresh-readiness-20260908.md).
- E2E journeys in `workers/platform/tests/e2e/`: `square-in-commerce.test.ts`,
  `checkout-payment-routes.test.ts`, `checkout-profile-operations.test.ts` (the agent
  prepares a draft and takes an edit back, an owner publishes and activates it on the
  page, and a buyer gets it after the activation; `output/operations/checkout-profile-operations.json`) and
  `paid-receipt-outbox.test.ts`.
- Journeys in `services/commerce/tests/`: `plan33-core-acceptance.test.ts`,
  `checkout-profile-http.test.ts`,
  `online-payment-due-journey.test.ts`, `square-connection-journey.test.ts`,
  `square-connection-state-journey.test.ts`, `square-journey.test.ts` (real Square
  Sandbox), `komoju-konbini-journey.test.ts`, `komoju-after-sale-journey.test.ts`,
  `komoju-card-journey.test.ts`, `komoju-connect-journey.test.ts`,
  `komoju-routing-journey.test.ts`, `komoju-provider-refund-journey.test.ts`,
  `komoju-method-change-journey.test.ts`, `komoju-dispute-journey.test.ts` (fake
  KOMOJU), `tender-refund-journey.test.ts`, `failed-payments-journey.test.ts` and
  `bank-payouts-journey.test.ts`. The two real-provider journeys skip without keys.
