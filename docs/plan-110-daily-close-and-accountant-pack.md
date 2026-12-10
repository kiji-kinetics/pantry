# Plan 110 — Daily close and the accountant pack

Status: proposed, 10 December 2026. Nothing is built. The facts are from `origin/dev`
`28a019d19`.

Owner: Commerce (the day close, the supplier invoices and the month pack, COM-05) and
Integrations (the connectors, INT-01). Kitchen gives the waste, the lot costs and the Close
the day sheet (KIT-04, KIT-05). Café gives the Register entry (CAFE-01).

## Goal

Bakers bake. They do not keep books. At the end of each day a person counts the leftovers
and the cash in one sheet, and Pantry closes the day. At the end of each month Pantry gives
the accountant one pack: the journals in the import format of the shop's accounting
software, the supplier invoice files and the stock value. Later, Pantry sends the same
entries to freee, Money Forward or Xero itself. The agent shows only the exceptions.

## Rules

The owner's talk of 10 December 2026 set these rules:

- Pantry is the record of the shop's operations, not accounting software. It builds no
  general ledger, no bank matching, no payroll, no depreciation and no tax return. freee,
  Money Forward, Yayoi or Xero and the shop's tax accountant keep the books.
- Daily waste is a management number, not a journal entry. A small shop in Japan counts its
  stock at the end of a period. The cost of sales is the opening stock plus the purchases
  less the closing stock, so the waste is inside it. Pantry gives the purchases and the
  stock value. It does not book waste.
- One sales source in the books for each shop. Square collects the card payments of the
  Register, so a Square link to freee or Money Forward books the same sale a second time.
  Pantry is the sales source, or the register link is. Never both.
- A closed day does not change. A later event (a refund, a late invoice) goes into the day
  when it occurs.
- Pantry keeps no copy of the shop's records (Refactor 19). The commerce engine keeps the
  day close and the supplier invoices, as it keeps the orders and the payments.

## Facts from the code

**Sales and tax**

- An order line stores its tax as an amount, with no rate
  (`commerce-contracts/src/records/api-resources.ts`). A counter or a storefront has one
  percentage rule (`basisPoints`, `inclusion`). The engine taxes the subtotal once and
  splits the tax over the lines (`percentage-tax.ts`, `checkout-payment-planning.ts`).
- So each order has one rate. No code knows eat-in from takeaway (Plan 76A lists it as not
  built). The receipt finds a rate from the tax and the price of each line (`lineRate`,
  `areas/cafe/server/counter-receipt.ts`), and Plan 90 says that a receipt shows one rate.
- A refund (`refund_attempt`) and a cash refund (`manual_cash_refund`) hold amounts with no
  rate. For a tax-included order, a refund names no tax.
- An order has `origin_kind` and a sales channel of kind `online`, `point_of_sale`,
  `marketplace` or `agent`. `sales_read` counts "counter" as all orders less the online
  ones, so a marketplace or agent order counts as a counter sale (`sales-read.ts`).

**Tenders, fees and cash**

- Cash and bank transfer are `manual_tender` rows. A Square counter payment keeps
  `paymentMethod` (card, felica, qr_code) and `tenderBrand` on its attempt. An online
  payment keeps `method` (card, paypay, konbini and others). The payment table has no
  method column.
- No processor fee is stored for a payment, an attempt or a payout. The payout read takes
  Square only and skips the entries that are not sales (`bank-payouts.ts`). KOMOJU and GMO
  payouts are not read.
- The Register opens the drawer for each cash sale and cash refund. No code records a
  float, a cash count or a cash difference.
- `payments_read` lists provider attempts only: no cash sale and no refund.

**The shop day**

- The Sales today card starts the day at the browser's midnight (`today-sales.tsx`,
  `startOfDay`). The engine buckets orders by UTC half hours. The shop's time zone is in
  `shop_hours.time_zone` (Plan 102, one for each Organisation), and the engine cannot read
  it.
- Close the day (KIT-05) only discards the leftovers as `waste` movements, one command for
  each product (`closeDay`, `areas/kitchen/server/control/routes/bakes.ts`). It writes no
  record of the day.

**Suppliers, invoices and stock**

