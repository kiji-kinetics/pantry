# Plan 110 — The ledger, the daily close and the accountant pack

Status: proposed, 10 December 2026. Nothing is built. The facts are from `origin/dev`
`28a019d19`; `60fcf177b` changes none of them.

Owner: a new area, Books (`areas/books`): the ledger, the documents, the month close and
the exports. Commerce gives the day close and the payouts (COM-04, COM-05). Kitchen gives
the waste, the lot costs and the Close the day sheet (KIT-04, KIT-05). Inbox gives the
bills and the receipt photos (INB-01). Integrations gives the connectors (INT-01).

## Goal

Bakers bake. They do not keep books. Pantry keeps a double-entry ledger of the shop. Each
money event of the shop becomes a balanced entry: the sales and the cash of each day, the
deliveries and their invoices, the waste, the payouts, the receipts, the fixed costs and the
bank lines. A person confirms only what is not certain. At the end of each month the cash
and the bank agree with their statements, and the accountant gets the month in the import
format of their software. The accountant keeps the tax decisions.

## Economics

- **Shop cost today.** A small café company in Tokyo pays about ¥10,000 a month for
  bookkeeping. Accounting software costs about ¥4,500 a month: freee Starter ¥5,480, Money
  Forward Small Business ¥4,480, 弥生会計 Next Basic ¥4,200 (team plans, paid each year,
  without tax).
- **With Pantry.** The ledger does the bookkeeping work. The accountant imports the pack
  into their own software, so the shop needs no subscription of its own. The Growth plan is
  ¥9,800, so the shop saves about ¥4,700 a month.
- **Model cost.** A small model reads a receipt for a few yen, about ¥100 to ¥300 a month
  for a café. The shop's AI budget pays it.
- **Platform cost.** An idle shop costs $0. An active café costs less than $0.01 a month in
  row writes (see "Cost of each tenant").

## Rules

The owner's decisions of 10 December 2026:

- **The ledger is the core.** Each export (freee, Money Forward, Yayoi, later Xero) reads
  the ledger and changes only the format.
- **An entry never changes.** A correction is a reversal and a new entry. Each entry names
  its source: an order day, a delivery, waste, a payout, a receipt, a fixed entry, a bank
  line or a payroll file.
- **One sales source in the books.** Square collects the card payments of the Register, so
  a Square link to freee or Money Forward books the same sale a second time. Pantry is the
  sales source, or the register link is. Never both.
- **Pantry prepares the books. It does not file.** 税理士法 Article 52 keeps tax returns and
  tax advice for licensed tax accountants. Pantry makes no tax decision.
- **The ledger is not a copy of the shop's records.** Refactor 19 keeps the orders, the
  payments and the stock in the commerce engine. The ledger is a record of its own: the
  books. It names each engine record by id and copies none.

## Facts from the code

**No ledger.** No code has a debit, a credit, a journal entry or a chart of accounts.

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
- No processor fee is stored. The payout read takes Square only and skips the payout
  entries that are not sales (`services/commerce/src/payments/bank-payouts.ts`). KOMOJU
  and GMO payouts are not read.
- The Register opens the drawer for each cash sale and cash refund. No code records a
  float, a cash count or a cash difference. `payments_read` lists provider attempts only.

**The shop day**

- The Sales today card starts the day at the browser's midnight (`today-sales.tsx`,
  `startOfDay`). The shop's time zone is `shop_hours.time_zone` (Plan 102, one for each
  Organisation), and the engine cannot read it.
- Close the day (KIT-05) only discards the leftovers as `waste` movements (`closeDay`,
  `areas/kitchen/server/control/routes/bakes.ts`). It writes no record of the day.

**Suppliers, documents and stock**

- Pantry keeps no email and no attachment of the Inbox. The mailbox agent reads an
  attachment live from Gmail and refuses a PDF as "not textual"
  (`areas/inbox/server/actors/email-harness-tools.ts`).
- Attachments in R2 `ARCHIVE` have the sources Slack and Portal only, with the retention
  class `session`. The daily collection deletes each object that nothing reaches and that
  is older than one day (FND-05).
- A supplier (`trade_partner`, `supplier_directory`) has no tax registration number. The
  shop's own T-number is `cafe_counter_receipt_setting.invoice_registration_number`.
