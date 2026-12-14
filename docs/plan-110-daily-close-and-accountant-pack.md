# Plan 110 — The ledger, the daily close and the accountant pack

Status: proposed, 10 December 2026. Nothing is built. The facts are from `origin/dev`
`28a019d19`. A review on the same day added facts from `8b9e6ac06`. It changed the tables,
the tax categories, the cash model, the stock entries, the rules for emailed bills and the
freee push. A second owner decision on that day made the ledger a service of its own.

Releases: phase 1 and phase 5 slices 1 to 4 are live since 11 December 2026, 15:00 UTC
(`pantry` `9985ec49`, `pantry-ledger` `4f637b1b`). Phase 5 slices 5 to 7 are live since
12 December 2026, 14:11 UTC (`pantry` `3f999bde`, `pantry-ledger` `54bb6552`, whole `dev`
`c7ed2c600`), with the D1 patch `plan-110-receipt-post-limit-d1-patch.sql` and the
capability backfill applied. Phase 4 is live since 12 December 2026, 17:02 UTC (`pantry`
`72b2ec3d`, `pantry-ledger` `0bf43e75`, whole `dev` `e2c6018be`), with the D1 patch
`plan-110-books-archive-release-d1-patch.sql` applied. The office rule of the receipt
photos is live since 13 December 2026, 03:58 UTC (`pantry` `1604e214`, `pantry-ledger`
`cf232d1f`): a narrow release of `e2c6018be` and the office rule (source `6f57877f5`, branch
`release-office-rule-2026-12-13`). Phase 2, slices 1 to 5, is live since 13 December 2026,
09:14 UTC (`pantry-commerce` `78f3633c` with engine schema 105, `pantry-ledger` `29f0922d`,
`pantry` `25c589d1`, whole `dev` `ec075f9c7`), with the capability backfill of
`cafe.shop_day.read` and `cafe.shop_day.close` applied.

Phase 1 is built on the branch `plan-110-ledger` (11 December 2026): the engine
`services/ledger` with the Japan pack, and the Books adapter `areas/books` with the binding,
the setup, the Books page, manual entries, `ledger_read` and `ledger_entry_reverse`, and the
rules of section 1A with the export route. The proofs are `services/ledger/tests/ledger-engine.test.ts` and
`workers/platform/tests/e2e/ledger-core.test.ts`. The release needs the bucket
`pantry-ledger-apac`, the secret `LEDGER_SERVICE_TOKEN` on both Workers, the D1 patch
`plan-110-books-binding-d1-patch.sql` and the capability backfill, with `pantry-ledger`
deployed before the Platform.

Owner decision of 12 December 2026 ([D6 of Plan 113](plan-113-year-end-and-self-filing.md)):
the baker keeps the books and files with no accountant and no accounting software. So the
writers for freee, Money Forward and Yayoi (phase 4) and the connectors (phases 8 to 10) are
stopped by D6 of Plan 113, until a paying shop asks. Phase 4 keeps the archive download and
one plain journal CSV for a shop that still has an accountant.

Phase 4 is built on the branch `plan-110-phase-4` (12 December 2026), released the same day: the
engine route `read_month_pack` with the CSV module (`@kiji-kinetics/std/csv`), the ZIP stream
(`@kiji-kinetics/std/zip`), the month download on the Books page, the waste list of Kitchen
through the port `booksWasteList`, the archive and the owner's answer in the delete dialog,
the delete rule `books_archive_required`, and `books_month_export`. The proof is
`workers/platform/tests/e2e/books-month-pack.test.ts`. The release needs the D1 patch
`plan-110-books-archive-release-d1-patch.sql`, with `pantry-ledger` deployed before the
Platform. No new capability: `books_month_export` reads with `books.ledger.read`.

Owner: two parts. The ledger engine (`services/ledger`) is a service of its own: the
entries, the documents, the month close and the export files. It knows no bakery and no
Pantry. A new area, Books (`areas/books`), is the Pantry adapter: it turns the events of the
shop into entries, and it has the Books page and the agent tools. Commerce gives the day
close and the payouts (COM-04, COM-05). Kitchen gives the waste, the lot costs and the Close
the day sheet (KIT-04, KIT-05). Inbox gives the bills (INB-01). Integrations gives the
connectors (INT-01).

## Goal

Bakers bake. They do not keep books. Pantry keeps a double-entry ledger of the shop. Each
money event of the shop becomes a balanced entry: the sales and the cash of each day, the
deliveries and their invoices, the payouts, the receipts, the fixed costs and the bank
lines. The waste is a list in the accountant pack, not an entry (section 2). A person
confirms only what is not certain. At the end of each month the cash
and the bank agree with their statements, and a shop that still has an accountant gets the
month as one plain journal CSV (D6 of Plan 113). The accountant keeps the tax decisions.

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
  the ledger and changes only the format. The product exports are stopped by D6 of Plan
  113, until a paying shop asks.
- **An entry never changes.** A correction is a reversal and a new entry. Each entry names
  its source: an order day, a delivery, a payout, a receipt, a fixed entry, a bank line or
  a payroll file.
- **One source in the books.** Square collects the card payments of the Register, so a
  Square link to freee or Money Forward books the same sale a second time. The ledger is
  the one sales source, and the register link stays off (D2). The bank and card sync of the
  accounting software books a payout, a supplier payment and a card bill a second time in
  the same way (freee: 口座連携, with 自動で経理 and its 自動登録ルール; Money Forward and
  Yayoi have the same kind of sync). Pantry books the bank and card lines from the
  statements, so the shop turns off this sync for each bank and card account in the books.
- **Pantry prepares the books. It does not file.** 税理士法 Article 52 keeps tax returns and
  tax advice for licensed tax accountants. Pantry makes no tax decision.
- **The ledger is not a copy of the shop's records.** Refactor 19 keeps the orders, the
  payments and the stock in the commerce engine. The ledger is a record of its own: the
  books. It names each engine record by id and copies none.
- **The ledger is a service of its own.** It is not a part of the Pantry Worker and it
  names no bakery record. Pantry is one app that uses it, as Pantry is one app of the
  commerce engine. So a different product, trade or country can use the same ledger.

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
- Gift cards and store credit are `stored_value_account` rows with entries of the kind
  `credit`, `hold`, `redemption` and `refund`, and an expiry date. A KOMOJU chargeback is a
  dispute on the payment of the order, and a capture with no order is a
  `checkout_capture_unplaced` row (COM-04). An order can carry shipping and duty
  (`japan_export`) and a discount.

**The shop day**

- The Sales today card starts the day at the browser's midnight (`today-sales.tsx`,
  `startOfDay`). The shop's time zone is `timeZone` of the shop hours (Plan 102, one for
  each Organisation). Each save sends the hours to the engine (`setShopHours`,
  `food_service_shop_hours`), so the engine has the zone after the first save. A shop that
  never set its hours has no zone (`shop_hours_not_set`).
- Close the day (KIT-05) only discards the leftovers as `waste` movements (`closeDay`,
  `areas/kitchen/server/control/routes/bakes.ts`). It writes no record of the day.

**Suppliers, documents and stock**

- Pantry keeps no email and no attachment of the Inbox, with one exception since phase
  3: the books keep a bill that a supplier sent, as the law needs (電子帳簿保存法,
  電子取引). The mailbox agent reads an attachment live from Gmail and refuses a PDF as
  "not textual" (`areas/inbox/server/actors/email-harness-tools.ts`); its tool
  `stage_supplier_bill` gives a bill of a linked supplier, or of a known supplier that
  the bill names, to the books, which keep the file in the engine's bucket.
- Attachments in R2 `ARCHIVE` have the sources Slack and Portal only, with the retention
  class `session`. The daily collection deletes each object that nothing reaches and that
  is older than one day (FND-05).
- Pantry downloads a Slack file from `url_private_download` and checks its byte length
  against `files.info` (`surfaces/slack/server/attachments.ts`). So it keeps the file that
  Slack stored, not a preview. Whether the Slack phone app makes a photo smaller before the
  upload is not checked: one guide names an image setting of the app that is on by default,
  and other sources say that Slack keeps the original.
- The Worker reads a PDF only as text, from a file of at most 1 MiB. A PDF of scanned pages
  gives no text (FND-05). The WhatsApp webhook takes text only (`unsupported_message`,
  INB-01). An operator sends a file only in a canvas chat (FND-05).
- A supplier (`trade_partner`, `supplier_directory`) has no tax registration number. The
  shop's own T-number is `cafe_counter_receipt_setting.invoice_registration_number`.
- `bakery_lot_invoice_cost` holds one invoice row for each lot (a text reference, a
  supplier, a total). A save writes over it with no history. No product path creates a
  `supplier_payable`, and both payout rails are stubs.
- No code gives a stock value. A lot has no cost. A stock count is a dated `stock_movement`
  (`stock_count`), but no code replays the stock to a date.
- A stock movement has the reasons `waste` and `damage`, among others. The waste of a hand
  record (`bake_hand_record`) writes no stock movement.

**Providers and scheduled work**

- The provider catalogue (`PROVIDER_ADAPTERS`, `ActiveIntegrationProvider`) has gmail,
  google_drive, slack, square and whatsapp. A token is a Vault `oauth_tokens` secret that
  `provider_connection.credential_ref` names.
- One single-use refresh rule exists: the Codex connection claims a D1 `refresh_lease`,
  makes one exchange, and on a lost answer goes to `action_required`
  (`foundation/agent/models/codex-connection.ts`, FND-04).
- The provider names are also a `CHECK` list in four regional tables
  (`onboarding_support_reference`, `provider_connection_attempt`,
  `provider_authorization_state`, `provider_provisioning_attempt`) and in the global table
  `provider_manifest`.
- No code job runs at a local time for each Organisation. The Daily brief is skill text
  (`areas/commerce/server/data/merchant-agent-skills.ts`).

**Regional data, the purge and the information flow**

- The regional copy orders the tables by their foreign keys and stops on a cycle
  (`regional_schema_dependency_cycle`). It orders the rows inside one table only for
  `workspace_revision` (`organisation-regional-copy.ts`).
- Each regional table has an entry in the purge catalogue, in the delete order of its
  foreign keys. Each R2 root is in `PURGE_R2_PREFIXES` (`pnpm lint:purge-catalogue`). The
  cleanup of a retired cell also deletes rows (`deleteInactiveRegionalOrganisationData`).
- An owner can delete an archived Organisation at once: `purge_after` becomes now (ORG-01).
- A Session that read an email has the writer `outside`. An effect that is not a proposal
  then needs the person who asked (`outside_written`), and a mailbox turn in the background
  has no such person (FND-07). Each model route that reads Gmail content needs a review in
  `GMAIL_MODEL_REVIEWS` (INB-01).
- `OTHER_SERVICE_CAPABILITIES` of the information flow sinks is empty today (`sinks.ts`).

**The commerce engine as the pattern**

- The commerce engine is the Worker `pantry-commerce` in `services/commerce`. One SQLite
  Durable Object holds the records of one merchant and is their only writer (COM-02).
- The engine imports no Pantry package. Pantry reaches it only through
  `commerce-contracts`, `commerce-client` or the built Worker, and
  `pnpm lint:runtime-boundary` and `pnpm lint:commerce-spec` keep this.
- The credentials are an operator token and an app installation token for each merchant.
  Pantry keeps the map from an Organisation to its merchant in regional D1 (COM-01).
- The engine keeps no D1 table. So the regional copy and the purge catalogue do not read
  its records. The purge of an Organisation closes each merchant in the engine first.
- The SQLite of a Durable Object does not enforce a foreign key.
- The commerce core already has a file `ledger.ts`: the list of signed receipts and
  deliveries. It is not an accounting ledger.

## Design

### 1. The ledger (the core)

**The engine and the adapter.** The plan follows the pattern of the commerce engine.

| Part               | Where                                                              | What it holds                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The ledger engine  | `services/ledger`, the Worker `pantry-ledger`                      | One SQLite Durable Object for each set of books: the accounts, the entries, the drafts, the periods, the documents, the statements and the export files                            |
| The contract       | `packages/ledger-contracts`, `packages/ledger-client`              | The TypeBox schemas of each route and record, and the client                                                                                                                       |
| A country pack     | `services/ledger/src/packs/jp`                                     | Data and format code of one country: the chart templates, the tax categories, the invoice states with their dates, the writers for freee, MF and Yayoi (stopped by D6 of Plan 113) |
| The Pantry adapter | `areas/books` (`@kiji-kinetics/area-books`, `area-books-contract`) | The map from a day close, a payout, an invoice and a receipt to an entry; the waste list of the pack; the Books page; the agent tools; the connectors (stopped by D6 of Plan 113)  |

- **The engine is generic.** It knows an account, an entry, a line, a period, a document and
  a statement. It knows no order, no recipe, no Square and no bakery. A source is a kind and
  an id that the app gives (`pantry.day_close`, an id); the engine only refuses a second
  first entry for the same source.
- **A country is a pack.** No tax rate, account name or file format of Japan is in the core.
  A shop outside Japan gets a different pack (phase 10).
- **The engine imports no Pantry package and no commerce package.** Pantry reaches it only
  through `ledger-contracts`, `ledger-client` or the built Worker.
  `pnpm lint:runtime-boundary` gets this rule. The engine has its API contract
  (`services/ledger/docs/spec.md`), and a lint as `pnpm lint:commerce-spec` keeps a route
  and its contract in one commit.
- **Access.** As the commerce engine: an operator token, and an app installation token for
  each set of books. Each entry names its actor; Pantry sends the person id of the member.
- **The binding.** Pantry keeps one regional D1 row for each Organisation: its books id and
  the settings of the adapter. This is the only new D1 table of Pantry in phase 1.
- **The adapter.** The ledger takes inputs from Commerce, Kitchen and Inbox, so the adapter
  cannot live in one of them without new crossings. Books reads Commerce and Kitchen through
  their contract packages. Inbox and the Worker reach Books through its contract. The area
  gets its guide `areas/books/AGENTS.md`.
- **Specs.** When phase 1 ships: a spec of the engine beside COM-02, and
  `docs/specs/areas/books/01-books.md` for the adapter.
