# Blocked and deferred tasks

This register holds work that waits for an outside party, for the owner or for a later
decision. A spec describes what is built. An open plan in `docs/` holds a design that
somebody must still build. Delete an entry when its work is done or refused.

## WhatsApp customer support

Waits for a working Meta business account, and then for Meta's approval that Pantry connects
the WhatsApp accounts of other businesses. INB-01, INT-01 and
[the development sandbox](runbooks/whatsapp-development-sandbox.md) describe what is built.

Before the approval:

- Finish the incorporation of the Japanese company. Put its legal name, its address and its
  support contact into the Meta Business Portfolio and the public policies.
- Complete Meta Business Verification and each Access Verification that Meta asks for.
- Send [the review package](runbooks/whatsapp-meta-review-package.md) for
  `business_management`, `whatsapp_business_management` and `whatsapp_business_messaging`.
- Get Advanced Access, and the permission to connect a business with no role in the Meta app.
- Confirm that each Organisation pays for its own WhatsApp account.

After the approval:

- Complete Embedded Signup with a test business that an Organisation owns. Verify that
  Pantry stores the credential of that Organisation.
- Run the recovery drill: a second signup, a revoked first credential, the cleanup, a fresh
  signup and one more inbound message.
- Confirm the lifetime of a production token, the permission grant, the answer to a removed
  subscription and the status webhooks of an uncertain send.
- Run one test with a real phone number, and then open the signup to other businesses.

## Supplier payouts

Waits for the providers. The only provider in the code is `unavailable.ts`
(`areas/commerce/server/payout-providers/`).

- Wise must approve API funding and statement access for the Japanese business profile.
- GMO Aozora must accept the production access of Pantry in writing.
- The approved provider gives its credentials and its API specification.

Then build the adapter of one provider, the quote, the approval and one complete payout with
its receipt. Verify uncertain results, double sends, returns and the life of the credential.
One provider does not wait for the other.

## Payments and hardware

- **Square, a second seller.** Connect a different Sandbox seller to a second Organisation.
  Verify the payment authority, the refresh and the revocation of each one.
- **Counter hardware.** The Square app on an iPad, the Square Terminal and the Star printer
  wait for the devices and a live Square location. The `stera` terminal waits for the
  POS-link specification of SMBC and GMO Financial Gate. Then build its protocol in
  `crates/shop-gateway/src/terminal.rs` and an operation that assigns the terminal. Follow
  [the hardware runbook](runbooks/plan-90-hardware-acceptance.md). A live charge needs the
  owner's approval.
- **KOMOJU.** A test account must prove the payment frame, the cancel answers and the
  chargeback fields (COM-04). The account waits for the incorporation.
- **A crypto plugin.** The port for an outside provider and a Seams identity wait until
  Seams builds its first plugin (COM-04).
- **Cash at the counter.** The route `…/commerce/counter-policies` publishes the policy that
  turns cash on. No page of the Portal and no agent tool calls it. Build an operation and
  its control on Counters & payments.

## Shop pages

- **Shop map.** The map of the order page needs a Google Cloud project with billing and a
  Maps Embed key that is limited to the shop pages. Set `GOOGLE_MAPS_EMBED_KEY` on
  `pantry-commerce`.
- **Addresses outside Japan.** The address check needs a second provider and a decision of
  the owner.
- **Order ahead.** A sign-in by email code waits for the binding `NOTIFICATION_EMAIL` on
  `pantry-commerce`. A cancel button for the buyer and a lead time for each product wait
  for a request of a shop.

## Books and costs

- **Tax rate of each order line.** Food that a guest eats in is 10%, and takeaway food is
  8%. Commerce needs a tax design first (the commerce spec, section 22). A refund must then
  keep the rate of each amount. Do this before the first café opens.
- **Gift card entries.** Waits for gift card sales in the commerce engine. A sale then posts
  to 前受金 (対象外), and an expiry to 雑収入.
- **PDF bills.** Pantry stores a PDF bill, and a person types its lines. Waits for a file
  part in Pi or a renderer of PDF pages. Resume in `areas/books/server/receipt-read.ts`.
- **freee, Money Forward, Yayoi and Xero.** The owner stopped this until a paying shop asks.
  Start from [the import formats](../services/ledger/docs/journal-import-formats.md). Write
  manual journals, not freee deals. The shop must turn off its register link and its bank
  sync, because each sale counts twice otherwise.
- **Japan price catalogue.** Not built: a press that adds a new ingredient from the
  catalogue, a list of about 300 items, a trend line of 90 days and a notice at a move of
  10%. Resume when the owner asks (KIT-04).

## Kitchen

- **Old scenario writers.** The Simulator still saves financier scenarios as
  `bakery_scenario` and `bakery_production_scenario`. Move these saves to `kitchen_scenario`,
  and then remove the two routes under `commerce/bakery/`. The one-way import exists.
- **The second planner.** The production and rehearsal workspaces still run on
  `schedule.ts` (KIT-01). The owner decides: move them to the production engine (35 to 60
  days, and results change) or remove them (4 to 6 days). Default: keep them.

## Platform

- **One table shape for the five outboxes.** The owner said "not now" on 27 November 2026.
  Resume after the next fault of an outbox, or with a sixth outbox. Change one outbox in
  each release, and keep the old reader until production proves the new one.

## Voice and the shared kitchen screen

- **Voice in a shop.** One full shift with voice control, a room-sound recording, and then the
  Qwen3-ASR measurement with one week of use. Resume when a shop is open (VOX-01).
- **Questions on the shared kitchen screen.** A turn of Sous Chef acts for one person, and no turn
  with fewer reads exists for a screen. Build it when a shift shows that the kitchen asks. A
  shift on a real tablet, with a pad and a held microphone button, is also open (PRT-01).

## Accounts, providers and names

- **Kiji billing.** Waits for the owner's Kiji Stripe account. Then set the two secrets, the
  price id of Jev and `PANTRY_KIJI_AI_SALES_FROM`, and run
  `scripts/stripe-billing/set-up.mjs` (BIL-01).
- **A Gemini key of an Organisation.** An answer in production waits for a key with prepaid
  credit. Run `gemini:live-key`, one Portal chat and one Slack turn (FND-04).
- **Google brand verification** and the names at Square, Stripe and Meta wait for the owner
  ([Google OAuth](integrations/google-oauth.md)). The legal name waits too (ENG-03).
- **The second old Cloudflare account** is empty. The owner can close it since 30 December 2026.
- **Japanese text.** No native speaker has reviewed it. The owner decides if a reviewer is
  paid. Start with the pages that a shop uses each day.

## Product proposals

Nobody builds these now, and an entry gives no order to build one.

| Proposal                                                                      | When to resume                                                                      |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Outlook mailboxes                                                             | A customer or a supplier workflow needs one. The typed Gmail facet exists (INB-01). |
| Apple Mail mailboxes                                                          | A shop needs it, and the boundary of the provider is verified.                      |
| [Plan 130: Reviews and reputation](plan-130-review-and-reputation-signals.md) | The owner asks, and the prompt-injection threat model of the plan is complete.      |
