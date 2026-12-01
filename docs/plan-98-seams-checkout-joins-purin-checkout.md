# Plan 98 — Seams Checkout joins Purin Checkout

Status: accepted by the owner on 2026-11-30, with the recommended default of
each decision. Slices 0 to 5 are done and on dev (1 December 2026), and the npm
package is not published. Slice 3 took in Slice 4, so the commits name Slice 5
"Slice 4". Slice 6 is next. Since Plan 100 the package scope is
`@kiji-kinetics`; this plan keeps the names of its time. Each fact below was read from
Pantry `origin/main` at `41eee9bfb`, `seams-wallet` `dev` at `569ee3ee0` and
`seams-console` `dev` at `476617a4`.

The owner's answers (2026-11-30):

- "I accept your defaults." So Q1 and Q3 to Q10 are decided as recommended.
- Q2: "i believe we hold @purin-labs on npm". The package is
  `@purin-labs/checkout`.
- Crypto stays out of Purin: "we should make sure that NONE of the crypto, MPC,
  or stablecoins logic is moved over. this should merely be optional plugins we
  add from seams, ONLY if the merchant wants to support stablecoins, or wallets."
  Q7 below follows this rule. "Wallets" here means crypto wallets: the MPC wallet
  and wallets such as MetaMask. Apple Pay, Google Pay and PayPay are card and app
  payments of Stripe and KOMOJU, and they stay in Purin Checkout.
- The old copies go now, not slice by slice: "we should probably delete the old
  seams-checkout (or deprecate it) to avoid confusion". `@seams/checkout` was
  never on npm, so nothing needs a deprecation. Slice 0 deletes the code; the
  port reads it from the commits named in Slice 0.

## Result

- **Recommendation: merge, do not move.** Pantry already has a checkout with the
  name "Purin Checkout": the commerce engine (`services/commerce`, Worker
  `pantry-commerce`). Merge into it what the Seams checkout has and the engine has
  not. Delete the rest of the Seams checkout. Do not run two checkouts in Purin.
- **The owner's two goals follow from the merge:**
  1. The merchant screens are Portal pages. A merchant uses one console.
  2. Each order, payment and refund is a record of the engine. The "Orders" pages
     of the Portal and every analytics reader already read the engine. So no feed
     and no second order store is necessary.
- **What Purin Checkout gets:** KOMOJU, with konbini, bank transfer, PayPay and
  the other Japanese methods; an embeddable payment frame for a merchant's own
  site (modal, inline, headless, theme); a routing table from each method to a
  provider; and later saved cards with one tap.
- **What does not come over:** the separate checkout Worker and its D1 database,
  the Seams Console key store, the merchant's own Stripe key (the engine uses
  Stripe Connect), orders with free lines and no catalog, the self-hosted
  deployment through `@seams/host`, and every part of the stablecoin plan.
- **No crypto in Purin.** Purin Checkout holds no crypto, MPC or stablecoin
  logic: no chain read, no token, no address, no wallet SDK. Stablecoins and
  crypto wallets are optional Seams plugins that a merchant adds (Q7).

## The owner's goals (2026-11-30)

1. The checkout's merchant screens are in the Seams Console now. They belong in
   the Purin console, so that users do not have to use both consoles.
2. Purin Checkout must feed Pantry's "Orders and payments", so that Purin gets
   good analytics.

The owner also said that the Seams Auth one tap stays optional, and that no Seams
dependency may become required.

## Facts

### Pantry

- **F1. "Purin Checkout" is taken.** It is the public name of Pantry's built-in
  commerce: the checkout pages, the QR order page and the Register (`AGENTS.md`,
  "Product"; ENG-03 `docs/specs/engineering/03-names.md:21`). Its old name was
  "Seams Checkout". Pantry renamed it because it clashed with the wallet's
  `@seams/checkout` (`docs/history/plan-94-purin-labs-organisation.md:50-55`). A
  second product called `@purin/checkout` brings the clash back.
- **F2. The engine is a headless commerce backend.** It runs one Durable Object
  (`CommerceMerchantDO`) with one SQLite database for each merchant. It is the
  only writer of `commerce_order`, `payment`, `refund_attempt`,
  `checkout_payment_attempt`, `payment_dispute` and `checkout_capture_unplaced`
  (`services/commerce/src/schema.ts`).