- **The language.** TypeScript, as the commerce engine. Pantry sees only the contract, so a
  later engine in a different language changes nothing in Pantry.
- **The public name** is not decided. No page shows the engine before a second product uses
  it.

**The tables** (the SQLite of one books object in the engine):

| Table                   | Holds                                                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ledger_schema`         | The version of the tables of these books (1A, point 2)                                                                                                                       |
| `ledger_books`          | One row: the first month of the business year, the first month of the books, the form, the currency, the tax method, the pack and its version, the retained earnings account |
| `ledger_account`        | The chart of accounts: code, Japanese and English name, kind (asset, liability, equity, revenue, expense), default tax category                                              |
| `ledger_sub_account`    | A sub-account (補助科目) of an account: one bank account, one card, one payment provider, one supplier, one person or one cash place                                         |
| `ledger_entry`          | One entry: the book date, the source (kind and id), the period, the person or agent, the confirmer, the entry it reverses or replaces                                        |
| `ledger_line`           | One line: the account, the sub-account, debit or credit, the amount with tax, the tax category, the tax amount, the invoice state                                            |
| `ledger_draft`          | An entry that waits for a person. A draft can change; a posted entry cannot                                                                                                  |
| `ledger_period`         | One month: `open`, `closing` or `closed` (the machine of 1A, point 4), with the balance proof of the close                                                                   |
| `ledger_document`       | One version of an evidence file: R2 key, SHA-256, kind (bill, receipt photo, bank file, payroll file), arrival time, person, pixel size, the mark `copy`                     |
| `ledger_entry_document` | One link of an entry to a document. One document can prove many entries, and a late receipt can join an entry that is already posted                                         |
| `ledger_clearing`       | One link of a clearing line to the line that it clears, with an amount: the open items (1A, point 1; phase 3)                                                                |

**The rules of an entry.**

- One domain function posts an entry. It refuses an entry whose debits and credits are not
  equal, an entry in a closed period and a second first entry for the same source.
- A reversal is a new entry with each line on the other side. It names the entry that it
  reverses. The corrected entry names the entry that it replaces, and the post function
  checks that this entry is reversed.
- Three partial unique indexes keep these rules: one first entry for each source (an entry
  that reverses nothing and replaces nothing), one reversal for each entry, and one
  replacement for each reversed entry. So a source can be reversed and posted again, and
  no row changes.
- No rule depends on a foreign key, because the SQLite of a Durable Object enforces none.
  The post function checks each reference, and triggers and unique indexes keep the rest.
- An entry and its documents meet only in `ledger_entry_document`.
- A trigger refuses each `UPDATE` and each `DELETE` of `ledger_entry`, `ledger_line`,
  `ledger_document` and `ledger_entry_document`.
- **The end of the books.** One route of the engine erases a set of books: the whole
  storage of its object and its files in R2. The purge of an Organisation (ORG-01) calls it
  before it erases the binding. No other path deletes a posted row.
- **No regional copy.** The books are not in D1, so a move of an Organisation to another
  region copies only the binding. The object stays where the engine made it, as a merchant
  of the commerce engine does. A rule for the legal place of the data of both engines is
  separate work.
- Each amount is an integer in the minor unit of the shop currency. A ledger has one
  currency (`ledger_books`). An order of another market posts in the shop currency, as the
  engine keeps it.
- Each line stores the amount with tax, the tax category and the tax amount. So an export
  in the tax-included (税込) or tax-excluded (税抜) form needs no other data.

**The start of the books.** An admin sets up the books one time: the form (company or sole
proprietor), the first month of the business year (事業年度) and the first month of the
books. The balances at the start go into one opening entry (開始残高, source kind
`opening`): cash, the float, each bank account, stock, loans and capital, from the
accountant's trial balance. A new company posts an opening entry of its capital. Without
this entry the first month cannot close, so the setup requires it.

**The chart of accounts.** A template for a bakery or café, in Japanese and English, for a
company and for a sole proprietor. The accountant can add an account and rename one; an
account with lines keeps its code, its kind and its side, and it cannot be removed (1A,
point 5). A supplier, a bank account, a card, a payment
provider and a person are sub-accounts, not accounts. So the trial balance stays short and
maps to 補助科目 of Yayoi and Money Forward and to the partner (取引先) of freee.

| Kind      | Accounts                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asset     | 現金 (sub-accounts: レジ, the drawer, and 金庫, the safe), 普通預金 (each bank account), 売掛金 (each payment provider), 未収入金, 仮払金, 原材料, 製品, 貯蔵品, 前払費用, 敷金 |
| Liability | 買掛金 (each supplier), 未払金 (each card, each person who paid for the shop), 役員借入金, 未払費用, 預り金, 前受金 (store credit and gift cards), 借入金                       |
| Equity    | A company: 資本金, 繰越利益剰余金. A sole proprietor: 元入金, 事業主借, 事業主貸                                                                                                |
| Revenue   | 売上高 (counter, online, shipping), 雑収入                                                                                                                                      |
| Expense   | 仕入高, 期首棚卸高, 期末棚卸高, 他勘定振替高, 廃棄損, 給料手当, 法定福利費, 地代家賃, 水道光熱費, 支払手数料, 通信費, 消耗品費, 荷造包装費, 保険料, 支払利息, 雑損失            |
| Temporary | 現金過不足 (cash over and short)                                                                                                                                                |

**Tax categories.** Each line has one category. An export maps each category to the name in
its product.

| Group           | Categories                                                            |
| --------------- | --------------------------------------------------------------------- |
| Sales           | 課税売上 10%, 課税売上 8% (軽減), 輸出免税 (export sales), 非課税売上 |
| Sales returns   | 課税売上返還 10% and 8%: a refund or a price cut after the sale       |
| Purchases       | 課税仕入 10%, 課税仕入 8% (軽減), 課税仕入返還 10% and 8%, 非課税仕入 |
| Outside the tax | 不課税, 対象外                                                        |

Each purchase line also has an invoice state:

| Invoice state    | Credit of the input tax                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 適格 (qualified) | All of it. The supplier has a T-number at the date of the purchase                                                                                               |
| 少額特例         | All of it, with no T-number: a purchase under ¥10,000 with tax, for a shop with sales of ¥100M or less in its base period, until 30 September 2029               |
| 経過措置         | A part, by the date of the purchase: 80% until 30 September 2026, 70% until 30 September 2028, 50% until 30 September 2030, 30% until 30 September 2031, then 0% |
| 控除不可         | None                                                                                                                                                             |

- The dates of 経過措置 are from the tax reform of 令和8年度 (2026). They are data in one
  table, not branches in code. Phase 3 checks them against the pages of the National Tax
  Agency before it ships.
- `ledger_books` holds the tax method of the shop: 本則課税, 簡易課税 or 免税事業者. The ledger
  stores the same categories for each method. The accountant applies the method.
- A sub-account can have its own default category. 支払手数料 keeps `purchase_10`, the
  category of a bank transfer fee (振込手数料). Each payment provider is a sub-account of
  支払手数料 with the category of its fees: Square `purchase_non_taxable` (非課税仕入),
  because a Square payment fee carries no consumption tax for each payment type (card, IC
  and QR; Square states this); a provider whose fees are taxable `purchase_10`. Phase 3
  adds the sub-account of a provider with its payout entry; nothing posts a fee before it.

**The Books page** (Commerce group, admin and owner, Japanese name 帳簿) has two lists.

- **Months:** a row for each month with its state and a count of items that wait. A row
  opens a `SideDrawer` with the trial balance (残高試算表), the entries, the drafts, the
  documents and the pack. An account opens its account ledger (総勘定元帳). An admin can
  post a manual entry and reverse an entry.
- **Documents:** each document of all months. A person searches by a date range, an amount
  range and the counterparty, with two or more of them together. The law asks for this
  search (検索要件), and an index on each of the three serves it.

Plain numbers in the table size; no large figure.

### 1A. State machines and schema rules

Two reviews on 11 December 2026 added these rules, with two owner decisions: the books stay
in Durable Objects, and the engine gets an export route. Points 2, 3, 5, 6, 7 and 8 are in the
phase 1 code; the others are the design for their phases.

**Three kinds of state.** Each kind has one rule.

| Kind                 | Rule                                                                                                                                                                                                                                           | In the ledger                                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A fact               | No state column. The rows that name a fact give its status, and one named function computes it. No row stores a copy                                                                                                                           | An entry: `ledgerEntryStatus` of `ledger-contracts` gives `live`, `reversal`, `reversed` or `replaced` from the entries that name it                                 |
| Work in progress     | An explicit machine in the `MachineDefinition` shape of `@kiji-kinetics/std/state-machine`: named states, events, guards, and one owner module that writes the state column. `pnpm lint:state-machines` and `pnpm lint:state-writers` check it | The life of the books (`books-life.machine.ts`), the month (`period.machine.ts`), a draft (phase 2), an export to a provider (phase 8), a bank line (phase 7)        |
| State across systems | One read function derives it each time. No status row                                                                                                                                                                                          | The month close compares the closed days of the commerce engine with the ledger entries by source key, and uses the result as a guard. Pantry D1 keeps no copy of it |

The engine may import `@kiji-kinetics/std`: it is a neutral package of
`pnpm lint:runtime-boundary`, as for the commerce engine.

**The storage decision** (owner decision, 11 December 2026).

- The books stay in one SQLite Durable Object for each shop. A D1 database for each shop was
  compared and not chosen: a Worker reaches a D1 database only through a binding of its
  config, and D1 has no transaction with a read and a decision inside it.
- The cost rule: the books object never waits on a slow outside service, because an open
  request is billed time. A push to a provider runs in the Pantry Worker. The only outside
  calls in the object are R2, for a document and for the erase.
- The path to Postgres is the contract. A later engine on Postgres has the same routes, each
  set of books moves by export and replay, and the export digest proves the move (point 8).
  On Postgres the one-writer rule is a lock on the books id. The SQL stays plain: integer
  money, text dates, no function that only SQLite has.

**1. Open items (phases 3 and 7).** The ledger has the balance of a supplier (買掛金), a
payment provider (売掛金), 仮払金 and a card (未払金). It does not have which invoice, day or
receipt is still open. An append-only table gives it:

| Table             | Holds                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ledger_clearing` | One link: the clearing line (entry id, line number), the line that it clears (entry id, line number), the amount, the date, the actor. No row ever changes |

- The two lines have the same account and sub-account and opposite sides.
- A part payment is one link with a part of the amount. A payment of three invoices is
  three links. The cleared amounts of one line never exceed its amount.
- The open amount of a line is its amount less the links whose two entries are both live.
  So a reversal of a payment opens the invoice again, and no row changes. The open amount
  is derived; no row stores it.
- Bank matching (phase 7), "which payout cleared which day" (phase 3) and the list of unpaid
  invoices (phase 3) read it. Phase 3 builds it as a migration step.

**2. Migrations (phase 1).** Each books object has its own SQLite, so each object migrates by
itself.

- `ledger_schema` holds the version. A new set of books gets the baseline (`schema.ts`) and
  then each step of `migrations.ts`. Older books run their missing steps on their first call
  after a release.
- The steps run in the order of their versions. Each step runs in one transaction with its
  new version. A step that fails leaves the books at the version before it, and the call
  fails; the next call tries again.
- A call on current books reads the version and writes nothing.
- A step only adds: a table, a column with a default, an index, a trigger. So a Worker that
  is rolled back to an older release still reads newer books.
- The triggers refuse each change of a posted row. The one way to fill a new column of an
  immutable table is the `backfill` of a step: it drops the triggers of that table, runs one
  statement and makes the triggers again, inside the transaction of the step. No other code
  drops a trigger.
- The engine journey proves a step from one version to the next with a test step, and a test
  step that fails half way.

**3. Reversal rules (phase 1).** Only a live entry can be reversed. Only a reversed entry can
be replaced.

| Request                                      | Answer                    |
| -------------------------------------------- | ------------------------- |
| A reversal under another request key         | `entry_already_reversed`  |
| The reversal of a reversal                   | `entry_is_reversal`       |
| The replacement of a live entry              | `entry_not_reversed`      |
| The replacement of a reversal                | `entry_is_reversal`       |
| A different replacement of a replaced entry  | `entry_already_replaced`  |
| A repeat of the same reversal or replacement | the first entry (point 7) |

- The post function returns each refusal as a `Result` before it writes. The unique indexes
  stay only as a second guard.
- A replacement is a live entry. So a replacement can itself be reversed and replaced, and
  one source can have a chain of corrections.

**4. The meaning of closing (phase 7).** The month is the machine `ledger_period`:

| Event          | From      | To        | Guards                                                                 | Phase |
| -------------- | --------- | --------- | ---------------------------------------------------------------------- | ----- |
| `close`        | `open`    | `closed`  | the month has ended (`period_not_ended`); each earlier month is closed | 1     |
| `begin_close`  | `open`    | `closing` | the same                                                               | 7     |
| `finish_close` | `closing` | `closed`  | the balance proof of the close                                         | 7     |
| `stop_close`   | `closing` | `open`    | none: a check failed, or an admin stops the close                      | 7     |

- `closing` is a lock. The month close posts entries into the month that it closes: the
  stock entries and the fixed entries. In `closing`, the post function takes only the source
  kinds of the close and refuses the others.
- The checks of the close (no draft waits, each closed day has its entry, cash and bank
  agree) run inside `closing`, not as reads of the adapter before a close call.
- `stop_close` happens when a check fails or an admin stops the close. The close entries that
  were posted stay; the next close finds them by their source keys. Since the Gemini fixes of
  2026-12-14, each failure after `begin_close` stops the close, and the month holds the key of
  the close attempt (`close_id`): a second close at the same time is refused
  (`close_running`), and a close whose Worker stopped gives the month to the next close after
  ten minutes. `finish_close` is refused while a draft of the month waits.
- Phase 1 closes an open month at once, because no close entry exists yet. A repeat of the
  close answers the months. No route sends `begin_close` before phase 7, so no month can be
  in `closing`.
- `closed` is terminal: a closed month never opens again. A later change goes to an open
  month. The reversal of an entry of a closed month takes the date of today, or a date that
  the person gives in an open month.