- Pantry keeps no email and no attachment of the Inbox. The mailbox agent reads an
  attachment live from Gmail and refuses a PDF as "not textual"
  (`email-harness-tools.ts`).
- Attachments in R2 `ARCHIVE` have the sources Slack and Portal only, with the retention
  class `session`. The daily collection deletes each object that nothing reaches and that
  is older than one day (FND-05).
- A supplier (`trade_partner`, `supplier_directory`) has no tax registration number. The
  shop's own T-number is `cafe_counter_receipt_setting.invoice_registration_number`, one for
  each location.
- `bakery_lot_invoice_cost` holds one invoice row for each lot: a text reference, a
  supplier, a total. A save writes over it with no history and no file. `supplier_payable`
  has no tax field, and no product path creates one. Both payout rails refuse (stubs).
- No code gives a stock value. The stock snapshot has no date, and a lot has no cost. A
  stock count is a dated `stock_movement` (`stock_count`), so the history exists, but no
  code replays it to a date.

**Providers and scheduled work**

- The provider catalogue (`PROVIDER_ADAPTERS`, `ActiveIntegrationProvider`) has gmail,
  google_drive, slack, square and whatsapp. No accounting provider. A token is a Vault
  `oauth_tokens` secret that `provider_connection.credential_ref` names.
- One single-use refresh rule exists: the Codex connection claims a D1 `refresh_lease`,
  makes one exchange, and on a lost answer goes to `action_required` and never retries
  (`foundation/agent/models/codex-connection.ts`). Drive refreshes with no lease.
- No code job runs at a local time for each Organisation. An agent schedule
  (`schedule_binding`) starts an agent Case. The Daily brief is skill text
  (`merchant-agent-skills.ts`).

## Design

### 1. The day close

**The window of a day.** A shop day runs from the close of the day before to its own close.
A day with no close ends at midnight in `shop_hours.time_zone`. This is the rule of a
register "Z report": a sale after the close goes into the next day, and no sale is lost.
The Platform computes the window and gives it to the engine as two instants.

**The sheet.** The Close the day sheet of KIT-05 gets two more steps. It stays flat: one
step under the other, with no expander.

1. **Leftovers.** As today: **Discard** or **Keep** for each counted product.
2. **Cash.** The person enters the counted cash. The sheet shows the expected cash (float +
   cash sales − cash refunds) and the difference. The person sets the float of the next day
   (default: the float of today).
3. **Summary.** A short table and the exceptions. **Close the day** writes the close.

The sheet opens from Bakes › Last 7 days (as today) and from the menu of the Register. Both
need the operator role.

**The record.** The engine keeps one close for each location and day (command
`commerce.close-shop-day.v1`, table `shop_day_close`): the window, the counted cash, the
float, the difference, the person, the time, an optional note and the totals of the day at
the close. A second close of the same day is refused (`day_already_closed`). The month pack
exports the totals of the close, so a later read gives the same figures.

**The summary** (engine read `commerce.shop-day-summary.v1`; it computes and writes
nothing):

| Part       | Content                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| Sales      | For each tax rate and channel kind: the amount with tax and the included tax                           |
| Tenders    | For each tender (cash, card, e-money, QR, an online method, bank transfer, store credit): the amount   |
| Refunds    | For each tax rate and tender, in the day when the refund settled. A refund takes the rate of its order |
| Cash       | Float, cash sales, cash refunds, expected, counted, difference                                         |
| Waste      | Pieces and their value at cost for each product, as KIT-05 computes them. Not exported as a journal    |
| Deliveries | Each stock receipt of the day, with its supplier and its invoice, or "no invoice yet" (phase 2)        |

**One rate function.** The rate of an order is its tax over its net amount, rounded to a
known rate (8% or 10%). Phase 1 moves `lineRate` of the counter receipt into the commerce
contract package. The receipt and the day summary then use the same function, and an
order whose rate is not close to a known rate is an exception. The tax of each rate is the
sum of the tax on each receipt (積上げ計算), so the accountant can choose that method.

**One channel and one day function.** `sales_read`, the Sales today card and the day
summary use one channel grouping (by channel kind) and one day bound (the shop's time
zone). This fixes the count of marketplace and agent orders as counter sales and the
browser midnight of the Sales today card.