- **F3. The engine has the same core as the Seams checkout** (COM-04,
  `docs/specs/areas/commerce/04-checkout-and-payments.md`):
  - a payment attempt that binds the amount and an idempotency key, with the
    state `indeterminate` for a lost answer, and a read again later;
  - an order only after the provider confirms the capture;
  - refund attempts that read an earlier try (`earlierTry`) before a new call;
  - disputes, and an `unplaced_capture` for money with no order (the Seams
    checkout calls it an unexpected payment);
  - signed merchant webhooks with retries, secret rotation and an event feed
    (`services/commerce/docs/spec.md`, section 11);
  - one payment port, `PaymentProvider` (`services/commerce/src/payments/provider.ts:76-103`):
    `createSession`, `reconcile` and `refund`. It is close to the Seams
    `PaymentRail`.
- **F4. What the engine does not have:**
  - KOMOJU, konbini, bank transfer, and PayPay online. It has Stripe and Square
    only (`spec.md:599-606`).
  - A payment that waits for days. A card check that waits one hour after the
    quote expired is declined (COM-04, "Online checkout and payment"). Stock holds
    end with the quote.
  - Session kinds for a voucher or bank details. The kinds are
    `embedded_public_session`, `hosted_redirect` and the terminal kinds
    (`packages/commerce-contracts/src/records/api-payment-session.ts:71-182`).
  - More than one provider for one checkout. A profile's `paymentPolicy` names one
    `paymentProviderBindingId`.
  - Saved cards, and a payment frame for a site that the merchant builds. The
    storefront embeds the Stripe Payment Element on its own page
    (`apps/storefront/src/provider-payment.tsx`).
  - A list of allowed site origins. Buyer routes need no key.
- **F5. Stripe runs on Stripe Connect.** The engine makes the PaymentIntent on the
  merchant's connected account with the platform key. It stores no merchant
  Stripe secret (COM-04, "Payment accounts").
- **F6. One Organisation has one commerce system:** `builtin_commerce` or
  `shopify`. The gateway applies a delivery only when its source is the selected
  system (`surfaces/webhooks/server/gateway/support.ts:263-282`). So a third
  system cannot feed Pantry next to Purin Checkout without schema changes.
- **F7. "Orders and payments" is the Portal's "Orders" group:** the pages Orders,
  Order queue, Payments and Payouts (`foundation/ui/route.ts:495`). For Purin
  Checkout, each page and each analytics reader reads the engine, not the read
  copy:

  | Reader                     | What it reads                                   |
  | -------------------------- | ----------------------------------------------- |
  | Today, "Pack and ship"     | Open orders, through the graph                  |
  | Home problem counts        | Failed payments and delivery exceptions         |
  | Costs, "Orders in window"  | Order totals and refunds of the engine snapshot |
  | Merchant reports           | `product_sales` from engine orders              |
  | `payments_read` agent tool | Engine payments                                 |
  | Slack paid receipts        | Each engine feed delivery                       |

- **F8. Tenancy and keys.** An Organisation has at most one engine merchant for
  each environment. Members have one of four roles: owner, admin, operator,
  viewer. An admin issues Commerce API keys (`uck_<id>_<secret>`, with scopes) on
  Settings › API keys. Pantry has no `pk_` or `sk_` keys. Pantry signs people in
  with Google only. Every refund waits for an approval by an owner or an admin
  with a new Google sign-in. Plan 95 gave Pantry its own accounts, without the
  Seams Console.
- **F9. Buyer sign-in is a port.** The engine's buyer account gateway
  (`services/commerce/src/buyer-account.ts:23`) identifies a customer from a
  `customerAccessToken`. Today the token comes from a six-digit email code.
- **F10. Pantry's rules for new work** (`AGENTS.md`): no new unit tests, journeys
  instead; each feature is also a Sous Chef agent tool; an idle Organisation costs
  close to nothing; the commerce engine imports no Platform package; Base UI and
  Portal tokens for pages.
- **F11. Pantry has no Seams dependency.** Seams approval types exist in
  `foundation/authority`, but no route makes them (`06-identity-policy-and-approval.md:440-441`).

### The Seams checkout (Refactor 250)

- **F12. Size.** `seams-wallet`: 94 files in `packages/checkout`,
  `tests/checkout` and `examples/checkout-shop` (about 10,300 lines of package
  and 9,800 lines of tests), and 239 lines of the hosted service in
  `packages/host`. `seams-console`: 19 files of screens and routes, with the
  messages and tests 5,613 lines. The Wallet showcase in
  `apps/wallet-console/src/showcase/checkout*` is a demo of the Wallet SDK, not
  of `@seams/checkout`. It stays.