**5. Accounts under posted lines (phase 1).** Triggers on `ledger_account` and
`ledger_sub_account` refuse a change of the code, the kind or the normal side of an account
under a posted line, and its removal (`account_has_lines`). The same applies to the code and
the account of a sub-account. A rename stays possible. No route changes these fields today. A
later route returns the refusal as a `Result` before it writes, and the trigger stays as the
second guard.

**6. Pack versions (phase 1).**

- `ledger_books.pack_version` holds the version of the pack at the setup. The books read it
  as `packVersion`.
- A pack only adds a tax category or an invoice state. It never renames, removes or changes
  the group or the rate of one. So a read of old lines never fails on a pack change.
- `pnpm lint:ledger-spec` compares each pack with `services/ledger/src/packs/published.json`.
  It fails when a code is gone or changed, and when a new code comes without a new version.

**7. Safety under asynchrony (phase 1).** The owner's goal: each state transition is safe
under asynchrony. The rules:

1. One transaction for each transition, with no await between the check and the write. The
   state check of a command is inside its transaction, not in the route before the body is
   read.
2. Outside I/O splits a transition in two. The first writes an intent state, then the I/O
   runs, then the second writes the end state. A repeat of the same command goes on from the
   intent state. `add_document` is the pattern when no intent state is needed: put the file,
   then insert the row with a second check; when that check refuses, the file goes again.
3. Each command has a key. A repeat of the same request answers the first result. A
   different request under the same key is refused.
4. A command that follows a decision of a person carries what the person saw. For a draft
   (phase 5) that is its version, and the engine refuses with `decision_stale` when it
   differs. For a reversal card it is the request key of the card (below).
5. No state ends only by time, because the object has no alarm. Each state of each machine
   names who moves it on: a person, a repeat of the command (`repeat` in the machine shape),
   a queue retry or the next request.
6. Arrival order means nothing. A queue message can come more than one time, in any order,
   after its month closed and after the books were erased.

_The life of the books_ is an explicit machine (`books-life.machine.ts`). Its state is in one
small table that the erase keeps.

| Event          | From                    | To            | Guards                                        | Who moves it on               |
| -------------- | ----------------------- | ------------- | --------------------------------------------- | ----------------------------- |
| provision      | none                    | `provisioned` | the id was never erased (`books_erased`)      | the setup of the app          |
| `set_up`       | `provisioned`           | `set_up`      | the chart and a balanced opening entry        | a person                      |
| `begin_erase`  | `provisioned`, `set_up` | `erasing`     | the operator token                            | the erase call, or its repeat |
| `finish_erase` | `erasing`               | `erased`      | no file is left under the prefix of the books | terminal                      |

- `erasing` is written first, in one synchronous step. From then each other route answers
  `books_erasing`, also a post and an `add_document` that were already past the
  authorization. The erase then deletes the files page by page. A repeat of the erase goes
  on.
- `finish_erase` is one transaction: it drops each ledger table and sets the state to
  `erased` with the time. No `deleteAll`: the life row and the installation stay as the
  tombstone, for ever, so the app's token still learns `books_erased`.
- In `erased`, provision answers `books_erased` (the id is never used again), the erase
  answers its first result, and each other route answers `books_erased`. A queue consumer
  drops a message on `books_erased` and retries on `books_not_found`.
- Before this rule, the erase awaited R2 and then called `deleteAll`: an `add_document` in
  between left a file after the purge, a post in between answered 200 and was gone, a stop in
  between left rows with no files, and the empty object was equal to one that never had books.

_A repeated command_ (its answer lost, then sent again):

| Command        | Key                                                                                    | A repeat of the same request                    | A different request under the key |
| -------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------- |
| provision      | the books id and the app                                                               | the same books                                  | `books_already_provisioned`       |
| `set_up`       | the books id, with the digest of the request                                           | the books state                                 | `books_already_set_up`            |
| post           | the source kind and id, with the digest of the request (`request_digest` of the entry) | the first entry, also when it is reversed since | `source_conflict`                 |
| replacement    | the replaced entry, with the digest of the request                                     | the replacement                                 | `entry_already_replaced`          |
| reverse        | a request key that the caller gives (the card or the form), stored on the reversal     | the existing reversal                           | `entry_already_reversed`          |
| close          | the month                                                                              | the months                                      | none                              |
| add account    | the code, with its names and its kind                                                  | the books state                                 | `account_exists`                  |
| link document  | the entry and the document                                                             | the entry                                       | none                              |
| `add_document` | the SHA-256 of the file                                                                | the first document                              | none                              |
| erase          | the books id                                                                           | goes on, then the first result                  | none                              |

The adapter needs no second read after a refusal: `postManualEntry` passes the engine's
answer on.

_A stale decision_ ends as `stale` in place of `applied`:

- A reversal card: the confirmation carries the request key of the card (`card:<draft id>`).
  When a different request reversed the entry in the meantime, the answer is
  `entry_already_reversed`, and the card says that the entry is reversed already. A month that
  closed in the meantime does not block it: the reversal takes the date of today (point 4).
- A draft (phase 5): the confirmation carries the version of the draft that the person saw;
  a newer version answers `decision_stale`.

_The opening entry_ is read by its source (`opening`/`opening`): `openingEntryId` is the live
opening, and null while a reversed opening waits for its replacement. No column stores it.

**8. The export route (phase 1).**

- One read route gives the whole books in pages, in the order of `seq`: the books row, the
  accounts, the sub-accounts, the months and the document rows (not the files) on the first
  page, and each entry with its lines and its document links. A file comes from the document
  file route.
- It writes nothing. The app token with the read scope and the operator token can call it.
- The last page has the count of the entries and the export digest: a SHA-256 chain over the
  canonical form of each entry in `seq` order. The cursor carries the chain from page to page,
  so the digest does not depend on the page size. Two exports of the same books have the same
  digest; a new entry or a new link changes it.
- Uses: the backup of the books beside the monthly pack (phase 4), the archive download
  (phase 4) and a move to a different engine.
- Not built now: the import. Its design: operator only, into books that are provisioned and
  empty; it keeps each id, `seq` and `posted_at`, and it ends when its digest equals the
  export digest.
- Open for the owner, default not built: a hash chain in the books (each entry stores the hash
  of the entry before it). The export digest gives the proof of a move without a schema
  change.

**The erase route.** The books of a shop are in one Durable Object, and they are legal
records for up to 10 years.

- Only the operator token calls the erase route. An app token cannot. The erase follows the
  life of the books (point 7).
- Pantry calls it only from the purge of an Organisation (ORG-01). Phase 4 adds the rule
  `books_archive_required`: when the books are set up, the delete of an archived
  Organisation and its purge of day 30 wait until the owner answers that the archive is
  downloaded or that the shop keeps its records elsewhere. Set-up books always have an
  opening entry, and the books are records as the documents are, so the rule does not
  wait for a first document. An answer counts only in the archive where the owner gave it.
- Not built: a backup of each closed month in R2 by the engine. The download of a month is
  the shop's copy, and the export route stays the way to move the books.

**Document versions.** `ledger_document.sha256` is unique, so one file has one row. A
correction of a document (a new scan, a copy with a part hidden) is a new file and a new row.
The column `replaces_document_id` names the document that it replaces, and a partial unique
index allows one replacement for each document. Phase 3 adds the column as a migration step:
a nullable column needs no backfill.

### 2. Inputs from the shop's operations (automatic)

**The day close.** The Close the day sheet of KIT-05 gets two more steps. It stays flat,
with no expander. It opens from Bakes › Last 7 days and from the menu of the Register, with
the operator role.

1. **Leftovers.** As today: **Discard** or **Keep** for each counted product.
2. **Cash.** The person enters the counted cash, the cash that was paid from the drawer
   (for example milk from a supermarket) and the float for the next day. The sheet shows
   the expected cash and the difference. The expected cash is the float + the cash sales −
   the cash refunds − the cash paid from the drawer.
3. **Summary.** A short table and the exceptions. **Close the day** writes the close.

The engine keeps the close (`commerce.close-shop-day.v1`, table `shop_day_close`): the
window, the counted cash, the cash paid out, the next float, the difference, the person and
the totals at the close.

- **The window.** A day starts where the day before ended: at its close, or at midnight in
  the shop's time zone when it had no close. So a day with no close runs from midnight to
  midnight, and no sale counts in two days. A sale after the close goes into the next day.
- **The time zone** is the one of the shop hours, which the engine already has. A shop with
  no hours cannot close a day (`shop_hours_not_set`); the sheet sends the person to Hours.
- **The time of a sale** is the time of its capture. An order that is paid later (konbini,
  bank transfer, Pay-easy) counts on the day when the money arrives, not on the day of the
  checkout.
- A second close is refused (`day_already_closed`).
- The feed gives `shop_day.closed`. The feed drain (COM-03) puts the close id on the queue
  of Books and moves its cursor on. It does not wait for the ledger engine.
- The queue consumer reads the close from the commerce engine and posts the day. The close
  id is the source, so a second delivery writes nothing.
- **Books never refuses a delivery.** If it cannot post the day (a closed month, a rate that
  is not 8% or 10%, a record of an unknown kind), it writes a draft with the reason.
- **A failed call to the ledger engine retries.** The drafts are in the engine, so Books
  cannot write a draft while the engine does not answer. The queue retries the message.
  After the last retry the message goes to a dead-letter queue. The month close lists each
  closed day with no entry and posts it again (13 December 2026: the Books page keeps no
  list of its own, because that list repeated this check). The same queue carries each
  other input that arrives with no person: an emailed bill.

The entries of one closed day:

| Entry                       | Debit                                                                                           | Credit                                                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sales                       | 現金 (レジ), 売掛金 of each provider, 前受金 (credit redeemed)                                  | 売上高 for each tax rate and channel; shipping at 10%; export sales and their shipping as 輸出免税; duty that was collected and the foreign tax of an export (外国の税) as 預り金 |
| Refunds                     | 売上高 with 課税売上返還, at the rate of the order                                              | 現金 (レジ), 売掛金, or 前受金 for a refund to store credit                                                                                                                       |
| Store credit and gift cards | 現金 (レジ) or 売掛金 for a sold card; 前受金 for an expiry                                     | 前受金 (対象外) for a sold card; 雑収入 for an expired balance (with the gift card sales work: not built)                                                                         |
| Disputes                    | 未収入金 when one opens; 売掛金 when it is won; a lost one: the account that the person chooses | 売掛金 of the provider when one opens; 未収入金 when it is won or lost                                                                                                            |
| A capture with no order     | 売掛金 of the provider; 預り金 when it is refunded or made into an order by hand                | 預り金; 売掛金 when refunded; an order made by hand: the account that the person chooses                                                                                          |
| Cash count                  | 現金過不足 (short) or 現金 (レジ) (over)                                                        | 現金 (レジ) (short) or 現金過不足 (over)                                                                                                                                          |
| Cash paid from the drawer   | 仮払金, until a receipt or a "No receipt" answer posts it                                       | 現金 (レジ)                                                                                                                                                                       |
| Cash to the safe            | 現金 (金庫): the counted cash less the next float                                               | 現金 (レジ)                                                                                                                                                                       |

- A sales line is the amount after its discounts.
- A dispute moves its amount from 売掛金 to 未収入金 when it opens. A won dispute moves it
  back. A lost dispute becomes a draft (`dispute_lost`), because the accountant chooses
  the loss account.
- A capture with no order is a debit of 売掛金 and a credit of 預り金, until staff refund
  it or make its order by hand. An order made by hand becomes a draft (`capture_placed`):
  the engine keeps no link from the new order to the capture, and the new order posts
  its own sale with its own payment when staff take one, so the person places the money.
- An export order (輸出免税) is one whose checkout ships out of Japan. Its lines and its
  shipping post at `sales_export` with no consumption tax; the foreign tax that the
  buyer paid (Singapore or Australian GST) goes to 預り金.

**No waste entry** (owner decision, 12 December 2026). The day close posts no ledger entry
for waste: no 廃棄損 and no 他勘定振替高. A waste entry changes no tax and no total cost,
because the month-end stock already sets the cost of sales. The waste stays a record of
the shop, and the accountant pack lists it (`waste.csv`, section 6).

- The list is each `waste` and `damage` movement of the month: a discarded leftover, an
  expired lot, a damaged item, with its date, item, quantity, reason and the cost that
  Pantry knows at the close of its day: the lot cost, or else the standing pack price, or
  the recipe cost of a finished good. The waste of a hand record writes no stock movement
  and is not in the list; it stays in the yield of the recipe.
- No waste entry is built, so nothing is removed. The chart keeps 廃棄損 and 他勘定振替高
  for an accountant who books them.

**One rate, one channel and one day function.** Phase 2 moves `lineRate` of the counter
receipt into the commerce contract package. The receipt and the day summary then give the
same rate, and an order whose rate is not 8% or 10% is an exception. The tax of each rate
is the sum of the tax on each receipt (積上げ計算). `sales_read`, the Sales today card and
the day summary use one channel grouping and one day bound. This fixes the count of
marketplace and agent orders as counter sales and the browser midnight of Sales today.

**The tax calculation** (owner decision, 12 December 2026; no setting).

- The sales tax is the sum of the tax of each receipt (積上げ計算).
- A shop that calculates its sales tax by receipt must calculate its purchase tax by entry
  too (積上げ). The ledger does it by entry (帳簿積上げ): each purchase line stores its tax.
- The fact in the engine (`post_entry`, `services/ledger/src/books.ts`): a line that gives
  no tax amount gets `floor(amount × rate / (100 + rate))`, the tax in the amount rounded
  down (切捨て), for each line. Books gives no tax amount for a receipt, a "No receipt"
  expense or a manual entry, so each of them is rounded down by line. A receipt posts one
  line for each rate, so its tax is rounded down one time for each rate.
- The tax that a receipt prints is only a check of the read (section 3). The line keeps
  the rounded-down tax of the ledger, also when the receipt prints 1 yen more.

**Payouts and fees.** Today the Square payout read takes only the first and the last
`CHARGE` entry of a payout (`bank-payouts.ts`). Phase 3 reads each entry of a payout one
time and keeps a sum for each entry type.