- `bakery_lot_invoice_cost` holds one invoice row for each lot (a text reference, a
  supplier, a total). A save writes over it with no history. No product path creates a
  `supplier_payable`, and both payout rails are stubs.
- No code gives a stock value. A lot has no cost. A stock count is a dated `stock_movement`
  (`stock_count`), but no code replays the stock to a date.

**Providers and scheduled work**

- The provider catalogue (`PROVIDER_ADAPTERS`, `ActiveIntegrationProvider`) has gmail,
  google_drive, slack, square and whatsapp. A token is a Vault `oauth_tokens` secret that
  `provider_connection.credential_ref` names.
- One single-use refresh rule exists: the Codex connection claims a D1 `refresh_lease`,
  makes one exchange, and on a lost answer goes to `action_required`
  (`foundation/agent/models/codex-connection.ts`, FND-04).
- No code job runs at a local time for each Organisation. The Daily brief is skill text
  (`areas/commerce/server/data/merchant-agent-skills.ts`).

## Design

### 1. The ledger (the core)

**The module.** A new area `areas/books` (`@kiji-kinetics/area-books` with `server/` and
`ui/`, and `@kiji-kinetics/area-books-contract`). The ledger takes inputs from Commerce,
Kitchen and Inbox, so it cannot live in one of them without new crossings. Books reads
Commerce and Kitchen through their contract packages. Inbox and the Worker reach Books
through its contract. Only Books writes its D1 tables (the `tables` map of
`scripts/layers.json`). The area gets its guide `areas/books/AGENTS.md` and, when phase 1
ships, the spec `docs/specs/areas/books/01-ledger.md`.

**The tables** (D1 regional, so the books stay in the region of the Organisation):

| Table             | Holds                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `ledger_account`  | The chart of accounts: code, Japanese and English name, kind (asset, liability, equity, revenue, expense), default tax category |
| `ledger_entry`    | One entry: the book date, the source (kind and id), the period, the person or agent, the confirmer, the entry it reverses       |
| `ledger_line`     | One line: the account, debit or credit, the amount with tax, the tax category, the tax amount, the counterparty and T-number    |
| `ledger_draft`    | An entry that waits for a person. A draft can change; a posted entry cannot                                                     |
| `ledger_period`   | One month: `open`, `closing` or `closed`, with the balance proof of the close                                                   |
| `ledger_document` | One evidence file: R2 key, SHA-256, kind (bill, receipt photo, bank file, payroll file), arrival time, versions, its entry      |

**The rules of an entry.**

- One domain function posts an entry. It refuses an entry whose debits and credits are not
  equal, an entry in a closed period and a second entry for the same source.
- A trigger refuses each `UPDATE` of `ledger_entry` and `ledger_line`. Only the purge of an
  Organisation (ORG-01) deletes rows.
- A reversal is a new entry with each line on the other side. It names the entry that it
  reverses. An entry is reversed one time only.
- Each line stores the amount with tax, the tax category and the tax amount. So an export
  in the tax-included (税込) or tax-excluded (税抜) form needs no other data.

**The chart of accounts.** A template for a bakery or café, in Japanese and English. The
accountant can add an account and rename one; an account with lines cannot be removed.

| Kind      | Accounts                                                                                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asset     | 現金 (cash), 普通預金 (one for each bank account), 売掛金 (one for each payment provider), 原材料, 製品, 貯蔵品, 前払費用, 敷金                                      |
| Liability | 買掛金 (one for each supplier), 未払金 (one for each card), 未払費用, 預り金, 前受金 (store credit), 借入金                                                          |
| Equity    | 資本金, 繰越利益剰余金                                                                                                                                               |
| Revenue   | 売上高 (counter, online), 雑収入                                                                                                                                     |
| Expense   | 仕入高, 期首棚卸高, 期末棚卸高, 他勘定振替高, 廃棄損, 給料手当, 法定福利費, 地代家賃, 水道光熱費, 支払手数料, 通信費, 消耗品費, 荷造包装費, 保険料, 支払利息, 雑損失 |
| Temporary | 現金過不足 (cash over and short)                                                                                                                                     |