- **F13. Seams couplings.**
  - The key store is the Seams Console (`WALLET_CONSOLE` binding,
    `packages/host/src/credentials`), or a static configuration.
  - The one-tap check uses `verifyProofStatement` of `packages/auth/src/proofs/tokens.ts`.
    `@seams/auth` is private on npm, and its `/server` path exports only
    `verifyLoginToken` and `createLoginHandoff`.
  - The SDK and the frame import `@seams-internal/frame-kit` (private, 1,489
    lines, also used by Seams Auth and the wallet).
  - The package imports six helpers of `@shared/utils`.
- **F14. Nothing depends on it.** It is not on npm, not deployed, and no merchant
  uses it. Its tests use fake providers only, because the Stripe and KOMOJU test
  accounts (T1) wait for the incorporation.

### npm

- **F15.** The registry answers for the scopes `@purin`, `@purin-labs` and
  `@purin-io` with an empty package list. So each scope exists as a user or an
  organisation, with no public package. `@purinlabs` does not exist. The registry
  does not show who owns a scope. Plan 94 says: "`@purin-labs` is for Purin
  packages; Pantry publishes none today", and the organisation `purin-io` "is not
  needed". Every Pantry package is private and named `@purin-labs/*`.

## Options for the home

| Option                        | What it is                                                                        | Feed into "Orders"                                                                                                                                              | Cost                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **A. Merge (recommended)**    | The missing parts go into the engine, the SDK and the Portal. The rest is deleted | None. The records are engine records                                                                                                                            | KOMOJU gateway, offline payment states, method routing, frame and SDK, Portal pages             |
| B. A second service in Pantry | The checkout Worker moves to `services/checkout` with its own D1                  | A new commerce system kind, an end to the one-system rule (F6), a normalizer, a refund kind in the read copy, and a second source in each analytics reader (F7) | All of A's Portal work, plus the feed, plus two refund flows and two key systems in one product |
| C. Its own repository         | `purin-labs/checkout`, with screens in the Portal                                 | As B, over HTTPS                                                                                                                                                | As B, plus a second repository and a cross-repository Portal                                    |

B and C keep two checkouts with one name (F1), two state machines for the same
money (F3) and two places for a refund. Pantry's rule "If new code repeats
existing code, merge the two" points to A.

## Decisions for the owner

Each item has a recommendation, its cost, and the default that applies if the
owner does not answer.

- **Q1. The home.** Recommended: option A. The work lives in `purin-labs/pantry`:
  the engine (`services/commerce`), the Commerce area (`areas/commerce`) and a
  new package for the browser SDK (`packages/checkout`). Cost: the slices below.
  Default: A.
- **Q2. The npm name. Decided: `@purin-labs/checkout`.** The SDK is the browser
  and server client of Purin Checkout, so its name does not clash. The owner
  holds the `@purin-labs` scope. Nothing is published before a merchant site
  needs it (Slice 5), and the publish waits for the owner's yes.
- **Q3. The key store.** Recommended: the shop's keys become engine keys of the
  Organisation's merchant. The merchant's server uses a Commerce API key with
  scopes. The browser uses a buyer session of a storefront. A new storefront
  setting lists the site origins that may embed the frame (`frame-ancestors`).
  The Seams Console key store, the `WALLET_CONSOLE` binding and the operator
  token go. Cost: the site origins setting. Default: as recommended.
- **Q4. Stripe.** Recommended: Stripe Connect only, as the engine does (F5). The
  merchant's own restricted Stripe key of Refactor 250 (D1, D13) does not come
  over. KOMOJU has no platform product, so the merchant's KOMOJU secret key is
  stored encrypted in the engine, as D13 says. Cost: none new. The lawyer and
  QSA review (T4, T5) applies to Purin Checkout already. Default: Connect only.
- **Q5. Orders with free lines.** The Seams `createOrder` takes any lines and an
  amount. The engine prices only published offers of a sales channel.
  Recommended: no free lines. A merchant site sells catalog products, so the
  analytics see each product. Cost: a merchant with its own catalog elsewhere
  cannot use Purin Checkout alone. Default: no free lines.