- Charges and refunds clear 売掛金 of Square. Fees go to 支払手数料 with the sub-account of
  the provider, which gives the tax category of the fee: Square `purchase_non_taxable` for
  each payment type (section 1). A dispute hold and its release go to 未収入金.
- One payout gives one entry: debit 普通預金 (net) and 支払手数料 (fees), credit 売掛金 (the
  charges less the refunds). A payout below zero has the sides the other way.
- A payout with an entry type that Books does not know becomes a draft.
- A payout posts when an admin uploads the bank file or closes the month.
- KOMOJU and GMO payouts are not read by the engine. Until they are, the bank line of such
  a payout is a draft: the admin enters the fee from the provider's statement, and Books
  posts the net, the fee and the gross. Without this step 売掛金 never returns to zero.
- A bank transfer of a customer (`manual_tender`) stays in 売掛金 until its bank line
  arrives.

**Deliveries and supplier invoices.** A supplier directory entry gets
`invoiceRegistrationNumber` (T and 13 digits; the form is checked, not the register of the
National Tax Agency). An invoice is a `ledger_document` and one entry: debit 仕入高 (or
貯蔵品, 消耗品費) for each tax rate, credit 買掛金 with the sub-account of the supplier. Each
line keeps the invoice state of its supplier at that date. The same flow writes the lot
cost through the Kitchen contract, so a person enters an invoice one time. Kitchen still
owns `bakery_lot_invoice_cost`. Its old rows stay in Kitchen: the books are Durable
Objects, not D1, so no D1 patch can write them, and phase 3 copies no old row into the
books.
Books reads no `supplier_payable` and writes none: no product path creates one today, and
the cost read of KIT-04 stays as it is.

**Stock.** The month close posts the stock. The quantity at the end of the month comes from
the stock movements, replayed back from the current stock. The unit cost is the last
purchase cost of the item (最終仕入原価法): the newest invoiced lot, or else the standing pack
price (KIT-04). In Japan this is the method of a company that files no other method. A
finished good takes its recipe cost.

- **The first month of the business year:** one entry moves the opening stock to the cost
  of sales (期首棚卸高 / 原材料, 製品). This entry posts one time in a year. Books that start
  in the middle of a year post it in their first month too (fixed 2026-12-14).
- **Each month:** one entry takes out the closing stock of the month before (期末棚卸高 /
  原材料, 製品), when that month is in the same business year. One entry posts the new
  closing stock (原材料, 製品 / 期末棚卸高).
- So the year shows the opening stock one time and the newest closing stock one time. The
  cost of sales of each month is its purchases, plus the stock at its start, less the stock
  at its end.
- The close stores the stock list (each item, its quantity and its unit cost) as a
  `ledger_document`. A later pack of the same month reads this list and calculates nothing
  again.

### 3. Receipt photos and bills (agent drafts)

A person photographs a receipt and sends it in the Portal. The Books page and the menu of
the Register have **Add a receipt**: an upload route of Books for the operator role and up,
because an operator sends no file in a chat. A supplier bill comes as a PDF in an email.
Each file becomes a `ledger_document`. WhatsApp is not a route: its webhook takes text only.
A member can also send the photo or the PDF in Slack or in the Portal chat: Sous Chef reads
the file in its turn and calls `ledger_draft_propose` with the place of the file in the
message (`receiptFile`). The books keep the file as the document of the row that waits, so
the one day of a Slack attachment in the session store does not matter.