**Tax categories.** Each line has one: 課税売上 10%, 課税売上 8% (軽減), 課税仕入 10%, 課税仕入
8% (軽減), each purchase with "qualified invoice" or "transitional" (経過措置), 非課税, 不課税,
対象外. An export maps each category to the name in its product.

**The Books page** (Commerce group, admin and owner, Japanese name 帳簿) has one list: a row
for each month with its state and a count of items that wait. A row opens a `SideDrawer`
with the trial balance (残高試算表), the entries, the drafts, the documents and the pack. An
account opens its account ledger (総勘定元帳). An admin can post a manual entry and reverse
an entry. Plain numbers in the table size; no large figure.

### 2. Inputs from the shop's operations (automatic)

**The day close.** The Close the day sheet of KIT-05 gets two more steps. It stays flat,
with no expander. It opens from Bakes › Last 7 days and from the menu of the Register, with
the operator role.

1. **Leftovers.** As today: **Discard** or **Keep** for each counted product.
2. **Cash.** The person enters the counted cash. The sheet shows the expected cash (float +
   cash sales − cash refunds) and the difference, and the person sets the next float.
3. **Summary.** A short table and the exceptions. **Close the day** writes the close.

The engine keeps the close (`commerce.close-shop-day.v1`, table `shop_day_close`): the
window, the counted cash, the float, the difference, the person, the totals at the close.
A day runs from the close of the day before to its own close; a day with no close ends at
midnight in `shop_hours.time_zone`. A sale after the close goes into the next day. A second
close is refused (`day_already_closed`). The feed gives `shop_day.closed`, and the feed
drain (COM-03) asks Books to post the day. The close id is the source, so a second delivery
writes nothing.

The entries of one closed day:

| Entry      | Debit                                                | Credit                                         |
| ---------- | ---------------------------------------------------- | ---------------------------------------------- |
| Sales      | 現金, 売掛金 of each provider, 前受金 (store credit) | 売上高, one line for each tax rate and channel |
| Refunds    | 売上高, at the rate of the order                     | 現金 or 売掛金                                 |
| Cash count | 現金過不足 (short) or 現金 (over)                    | 現金 (short) or 現金過不足 (over)              |
| Waste      | 廃棄損, at lot cost (KIT-05)                         | 他勘定振替高                                   |

The waste entry moves cost out of the cost of sales into 廃棄損. The total cost stays the
same, because the month-end stock still sets the cost of sales. The books then show the
waste.

**One rate, one channel and one day function.** Phase 2 moves `lineRate` of the counter
receipt into the commerce contract package. The receipt and the day summary then give the
same rate, and an order whose rate is not 8% or 10% is an exception. The tax of each rate
is the sum of the tax on each receipt (積上げ計算). `sales_read`, the Sales today card and
the day summary use one channel grouping and one day bound. This fixes the count of
marketplace and agent orders as counter sales and the browser midnight of Sales today.

**Payouts and fees.** Today the Square payout read takes only the first and the last
`CHARGE` entry of a payout (`bank-payouts.ts`). Phase 3 reads each entry of a payout one
time and keeps the sum of their `fee_amount_money`. One payout gives one entry: debit
普通預金 (net) and 支払手数料 (fees), credit 売掛金 of Square (gross). A payout posts when an
admin uploads the bank file or closes the month. KOMOJU and GMO payouts wait until the
engine reads them.

**Deliveries and supplier invoices.** A supplier directory entry gets
`invoiceRegistrationNumber` (T and 13 digits; the form is checked, not the register of the
National Tax Agency). An invoice is a `ledger_document` and one entry: debit 仕入高 (or
貯蔵品, 消耗品費) for each tax rate, credit 買掛金 of the supplier. Each line keeps the
T-number state of its supplier at that date. The same flow writes the lot cost through the
Kitchen contract, so a person enters an invoice one time. Kitchen still owns
`bakery_lot_invoice_cost`; a D1 patch turns each old row into a document with no file.

**Stock.** The month close posts the stock. The quantity at the end of the month comes from
the stock movements, replayed back from the current stock. The unit cost is the last
purchase cost of the item (最終仕入原価法): the newest invoiced lot, or else the standing pack
price (KIT-04). In Japan this is the method of a company that files no other method. A
finished good takes its recipe cost. The entries: reverse the opening stock (期首棚卸高 /
原材料, 製品), post the closing stock (原材料, 製品 / 期末棚卸高).