- **Q6. Seams Auth and one tap.** Recommended: an optional buyer identity. One
  adapter file implements the buyer account gateway (F9) with a Seams login
  token, and checks the one-tap proof for the audience `checkout`. Only that file
  imports `@seams/auth`, as an optional dependency; a build without it has no
  Seams code. This needs a Seams change: `@seams/auth/server` exports the proof
  check, and `@seams/auth` is published (Refactor 251 Release B). Until then,
  guests and email-code customers pay, and one tap is off. Default: as
  recommended.
- **Q7. Stablecoins and crypto wallets. Decided by the owner: optional Seams
  plugins, and no crypto logic in Purin.**
  - Purin Checkout gets one generic plugin port, and nothing more: an outside
    payment provider that the engine reaches over HTTPS, like Stripe. The engine
    asks the plugin for a payment session, reads the payment from the plugin, and
    checks the plugin's signed events. The session holds data that only the
    plugin's browser half reads. The frame shows a plugin method only when the
    page installed that browser half. The engine knows no chain, token, address
    or wallet.
  - Seams owns everything else, in its own repository and services: the browser
    half (the MPC wallet and the wallet connectors), the server half (the quote
    and the search for the transfer on the chain, D8, D11, D15), the pay page of
    the QR code (D16) and the gas relayer (D14).
  - A merchant who does not want stablecoins or crypto wallets installs and
    configures nothing of Seams, and its pages load no Seams code.
  - The port is built only when Seams builds the first plugin (Slice 7), not
    before.
- **Q8. The frame transport.** The Seams frame imports
  `@seams-internal/frame-kit` (F13). Recommended: the Purin SDK has its own small
  frame transport, with only what the checkout uses. Seams Auth opens its own
  dialog for sign-in. Cost: the move from the checkout to sign-in in one modal
  goes. Default: as recommended.
- **Q9. Tests.** Pantry adds no unit tests (F10). Recommended: the money-safety,
  race and webhook cases become engine journeys in `services/commerce/tests`
  (Vitest, `*-journey`), with the deterministic test gateway and a fake KOMOJU
  that only records and answers calls. The frame cases become browser journeys.
  A case whose code is deleted is deleted. Cost: a rewrite of the cases, not a
  copy. Default: as recommended.
- **Q10. Order of work.** Recommended: Slices 1 to 4 first (KOMOJU and offline
  methods into the engine and the Portal). They need no Seams change and no npm
  name. Default: as recommended.

## What goes where

| Seams checkout part                                       | Destination in Pantry                                    | Notes                                                                          |
| --------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Order and attempt states (`packages/checkout/src/worker`) | Engine checkout and payment attempts                     | The engine keeps its states. It adds a wait for offline methods                |
| Stripe rail (`rails/stripe.ts`)                           | Not ported                                               | The engine's Stripe Connect gateway stays (Q4)                                 |
| KOMOJU rail (`rails/komoju.ts`, `http.ts`)                | `services/commerce/src/payments/komoju/`                 | A `PaymentProvider`, with a webhook route beside Stripe's                      |
| Routing table                                             | Checkout profile `paymentPolicy`                         | From one binding to one binding for each method                                |
| Unexpected payments, review end                           | `unplaced_capture`                                       | Add the reasons `wrong_amount` and `attempt_not_active`                        |
| Refund not sure, refund back                              | `refund_attempt`                                         | Exists. Add a refund that a bank gives back after it succeeded, with its event |
| Record of a provider-only refund                          | A new resolution of a refund attempt                     | KOMOJU refunds konbini, bank transfer and Pay-easy only in its dashboard       |
| Disputes                                                  | `payment_dispute`                                        | Exists for Stripe. Add KOMOJU                                                  |
| Merchant events and event secret                          | Engine webhook subscriptions                             | Exist. The Seams event names map to the engine's kinds (spec Appendix C)       |
| Frame (`src/frame`), CSP, theme                           | A checkout origin of the engine, and `packages/checkout` | The storefront uses the same frame, so `provider-payment.tsx` merges into it   |
| SDK (`/client`, `/react`, `/server`)                      | `@purin-labs/checkout` (Q2)                              | `/server` becomes a thin client of the Commerce API                            |
| Customer orders in the frame                              | Buyer account order history                              | Check in Slice 6                                                               |
| One tap, saved cards                                      | Optional Seams buyer identity (Q6), Stripe saved cards   | Slice 6                                                                        |
| Key store, operator token, `@seams/host` service          | Deleted                                                  | Q3                                                                             |
| Console screens                                           | Portal pages (table below)                               | Rebuilt with Base UI and Portal tokens, not copied                             |
| Tests                                                     | Engine and browser journeys                              | Q9                                                                             |