**Fees.** Pantry has no fee figures. The sales entry debits the receivable of the card
provider with the gross amount. The bank receives the net amount, and the accountant books
the difference from the provider's statement. `payouts.csv` (phase 3) gives each Square
payout for that match.

**The exceptions.** The sheet, the Books page and the agent show only these:

| Exception                | When                                                                              |
| ------------------------ | --------------------------------------------------------------------------------- |
| Cash difference          | The counted cash is not the expected cash                                         |
| Day not closed           | A day before today has no close                                                   |
| Sale after the close     | An order came after the close, on the same calendar day (it goes to the next day) |
| Payment not settled      | A payment of the day waits or failed at the close                                 |
| Tax rate unclear         | An order whose rate is not 8% or 10%                                              |
| Delivery with no invoice | A stock receipt with no invoice 7 days later (phase 2)                            |
| Invoice with no T-number | An invoice from a supplier with no registration number (phase 2)                  |
| Item with no cost        | A stock item with stock and no cost: the stock value is not complete (phase 3)    |

The Daily brief skill reads `day_close_read` and lists only these. A shop with the brief
gets them, and nothing new runs.

### 2. Supplier invoices

**The record.** The purchasing plugin of the engine gets:

- `invoiceRegistrationNumber` on the supplier directory entry. Phase 2 checks the form (T
  and 13 digits) only.
- A supplier invoice: the supplier, the date, the supplier's invoice number, the T-number
  at that date, the amount and the tax for each rate, the stock receipts and lots that it
  covers, and the file (its SHA-256). A correction is a new version that keeps the old one,
  with the time and the person.

The lots drawer of Costs records a lot's invoice through this record.
`bakery_lot_invoice_cost` then takes the invoice line, so one invoice is entered one
time. A D1 patch turns each old row into an invoice with no file.

**The file.** An email from a supplier (the sender link of the Inbox) with a PDF gets
**Save as invoice**. Sous Chef reads the PDF and proposes the fields with
`supplier_invoice_record`. A person confirms each amount. FND-05 adds a PDF as a document
input of the mailbox agent; today the agent refuses it.

**The Electronic Bookkeeping Act (電子帳簿保存法).** Since 1 January 2024 each electronic
transaction (電子取引) must stay as data. A supplier invoice that comes as a PDF in an email
is such a transaction, and a printout does not replace it. The data must meet three rules:

- **Authenticity (真実性):** a time stamp, or a system that keeps each correction and
  deletion (or allows none), or a written office rule against them (事務処理規程).
- **Visibility (可視性):** a screen and a printout, and a search by date, amount and
  counterparty, with a range for the date and the amount. A business with sales of ¥50M or
  less two years before needs no search, if it gives the data when the tax office asks.
- **Retention:** 7 years after the filing deadline for a company, and 10 years for a year
  with a loss carried forward.

How Pantry keeps the file:

- The original bytes go into R2 `ARCHIVE` under `books/<organisationId>/<sha256>`, with a
  new retention class `books`. The daily collection does not touch this class. Pantry
  never writes over a file and never deletes one inside the retention. With the versions
  of the record, this is the system route of the authenticity rule, so the shop needs no
  time stamp.
- The Books page searches invoices by date, amount and supplier, with a range for the date
  and the amount. So the shop meets the search rule also above ¥50M.
- Pantry keeps the files for 10 years after the end of the business year.
- ORG-01 purges an archived Organisation after 30 days and has no export. Phase 3 adds a
  download of all packs and invoice files to the archive step. The legal duty to keep the
  files then stays with the shop.
- Paper receipts are not in this plan. Scanner storage (スキャナ保存) has other rules. The shop
  puts paper receipts into the receipt capture of its accounting software.

### 3. The month pack

**The Books page** (new, Commerce group, admin and owner, Japanese name 帳簿) has one list:
a row for each month with its state (`open`, `ready`, `sent`) and a count of exceptions. A
row opens a `SideDrawer` with the days, the exceptions, the pack and the connector. The
page also holds the invoice search and the account map. Plain numbers in the table size; no
large figure.

**A pack** is one ZIP file:

| File                | Content                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `journal-<fmt>.csv` | The journals of the month in the format that the shop chose: freee, Money Forward or Yayoi                                       |
| `invoices/`         | Each supplier invoice file of the month, and `invoices.csv`: date, supplier, T-number, amounts for each rate, file name, SHA-256 |
| `stock-value.csv`   | Each item at the end of the month: quantity, unit cost, value, the date of its last count; the items with no cost                |
| `payouts.csv`       | The Square payouts of the month, for the bank match                                                                              |
| `management.csv`    | Waste at cost, sales for each product, the cash differences. For information; not journals                                       |

**The journals.**

- Sales (only when Pantry is the sales source): one entry for each closed day. Debit cash,
  a receivable for each card provider and store credit; credit sales for each tax rate. A
  refund reverses with the rate of its order. A cash difference goes to 現金過不足 (cash over
  and short).
- Purchases: one entry for each supplier invoice. Debit purchases for each tax rate; credit
  the payable of the supplier. A line from a supplier with no T-number carries the
  transitional mark (経過措置) of the format, so the software applies the rate of the date.
- No journal for waste, fees, wages, rent or the bank.

**The stock value.** The quantity at the end of the month comes from the stock movements,
replayed back from the current stock to that instant. The unit cost is the last purchase
cost of the item (最終仕入原価法): the newest invoiced lot, or else the standing pack price
(KIT-04). In Japan this is the method of a company that files no other method. A finished
good takes its recipe cost. The pack freezes the value when it is built. A stock journal is
off by default; the accountant turns it on to close each month.

**The account map.** One map for each Organisation turns each Pantry key (sales 10%, sales
8%, cash, a receivable for each provider, store credit, cash over and short, purchases 10%,
purchases 8%, payable, stock) into an account name and a tax category name of the chosen
software. Each format starts with the standard names of its product, and the accountant can
change them. One CSV module writes all three formats from one column map for each format.
The columns and the encoding come from the sample file of each product.

**Open days.** A pack closes each open day of its month, with no cash count and with the
admin as the person. Each such day stays an exception in the pack.

**The month lock.** **Mark as sent** (or a successful push) locks the month. A change to a
locked month goes into the first open day.

### 4. Connectors (INT-01)

| Provider      | Access                                                                                                                                       | Write                                                                                                                 | Limits and price                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| freee         | OAuth 2.0 code flow. `prompt=select_company` gives one company and its `company_id`. Access token 6 hours; refresh token 90 days, single use | `POST /api/1/deals` (取引): one income deal for each day, one expense deal for each invoice; the file to the file box | 3,000 to 10,000 calls a day for each company and app, by the freee plan. The API has no price |
| Money Forward | OAuth 2.0 or an API key, which an admin of the company allows in the Money Forward app portal (アプリポータル)                               | Journals (仕訳): create and read. Trial balance: read                                                                 | API since 26 March 2026, no extra price. The journal limits of the paid plan apply            |
| Xero          | OAuth 2.0, one tenant for each connection                                                                                                    | Manual journals, or invoices and bank transactions                                                                    | Starter free to 5 connections; Core AUD 35 a month to 50; Plus AUD 245 a month to 1,000       |

Each connector:

- Is a provider of `PROVIDER_ADAPTERS` and of `ActiveIntegrationProvider`. Its token is a
  Vault `oauth_tokens` secret, as for the other providers.
- **Refreshes a single-use token with one lease.** Phase 4 moves the `refresh_lease` rule of
  `codex-connection.ts` into `foundation/connections` as one rule for each connection, and
  the Codex connection uses it too. The holder of the lease stores the new refresh token
  before it uses the new access token. On a lost answer the connection goes to
  `action_required`, and the admin connects again. It never tries a spent token.
- **Writes one time.** Each entry carries a Pantry reference (the day or the invoice, and a
  content hash) in the reference field of the provider (freee `ref_number`). Pantry keeps
  the id that the provider returns. After an unknown answer, the connector looks for the
  reference before it writes again.
- **Checks for a double count.** After the first month it reads the sales of the month from
  the trial balance. If the figure is close to two times the Pantry figure, the Books page
  and the agent say that a register link also books the sales.
- **Sends no customer data.** A sales entry holds totals for each rate and tender. No name,
  email or card number goes to the provider.