### 3. Receipt photos and bills (agent drafts)

A person photographs a receipt and sends it to the shop's Inbox (email or WhatsApp) or to
the Portal. A supplier bill comes as a PDF in an email. Each file becomes a
`ledger_document`.

- Sous Chef reads the file with a small model and writes a draft: the date, the
  counterparty, the T-number, the amount and the tax for each rate, and the account (the
  account of the counterparty's earlier entries, else a guess).
- A draft posts without a person when each field is read, the counterparty is known, the
  account comes from its earlier entries, the sums agree and the amount is under the limit
  (D4). Each other draft waits on the Books page and in the agent's list. The person
  confirms or corrects it.
- A posted draft keeps its document. A wrong one is reversed.
- FND-05 adds a PDF and an image as a document input of the mailbox agent; today it refuses
  a PDF.

**The Electronic Bookkeeping Act (電子帳簿保存法).**

| Rule                      | A bill by email (電子取引)                                                                                                             | A receipt photo (スキャナ保存)                                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keep as data              | Required since 1 January 2024. A printout does not replace it                                                                          | Allowed in place of the paper                                                                                                                                |
| Unchanged original        | R2 under `books/<organisationId>/<sha256>`, never written over                                                                         | The same. The image keeps its original pixels                                                                                                                |
| Time of arrival and edits | The arrival time and each version, with the person                                                                                     | The same. This replaces a time stamp                                                                                                                         |
| Input period              | —                                                                                                                                      | Within the business cycle (at most about 2 months) and then about 7 business days. A later photo is refused for this route, and the paper stays the original |
| Quality                   | —                                                                                                                                      | 200 dpi or more, in colour. A phone photo of a receipt that fills the frame meets this                                                                       |
| Link to the books         | The document names its entry; the entry names its document                                                                             | The same                                                                                                                                                     |
| Search                    | By date, amount and counterparty, with a range for date and amount                                                                     | The same                                                                                                                                                     |
| Retention                 | 7 years after the filing deadline; 10 for a year with a loss carried forward. Pantry keeps 10 years after the end of the business year | The same                                                                                                                                                     |

- The files use a new retention class `books`. The daily attachment collection does not
  touch it.
- The scanner route needs an office rule (事務処理規程). Phase 5 gives the shop a template of
  it. Before phase 5, read the current NTA questions and answers (July 2026 edition).
- ORG-01 purges an archived Organisation after 30 days and has no export. The archive step
  gets a download of the whole ledger, the packs and the documents. The duty to keep them
  then stays with the shop.

### 4. Fixed entries from contracts

An admin enters a contract one time: rent, insurance, a subscription or a loan. A fixed
entry holds the accounts, the amount, the tax category, the counterparty, the day of the
month and the end date. A loan holds its repayment schedule (a CSV of the bank's 返済予定表),
so each payment splits into 借入金 and 支払利息. The month close posts the fixed entries of
the month. The contract file is a `ledger_document`.

### 5. Bank and card statements, and wages

- An admin uploads one CSV a month for each bank and card account. The first upload of an
  account maps its columns, and Books keeps the map. The file is a `ledger_document`.
- Sous Chef matches each line to an entry: a payout, a supplier payment, a fixed entry or a
  receipt. A line with no entry gets a draft, and the agent asks the person who paid for
  the missing receipt (in the Portal chat or their own direct message).
- A payroll CSV gives the totals of each pay run: gross wages, withheld tax, social
  insurance and net pay. Books posts one entry for each run. Pantry calculates no pay.

**The month close.** An admin closes a month when:

- each day of the month has a close (the month close closes an open day with no cash count
  and lists it),
- no draft waits,
- the 現金 balance equals the counted cash of the last close of the month, and
- the balance of each bank and card account equals the closing balance of its statement.

A closed month refuses new entries. A later change goes into the first open month. The
proof (the balances and the statement figures) stays in `ledger_period`.

### 6. Exports and connectors

**The pack** is one ZIP file for a closed month:

| File                | Content                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `journal-<fmt>.csv` | The entries of the month in the format of freee, Money Forward or Yayoi                                |
| `documents/`        | Each document of the month, and `documents.csv`: date, counterparty, T-number, amounts, entry, SHA-256 |
| `trial-balance.csv` | The trial balance at the end of the month                                                              |
| `stock-value.csv`   | Each item: quantity, unit cost, value, the date of its last count                                      |

One CSV module writes the three formats from the ledger, with one column map and one
account map for each product. The columns and the encoding come from the sample file of
each product. If the shop keeps its register link (D2), the pack leaves out the sales
entries.

**Connectors** (INT-01). Each one sends the same entries to the software itself.

| Provider      | Access                                                                                                                                       | Write                                                 | Limits and price                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| freee         | OAuth 2.0 code flow. `prompt=select_company` gives one company and its `company_id`. Access token 6 hours; refresh token 90 days, single use | `POST /api/1/deals` (取引) and journals; the file box | 3,000 to 10,000 calls a day for each company and app, by the freee plan. The API has no price |
| Money Forward | OAuth 2.0 or an API key, which an admin of the company allows in the Money Forward app portal (アプリポータル)                               | Journals (仕訳): create and read. Trial balance: read | API since 26 March 2026, no extra price. The journal limits of the paid plan apply            |
| Xero          | OAuth 2.0, one tenant for each connection                                                                                                    | Manual journals                                       | Starter free to 5 connections; Core AUD 35 a month to 50; Plus AUD 245 a month to 1,000       |

- Each is a provider of `PROVIDER_ADAPTERS` and `ActiveIntegrationProvider`, with its token
  in the Vault.
- **One lease for a single-use token.** Phase 8 moves the `refresh_lease` rule of
  `codex-connection.ts` into `foundation/connections`, and the Codex connection uses it
  too. The holder stores the new refresh token before it uses the new access token. On a
  lost answer the connection goes to `action_required`. It never tries a spent token.
- **Each entry is written one time.** The entry id goes into the reference field of the
  provider (freee `ref_number`). After an unknown answer, the connector looks for it before
  it writes again.
- **The double-count check.** After the first month the connector reads the sales of the
  month from the trial balance of the software. If the figure is close to two times the
  ledger figure, the Books page and the agent say that a register link also books the
  sales.
- **No customer data.** An entry holds totals. No name, email or card number leaves Pantry.
- **Xero is for shops outside Japan** (GST 10% in Australia, 15% in New Zealand, 9% in
  Singapore). Such a shop gets a chart of accounts and tax categories of its country.

### 7. Agent access (FND-09)

| Tool                   | Effect   | Capability                                        | Role            | What it does                                                                      |
| ---------------------- | -------- | ------------------------------------------------- | --------------- | --------------------------------------------------------------------------------- |
| `day_close_read`       | read     | `commerce.entity_plane.context` (as `sales_read`) | Operator and up | The summary and the exceptions of a day, or of the open days                      |
| `day_close_propose`    | proposal | `commerce.day_close.record` (new)                 | Operator and up | Stages the cash count and the close from a message ("52,300 in the drawer")       |
| `ledger_read`          | read     | `books.ledger.read` (new)                         | Admin and owner | Balances, the trial balance, the entries of an account or of a source, the drafts |
| `ledger_draft_propose` | proposal | `books.entry.propose` (new)                       | Operator and up | Stages a draft from a document, a bank line or a message                          |
| `ledger_entry_reverse` | proposal | `books.entry.reverse` (new)                       | Admin and owner | Stages the reversal of an entry                                                   |
| `books_month_close`    | receipt  | `books.month.close` (new)                         | Admin and owner | Closes a month when its checks pass; else lists what fails                        |
| `books_month_export`   | receipt  | `books.export` (new)                              | Admin and owner | Builds the pack. The file opens in the Portal only                                |

- The Books tools are the family `books` in `areas/books/server/agent-tools/`, at the end of
  the list in `registry.ts`. The new capabilities go into `capability-catalogue.ts`, and
  `node scripts/capability-policy-backfill-sql.mjs` runs before the release.
- A proposal is approved in the chat, not by a link. The agent acts through the person's
  own role checks.
- A draft from an email or a WhatsApp message carries the flow label of that message
  (FND-07), in its title, its preview and its errors.
- Amounts go to no Slack channel. The agent answers in the Portal chat or in the person's
  own direct message. The Daily brief lists only the exceptions and the waiting drafts.

### 8. Text and layers

- Each string is in English and Japanese (`defineMessages`). The Books page gets 帳簿 in
  `foundation/ui/page-names.ts`. An account has both names. The controls are `Select` with
  `items`, `SideDrawer` and `Button` with a `variant`.
- The engine owns `shop_day_close` and the payout fees, and its spec changes in the same
  commit (`pnpm lint:commerce-spec`). Books owns the `ledger_*` tables, the CSV module and
  the maps. After the new files, run `node scripts/check-layers.mjs --areas --write` and
  commit `scripts/layers.json`.

## Cost of each tenant

Prices from `docs/economics-costs.md`: $1.00 for each million row writes past the included
50M (an index adds about one write for each row); Queues $0.40 for each million operations;
R2 $0.015 for each GB-month.

| Case, 30 days        | Writes                                                                                                                                                                                        | Cost                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| An idle Organisation | None. No cron, no alarm, no poll. No event means no entry; fixed entries post only at a month close that a person runs                                                                        | $0                               |
| An active café       | About 1,400 rows a month: 30 day closes (330), waste (90), invoices (150), receipts (300), bank lines (300), payouts (120), stock (40), fixed and wages (30). With indexes about 4,200 writes | < $0.01 a month                  |
| Documents            | 60 photos of 2 MB and 60 bills of 200 KB a month = 130 MB; about 16 GB after 10 years                                                                                                         | < $0.25 a month in year 10       |
| Receipt reading      | 60 to 100 receipts with a small model                                                                                                                                                         | ¥100 to ¥300 a month (AI budget) |

Each write starts from an event: a day close, a document, an upload, a month close or a
push. A freee refresh token that no push uses for 90 days expires, and the admin connects
again; nothing polls to keep it alive. Phases 2 and 8 run
`tests/e2e/idle-tenant-cost.test.ts`.

## Phases

Each phase ships alone and is useful alone.

1. **The ledger core.** The `books` area, the tables and the trigger, the chart template,
   the tax categories, post and reverse, the periods, the Books page with the trial balance
   and the account ledger, manual entries, `ledger_read` and `ledger_entry_reverse`.
2. **The day close.** The engine close and summary, the cash step, the Register entry, the
   posting from the feed, the waste entry, one rate, channel and day function,
   `day_close_read` and `day_close_propose`.
3. **Purchases, payouts and stock.** The supplier T-number, invoices from the Inbox as
   documents (電子取引), the lot cost through Kitchen, payout fees, the month-end stock.
4. **The accountant pack.** The CSV module for freee, Money Forward and Yayoi, the pack, the
   archive download, `books_month_export`.
5. **Receipt photos and bills.** The agent drafts, the auto-post limit, the scanner rules,
   the office rule template, `ledger_draft_propose`.
6. **Fixed entries.** Contracts, loans and their schedules.
7. **Bank, card and wages.** The statement upload, the matching, the receipt asks, the
   payroll CSV, the month close with its balance proof, `books_month_close`.
8. **freee.** The provider, the shared lease, the push, the double-count check.
9. **Money Forward.** The same, with the API key route.
10. **Xero.** The same, with a chart for Australia, New Zealand or Singapore. Only after a
    paying shop outside Japan asks.

## Proof

Each journey is in `workers/platform/tests/e2e/` and writes its artifact to
`output/plan-110/`. A fake provider only records calls and answers them.

1. `ledger-core.test.ts`: an admin posts a manual entry, and a second one that does not
   balance is refused. An `UPDATE` of a line fails on the trigger. A reversal posts, and a
   second reversal is refused. The trial balance shows zero for the pair. An operator
   cannot read the ledger.
2. `day-close.test.ts`: one day with a cash sale, a card sale (fake Square), a FeliCa sale
   refunded in cash, a PayPay order, waste and a sale after the close. The operator closes
   with ¥500 too little cash. Assert the balanced entries for each rate and tender, the
   現金過不足 line, the waste transfer, the late sale in the next day, one entry after two
   feed deliveries, and the same rate on the receipt. The agent stages a close from "52,300
   in the drawer"; the operator approves in the chat; a viewer's agent is refused.
3. `books-purchases.test.ts`: a fake Gmail delivers an 8% and a 10% bill and a bill from a
   supplier with no T-number. Assert the stored bytes (SHA-256), the purchase entries and
   their tax categories, the lot cost, the file after a run of the attachment collection, a
   payout with its fee, and the stock entries of the month.
4. `books-month-pack.test.ts`: a closed month with a refund on a later day. Assert that each
   CSV has the columns of its product's sample file and that its totals equal the trial
   balance. A Computer Use check imports the files into a freee and a Money Forward test
   company before the release.
5. `books-receipts.test.ts`: a known supplier's receipt under the limit posts by itself; an
   unknown one waits; a photo older than the input period is refused for the scanner route;
   a corrected draft keeps both versions.
6. `books-month-close.test.ts`: a bank CSV with a payout, a rent line (fixed entry), a card
   line with no receipt and a payroll file. The agent matches three lines and asks for one
   receipt. The close is refused until the bank balance agrees, then succeeds; a later entry
   goes to the next month.
7. `freee-books-push.test.ts`: OAuth with a company choice, one deal for each entry, no
   second deal after a lost answer, one refresh for two parallel pushes, the double-count
   notice. Then `idle-tenant-cost.test.ts`. Phases 9 and 10 repeat it with their provider.

## Decisions for the owner

### D1 — Which accounting software

- **Recommendation:** the CSV pack first (phase 4), then the freee connector (phase 8).
  The CSV works with every accountant. freee has the most open API in Japan.
- **Cost:** the CSV needs no provider review and no token. The connector adds the OAuth
  flow and the lease; the API has no price.
- **Default:** CSV first, freee next. Phases 9 and 10 wait until a paying shop asks.

### D2 — The sales source in the books

- **Recommendation:** the ledger. Only it has the rate, the refunds, the cash count and the
  tender of each sale.
- **Cost:** the owner turns off the sales link of Square (and of any other register app)
  in the accounting software, one time.
- **Default:** the ledger, with the register link off. A shop that keeps the link sets
  "Sales come from my register app"; the pack then leaves out the sales entries.

### D3 — A tax rate for each line (eat-in and takeaway)

- **Recommendation:** a plan of its own for the engine's tax adapter (engine spec, section
  22), after phase 2 and before the café opens in September 2027. A café that sells
  takeaway food at 8% and eat-in at 10% needs a rate for each line and an eat-in choice at
  the counter. Today the engine charges one rate for each counter.
- **Cost:** engine work in checkout, the menu, the Register and the receipt. The ledger
  needs no change: each line already has its tax category.
- **Default:** the day close books the rate that the engine charged. The tax adapter plan
  starts after phase 2.

### D4 — The limit for a receipt that posts by itself

- **Recommendation:** under ¥10,000, with tax. It is the limit of the small-amount rule
  (少額特例) for purchases with no qualified invoice, for a shop with sales of ¥100M or less.
  So a receipt under it carries little tax risk.
- **Cost:** a lower limit sends more receipts to a person; a higher one posts more without a
  look. A wrong entry is reversed in one step.
- **Default:** ¥10,000. An admin can change it on the Books page.

## Not in this plan

| What                                                                              | Why                                                                                                                                                              |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bank API feeds                                                                    | In Japan an API link to a bank needs FSA registration as an 電子決済等代行業者 and a contract with each bank. Use the CSV upload, or later a licensed aggregator |
| Tax returns and tax advice                                                        | 税理士法 Article 52 keeps them for licensed tax accountants. The agents prepare the books; tax decisions stay with the accountant                                |
| Payroll calculation                                                               | Pay, withholding and social insurance follow their own rules. Books takes the totals from a payroll CSV                                                          |
| Statutory outputs: financial statements, tax forms, e-filing, JIIMA certification | Each is a product of its own with legal review. The trial balance and the account ledger are working views, not statements                                       |
| Depreciation                                                                      | The accountant books it at the year end                                                                                                                          |
| A T-number lookup in the register of the National Tax Agency                      | Phase 3 checks the form only                                                                                                                                     |

A full accounting product gets a new review when 30 or more shops use the ledger.