Console screens and their Portal place:

| Seams Console screen                   | Portal place                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Orders, with the "needs review" filter | Orders. The filter shows unplaced captures and disputes                                           |
| One order, with the refund panel       | The order dossier. A refund waits for an approval (F8). It replaces the Console's passkey step-up |
| Record of a provider-only refund       | An action in the order dossier                                                                    |
| Stripe and KOMOJU accounts             | Integrations. Stripe Connect exists. A KOMOJU card is new                                         |
| Routing of methods                     | The Checkout page (profile)                                                                       |
| Event URL and event secret             | A webhook subscriptions page (the engine has the routes; no page exists)                          |
| Theme                                  | The profile's `presentationPolicy`                                                                |
| Apple Pay domain                       | The storefront's site origins, registered with Stripe                                             |
| Save conflict (settings version)       | The engine's revisions refuse a stale write                                                       |

## Slices

Each slice ships alone, with its journeys, its spec change and its agent tool.

0. **Deletion of the old copies, now** (the owner, 2026-11-30). Done on
   2026-11-30: `seams-wallet` `3df75cc5c` and `seams-console` `43ea6fee`, both on
   `dev`. Nothing was published or deployed (F14), so no user lost anything. The
   port reads the old code from the last commits that changed it, both on GitHub:
   `seams-wallet` [`569ee3ee0`](https://github.com/seams-tech/seams-wallet/tree/569ee3ee0/packages/checkout) (with its
   [plan](https://github.com/seams-tech/seams-wallet/blob/569ee3ee0/docs/refactor-250-seams-checkout.md)) and
   `seams-console` `4052ced3` (a private repository). The Seams Auth
   audience `checkout` stays, for the optional one tap (Q6).
   - `seams-wallet`: `packages/checkout`, `tests/checkout`,
     `tests/tsconfig.checkout.json`, `tests/scripts/check-packed-checkout.mjs`,
     `examples/checkout-shop`, the checkout service of `packages/host`
     (`checkoutService.ts`, `checkout-worker.ts`,
     `wrangler.local-checkout-worker.toml`, `rolldown.checkout-origin.config.ts`,
     the script and the README section), the root scripts and workspace entries,
     the checkout job of `validate-wallet.yml`, and the checkout parts of
     Refactor 251 (D5 and D24: five packages, not six). Refactor 250 is closed
     with a summary and a link to its last text in `docs/README.md`.
   - `seams-console`: `apps/wallet-console/src/products/wallet/checkout/`, the
     checkout messages, the wiring in `dashboardConfig.tsx`, `catalog.ts` and the
     two Workers, `packages/wallet-console-server-ts/src/checkout/`, the two deploy
     variables, and the tests `checkout-screens.e2e`,
     `shared-account-checkout.e2e`, `checkoutConsole.fixtures.ts` and the
     checkout part of `wallet-request-scope.e2e`.
1. **Names and specs.** Done on 2026-11-30: this plan, its row in the spec
   index, the old package name in ENG-03, and the open work of COM-04.
2. **Payments that wait, and KOMOJU.** Done on 2026-11-30 (it took in the
   KOMOJU gateway of the old Slice 3). Built:
   - The buyer's payment session names a method (`card`, `konbini`,
     `bank_transfer`, `pay_easy`, `paypay`, `rakuten_pay`, `merpay`, `au_pay`,
     `d_barai`, `paidy`) and, for some methods, payer details that go to KOMOJU
     only. The attempt keeps the method.
   - The binding `komoju_online` with the methods of the merchant's own KOMOJU
     account. `PUT …/payment-accounts/komoju` seals the secret key and the
     webhook secret and answers the webhook URL. No answer or log holds a
     secret.
   - New session kinds `voucher` and `bank_details`; an app wallet uses
     `hosted_redirect`; a KOMOJU card uses `embedded_public_session`.
   - Stock holds last until KOMOJU's deadline, which is never after the
     pickup's ready time. The voucher days count from the end of today in
     Japan, because KOMOJU can end a voucher at the end of a day. A pickup
     ready before the end of tomorrow in Japan refuses the offline methods
     before any KOMOJU call.
   - A capture is taken at any time while the attempt is open: the `capture`
     move lost its time guard, which would have refused every early konbini
     payment.
   - The signed webhook reads the payment from KOMOJU before it changes
     anything. A reload reads the existing payment and never makes a second
     one; a lost start is found by `external_order_num`.
   - Refunds of cards and app wallets through KOMOJU, found again by their
     description. A konbini, bank transfer or Pay-easy refund fails as
     `refund_at_provider_only` with no KOMOJU call.
   - No new cron, alarm or poll: a waiting voucher costs one read when its
     quote expires and one at its deadline.
   - Proof: four journeys on a fake KOMOJU in `services/commerce/tests/komoju-*`.
     No KOMOJU test account exists yet (T1), so no call reached KOMOJU.
3. **KOMOJU after sale, routing and the Portal.** Done on 2026-11-30 (it took in
   Slice 4). Built:
   - The profile's `paymentPolicy` kind `method_routes` sends each method to one
     binding. The editor and the template write only this kind; the engine still
     reads `external_provider` in stored revisions. A method with no route is
     refused before any provider call. Publish and activate refuse a route to a
     binding that is not active or does not take the method. The buyer's
     checkout read lists the offered methods, and the storefront draws them.
   - Integrations has a KOMOJU card (admin): the keys, the methods and the
     voucher days. Pantry passes the secrets to the engine and stores, logs and
     shows none. The card shows the webhook URL and offers "Replace keys".
   - The Checkout page edits the routes, with the review panel.
   - Orders: the order page shows the payment method; the Payments page shows
     vouchers and bank transfers that wait, with their deadline; a "Needs
     review" view lists unplaced captures and open disputes. Staff resolve an
     unplaced capture as `refunded` or `placed_by_hand` after an owner or admin
     approval with a fresh sign-in.
   - "Record a refund made in KOMOJU" for a konbini, bank transfer or Pay-easy
     payment, with the same approval as a refund. The engine records a
     succeeded refund with the reference `provider:<reference>` and calls
     nothing; the same reference again changes nothing.
   - A buyer with a waiting voucher or bank transfer can pay another way: the
     engine cancels the KOMOJU payment first; a paid payment is placed instead.
   - A signed KOMOJU `chargeback_request.*` event records a dispute, as Stripe
     disputes do.
   - The Home count of failed payments counts the declined attempts of the day
     (the fault below is fixed).
   - Agent tools: read the routes, propose a routing change, list the review
     items, propose a capture resolution, propose a provider-refund record. Each
     change waits for the person's approval.
   - Proof: engine journeys `komoju-routing`, `komoju-provider-refund`,
     `komoju-method-change` and `komoju-dispute`; Platform journeys
     `komoju-account-setup`, `checkout-payment-routes`, `komoju-orders-review`
     and `home-payment-failures`; chat journeys `pi-payment-routes` and
     `chat-agent-orders-review`; two browser journeys in `scripts/plan-98/`.
     No call reached KOMOJU (T1).
   - Open: a check of KOMOJU's cancel answers and chargeback fields against a
     test account (T1); a waiting voucher shows its deadline only after its
     quote expires; the agent report `payment_failures` still counts failed
     `payment` records only.
4. **Routing and Portal.** Done in Slice 3.
5. **The frame and the SDK.** Done on 2026-12-01 on branch `plan-98-checkout`
   (the commits say "Slice 4"). Built:
   - `packages/checkout` (`@purin-labs/checkout`): the frame, `/client` (a
     dialog, inline, headless with `mountCardFrame`), `/react` (`CheckoutHost`)
     and `/server` (the Commerce API with a key, and the webhook signature). It
     has its own transport and no dependency. `pnpm check:packages` packs it and
     refuses a Seams or workspace import, server code or a provider's script in
     a page entry, and a package that a shop cannot compile.
   - The frame draws the methods (list, accordion or tabs), the payer fields,
     the card fields of Stripe or KOMOJU, Apple Pay and Google Pay, vouchers,
     bank details, app payments, the receipt and each error, in English and
     Japanese, with one theme for both providers.
   - The engine serves it on the checkout origin with a strict policy, and
     `frame-ancestors` is the storefront's site list. A request of any other
     page gets 403. Staff set the list in the Portal (Settings › Checkout), and
     Sous Chef proposes a change of it.
   - A method can change at any time before the money came: the provider ends
     the old payment first, and the same checkout is quoted again.
   - `apps/storefront` uses the frame. `provider-payment.tsx` and
     `payment-method-choice.tsx` are deleted.
   - Settings › Webhooks in the Portal: add, restart, new secret, delete. A
     secret is shown one time, and a proposal of Sous Chef never holds one.
   - A due payment ends at its provider before its stock goes back, and a start
     that the provider refused leaves the checkout open at once.
   - Proof: 82 browser journeys (41 in Chromium and in WebKit each) in
     `services/commerce/tests/browser`, the engine journeys `checkout-sites`,
     `checkout-payment-state`, `checkout-payment-end`,
     `checkout-payment-limits` and `checkout-server-sdk`, the Platform journeys
     `merchant-webhooks`, `storefront-site-origins` and `pi-webhooks`, and
     `scripts/plan-98/run-browser-merchant-settings.py`. Stripe.js, KOMOJU
     Fields and both providers are fakes that record and answer (T1).
   - Faults of Slices 2 and 3 that it found and fixed: a change of method after
     the quote's end cancelled the voucher at KOMOJU and was then refused; a
     capture of an ended payment was dropped when another payment had placed the
     order; a start whose answer came after the buyer ended it could still be
     paid; a payment that the buyer ended counted as failed; a page could not
     see an order that a notification placed; open card fields could be charged
     after the engine gave the stock back.
   - Open: a Square card is not in the frame, because the frame's policy names
     only Stripe and KOMOJU, so a shop's own site takes no Square card, and
     `apps/storefront` keeps Square's fields on its page. The registration of
     Apple Pay domains with Stripe. The licence of the npm package and its
     publish. A check against the test accounts of Stripe and KOMOJU (T1).
   - The domain of the frame is `checkout.kiji.sh` (owner, 1 December 2026: the
     app moves to `kiji.sh`). Plan 99 moved the other hosts, and Plan 100 renamed
     the code. All three are on dev. The release guard refuses a production
     deployment whose hosts are in two zones.
   - The later payment fixes (commits `81fd10940` to `6a4d4ac07`) landed after
     the rename. A `pantry-commerce` that was deployed from an earlier commit
     does not have them: deploy it again.
6. **Customers.** Saved Stripe cards on the connected account. The customer's
   orders in the frame. The optional Seams identity and one tap (Q6), after
   Release B.
7. **The plugin port** (Q7). Only when Seams builds its first plugin: the generic
   port for an outside payment provider, and its journeys with a fake plugin
   that only records and answers calls. No crypto code enters Purin.

## Analytics after the merge

- With no change, each reader of F7 sees the new orders, payments and refunds,
  because they are engine records.
- New numbers that the merge makes possible: the method mix (card, konbini,
  PayPay), vouchers that expire unpaid, and the fee of each provider. They are
  not in the slices above. Each one is a report of the merchant report runner and
  an agent tool, if the owner wants it.
- A fault found during this check: the Home count of failed payments is the
  report `payment_failures`, which counts `payment` records in the state `failed`
  (`areas/commerce/server/entity-plane/merchant-reports.ts:126-136`). A Purin
  Checkout payment is only `captured`, `partially_refunded` or `refunded`;
  declines stay in `checkout_payment_attempt` (COM-04 table). So the count is
  always zero for a Purin Checkout shop. A journey proved it in Slice 3, and
  Slice 3 fixed the Home count: it now counts the declined attempts. The agent
  report `payment_failures` keeps the old rule and stays open.

## What stays open from Refactor 250

| Item                                                         | Waits for                                                                                               |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| T1, the Stripe and KOMOJU test accounts                      | The incorporation. For Purin Checkout, a Stripe Connect platform test account and a KOMOJU test account |
| T4, T5, the lawyer and the PCI QSA                           | The incorporation. They now cover Purin Checkout                                                        |
| T3, T11, T13, T20 (relayer budget, testnet, indexer, phones) | Not Purin work. They go to the Seams plugin (Q7)                                                        |
| T14 to T19, the questions to the providers                   | The owner sends them                                                                                    |

## Not in this plan

- A Stripe Connect platform fee for Purin.
- Orders with free lines (Q5).
- A self-hosted checkout for another operator.
- Shopify shops. They keep Shopify's own checkout.