- **Xero is for shops outside Japan** (GST 10% in Australia, 15% in New Zealand, 9% in
  Singapore). The account map holds the tax types of the Xero organisation.

### 5. Agent access (FND-09)

| Tool                      | Effect   | Capability                                        | Role            | What it does                                                                                     |
| ------------------------- | -------- | ------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------ |
| `day_close_read`          | read     | `commerce.entity_plane.context` (as `sales_read`) | Operator and up | The summary and the exceptions of a day, or of the open days                                     |
| `day_close_propose`       | proposal | `commerce.day_close.record` (new)                 | Operator and up | Stages the cash count and the close from a message ("52,300 in the drawer"); the person confirms |
| `supplier_invoice_record` | proposal | `commerce.supplier_invoice.record` (new)          | Operator and up | Stages an invoice from an Inbox PDF or a message: supplier, date, T-number, amounts, lots        |
| `books_month_read`        | read     | `commerce.books.read` (new)                       | Admin and owner | The state, the exceptions and the totals of a month                                              |
| `books_month_export`      | receipt  | `commerce.books.export` (new)                     | Admin and owner | Builds the pack. The file opens in the Portal only                                               |

- The tools go into the family `commerce` (`areas/commerce/server/agent-tools/`), each at
  the end of its group in `registry.ts`. The new capabilities go into
  `capability-catalogue.ts`, and `node scripts/capability-policy-backfill-sql.mjs` runs
  before the release.
- A proposal is approved in the chat, not by a link. The agent acts through the person's
  own role checks.
- An invoice proposal from an email carries the flow label of that email (FND-07): in its
  title, its preview and its errors.
- Sales, cash and supplier amounts go to no Slack channel. The agent answers in the Portal
  chat or in the person's own direct message.

### 6. Text and layers

- Each string is in English and Japanese (`defineMessages`). The Books page gets 帳簿 in
  `foundation/ui/page-names.ts`. The controls are `Select` with `items`, `SideDrawer` and
  `Button` with a `variant`.
- The engine owns `shop_day_close` and the supplier invoices, and its spec changes in the
  same commit (`pnpm lint:commerce-spec`). Commerce owns the CSV module and the account
  map. Kitchen gives the waste and the unit costs through its contract package.
  Integrations owns the providers; `foundation/connections` owns the lease. No area
  imports a file of another area.

## Cost of each tenant

Prices from `docs/economics-costs.md`: $1.00 for each million row writes past the included
50M; Queues $0.40 for each million operations (about 3 for each message); R2 $0.015 for
each GB-month.

| Case, 30 days                   | Writes and messages                                                    | Cost                       |
| ------------------------------- | ---------------------------------------------------------------------- | -------------------------- |
| An idle Organisation            | None. No cron, no alarm, no poll. A read of an open day writes nothing | $0                         |
| An active shop, CSV only        | 30 closes × about 4 rows = 120 rows; one pack of about 1 MB in R2      | < $0.001                   |
| An active shop with a connector | Add 30 queue messages (about 90 operations) and about 90 receipt rows  | < $0.001                   |
| Invoice files                   | 60 files of 200 KB a month = 12 MB; about 1.4 GB after 10 years        | < $0.03 a month in year 10 |

A push starts from an event: a person closes a day, or an admin builds or sends a pack. A
day that nobody closes goes with the next close or with the pack. A freee refresh token
that no push uses for 90 days expires. The admin then connects again; nothing polls to keep
a token alive. Phase 4 runs `tests/e2e/idle-tenant-cost.test.ts`.

## Phases

Each phase ships alone and is useful alone.

1. **The day close.** The engine close and summary; the cash and summary steps of the
   sheet; the Register entry; one rate function, one channel grouping and one day bound;
   `day_close_read`, `day_close_propose`; the Daily brief text. Specs: COM-05, KIT-05,
   CAFE-01, the engine spec.
2. **Supplier invoices.** The T-number of a supplier; the invoice record and its versions;
   the `books` retention class; **Save as invoice** in the Inbox and the PDF input; the
   lots drawer through the invoice; the D1 patch; `supplier_invoice_record`. Specs: COM-05,
   KIT-04, INB-01, FND-05.