- Sous Chef reads the file with a small model and writes a draft: the date, the
  counterparty, the T-number, the amount and the tax for each rate, and the account (the
  account of the counterparty's earlier entries, else a guess).
- The model gets the image or the pages of the PDF, not text from an extraction. A scanned
  bill has no text. Books takes a file of at most 10 MB; a larger one waits for a person.
  The model route for a mailbox file gets its review in `GMAIL_MODEL_REVIEWS`.
  FND-05 and the mailbox agent change with it: today the agent refuses a PDF.
- **A receipt from the Portal** posts without a person when each check holds (owner
  decision, 12 December 2026). A member of the shop sent it, signed in.
  - Each field is read, and the member said who paid.
  - **A known shop.** An earlier live entry of the shop gives the account. Books finds the
    shop by the T-number that the model read first, then by the exact name. So a receipt
    that spells the name another way still finds the shop. The entry and the row keep the
    T-number (`registrationNumber`, engine migration step 5).
  - **The amounts.** The model reads the tax that the receipt prints for each rate. Each
    printed tax fits the amount of its rate within 1 yen, and the lines sum to the total.
    For a receipt of one rate the sum always agrees, so the printed tax is the check that
    finds a misread amount. A rate with no printed tax waits.
  - **The date** is not after today and not more than 60 days before today, on the clock
    of the books (the pack's time zone, which the books state gives).
  - **No duplicate.** No other live entry or row that waits has the same shop (T-number
    or name), date and total: the same receipt again, or a "No receipt" expense that it
    proves.
  - The total is under the limit (D4).
  - When the row waits because of a check of the amounts, the date or a duplicate, the row
    names each one in the person's language. The reason in the engine is English with the
    codes of the checks (`Sous Chef read the receipt. Check: amounts, date.`), and the page
    shows a sentence for each code.
  - The checks raise no tax and add no warning about tax: under ¥10,000 with tax the
    small-amount rule (少額特例) gives the purchase credit with no invoice, so a misread
    T-number there costs nothing.
- **The one-time read** (owner decision, 11 December 2026). The read is one transient turn
  in the Session of a Case of its own: no tools, no stored transcript, a token allowance,
  and the Organisation's model route, budget and admission, as the Inbox assistant runs.
  The turn sees the instructions, the expense codes of the chart and the photo, and answers
  one JSON object. A chat turn for each receipt was the other way; it costs about 15 to 25
  times more, because it carries the tool descriptions. The parts:
  - The foundation runs a one-time read: the caller part (the Case, the assignment, the
    turn, the settle) and the Session part (the transient harness with no tools). The Inbox
    assistant moves onto the same parts. A photo of a record reaches the model as a
    `record_image` input, which has no message file and no history.
  - The Organisation actor starts the read after **Add a receipt** of a photo, and the
    upload answers at once.
  - Books fills the row that waits: the date, the counterparty, the lines by tax rate with
    their invoice state (a T-number gives `qualified`), and the account of the
    counterparty's earlier entries, else the model's choice from the chart. When each rule
    above holds, Books posts the row as Sous Chef for the member. A failed read leaves the
    row as it was, for a person.
  - An admin or the owner sets the limit of D4 in the band of **Add a receipt**: never,
    under ¥5,000 or under ¥10,000. The agent stages another limit on a card
    (`ledger_receipt_limit_set`). The limit is a column of `books_binding`, at most
    ¥10,000, the limit of the small-amount rule: so a receipt that posts with no T-number
    keeps 少額特例. The room of the page (Plan 111) tells each open page when Sous Chef
    fills a row, and tells it with no month when the limit changes.
  - A PDF waits for a person. Pi 1.6.0 sends the model only text and image parts, so the
    read of PDF pages waits for a file part in Pi or for a renderer of PDF pages.
- **A bill from an email never posts without a person.** Anybody can send an email with
  the name of a known supplier, and a Session that read an email cannot write without a
  person (FND-07). The draft waits on the Books page and in the agent's list. A bill from a
  sender that an admin linked to a supplier (`sender-links`) arrives filled in, and the
  person confirms it with one action.
- **Who paid.** The person marks how the receipt was paid. "From the drawer" clears 仮払金
  of the day close. "With the shop's card" credits 未払金 of the card. "I paid" credits
  未払金 of that person, 役員借入金 for a director, or 事業主借 for a sole proprietor.
- **No receipt.** A lost receipt does not cost the shop its expense. For cash from the drawer
  or a bank or card line, the person can answer **No receipt** and give the payee and the
  purpose. The expense posts: it clears 仮払金 of the day close, or it matches the bank or
  card line. Its invoice state is 少額特例 under ¥10,000 with tax for a shop that the rule
  covers, else 控除不可. It needs no document row. The agent asks for a missing receipt one
  time, and "No receipt" is a normal answer, not an exception.
- A posted draft keeps its document. A wrong one is reversed.

**The Electronic Bookkeeping Act (電子帳簿保存法).**

| Rule                      | A bill by email (電子取引)                                                                                                                     | A receipt photo (スキャナ保存)                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep as data              | Required since 1 January 2024. A printout does not replace it                                                                                  | Allowed in place of the paper                                                                                                                                                             |
| Unchanged original        | The R2 bucket of the engine, under `books/<booksId>/<sha256>`, never written over. A document row never changes; a correction is a new version | The same. The image keeps its original pixels. A removal is a mark on a new version, not a delete                                                                                         |
| Time of arrival and edits | The arrival time and each version, with the person                                                                                             | The same. This replaces a time stamp                                                                                                                                                      |
| Input period              | —                                                                                                                                              | About 7 business days; with the office rule, the business cycle (at most about 2 months) and then about 7 business days. A later photo posts its entry; its document gets the mark `copy` |
| Quality                   | —                                                                                                                                              | 200 dpi or more, in colour. Books reads the pixel count at the upload (about 3.87 million pixels for an A4 page). A smaller image posts; its mark is `copy`                               |
| Link to the books         | `ledger_entry_document` joins a document to each entry that it proves                                                                          | The same                                                                                                                                                                                  |
| Search                    | By date, amount and counterparty, with a range for date and amount, and with two or more of them together (the Documents list)                 | The same                                                                                                                                                                                  |
| Retention                 | 7 years after the filing deadline; 10 for a year with a loss carried forward. Pantry keeps 10 years after the end of the business year         | The same                                                                                                                                                                                  |

- The files are in the R2 bucket of the engine, not in the attachment store of Pantry. So
  the daily attachment collection does not see them.
- The scanner route needs an office rule (事務処理規程) for the period of the table. The
  regulation (施行規則 article 2(6)(i), revision of 1 April 2025, read through the e-Gov API
  on 13 December 2026) has two input periods: (イ) promptly after the receipt, about 7
  business days (NTA Q&A, scanner volume of July 2026, Q23), and (ロ) promptly after the
  normal business cycle, at most about 2 months. (ロ) applies only when the shop has a rule
  for each step from the receipt to the input (Q53: who does each step, who checks it). A
  photo after its period is not a valid scanner record, and the paper stays the original
  (Q24). Built and released (13 December 2026): the engine gives (イ) to every shop and
  (ロ) to each entry from the first day of the shop's office rule, a document of the kind
  `office_rule`. Pantry writes the rule from the NTA sample
  (`スキャナによる電子化保存規程`, `0021006-031_a.docx`, page of sample rules), cut to the
  steps of a shop with Pantry, with the business name and the two people that the owner
  types on the Documents sheet or on the agent's card (`ledger_office_rule_adopt`).
- Other facts of the same Q&A: a smartphone photo counts as a scan (Q5); 200 dpi is 2,338 ×
  1,654 pixels for A4, about 3.87 million (Q26); colour is 256 levels for each of red, green
  and blue (Q5). A record of each version replaces the time stamp only when it shows that
  the input was in the period, for example the time of a server that follows NTP (Q31): the
  engine stores the arrival time from the Worker clock.
- **A photo never stops or delays an expense.** A photo with too few pixels, or one after
  the input period, posts its entry as any other. Its document only gets the silent mark
  `copy`, and the paper stays the original. There is no refusal, no warning and no question
  to the baker. **Add a receipt** keeps the file of the phone, so most photos are originals.
- **The archive.** ORG-01 purges an archived Organisation after 30 days and has no export.
  The archive step gets a download of the books: the pack of each month and one list of all
  files (a manifest). The download is one file for each month. One file of 10 years, about
  16 GB, does not fit in the memory of a Worker. The duty to keep the records then stays
  with the shop.
- **No delete before the download.** An owner can delete an archived Organisation at once.
  When the books are set up, the delete is refused (`books_archive_required`) until the
  owner answers in the delete dialog: the archive is downloaded, or the shop keeps its
  records elsewhere. The dialog lists each month with its download and a list of the
  months as a CSV file; each pack's `documents.csv` lists its files with their SHA-256.

### 4. Fixed entries from contracts

An admin enters a contract one time: rent, insurance, a subscription or a loan. A fixed
entry holds the accounts, the amount, the tax category, the counterparty, the day of the
month and the end date. A loan holds its repayment schedule (a CSV of the bank's 返済予定表),
so each payment splits into 借入金 and 支払利息. The month close posts the fixed entries of
the month. The contract file is a `ledger_document`.

### 5. Bank and card statements, and wages

- An admin uploads one CSV a month for each bank and card account. The first upload of an
  account maps its columns, and Books keeps the map. The file is a `ledger_document`.
- **No line two times.** A bank CSV has no line id. Books identifies a line by its account,
  date, amount, text, the balance after it and its place among equal lines. A second file
  that covers the same dates adds only the new lines.
- Sous Chef matches each line to an entry: a payout, a supplier payment, a fixed entry, a
  receipt, or a move of cash between the safe and the bank. A line with no entry gets a
  draft, and the agent asks the person who paid for the missing receipt one time (in the
  Portal chat or their own direct message). The person adds the receipt, or answers **No
  receipt** with the payee and the purpose; then the line posts as its expense (section 3).
- **One line, many entries.** One transfer can pay many invoices of one supplier. A transfer
  fee (振込手数料) is a line of its own or a part of the payment. The match takes all of
  them together.
- **Cards.** A receipt that was paid with the shop's card credits 未払金 of the card. The
  card line then matches this entry and posts nothing more. The bank line of the card bill
  clears 未払金. A card statement closes on its own day (for example the 15th), so the proof
  of a card is its balance on that day.
- A payroll CSV gives the totals of each pay run: gross wages, withheld tax, social
  insurance and net pay. Books posts one entry for each run. Pantry calculates no pay.

**The month close.** An admin closes a month when:

- the books have their opening entry,
- each day of the month has a close (the month close closes an open day with no cash count
  and lists it),
- no draft waits,
- 現金 (レジ) equals the next float of the last close of the month,
- 現金 (金庫) equals the cash in the safe, which the admin counts and enters,
- the balance of each bank account equals the closing balance of its statement, and
- what each card charged in the cycle that ends on its closing day in that month equals
  its statement of that cycle (a card that pays a cycle in the next month still owes the
  cycle before on its closing day; the check does not count it).

A closed month refuses new entries. A later change goes into the first open month. The
proof (the balances and the statement figures) stays in `ledger_period`.

### 6. Exports and connectors

**The pack** is one ZIP file for a closed month:

| File                | Content                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `journal.csv`       | The entries of the month in one plain journal format, one row for each line, for a shop that still has an accountant                                                      |
| `documents/`        | Each document of the month, and `documents.csv`: date, counterparty, T-number, amounts, entry, SHA-256. The T-number is `registrationNumber` of the entry (engine step 5) |
| `waste.csv`         | Each waste and damage movement of the month: date, item, quantity, reason, cost (section 2). No entry posts it                                                            |
| `trial-balance.csv` | The trial balance at the end of the month                                                                                                                                 |
| `stock-value.csv`   | Each item: quantity, unit cost, value, the date of its last count (the stored list of the close). Built with the stock of phase 3 (slice 3)                               |

One CSV module writes the plain journal from the ledger.

- The engine writes `journal.csv`, `trial-balance.csv` and `documents.csv` (`read_month_pack`)
  in the language of the pack, UTF-8 with a byte order mark and CRLF, so a spreadsheet in
  Japan opens them. Books adds `waste.csv` and streams the ZIP file, one document at a time,
  each checked against its size and SHA-256. A document is in the pack of each month whose
  entry names it; a document with no entry is in the month of its arrival.
- The cost in `waste.csv` is the cost that Kitchen knows at the download: Kitchen keeps no
  cost history, and no day close stores one before phase 2.

- A cell of text that starts with `=`, `+`, `-` or `@` is written so that a spreadsheet
  runs no formula.

**The writers for freee, Money Forward and Yayoi** are stopped by D6 of Plan 113, until a
paying shop asks. The text below stays as their design for that day, and
`services/ledger/docs/journal-import-formats.md` keeps the facts that they need.

- **One writer for each product.** Most entries have more than two lines (複合仕訳): a day of
  sales, a payout with its fee, a pay run. Each product writes such an entry in its own
  way. Yayoi marks the rows with 識別フラグ (2110 the first row, 2100 a middle row, 2101 the
  last row, 2111 an entry of one row). Money Forward groups the rows by 取引No. freee has
  its journal form (振替伝票).
- **One map for each product:** the accounts, the sub-accounts and the tax categories.
- The columns, the encoding and the line ends come from the sample file of each product.
  The import file of Yayoi is Shift_JIS.

**Connectors** (INT-01). Each one sends the same entries to the software itself. The
connectors are stopped by D6 of Plan 113, until a paying shop asks. The text below stays as
their design for that day.

| Provider      | Access                                                                                                                                       | Write                                                                              | Limits and price                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| freee         | OAuth 2.0 code flow. `prompt=select_company` gives one company and its `company_id`. Access token 6 hours; refresh token 90 days, single use | `POST /api/1/manual_journals` (振替伝票), at most 100 lines an entry; the file box | 3,000 to 10,000 calls a day for each company and app, by the freee plan. The API has no price |
| Money Forward | OAuth 2.0 or an API key, which an admin of the company allows in the Money Forward app portal (アプリポータル)                               | Journals (仕訳): create and read. Trial balance: read                              | API since 26 March 2026, no extra price. The journal limits of the paid plan apply            |
| Xero          | OAuth 2.0, one tenant for each connection                                                                                                    | Manual journals                                                                    | Starter free to 5 connections; Core AUD 35 a month to 50; Plus AUD 245 a month to 1,000       |

- Each is a provider of `PROVIDER_ADAPTERS` and `ActiveIntegrationProvider`, with its token
  in the Vault.
- **The provider names in D1.** Phase 8 ships D1 patches that rebuild the four regional
  tables and the global `provider_manifest` with the new names in their `CHECK` lists. One
  patch adds `freee`, `money_forward` and `xero`, so each table is rebuilt one time.
- **Journals, not deals.** A freee deal (取引) is one income or one expense with its
  payment. It cannot hold a day of sales or a payout with its fee. So the push writes each
  entry as a manual journal, the same form as the CSV import. The cost: the receivable and
  payable reports of freee list deals only. The ledger has these balances.
- **The master map first.** The connect step reads the accounts, the tax codes and the
  partners of the company, and maps the chart to them. An account with no match stops the
  push, with a list for the admin.
- **One lease for a single-use token.** Phase 8 moves the `refresh_lease` rule of
  `codex-connection.ts` into `foundation/connections`, and the Codex connection uses it
  too. `provider_connection` gets the lease columns in the same D1 patch. The holder stores
  the new refresh token before it uses the new access token. On a lost answer the
  connection goes to `action_required`. It never tries a spent token. No cron refreshes a
  token of an accounting provider.
- **Each entry is written one time.** The engine keeps one row for each entry and provider
  (`ledger_export`: the state and the id that the provider gave). The entry id, or a short
  form of it, goes into the reference field of the provider; phase 8 reads the length limit
  from the API schema. After an unknown answer, the connector looks for the journal before
  it writes again.
- **The double-count check.** After each pushed month the connector reads the trial balance
  of the month from the software. The ledger is the only source of the sales and of the
  bank and card lines, so the sales and the balance of each bank and card account must be
  equal in both. If the software shows more sales, a register link also books sales. If a
  bank or card balance is different, the sync of the software also books that account. The
  Books page and the agent name the link and the difference.
- **The CSV route cannot check.** Pantry cannot read the software of the accountant. So the
  setup of the books and the first pack list the two links to turn off: the register link
  and the bank and card sync.
- **No customer data.** An entry holds totals. No name, email or card number leaves Pantry.
- **Xero is for shops outside Japan** (GST 10% in Australia, 15% in New Zealand, 9% in
  Singapore). Such a shop gets a chart of accounts and tax categories of its country.

### 7. Agent access (FND-09)

| Tool                       | Effect   | Capability                                        | Role            | What it does                                                                      |
| -------------------------- | -------- | ------------------------------------------------- | --------------- | --------------------------------------------------------------------------------- |
| `day_close_read`           | read     | `commerce.entity_plane.context` (as `sales_read`) | Operator and up | The summary and the exceptions of a day, or of the open days                      |
| `day_close_propose`        | proposal | `commerce.day_close.record` (new)                 | Operator and up | Stages the cash count and the close from a message ("52,300 in the drawer")       |
| `ledger_read`              | read     | `books.ledger.read` (new)                         | Admin and owner | Balances, the trial balance, the entries of an account or of a source, the drafts |
| `ledger_draft_propose`     | receipt  | `books.entry.propose` (new)                       | Operator and up | Stages a draft from a document, a bank line or a message                          |
| `ledger_entry_reverse`     | proposal | `books.entry.reverse` (new)                       | Admin and owner | Stages the reversal of an entry                                                   |
| `ledger_receipt_limit_set` | proposal | `books.settings.change` (new)                     | Admin and owner | Stages a new limit of D4 on a card                                                |
| `books_month_close`        | receipt  | `books.month.close` (new)                         | Admin and owner | Closes a month when its checks pass; else lists what fails                        |
| `books_month_export`       | read     | `books.ledger.read` (as `ledger_read`)            | Admin and owner | What the pack of a month holds. The file opens in the Portal only                 |

- The Books tools are the family `books` in `areas/books/server/agent-tools/`, at the end of
  the list in `registry.ts`. The new capabilities go into `capability-catalogue.ts`, and
  `node scripts/capability-policy-backfill-sql.mjs` runs before the release.
- A proposal is approved in the chat, not by a link. The agent acts through the person's
  own role checks.
- An operator stages a draft from a message in the Register chat ("I paid 1,200 for milk
  from the drawer"). The file of a receipt comes through **Add a receipt**, not through
  the chat.
- **Information flow.** Each new capability gets its place in `sinks.ts`
  (`pnpm lint:ifc-boundaries`). A push to an accounting provider is in
  `OTHER_SERVICE_CAPABILITIES`. The answer of `ledger_read` has a source label that only an
  admin and an owner may see, so no amount reaches a shared chat or a channel.
- A draft from an email carries the flow label of that message (FND-07), in its title, its
  preview and its errors. It stays a proposal.
- Amounts go to no Slack channel. The agent answers in the Portal chat or in the person's
  own direct message. The Daily brief lists only the exceptions and the waiting drafts.

### 8. Text and layers

- Each string is in English and Japanese (`defineMessages`). The Books page gets 帳簿 in
  `foundation/ui/page-names.ts`. An account has both names. The controls are `Select` with
  `items`, `SideDrawer` and `Button` with a `variant`.
- The commerce engine owns `shop_day_close` and the payout fees, and its spec changes in the
  same commit (`pnpm lint:commerce-spec`).
- The ledger engine owns the `ledger_*` tables, the country packs and the export writers.
  Books owns the binding row, the maps from Pantry events to entries, the page and the
  tools. After the new files, run `node scripts/check-layers.mjs --areas --write` and commit
  `scripts/layers.json`.
- The binding table gets its entry in the purge catalogue of Books
  (`areas/books/server/data/purge-entries.ts`). The purge erases the books in the engine
  first.
- The release of `pantry-ledger` is a step of its own in the deploy runbook, before the
  release of the Platform that calls it.

## Cost of each tenant

Prices from `docs/economics-costs.md`: $1.00 for each million row writes past the included
50M (an index adds about one write for each row); Queues $0.40 for each million operations;
R2 $0.015 for each GB-month. A row in the SQLite of a Durable Object has the same price as a
D1 row.

| Case, 30 days        | Writes                                                                                                                                                                                                  | Cost                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| An idle Organisation | None. No cron, no alarm, no poll. No event means no entry; fixed entries post only at a month close that a person runs                                                                                  | $0                               |
| An active café       | About 1,710 rows a month: 30 day closes (420), invoices (150), receipts (300), bank lines (300), payouts (120), stock (50), fixed and wages (30), document links (300). With indexes about 5,100 writes | < $0.01 a month                  |
| Documents            | 60 photos of 2 MB and 60 bills of 200 KB a month = 130 MB; about 16 GB after 10 years                                                                                                                   | < $0.25 a month in year 10       |
| Receipt reading      | 60 to 100 receipts with a small model                                                                                                                                                                   | ¥100 to ¥300 a month (AI budget) |

The books object has no alarm and no timer, and its first call writes nothing when the
books are current. It runs only while a request is open: about 300 requests a month for an
active café, which is far below $0.01. The queue of Books carries about 90 messages a month
for an active café (30 day closes, 60 emailed bills): about 270 operations, far below $0.01.
An idle shop sends none. Each write starts from an event: a day close, a
document, an upload, a month close or a
push. A freee refresh token that no push uses for 90 days expires, and the admin connects
again; nothing polls to keep it alive. Phases 2 and 8 run
`tests/e2e/idle-tenant-cost.test.ts`.

## Phases

Each phase ships alone and is useful alone.

1. **The ledger core.** The engine `services/ledger` with its contract, its client, its
   API spec and its boundary lint; the books object with the tables, the triggers and the
   unique indexes; the Japan pack with the chart templates, the sub-accounts and the tax
   categories; post and reverse, the periods, the erase route. In Pantry: the `books` area,
   the binding, the setup with the business year and the opening entry, the Books page with
   the trial balance and the account ledger, manual entries, `ledger_read` and
   `ledger_entry_reverse`. The rules of 1A: the migration runner, the reversal rules, the
   month machine with `close` only, the triggers of the chart, the pack version, the life of
   the books with its tombstone, the repeat answers and the export route.
2. **The day close.** The engine close and summary, the cash step with the drawer and the
   safe, the Register entry, the posting from the feed through the queue of Books with a
   draft on a failure and a retry when the engine does not answer, store
   credit, shipping and export lines, one rate, channel and day function,
   `day_close_read` and `day_close_propose`. The slices, in this order (13 December 2026):
   1. One rate, one channel and one day: `lineRate` moves into the commerce contract, so the
      receipt and the day summary give the same rate; the sales timeline counts a counter
      sale only for a `point_of_sale` channel, with marketplace and agent orders apart;
      `sales_read` and Sales today use the day of the shop's time zone.
   2. The engine close: `commerce.close-shop-day.v1`, `shop_day_close`, the window, the
      summary by rate, channel and tender, `day_already_closed`, `shop_hours_not_set` and
      the feed event `shop_day.closed`, with the commerce spec in the same commit.
   3. The Close the day sheet: the cash step and the summary step, the entry from the
      Register, `day_close_read` and `day_close_propose` (capability
      `commerce.day_close.record`, with its backfill).
   4. Books posts the day: the queue of Books with its dead-letter queue, the feed drain,
      the entries of a day (sales, refunds, the cash count, cash paid from the drawer,
      cash to the safe), a draft on a refusal, a retry when the engine does not answer,
      and the idle tenant journey. The days that the queue gave up on go to the month
      close of phase 7, which finds each closed day with no entry.
   5. Store credit and gift cards, shipping, export sales and duty, disputes, and a
      capture with no order.
      The proof `day-close.test.ts` grows with each slice.

   Built (13 December 2026, branch `plan-110-phase-2`, released the same day): slice 2, the part
   of slice 1 that moves `lineRate` into the commerce contract (`lineTaxRateBasisPoints`),
   and slice 4. The engine journey is
   `services/commerce/tests/shop-day-close-journey.test.ts`; the Books journey is
   `workers/platform/tests/e2e/books-day-close.test.ts`, in the CI group `books-*`.
   - The queue of Books is `EVENT_Q` with the message `books.day_close.v1`, so the
     release needs no new queue; its dead-letter queue is `pantry-event-dlq`.
   - A refund in the summary carries the tax of its refunded lines, so it takes back the
     tax of its receipt (積上げ). A draft line keeps the tax that its source gave
     (`taxAmount`), and the Books page sends it back while a person keeps the line's
     amount and category; an edit of a posted line keeps its tax too.
   - Shipping and duty post (slice 5 in part). Store credit spent posts to 前受金; a gift
     card sale and an expiry do not post yet.
   - Slice 3, server part (13 December 2026, same branch): the routes
     `GET …/bakes/shop-day` and `POST …/bakes/shop-day/close` (KIT-05) with the contract
     `ShopDayView` and `ShopDayCloseInput`; the first close takes the float that the
     drawer started with (`openingFloat` of `commerce.close-shop-day.v1`); a close
     refuses `shop_day_changed` when the expected cash moved since the read. The first
     shop of `books-day-close.test.ts` closes through these routes.
   - Slice 3, the sheet (13 December 2026, same branch): Close the day has
     three flat steps, Leftovers, Cash and Summary (KIT-05). The Bakes page and the
     heading of the Register open it. The demo shop answers the day from its sales.
   - Slice 3, the agent (13 December 2026, same branch): `shop_day_read`
     (capability `cafe.shop_day.read`) reads the day, and `shop_day_close_propose`
     (capability `cafe.shop_day.close`) stages the card `shop_day_close` with the
     person's count; the operator, admin or owner who asked confirms it, and the close
     runs through the port `shopDayClose` of the Kitchen contract (KIT-05). The second
     journey of `books-day-close.test.ts` proves it. The release runs
     `node scripts/capability-policy-backfill-sql.mjs` for the two capabilities first.
   - Slice 1, the rest (13 December 2026, same branch): slice 1 is whole.
     The engine's sales timeline takes `channels=1` and then counts the marketplace and
     the agent orders apart with `shopDayChannelOf`; the two fields are optional, so the
     engine and the Platform release in either order (COM spec §14). The route
     `commerce/sales-timeline` gives `timeZone`, the zone of the shop hours. Sales today,
     Busy hours and the line of each shop on the Organisations page count the day from
     midnight in that zone (PRT-01), and `sales_read` gives `ordersByChannel` with
     `counter`, `online`, `marketplace` and `agent` (one function, `ordersByChannel` of
     the control API). The zone clock of the Café contract moved to
     `@kiji-kinetics/contract-schema/time-zone`, and the Portal's day helpers to
     `foundation/ui/local-day.ts`. The journey is
     `workers/platform/tests/e2e/commerce-sales-shop-day.test.ts` (a shop in
     `Pacific/Auckland`, marketplace orders from the fixture; no test path makes an agent
     order). The rest (13 December 2026, branch `plan-110-phase-2-rest`): the order
     times (the Orders page) and the pickup queue (the order queue) take `channels=1` and
     then name a marketplace or agent order by the same rule (`orderChannelOf` of the
     commerce contract, one module for the four reads); the Portal names the four
     channels, and the product mix and the Money card of Today read on the shop's day
     (PRT-01). The journey `commerce-sales-shop-day.test.ts` reads the order times of the
     same day.
   - A source with a draft posts only through that draft (13 December 2026): the ledger
     answers `draft_exists` to a post of it, so a late delivery of a closed day does not
     post a row that waits for a person or that a person dismissed.
   - Slice 5 (13 December 2026, branch `plan-110-phase-2-slice5`, released the same day): export
     sales, disputes and captures with no order. The day summary gives `export` on each
     sales and charge row, the charge `foreign_tax`, `disputes` and `unplacedCaptures`
     (COM spec §21); engine schema 105 dates each dispute (`opened_at`, `resolved_at`).
     Books posts the entries of section 2 and waits with `dispute_lost` or
     `capture_placed`. The Close the day sheet names an export row "Online, export"
     (「通販・輸出」). The engine journey is
     `services/commerce/tests/shop-day-payments-journey.test.ts`; the third journey of
     `books-day-close.test.ts` posts the disputes and the captures of the KOMOJU café and
     waits for a lost one and one made by hand. No Platform kit has a shipping storefront,
     so the export is proven in the engine journey only. Shipping keeps the tax that
     the engine gives: a tax quote gives the shipping's tax to the lines, so the books no
     longer add a second 10% to such shipping. Gift card sales and expiries are not built:
     the engine defers the sale of a gift card (COM spec §17, owner 23 October 2026) and
     Pantry has no path to issue one; they come with the gift card sales work. Redemption
     and a refund to store credit already post. Limit: a refund of an export order has the
     rate of its foreign tax, so the day waits (`refund_rate` or `rate`).
   - Limits found in the build. A day that the shop never closed is in no entry; the
     month close of phase 7 must find such a day. A close after midnight takes the date
     of the new day. The first close starts from a float of 0, so the cash step of
     slice 3 asks for the float of the first day (built: `openingFloat`). That float
     must be in the opening entry of the books as 現金 (レジ): the day's entry moves the
     drawer from the opening float to the next float. Built: the first day that the books
     post compares the balance of 現金 (レジ) before it (the engine's 補助元帳,
     `read_account_ledger` with `subAccountCode`) with its opening float; a difference
     waits (`opening_float`) with a line for the person to place. A day is the first only
     when the shop has no close before it since the first month of the books (a Commerce
     read, for a day before which the books hold no day): a day closed before the books
     existed starts them, and the month close posts it.

3. **Purchases, payouts and stock.** The supplier T-number and the invoice state by date,
   invoices from the Inbox as documents (電子取引) that a person confirms, the lot cost
   through Kitchen, each payout entry type and the fees, disputes, the month-end stock. The
   open items (`ledger_clearing`) and the document versions, as migration steps.

   Built (13 December 2026, branch `plan-110-phase-3-invoices`, not released), slice 1:
   - The engine, migration step 6 `open_items`: the append-only `ledger_clearing` with
     the immutable triggers, the routes `link_clearing` (keyed, several links in one call,
     the refusals `clearing_line_not_found`, `clearing_lines_mismatch`,
     `clearing_entry_not_live`, `clearing_exceeds_line`, `clearing_key_conflict`) and
     `list_open_items` (the open amount is derived: the links whose two entries are both
     live). `ledger_document.replaces_document_id` with one replacement for each
     document (`document_already_replaced`). The export is `ledger.export.v4`: each entry
     carries its clearing links, each document `replacesDocumentId`. The proof is the
     fourth test of `services/ledger/tests/ledger-engine.test.ts`.
   - The supplier T-number: an optional attribute of the Supplier Directory, checked by
     its form only, shown and edited on the Suppliers page, read and written by the
     agent's supplier tools.
   - The supplier bill: who paid `on_account` with the supplier, in Add a receipt and in
     `ledger_draft_propose`; `POST …/books/bills` for a bill with no file. One entry:
     the purchase lines with the invoice state on the bill's date (one rule for bills,
     "No receipt" and the receipt read, `areas/books/server/invoice-state.ts`), and
     買掛金 with the sub-account `supplier-<id>`, the supplier's name and T-number. The
     confirm writes the invoice cost of the named lots through the port `booksBillLots`
     (Kitchen's `writeBillLotCosts`). A manual entry clears bill lines (`clears`);
     `ledger_read` view `open_items` and `GET …/books/open-items` list the open lines.
     The journey is `workers/platform/tests/e2e/books-supplier-bills.test.ts`.
   - The dates of 経過措置 in the pack were checked on 13 December 2026 against the NTA
     leaflet of the 令和8年度 reform (`invoice-review/pdf/0026004-099-01-1.pdf`): 80% to
     R8.9, 70% to R10.9, 50% to R12.9, 30% to R13.9, then 0%. The same reform limits the
     measure to ¥100M a year of purchases from one supplier with no T-number, from the
     tax periods that start on or after 1 October 2026; Books counts it since the
     rest of phase 3 (below).

   Built, slice 2 "Payouts and fees" (13 December 2026, branch
   `plan-110-phase-3-payouts`, not released): the commerce engine reads every entry of a
   Square payout once, page by page, and keeps a sum for each entry type (schema 106,
   `bank_payout_entry_type`); the contract `commerce.bank-payouts.v1` gives `entries` on
   each payout when the reader asks (`entries=1`), so the engine and the Platform release
   in either order (COM spec §12). Books posts each payout that arrived in a month as one
   entry (`server/payouts.ts`, source `payout`/`square:<payout id>`): 普通預金 the net,
   支払手数料 of Square the fees, 売掛金 of Square the charges less the refunds, and
   未収入金 a chargeback or a hold and its release. Square's fee sub-account carries
   `purchase_non_taxable` (no pack change: a sub-account has its own default). An entry
   type that Books does not know waits with `payout_type`; sums that do not add up wait
   with `balance`. An admin posts a month with **Post the payouts** on the Books page
   (`POST …/books/payouts`), or confirms the card of `books_payouts_post` (new
   capability `books.payouts.post`, with its backfill). The month close of phase 7 will
   call `postMonthPayouts`. The engine journey is the second journey of
   `services/commerce/tests/bank-payouts-journey.test.ts`; the Books journey is
   `workers/platform/tests/e2e/books-payouts.test.ts`. The 売掛金 line of a payout clears
   the open 売掛金 lines of the closed days up to its arrival, the oldest first, after
   each refund line of a day clears a sale line (`ledger_clearing` of slice 1). Limits:
   a payout that Square fails after it posted is not reversed; the day close moves a
   dispute that the engine knows to 未収入金, and the payout moves Square's chargeback
   hold there too, so when the engine records Square disputes (Square's payment
   notifications, not built) one of the two must stop. KOMOJU and GMO payouts are not read.

   Built, slice 3 (13 December 2026, branch `plan-110-phase-3-stock`, not released): the
   month-end stock (BKS-01, KIT-04). Kitchen's `readKitchenStockValue` replays the stock
   movements back from the stock now to the month end and gives each item at the last
   purchase cost; the waste list and the stock share one cost read
   (`areas/kitchen/server/stock-costs.ts`). Books' `postMonthStock` keeps the list as a
   document of the new kind `stock_list` and posts the steps `opening` (the first month
   of the business year), `take_out` and `closing` with the source `pantry.stock`; the
   amounts that come out are the balances of the stock accounts at the start of the
   month. Packaging and operating supplies are 貯蔵品 against 消耗品費, the account of the
   chart for supplies. It runs from `POST …/books/months/<month>/stock` and from **Post
   the month-end stock** on the Books page, for an ended month; the month close of
   phase 7 will call it. The pack has `stock-value.csv` from the kept list, and
   `ledger_read` has the view `stock`. The engine needs no migration step: the kind of a
   document is text, and only the contract list and the CSV labels change, so
   `pantry-ledger` deploys before the Platform. The journey is
   `workers/platform/tests/e2e/books-month-stock.test.ts`. No product route makes a
   discard or a sale in the past (the discard route stamps the time of its commit), so
   the journey's discard before the month end comes from the fixture
   `past_stock_movements`, and the delivery before it from the receipt route with the
   time of its paper. Limits: the cost of a lot or a standing price is the one that
   Kitchen knows at the post, since Kitchen keeps no cost history; an entry by hand to a
   stock account in a month stays until the take-out of the next month.

   Built, the rest of phase 3 (13 December 2026, branch `plan-110-phase-3-rest`, not
   released): bills from the Inbox, the read of a bill photo, Pay, and the ¥100M limit.
   - **Bills from the Inbox** (電子取引). The mailbox agent has the tool
     `stage_supplier_bill` (message and attachment ids). For a sender that the Inbox
     binds to a supplier, the Inbox reads the file live from Gmail and gives it to Books
     through the port `booksInboxBills` (`areas/books/contract/server/inbox-bills.ts`),
     which the Worker wires. Books keeps the file as a document of the kind `bill` and
     stages one row that waits, on account with the supplier; the source of the row is
     `inbox_bill` with the SHA-256 of the file (the place of the file until the fix of
     14 December 2026, when a set-aside bill came back in a new mail), so a second
     delivery or turn and the same file in another mail add no row. The row's date is
     Gmail's time of receipt, not the sender's `Date` header. A file over 10 MB, or one that is not a PDF or an
     image, stays out with the reason. The
     mailbox's content reaches the books only when the label of the mailbox lets the
     owner and the admins read it. A bill never posts by itself. The stage runs inside
     the turn that the mailbox already runs: no cron, alarm, poll or queue.
   - **The read of a bill photo.** Add a receipt with `on_account` and an image bill
     from the Inbox start the one-time read (the one-time read now also runs for the
     mailbox agent, with the accepted execution of its own assignment). The read fills
     the date and the lines; the supplier and its T-number stay those of the Supplier
     Directory, and the row waits for a person. An image bill of the Inbox gets the
     read only when the Organisation's model route has a review in
     `GMAIL_MODEL_REVIEWS`. A PDF waits for a person.
   - **Pay.** The Accounts sheet lists the bills to pay: the open amount of 買掛金 of
     each supplier and each open bill. **Pay** (one bill) and **Pay all** (a supplier)
     post one entry (`POST …/books/bills/pay`) from the drawer, the safe or a bank
     account, with the date and a transfer fee from a bank; its 買掛金 line clears each
     bill. A bank line of the payment matches the entry later (rule 1 of the statement
     match) and posts nothing; the journey proves it. The agent proposes the same
     payment on a card (`books_bill_pay`, new capability `books.bills.pay`, with its
     backfill).
   - **The ¥100M limit of 経過措置** (`purchaseLines` of `invoice-state.ts`): the
     purchases with 経過措置 from one seller (the counterparty) in the business year of
     the books count up to the row of the rule table for the tax period (¥1B from
     October 2024, ¥100M from October 2026); the part of a bill over it is 控除不可, and a
     line that crosses it splits. Fixes of the Gemini review (14 December 2026): the
     purchase's own source does not count (a repeat gave `source_conflict`), a return
     gives its yen back first, a non-taxable line gets no state, and each purchase path
     uses the same rule (the read, a confirmed receipt, "No receipt", a correction). A
     bill keeps the T-number of the Supplier Directory, never the one that it prints. A
     person corrects or clears a T-number on a confirm, an edit and a manual entry; the
     read checks that a T-number's earlier entries name the same shop, reads each list to
     its last page, waits when the engine fails, and keeps the rest of a read with a bad
     date or a long reason.
   - **A known supplier from an unknown sender** (14 December 2026, the second commit
     of the branch). For a sender with no link, the agent gives the supplier that the
     bill names (its T-number or its name; the agent sees no supplier id), and Books
     finds the one supplier of the Supplier Directory with that T-number, else that
     name (full-width forms, case and spaces do not count). The bill waits as a row of
     that supplier whose reason starts "The sender <address> is not linked to the
     supplier." (the page shows it in English or Japanese, and the read of a photo keeps
     it). The confirm of such a row needs the person's check of the supplier (a box on
     the row, `supplierChecked`); without it, Books answers `books_supplier_unchecked`
     and posts nothing. A bill that names no known supplier, or a name that two
     suppliers share, stages nothing, and the agent hears why. A sender whose
     verification cannot be read stages nothing.
   - The journey is `workers/platform/tests/e2e/books-purchases.test.ts`
     (`output/plan-110/purchases.json`). It holds proof item 3 except the payouts and
     the stock, which have their own journeys.
   - An open Costs page reads the lot cost of a confirmed bill at once (14 December
     2026): after the writes of the lots, Kitchen's Costs room sends one `changed`
     frame, and the page reads its costs again (KIT-04). The Books room and the Costs
     room send the frame through the same check of each socket's access
     (`RoomSockets.signal`), and both pages wait for more frames with `ChangedFrames`.
     `books-supplier-bills.test.ts` proves it.

   - Each post of a payout clears its days, and a repeat heals (14 December 2026): the
     row of a Square payout that a person confirms and a corrected payout entry clear
     their days too. Each **Post the payouts** and each month close first add the
     clearing links that a failed link call left out (`clearMonthPayouts` of
     `areas/books/server/paid-days.ts`); the key of a link call is its content, and with
     every link in place the run only reads.

   Left of phase 3: the read of a PDF bill (it waits for a file part in Pi or a
   renderer of PDF pages). The KOMOJU and GMO payouts are built in phase 7, part 2.

4. **The accountant pack.** The CSV module with the plain journal, the pack with its waste
   list, the archive download by month, the delete rule of ORG-01, `books_month_export`.
   The writers for freee, Money Forward and Yayoi are stopped by D6 of Plan 113, until a
   paying shop asks. Built (12 December 2026, released the same day); `stock-value.csv` came with
   the stock of phase 3, slice 3.
5. **Receipt photos and bills.** **Add a receipt**, the model read of images and PDF pages,
   the agent drafts, the auto-post limit for Portal receipts, who paid, "No receipt", the
   silent mark `copy` of the scanner rules, the Documents list with its search, the office
   rule template, `ledger_draft_propose`, and a receipt photo from Slack. Built early
   (11 December 2026, with the Books workbook): the draft machine of the engine
   (`ledger_draft`, migration step 2, `decision_stale`), the rows that wait on top of the
   journal, the document band, and **Add a receipt** on the Books page for an admin and the
   owner, which makes a row for the person to fill in. Slice 1 (11 December 2026, server
   only): migration step 3 (the counterparty of an entry, the pixel count of a photo), the
   mark `copy` derived from the pack's scanner rule, the document search (`list_documents`,
   the agent's `ledger_read` view `documents`), `revise_draft`, who paid on **Add a
   receipt**, the upload route for an operator, and "No receipt" (`POST …/books/no-receipt`).
   Phases 2 and 7 are not built, so a drawer payment credits 仮払金 with no day close to
   clear it yet, and "No receipt" has no bank or card line to match. Slice 2 (the page,
   after the UI polish): who paid and "No receipt" in the band of **Add a receipt**, the
   Documents sheet with its search, the original paper as a fact of a `copy` in the band,
   and **Add a receipt** on the Register (a slot that the Portal fills, so Café imports no
   Books file). Each cell of the Documents sheet has a `data-sheet-key` of its document and
   column, the cell key of Plan 111. Slice 3: `ledger_draft_propose` stages an expense from
   a person's words ("I paid 1,200 for milk from the drawer") as a row that waits, with the
   line of who paid; it posts nothing. Its effect is `receipt`, not `proposal`, so that the
   exit check reads the label of the turn: content that is private to one person stays out
   of the books, which every admin reads. The row is the proposal, and an admin confirms it
   on the Books page. The key of the call is the source of the row (`message`), so a call
   again adds nothing. Slice 4: a receipt photo or PDF that a member sends in Slack or in the
   Portal chat. Sous Chef reads the file in its turn and gives `receiptFile`; the books keep
   the file, and the file is the source of the row, as for **Add a receipt**. So the same
   photo again adds no row, a repeat after a confirm answers that the expense is in the
   books, and a file that is not a photo or a PDF stays out. Slice 6: the setting of the
   limit (D4) in the band of **Add a receipt** and on the agent's card
   (`ledger_receipt_limit_set`, capability `books.settings.change`), with the D1 patch
   `plan-110-receipt-post-limit-d1-patch.sql`. The office rule (13 December 2026,
   released the same day): the template, its adoption on the Documents sheet and on the agent's card,
   and the input period of 7 business days for a shop with no rule. Still in this phase:
   the read of a PDF (it waits for Pi). The model read needs a
   Session: each model call of Pantry runs in the Session of a Case, under its model route,
   its budget and its admission, and Pantry has no read of one file outside a Case. The
   owner chose the one-time read on 11 December 2026 (section 3 gives its parts). Slice 5
   builds it: after **Add a receipt** of a photo, the read fills the row, and the rule of
   D4 posts a receipt of a known counterparty under ¥10,000 when the member said who
   paid. The read uses the Organisation's chat model route; a smaller model for reads
   is later. The Case of a read has the origin `direct`, because a new origin needs a
   change of the D1 schema. Plan
   111: "No receipt", a receipt from the Register and a row that Sous Chef stages are writes
   of the Books that send its `changed` frame. Slice 7 (12 December 2026, released the same day): the
   checks of a receipt that posts by itself (section 3): the printed tax of each rate, the
   date in the last 60 days, no duplicate, the known shop by T-number first, and the reason
   of a row that waits in English and Japanese. The engine keeps the T-number of an entry
   and a row (migration step 5, `registrationNumber`, the list query `registrationNumber`,
   and `timeZone` in the books state); the export digest is now `ledger.export.v3`, because
   each entry has the new field. The Books page says when a month has more than 5,000
   entries (`entriesTruncated`). The proof is the extended
   `workers/platform/tests/e2e/books-receipt-read.test.ts`. The T-number check (owner,
   13 December 2026, after the real-model run posted five blurry receipts with a wrong or
   missing T-number): a read T-number that no earlier live entry has waits for a person,
   as `registration_digit` (the check digit of a corporate number fails),
   `registration_changed` (the shop's earlier entries have another one) or
   `registration_new`; a confirmed one is known from then on. A receipt with no T-number
   waits as `registration_missing` when the shop's earlier entries have one (owner, the same
   day: four of the five blurry posts had no T-number read). No call to the registry of
   the National Tax Agency (a later decision).
   **Review fixes (2026-12-11).** A review of phases 1 to 5 found nine faults, now fixed. An
   edit of an entry is one engine call (`correct_entry`): a refused replacement leaves the
   entry live, and its documents carry over. A `jp` sole proprietor's 事業主借 and 事業主貸
   open each business year at zero and close into 元入金. The month close moves 現金過不足
   to 雑収入 or 雑損失. Today and the end of a month use the shop's time zone, and the month
   of today is in the month list from its first day. The export chains its digest from the
   head, pages the documents, and refuses a page after a change (`export_stale`). The erase
   keeps its file count over its passes. The purge does not start for set-up books until
   the archive of phase 4. A setup that stopped before the engine shows the setup form
   again. On the page, the formula of a credit-normal closing balance, the keys of a
   Japanese input method in a cell, the caret keys inside a cell's text and full-width
   digits work.
6. **Fixed entries.** Contracts, loans and their schedules.

   Built (13 December 2026, branch `plan-110-phase-6-fixed`, not released):
   - The engine, migration step 7 `fixed_entries`: the tables `ledger_fixed_entry` and
     `ledger_fixed_entry_schedule`, the machine `ledger_fixed_entry` (`active`, then
     `ended` by `end`, owned by `src/fixed-entries.ts`), and triggers that refuse a change
     of the terms, of an ended fixed entry and of a schedule row, and each delete. The
     routes `add_fixed_entry` (keyed; an amount, or a schedule whose principal sums to
     the drop of its balance row by row, `fixed_entry_schedule_invalid`),
     `list_fixed_entries`, `end_fixed_entry` (from a month on; `fixed_entry_posted` when a
     live entry stays after the end) and `post_fixed_entries` (one entry for each fixed
     entry of a month that has ended, with the source `fixed_entry`/`<id>.<month>`; a loan
     splits into 借入金 and 支払利息 by the row of the month; a repeat writes nothing; a
     closed month refuses). The document kind `contract`. The export is
     `ledger.export.v5`: the head carries the fixed entries. The proof is the fifth test
     of `services/ledger/tests/ledger-engine.test.ts`.
   - Books: the routes of the fixed entries, the CSV of a bank's schedule
     (`@kiji-kinetics/std/csv` reads it), the list under the trial balance of the
     Accounts sheet with **Add a fixed entry** in a `SideDrawer` and **End**, **Post the
     fixed entries** in the month view, `ledger_read` view `fixed_entries` and the card
     of `books_fixed_entry_propose` (capability `books.settings.change`, no backfill).
     The approved design places the posts of the close on the Close sheet, which comes
     with phase 7; until then the list is on the Accounts sheet. The month close of
     phase 7 will call `postMonthFixedEntries`. The journey is
     `workers/platform/tests/e2e/books-fixed-entries.test.ts`.
   - Limits: each fixed entry is paid from 普通預金 (no card or 未払金 yet); the invoice
     state is the one of its first month, so a 少額特例 contract keeps it after
     30 September 2029; the agent's card takes no contract file; the end of a fixed entry
     is on the page and in the engine, not on a card.

7. **Bank, card and wages.** The statement upload with no line two times, the matching of
   one line to many entries, cards, cash to the bank, the receipt asks, the payroll CSV, the
   month close with its balance proof and the `closing` state, `books_month_close`. The
   month close posts each closed day with no entry, also a day that the queue gave up on.

   Built, part 1 (13 December 2026, branch `plan-110-phase-7-close`, not released): the
   month close with its checks, the Close sheet and `books_month_close`.
   - The engine, migration step 8 `month_close`: the columns
     `ledger_period.close_source_kinds` and `ledger_period.proof`. The routes
     `begin_close` (the month takes only the source kinds of its close, else
     `period_closing`), `finish_close` (the guard `balance_proved`: each figure of the
     proof equals the books, else `close_proof_mismatch`; the temporary accounts empty in
     the same transaction) and `stop_close`, and `read_period` with the balance of each
     account and sub-account at the month end. `close` stays for an app that runs no
     checks; the month pack journey uses it. The export is `ledger.export.v6`: each month
     carries its close kinds and its proof. The proof is the sixth test of
     `services/ledger/tests/ledger-engine.test.ts`.
   - Books: `server/month-close.ts` (`closeMonth`, `readMonthClose`), the routes
     `GET`/`POST …/books/months/<month>/close`, the Close sheet (the fourth sheet of the
     workbook), `books_month_close` (effect `receipt`, capability `books.month.close`,
     with its backfill) and the port `booksShopDays` (Commerce's `readMonthShopDays`).
     The checks run inside the lock on the plan of the entries, before any post, so a
     refused close posts nothing; a post that fails, and a finish that the engine refuses,
     stop the close with the posted entries kept (until 2026-12-14 a failed post left the
     month closing). The journey is `workers/platform/tests/e2e/books-month-close.test.ts`; the
     Commerce fixture pins a shop's clock (`pin_clock`) so that a journey can close a day
     of an ended month on the Close the day sheet.
   - Limits: the engine closes a shop day only at the time of its command, so the month
     close cannot close an ended day with no cash count: the check `days` fails and names
     the dates of the open day with sales, and the day's close then dates its sales in a
     later month. A row of a closed day that a person set aside is planned as a day to
     post; the post then writes nothing, and the proof stops the close if a figure
     differs. The agent's answer names the checks and no amount.

   Built, part 2 (13 December 2026, branch `plan-110-phase-7-statements`, not released):
   bank and card statements, the match of their lines, KOMOJU and GMO payouts, wages, and
   the checks `bank` and `cards`.
   - The engine, migration step 9 `statements`: the tables `ledger_statement_account`
     (the kind, a card's closing day and the column map of its file),
     `ledger_statement_line` (one row for each line, unique on its date, amount, text,
     balance and place among equal lines), `ledger_statement_import` and
     `ledger_statement_match` (a line to many entries), each immutable. A file that does
     not continue from the last balance is refused whole. The proof takes a `date` for a
     card's closing day. A revised draft may take documents. The export is
     `ledger.export.v7` with the lines and their matches; the seventh test of
     `services/ledger/tests/ledger-engine.test.ts` proves the lines kept once over
     overlapping files, a refused file, one line to many entries, and the same digest
     after a replay.
   - Books: `server/statement-files.ts` (the read of a CSV file in UTF-8 or Shift_JIS, the
     header among the first 15 rows, the known names, the payroll file),
     `server/statement-match.ts` (the rules of the match, in order),
     `server/statements.ts` (the accounts, the upload, the line state, the fee of a
     KOMOJU or GMO line, a receipt of a line, the agent's stage of a line's expense) and
     `server/payroll.ts` (one entry for each pay run). The Close sheet shows each account
     beside its check, the upload, the column map step, the lines with their state,
     the fee input, **Add a receipt** and **No receipt** on a line, and the payroll
     upload. The card choice is in the receipt band when the shop has more than one card.
     `ledger_read` has the views `statement` and `open_lines`, and `ledger_draft_propose`
     takes `statementLineId`; no new capability.
   - The Workers runtime: `TextDecoder` takes `shift_jis`, `sjis` and `windows-31j` with
     `fatal: true` (its encoding is `shift_jis`), and also `euc-jp` and `iso-2022-jp`.
     Books reads UTF-8 first, then Shift_JIS.
   - The receipt ask (built later on 13 December 2026, branch
     `plan-110-phase-7-ask`, not released): an admin chooses the holder of each card on
     the Close sheet. After an upload, Books (not a model) sends one question from Sous
     Chef for the lines of the file with no entry, one message for each person: the
     holder of a card in the app's direct message in Slack (else in the operations
     channel with a mention), the admins and the owner for a bank line or a card with
     no holder. The message names the account, each line, the answer (a photo, or "No
     receipt" with the payee and the purpose, with a mention of the app) and 控除不可
     with no receipt, except 少額特例 under ¥10,000, in the person's language. A mark
     for each line (`books_receipt_ask`, written once after the send) stops a second
     question. The send is the port `memberMessages`
     (`foundation/conversation/member-message.ts`) that the Slack surface implements
     with `chat:write`. The answer is an ordinary Sous Chef turn: `ledger_read` view
     `open_lines` (an operator gets only the lines asked of them) and
     `ledger_draft_propose` with `statementLineId`, now with the photo as the row's
     document; a confirmed row with no document takes 少額特例 or 控除不可. Each line
     that waits on the Close sheet says whom Sous Chef asked and when, or why nobody
     was asked. The Portal chat is not a channel of the ask: a chat turn starts only
     from the person. The journey is
     `workers/platform/tests/e2e/books-receipt-ask.test.ts`
     (`output/plan-110/receipt-ask.json`).
   - The journey is `workers/platform/tests/e2e/books-statements.test.ts`
     (`output/plan-110/statements.json`).
   - Gemini fixes (14 December 2026, branch `plan-110-fix-bank-payouts`): the fee and
     the cash rules come before the payment rules, and a payment needs a transfer or
     debit text or the payee's name, so an ATM withdrawal of a bill's amount is cash; a
     KOMOJU or GMO line with ご入金 waits for its fee. A card payment pays the cycle of the
     closing day of the month before it first (締め日, 支払日 in the next month), and the
     card check compares the cycle's charges. The same file again gives each line its
     row when an earlier match stopped. A line past 500 open lines takes its fee, its
     receipt and "No receipt" (the engine reads one open line by `lineId`), and the
     statement view reads a row past 500 by its id. The open items read page by page
     (`after`). A one-day file that lists the newest first is read oldest first, and an
     amount takes `+` and `.00` and refuses a lone parenthesis. The second journey of
     `books-statements.test.ts` writes `output/plan-110/statements-cycles.json`.
   - Two or more bank accounts (Gemini fix, 14 December 2026): the shop chooses the
     bank account of each provider's payouts (`books_payout_bank`, the Close sheet) and
     of each fixed entry (`bankSubAccountCode`); a payout with no choice waits with
     `bank`, and a fixed entry with none is refused, so each bank check holds. The
     clearing links of a payout are the app's, keyed by their content, so two people
     who heal one payout send one call. **Pay** pays a bill named twice once, reads the
     bills open today, and checks a repeat; a manual entry checks its `clears` before
     it posts. The journeys are `books-payouts`, `books-fixed-entries` and
     `books-purchases`.
   - Limits: The payouts post during a bank upload; a Commerce that does not
     answer leaves their lines to wait. A card file covers whole cycles: a cycle that starts in a
     file must have all its lines in it or in a kept file.
   - A KOMOJU or GMO payout line clears the 売掛金 of the provider's closed days on or
     before the line's date, the oldest first, with the same function as a Square payout
     (`clearPaidDays` of `areas/books/server/paid-days.ts`): a refund line of a day clears
     a sale line first, and the links go in batches (14 December 2026). The clearing runs
     in the one step after each post of a line's row, so the fee route and a confirm in
     the journal both clear. A link call that fails leaves the entry posted; the next
     **Post the payouts** or the month close adds the missing links. The proof is the
     KOMOJU café of `books-day-close.test.ts`, which has closed days of KOMOJU; the café
     of `books-statements.test.ts` closes no KOMOJU day.

8. **freee.** Stopped by D6 of Plan 113, until a paying shop asks. The provider and the D1
   patches for its name, the shared lease, the master map, the push of manual journals, the
   double-count check.
9. **Money Forward.** Stopped by D6 of Plan 113, until a paying shop asks. The same, with
   the API key route.
10. **Xero.** Stopped by D6 of Plan 113, until a paying shop asks. The same, with a chart
    for Australia, New Zealand or Singapore. Only after a paying shop outside Japan asks.

## Proof

Each journey is in `workers/platform/tests/e2e/` and writes its artifact to
`output/plan-110/`. A fake provider only records calls and answers them.

1. `ledger-core.test.ts`: an admin sets up the books with an opening entry and posts a
   manual entry; a second one that does not balance is refused. An `UPDATE` and a `DELETE`
   of a line fail on the trigger. A reversal posts, a second reversal is refused, and the
   corrected entry posts for the same source. The trial balance shows zero for the pair.
   Two entries share one document. An operator cannot read the ledger. The app token of one
   set of books opens no other. The purge of the Organisation erases the books and their
   files in the engine. A journey of the engine alone posts the same entries with a pack
   that is not Japan, and with no Pantry code.
2. `day-close.test.ts`: one day with a cash sale, a card sale (fake Square), a FeliCa sale
   refunded in cash, a PayPay order, a gift card sold and redeemed, cash paid from the
   drawer, waste and a sale after the close (the gift card sale waits for the gift card
   sales work; see phase 2). The operator closes with ¥500 too little cash.
   Assert the balanced entries for each rate and tender, the 課税売上返還 line of the refund,
   the 現金過不足 line, the cash to the safe, no waste entry, the late sale in the next
   day, one entry after two feed deliveries, and the same rate on the receipt. A day in a
   closed month gives a draft and the feed moves on. A ledger engine that fails two calls
   gets the day on the third, and the feed cursor does not wait. The agent stages a close
   from "52,300 in the drawer"; the operator approves in the chat; a viewer's agent is
   refused.
3. `books-purchases.test.ts`: a fake Gmail delivers an 8% and a 10% bill, a bill from a
   supplier with no T-number and a scanned bill with no text. Assert that each one waits
   for a person, also one that names a known supplier from an unknown sender. After the
   confirmation, assert the stored bytes (SHA-256), the purchase entries, their tax
   categories and invoice states, the lot cost, and the file after a run of the attachment
   collection. The payout with a refund and a fee is proven in `books-payouts.test.ts`, and
   the stock entries of two months of one business year in `books-month-stock.test.ts`.
   Built (14 December 2026): the dairy (no T-number, linked sender) sends a PDF at 10% and
   a photo at 8%; a sender with no link sends a scanned JPEG with no text that names the
   mill, a known supplier with no T-number; a third sender names no supplier of the shop.
   The read fills the two images, the scan's row names its unlinked sender, its confirm
   needs the check of the supplier, and it posts with 経過措置 at 70% (the step of its
   date). After the attachment collection runs past its grace period and deletes an
   unreachable object, each bill file reads with the same SHA-256.
4. `books-month-pack.test.ts`: a closed month with a refund on a later day. Assert that the
   journal CSV has one row for each line, that an entry of five lines keeps its five rows
   under one entry, and that its totals equal the trial balance; a memo that starts with
   `=` runs no formula; the document is the same bytes under its SHA-256; the waste list
   has a discard of the month with its standing cost, and no entry. An operator and a
   viewer get no pack, and the owner's agent names the pack and sends no file. The delete
   and the purge of day 30 wait until the owner answers after the archive; then the purge
   erases the books. The ZIP file is an artifact that `unzip -t` checks. Later, with
   phase 3: a second pack of the month has the same stock list after a price change. The
   checks of the product formats (the columns of each sample file, the row marks, an
   import into a freee and a Money Forward test company) wait with the writers (D6 of
   Plan 113).
5. `books-receipts.test.ts`: an operator adds a receipt of a known supplier under the limit,
   and it posts by itself; an unknown one waits; a photo older than the input period or
   with too few pixels posts its entry, and its document is a `copy`; a corrected draft
   keeps both versions. Cash from the drawer with "No receipt", a payee and a purpose posts
   its expense with 少額特例 under ¥10,000 and clears 仮払金. The Documents list finds a receipt by a date range and an amount range
   together. An owner cannot delete the archived Organisation before the archive download.
6. `books-month-close.test.ts`: a bank CSV with a payout, a rent line (fixed entry), one
   transfer for two invoices with its fee, a cash deposit, a card line with no receipt and
   a payroll file. A second upload of the same file adds no line. The close is refused
   until the bank balance and the safe count agree, then succeeds; a later entry goes to
   the next month. The receipt ask is `books-receipt-ask.test.ts`: Sous Chef asks the
   holder of the card in a Slack direct message and the admins in the operations channel
   one time, nothing more after a second or an overlapping file, and the holder's "No
   receipt" stages the line's expense, which posts with 少額特例 after the confirm.
7. `freee-books-push.test.ts` (stopped with phase 8 by D6 of Plan 113): OAuth with a company choice, the master map with one account
   that has no match, one manual journal for each entry, no second journal after a lost
   answer, one refresh for two parallel pushes, the double-count notice when the fake
   company has other sales, and when its bank sync books a payout a second time. Then
   `idle-tenant-cost.test.ts`. Phases 9 and 10 repeat it with their provider.

## Decisions for the owner

### D1 — Which accounting software

- **Recommendation:** the CSV pack first (phase 4), then the freee connector (phase 8).
  The CSV works with every accountant. freee has the most open API in Japan.
- **Cost:** the CSV needs no provider review and no token. The connector adds the OAuth
  flow and the lease; the API has no price.
- **Default:** CSV first, freee next. Phases 9 and 10 wait until a paying shop asks.
- **Changed on 12 December 2026:** D6 of Plan 113 stops the three product writers and the
  connectors of phases 8 to 10, until a paying shop asks. The pack keeps one plain journal
  CSV.

### D2 — The sales source in the books

- **Recommendation:** the ledger. Only it has the rate, the refunds, the cash count and the
  tender of each sale.
- **Cost:** the owner turns off two links in the accounting software, one time: the sales
  link of Square (and of any other register app), and the bank and card sync of each
  account in the books. The bank and card sync is off in each case, because Pantry always
  books the bank and card lines.
- **Decision** (owner, 12 December 2026): the ledger is the one sales source, with the
  register link off. The option "Sales come from my register app" is not built until a
  shop asks for it.

### D3 — A tax rate for each line (eat-in and takeaway)

- **Recommendation:** a plan of its own for the engine's tax adapter (engine spec, section
  22), after phase 2 and before the café opens in September 2027. A café that sells
  takeaway food at 8% and eat-in at 10% needs a rate for each line and an eat-in choice at
  the counter. Today the engine charges one rate for each counter. When the tax adapter is
  built, a counter sale is takeaway (8%) by default, and the cashier taps "eat-in" for 10%.
- **Cost:** engine work in checkout, the menu, the Register and the receipt. A refund must
  then store the rate of each amount that it returns, because a part refund of an order
  with two rates names no rate today. The ledger needs no change: each line already has
  its tax category. Until then, with one tax-included price, each takeaway sale booked at
  10% is tax that the shop overpays: ¥1M of takeaway food a month at 10% in place of 8% is
  about ¥17,000 a month (¥90,909 against ¥74,074 of tax).
- **Default:** the day close books the rate that the engine charged. The tax adapter plan
  starts after phase 2.

### D4 — The limit for a receipt that posts by itself

- **Recommendation:** under ¥10,000, with tax, and only for a receipt that a member of the
  shop adds in the Portal. It is the limit of the small-amount rule (少額特例) for purchases
  with no qualified invoice, for a shop with sales of ¥100M or less, until 30 September 2029. So a receipt under it carries little tax risk. A bill from an email always waits
  for a person, at each amount.
- **Cost:** a lower limit sends more receipts to a person; a higher one posts more without a
  look. A wrong entry is reversed in one step. Each emailed bill costs the person one
  confirmation, about 60 a month for a café.
- **Default:** ¥10,000. An admin can change it on the Books page (built in phase 5: never,
  under ¥5,000 or under ¥10,000; ¥10,000 is the highest).

## Not in this plan

| What                                                                              | Why                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bank API feeds                                                                    | In Japan an API link to a bank needs FSA registration as an 電子決済等代行業者 and a contract with each bank. Use the CSV upload, or later a licensed aggregator                                                                                                                                                                                         |
| Bank lines from the sync of freee as an input                                     | Owner decision, 11 December 2026: a shop with the freee connector turns off the bank and card sync. The public API reads a synced line (`wallet_txns`) but cannot mark it as handled or link it to a manual journal, so a rule or a person in freee can book it a second time. A hash cannot help: the two records have different fields and two writers |
| Tax returns and tax advice                                                        | 税理士法 Article 52 keeps them for licensed tax accountants. The agents prepare the books; tax decisions stay with the accountant                                                                                                                                                                                                                        |
| Payroll calculation                                                               | Pay, withholding and social insurance follow their own rules. Books takes the totals from a payroll CSV                                                                                                                                                                                                                                                  |
| Statutory outputs: financial statements, tax forms, e-filing, JIIMA certification | Each is a product of its own with legal review. The trial balance and the account ledger are working views, not statements                                                                                                                                                                                                                               |
| Depreciation                                                                      | The accountant books it at the year end                                                                                                                                                                                                                                                                                                                  |
| A T-number lookup in the register of the National Tax Agency                      | Phase 3 checks the form only                                                                                                                                                                                                                                                                                                                             |
| Receipt photos by WhatsApp                                                        | The WhatsApp webhook takes text only (INB-01). **Add a receipt** in the Portal is the route; a photo in Slack or the chat goes to `ledger_draft_propose`                                                                                                                                                                                                 |
| A ledger in more than one currency                                                | A ledger has the shop currency. A shop outside Japan gets a ledger in its own currency (phase 10)                                                                                                                                                                                                                                                        |
| A ledger engine in Rust                                                           | The work is storage and rules, not computation. The contract permits a later engine in a different language with no change in Pantry                                                                                                                                                                                                                     |
| A public product of the ledger engine                                             | No sign-up, no price and no page of its own. A second product can use the engine through its contract when it exists                                                                                                                                                                                                                                     |

A full accounting product gets a new review when 30 or more shops use the ledger.