3. **The month pack.** The Books page; the account map; the CSV module for freee, Money
   Forward and Yayoi; the stock value; the month lock; the archive download;
   `books_month_read`, `books_month_export`. Specs: COM-05, ORG-01, PRT-01.
4. **freee.** The provider, the shared refresh lease, the push on close and on the pack,
   the double-count check. Specs: INT-01, FND-04 (the lease).
5. **Money Forward.** The same, with the API key route.
6. **Xero.** The same, with the GST map. Only after a paying shop outside Japan asks.

## Proof

Each journey is in `workers/platform/tests/e2e/` and writes its artifact to
`output/plan-110/`. A fake provider only records calls and answers them.

1. `day-close.test.ts`: one day with a cash sale, a card sale (fake Square), a FeliCa sale
   refunded in cash, an online PayPay order and a sale after the close. The operator closes
   with ¥500 too little cash. Assert the totals for each rate and tender, the cash
   difference, the late sale in the next day, the refusal of a second close, and the same
   rate on the receipt and in the summary. The agent stages a close from "52,300 in the
   drawer"; the operator approves in the chat; a viewer's agent is refused.
2. `supplier-invoice.test.ts`: a fake Gmail delivers an email from a linked supplier with a
   PDF. Sous Chef proposes the fields; the operator corrects one amount and confirms.
   Assert the SHA-256 of the stored bytes, two versions after a correction, the file after
   a run of the daily collection, the lot cost from the invoice line, the search by an
   amount range, and the exception for a supplier with no T-number.
3. `books-month-pack.test.ts`: a month with three closed days, one open day, an 8% and a 10%
   invoice, an invoice with no T-number, and a refund on a later day. Assert that each CSV
   has the columns of its product's sample file, that each entry balances, that the sales
   equal the closes, that the pack closes the open day with no count, that the stock value
   uses the last purchase cost, and that a refund after the lock goes to the next month. An operator cannot build a pack. Before the
   release, a Computer Use check imports the files into a freee and a Money Forward test
   company.
4. `freee-books-push.test.ts`: a fake freee. Assert the OAuth company choice, one deal for
   each close, no second deal after a lost answer (the `ref_number` lookup), one refresh
   for two parallel pushes, and the double-count notice when the trial balance shows two
   times the sales. Then `idle-tenant-cost.test.ts`.
5. Phases 5 and 6 repeat journey 4 with their fake provider.

## Decisions for the owner

### D1 — Which accounting software

- **Recommendation:** the CSV export first (phase 3), then the freee connector (phase 4).
  The CSV works with every accountant and every product. freee has the most open API in
  Japan.
- **Cost:** the CSV needs no provider review and no token. The freee connector adds the
  OAuth flow and the lease; its API has no price.
- **Default:** CSV first, freee next. Phases 5 and 6 wait until a paying shop asks.

### D2 — The sales source in the books

- **Recommendation:** Pantry. Only Pantry has the rate, the refunds, the cash count and the
  tender of each sale in one record.
- **Cost:** the owner turns off the sales link of Square (and of any other register app) in
  the accounting software, one time. The setup of the Books page says how.
- **Default:** Pantry, with the register link off. A shop that keeps its register link sets
  "Sales come from my register app"; Pantry then exports purchases and stock only.

### D3 — A tax rate for each line (eat-in and takeaway)

- **Recommendation:** a plan of its own for the engine's tax adapter (engine spec, section
  22), after phase 1 and before the café opens in September 2027. A café that sells
  takeaway food at 8% and eat-in at 10% needs a rate for each line and an eat-in choice at
  the counter. Without it the engine charges one rate for each counter.
- **Cost:** engine work in checkout, the menu, the Register and the receipt. This plan
  needs no change: the summary already groups by rate.
- **Default:** phase 1 reports the rate that the engine charged. The tax adapter plan
  starts after phase 1.

## Not in this plan

- A general ledger, bank matching, payroll, depreciation and tax returns.
- A journal for waste or for fees. Fees from the provider (for example Square
  `processing_fee`) and the KOMOJU and GMO payouts.
- Paper receipts and scanner storage.
- A lookup of T-numbers in the register of the National Tax Agency.
