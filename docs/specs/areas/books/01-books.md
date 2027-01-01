# BKS-01 — Books: the ledger adapter of the shop

Books is the Pantry adapter of the ledger engine. The engine (`services/ledger`, the
Worker `pantry-ledger`) keeps double-entry books, and it knows no shop and no Pantry
record. Books binds one set of books to an Organisation and sets them up with the Japan
pack. It gives the Books page, **Add a receipt**, the one-time read of a receipt photo,
the month pack, the archive and the agent tools. An admin and the owner read and change
the books. An operator only adds a receipt. An entry never changes: a correction is a
reversal and a new entry. Pantry keeps no copy of an entry, no token and no status of
the books.

The API of the engine is [the ledger spec](../../../../services/ledger/docs/spec.md).
This spec links to it and does not repeat it.

## What it does

### The parts

| Part         | Where                                                                          | What it holds                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The engine   | `services/ledger` (`@kiji-kinetics/ledger-worker`), the Worker `pantry-ledger` | One SQLite Durable Object (`LedgerBooksDO`) for each set of books, and the files in the R2 bucket of the engine (`pantry-ledger-apac` in production)                                                                                                    |
| The contract | `@kiji-kinetics/ledger-contracts`, `@kiji-kinetics/ledger-client`              | The schemas of each route and record, the Japan chart template (`jpChartTemplate`), the date functions of the books' clock and the client                                                                                                               |
| The adapter  | `@kiji-kinetics/area-books` (`areas/books/server`, `areas/books/ui`)           | The setup, the entries, the receipts, the read, the month pack, the archive, the Books page and the agent tools                                                                                                                                         |
| Its contract | `@kiji-kinetics/area-books-contract` (`areas/books/contract`)                  | The wire of the page (`ui/books-view.ts`), the room protocol (`ui/books-room.ts`), the access to the engine (`server/ledger-access.ts`), the port of a card (`server/books-entries.ts`) and the port of a bill from the Inbox (`server/inbox-bills.ts`) |

- The Platform Worker reaches the engine only through the service binding `LEDGER`.
  `pnpm lint:runtime-boundary` keeps the engine free of Pantry packages.
  `pnpm lint:ledger-spec` keeps the route table of the engine spec equal to the contract.
- The owner chose one SQLite Durable Object for each set of books, not a D1 database for
  each shop. A Worker reaches a D1 database only through a binding of its config. D1 has
  no transaction with a read and a decision inside it.
- Books imports no file of another area. Kitchen's waste list reaches Books through the
  port `booksWasteList`, Kitchen's stock of a month end through the port
  `booksStockValue`, a confirmed card through the port `booksEntries`, the close of a
  shop day through the port `booksShopDayClose`, the closes before it through the port
  `booksShopDayCloses`, a supplier's bill from the Inbox through the port
  `booksInboxBills` and the payouts of a month through the
  port `booksBankPayouts` (Commerce reads the engine in
  `areas/commerce/server/books-reads.ts`).
  The queue consumer gives a closed day to Books through `booksDayCloseIntake` of the
  contract (`server/day-close-queue.ts`). The Worker wires each
  (`workers/platform/src/worker-ports.ts`).
- The Organisation area calls `server/ledger-access.ts` of the contract for the delete
  rule and the purge. The Portal surface mounts the Books page, the Register part and the
  part of the delete dialog (`surfaces/portal/ui/page-code.ts`). So Café and the
  Organisation area import no Books file.

### The binding

Books owns five regional D1 tables: `books_binding`, one row for each Organisation with
books (`server/data/books-binding.ts`); `books_card_holder` and `books_receipt_ask` of the
receipt ask (`server/data/receipt-asks.ts`, section "Bank and card statements");
`books_payout_bank`, the bank account that each payment provider pays into
(`server/data/payout-banks.ts`, section "Payouts"); and
`books_year_facts`, the facts of a business year that a person types for the tax returns,
as JSON (`server/data/year-facts.ts`; see "The year end").

| Column                                               | Meaning                                                                                                                       |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `organisation_id`                                    | The primary key                                                                                                               |
| `books_id`                                           | The books in the engine, `books_` and 32 hex digits; unique                                                                   |
| `created_at`, `created_by_user_id`                   | The first setup and its member                                                                                                |
| `receipt_post_limit`                                 | A receipt that a member adds posts by itself under this total, in yen and with tax. 0 to 10,000, default 10,000; 0 posts none |
| `archive_release`                                    | The owner's answer after the archive: `downloaded`, `kept_elsewhere` or null                                                  |
| `archive_released_at`, `archive_released_by_user_id` | When and who answered                                                                                                         |

- The books themselves are in the engine. D1 keeps no entry, no document and no state
  of the books.
- A second setup keeps the first `books_id` (`ON CONFLICT DO NOTHING`), so two setups
  at once share one set of books.
- The purge erases the row last (`server/data/purge-entries.ts`, order 1795), after the
  erase of the books in the engine, and the rows of the receipt ask before it (1793,
  1794).
- `books_card_holder`: the Organisation, the card's sub-account, the holder's user id,
  and when and by whom it was set. `books_receipt_ask`: the Organisation, the line, the
  member asked (null for the admins and the owner), the channel (`direct_message` or
  `operations`) and the time.

### Access

- The operator token `LEDGER_SERVICE_TOKEN`, a secret of both Workers, opens every route
  of all books. Books uses it only to provision books, to ask if books exist and to
  erase them (`ledgerOperator`).
- Pantry is the app `pantry` on each set of books. Its app installation token comes from
  the operator token, the books id and the Organisation id (`organisationLedger`). Pantry
  stores no token, and the token opens no other books.
- Without the operator token, or when the engine does not answer, a route answers
  `books_unavailable` (503). With no binding, a route answers `books_not_set_up` (409).
  Books gives the other refusals of the engine with their code; an engine 400 becomes 422.
- Only an admin and the owner read the books: on the page, through the routes and
  through the agent. An operator adds a receipt (`POST …/books/receipts`), and the answer
  is the row of the operator's own file. The archive is the owner's.

### The setup and the opening entry

- On an Organisation with no books, the Books page shows the setup form: the form of the
  business (company or sole proprietor), the first month of the business year (April by
  default), the first month of the books (12 months before now to 2 months after) and
  the tax method (`standard`, `simplified` or `exempt`). When the books start inside a
  business year, the form also asks when the business began: before that business year
  (the default), in one of its months before the books, or with the books. The answer
  goes to the engine as `businessStartMonth`; a business year then counts the months of
  the business, so an existing business gets the per-capita tax, the bands of the rates
  and the write-off of a whole year, and a return of the year starts at the start of the
  business year (`ledgerBusinessStart`), not at the first month of the books.
- The opening balances are lines of a grid, as in the journal. The grid starts with
  普通預金 and the capital account of the form: 資本金 for a company, 元入金 for a sole
  proprietor. It offers the asset, liability and equity accounts. The debits and the
  credits must be equal.
- A line of 普通預金 asks for the name of its bank. Each name becomes a bank of the
  books: the request lists the names in `banks`, in the order of the lines, and each
  line names its bank by the code `bank-1`, `bank-2`, … (`booksStatementSubAccountCode`).
  A line with no name names no bank. Two banks with one name are refused
  (`books_request_invalid`) before anything is written.
- `setUpBooks` (`server/books.ts`) writes the binding and provisions the books with the
  operator token. Then it sets them up with the app token: the `jp` pack, `JPY`, the
  banks as sub-accounts of 普通預金 (role `bank_account`) and the opening entry (開始残高).
  The engine adds the chart and the banks and posts the opening entry in one
  transaction, so a refused opening keeps nothing in the engine; a line that names a
  bank that the setup does not name is refused so. Then each bank becomes a bank
  account with statements (`setStatementAccount`), as a bank that an admin names later
  on the Close sheet, and the next bank that an admin names takes the next code.
- A setup that stopped after the binding and before the engine shows the setup form
  again: the app token opens nothing, and the operator token finds no books. The next
  setup goes on with the same books id. A second setup of books that are set up gets
  `books_already_set_up`.

### The chart

- The books use the `jp` pack of the engine and its clock (`Asia/Tokyo`). The chart of a
  company or a sole proprietor is `jpChartTemplate` of `ledger-contracts`, because Books
  posts to its codes. The engine spec gives the chart, the 13 tax categories and the 4
  invoice states.
- The template has the sub-accounts レジ (`drawer`) and 金庫 (`safe`) of 現金, and 店頭,
  通販 and 送料 of 売上高. Books adds three kinds of sub-account itself: the sub-account of a
  member who paid (see "Who paid"), the sub-account of a payment provider under 売掛金
  (see "The closed day of the shop"), and the sub-account of a payment provider under
  支払手数料 (see "Payouts"). One module (`server/providers.ts`) names a provider's
  sub-accounts for both.
- No Books route or page adds, renames or removes an account.

### Entries and months

- **A manual entry** (振替伝票) is a new row of the journal: a date, a memo, the T-number
  of the seller of a purchase when its paper has one (`registrationNumber`, `T` and 13
  digits), and two to 40 lines. The operation `ledger_entry.post` posts it (see "The
  operations of the postings"). The key of the call makes the source (`manual`), so a
  second send posts nothing, and the gate refuses a different request under the key
  (`idempotency_key_conflict`).
- **A reversal.** An admin selects a live entry, chooses **Reverse…** and gives a reason.
  The operation `ledger_entry.reverse` posts a new entry with each line on the other
  side, keyed by the call. A reversal cannot be reversed, and an entry has one reversal.
- **A correction.** An admin edits a live entry in the journal (a double-click or
  **Edit**) and chooses **Save changes** with a reason. The operation
  `ledger_entry.correct` sends one engine call, `correct_entry`: the reversal and the corrected entry that replaces it, in one
  transaction. A refused replacement (a closed month, unequal sides) leaves the entry
  live. The replacement keeps the source, the counterparty and the documents, and the
  T-number unless the person types another or clears a misread one (`registrationNumber`
  null). Each purchase line gets its invoice state again by the one rule
  (`purchaseLines`, below) with that T-number; the entry's own source does not count to
  the limit of 経過措置. The T-number field is beside the reason of the edit, and on a new
  entry and on a row that waits (not on a supplier's bill, which takes the Supplier
  Directory's); the page keeps the post off until the field is empty or `T` and 13 digits.
- **Status.** `ledgerEntryStatus` of the contract derives `live`, `reversal`, `reversed`
  or `replaced`. Books stores no status. The journal tags a reversal, a reversed entry
  and a corrected entry. It hides the reversed and replaced entries until the person
  turns on **Show reversed entries**.
- **The months.** The month switch lists the months of the engine (`list_periods`) and
  the month of today, once the books have begun. Today on the page is today on the clock
  of the books (`timeZone` of the view), not of the browser, as the engine dates a day.
  The page reads at most 5,000 entries
  of a month (10 pages of 500); `entriesTruncated` says that more exist, and the
  journal says so.
- **The month close.** An admin closes a month on the Close sheet or through
  the operation `books_month.close` (see "The month close" below). A closed month refuses each new
  entry (`period_closed`), and a closing month each entry that is not of its close
  (`period_closing`, "Wait a few minutes, then try again"). A close that stopped half
  way (its Worker stopped between its calls) holds the month for three minutes at most:
  then an entry of the month stops it and posts. The page shows the state of the month:
  open, open after its end, closing or closed.

### The Books page

The page `books` is in the Commerce part of the sidebar, as "Books" (帳簿). A person who
is not an admin or the owner sees only "Only an admin or the owner can see the books."

- **The workbook.** One month on the shared `SheetGrid`, with seven sheets: Journal,
  Accounts, Documents, Close, Assets, Year and Returns. The row of the page
  heading has the sheet tabs, a gear that opens the Settings dialog, and the two actions of
  every day, **Add a receipt** and **New entry**. One toolbar follows
  (`ui/features/books/sheet-tools.tsx`): the month switch (before, after, a `Select`)
  and the state of the month, then the tools of the sheet (the search of the journal
  with the filter of the reversed entries), then the next tax date
  (`ui/features/books/tax-dates.tsx`; a press shows each date in a dialog), the people
  of the room, undo, redo and back to default. The Year and Returns sheets are of a
  business year: a year switch replaces the month switch. The Documents sheet is
  not of one month and has no month switch; the Settings have no toolbar. The bar of a
  selected cell of the journal, with the actions of its entry, shows under the grid, so
  no row moves when a cell is selected. The Close sheet opens at the first month that
  can close, when the shown month has not ended. A short task with a clear end is a
  dialog in the middle of the window (`CenterDialog`): a new receipt, a payment of
  bills, a fixed entry and the next dates. The Books have no drawer. Undo, redo
  and back to default cover the typed changes that are not saved; back to default shows
  only while there is such a change. The work of the month end, **Post the payouts**, **Post the
  fixed entries**, **Post the month-end stock** and **Download the month**, is in the
  toolbar of the Close sheet.
- **Journal** (仕訳帳): each line of each entry of the month is a row, the newest entry
  on top, with the columns date, number, memo, account, tax, debit and credit. A new
  entry and an entry in edit are rows of the same grid. A search narrows the entries.
  The bar above the grid shows the selected cell and the actions of its entry: **Show
  the document**, **Edit** and **Reverse…**.
- **Rows that wait** (engine drafts) are rows on top of the journal, while no search
  runs, on the paper of the table: the tag **Waits**, the count on the tab of the journal
  and the bar under the row say that they wait. The bar says first what to check, then
  has the T-number, **Add a line** and the totals at its start, and **Not for the shop**
  and **Confirm** together at its end. The document opens from the clip in the memo
  cell. The grid of the journal takes the height of the window. A confirm and a
  set-aside carry the version of
  the row that the page showed; a row that changed since then gets `decision_stale`.
  The row of a receipt that Sous Chef read shows a sentence for each failed check, in
  English or Japanese.
- **Accounts:** the trial balance of the month (残高試算表), with the balance before
  the month, the debits, the credits and the balance after it. The bar shows the
  formula of a closing balance on the normal side of its account. An account opens its
  ledger of the month (総勘定元帳), with a running balance. Nobody types in this sheet.
  Under the trial balance, **Bills to pay** (支払う請求書) lists each supplier with its
  count of open bills and the open amount of 買掛金 (from the open items, `GET
…/books/open-items`), and each open bill with its date, memo, amount and open amount.
  **Pay** on a bill and **Pay all** on a supplier open a `CenterDialog`. **Pay all** takes
  the 20 oldest bills of the supplier (one payment's limit), counts and sums only those,
  and says how many stay open. The dialog has the date, where
  the money came from (the drawer, the safe or a bank account, with a `Select` when the
  shop has several) and a transfer fee from a bank (at most ¥1,000). **Record the
  payment** posts it (below). The demo shows the lists with no Pay.
- **Documents:** each document of the books, of every month. A search by a date range,
  an amount range and part of the counterparty works with each part alone or together
  (電子帳簿保存法, `list_documents` of the engine). The search waits 300 ms after the
  last key. It shows at most 500 documents, newest first, and says when more match.
  The columns: date, counterparty, kind, amount, file, arrival and the count of entries.
- **The document band** above the sheet shows a document: the picture or the PDF from a
  blob, the file name with the start of its SHA-256, the arrival and the count of
  entries that it proves. A `copy` shows "The paper receipt" as the original. For a row
  that waits, the band has **Confirm** and **Not for the shop**. For a supplier's bill,
  the band also lists the supplier's lots with no invoice cost: the person gives each
  lot that the bill pays for its part of the bill, and **Confirm** writes it.
- **Add a receipt** opens a dialog on each sheet: one file (a JPEG, PNG or WebP photo
  or a PDF, at most 10 MB, chosen or dropped), then who paid (**From the drawer**,
  **Shop card**, **I paid**, **Bill, pay later** with the choice of the supplier,
  optional), with the answer of the last receipt chosen (kept in the browser), and
  **I have no receipt**. The receipt takes a date in the month on the screen: today in
  the month of today, the last day of an earlier month, or the first day of a later
  month.
- **Settings**, behind the gear of the heading, has the rules of the books that stay
  until a person changes them. It is a centred dialog over the sheet that shows (owner,
  17 December 2026), with no drawer. **Receipts**: the receipt limit, the choice **Posts by
  itself**: **Never**, under ¥5,000 or under ¥10,000. A limit of another amount, which
  the agent set, shows as a fourth choice. Then the office rule of the receipt photos
  (below).
- **"Download the month"** downloads the month pack (`books-<month>.zip`) of a month that
  is not closed; a closed month has it on its Close sheet. The demo (`/demo`) has no
  download.
- **"Post the month-end stock"** (「月末の棚卸を記帳」) shows beside it for a month that
  has ended and is not closed. It posts the stock of the month (below), and the journal
  then shows the entries with a short note. A refusal shows under the line of the
  month. The demo has no such button.

### The room of the page

It is a room of presence only (FND-10; `server/actors/books-collaboration-rooms.ts`,
`contract/ui/books-room.ts`, `ui/features/books/books-presence.tsx`).

- One `PresenceRoom` of the kind `books` for each Organisation, in the Organisation
  actor. Only an admin and the owner get a socket (`…/books/socket`). The protocol is
  `books_room.v1`, with frames of at most 64 KiB. The room stores nothing and carries no
  amount, payee or memo.
- The selection is `{ sheet, cellKey, editing }`. `sheet` is the month and the sheet
  (`2026-12/journal`); on the Accounts sheet it also names the account of an open ledger
  (`2026-12/accounts/cash`), and on the Close sheet the bank account or card whose
  statement lines show (`2026-12/close/bank-1`), unless the text would pass 64
  characters. A jump to a person and a follow open that ledger or those lines. A journal
  cell key is `entry:<id>:<line>:<column>` or `draft:<id>:<line>:<column>`; a new entry
  has none. A document cell key is `<document id>:<column>`. On the Accounts sheet a key
  is `trial:<account>:<column>` in the trial balance,
  `ledger:<account>:<entry id>:<n>:<column>` in a ledger (`n` counts the lines of that
  entry in the ledger), `fixed:<id>:<column>` for a fixed entry, and in the bills to pay
  `bill-supplier:<sub-account>:<column>` for a supplier and
  `bill:<entry id>:<line>:<column>` for a bill. On the Close sheet a post is
  `close-post:<kind>:<n>:<column>` (`n` counts the posts of that kind), a balance of the
  proof is `close-proof:<account>:<sub-account>:<column>` and a statement line is
  `statement:<line id>:<column>`. On the Assets sheet a key is `asset:<id>:<column>`
  for an asset and `asset-purchase:<entry id>:<account>:<column>` for a purchase; on
  the Year sheet `year:balance-sheet:<line>:<column>`,
  `year:income-statement:<line>:<column>` and `year:equity:<account>:<column>`; on the
  Returns sheet `return:<form>:<n>:<column>` for the `n`th box of a form. A key carries
  no memo, amount or payee. `editing` is `entry:<id>`, `"new"`, `draft:<id>` for a
  waiting row that the person typed in, or null.
- Each other person's cell shows a mark, only on the same `sheet`: a key such as
  `trial:cash:closing` repeats in each month. An entry that another person edits shows
  "Aiko edits this entry": a warning, not a lock. A click on a waiting row edits
  nothing: the warning shows once the person types in it. A save that the engine
  refused because another person changed the row first names that person; the typed
  row stays. It is no lock, because a laptop that sleeps keeps its socket for up to 90 s
  and would stop the work of the others.
- A second person sees where another person edits, and not the numbers before the save
  (owner decision). Shared draft cells need a shared document and a second way to save,
  for two or three people at most.
- **Live data.** After each change that the engine accepts, the client of the books
  (`boundLedger`) tells the room the month: a post, and a new or dismissed row. A
  correction, a reversal, and a revised or confirmed row tell it with no month: each
  changes a second month or can move its date out of its month. The setup and a new
  limit tell it with no month; the same limit again tells nothing. The route, the
  agent tools, a confirmed card and the receipt read all give these signals. A page
  reads its month after a change of that month or of an earlier one, whose balances
  carry into it, and with no month. It waits 300 ms for more frames, then reads once.
  It also reads once after each reopen of its socket. An open ledger of an account
  reads again too.

### Receipts

- **Add a receipt** (`POST …/books/receipts`, multipart: `file`, `bookDate`, optional
  `paidBy`) needs an operator or higher. The file becomes a document of the books: a PDF
  is a `bill`, a photo a `receipt_photo`. A row waits in the journal of its date, with
  the document as its source (`receipt`/document id). The same file with the same
  request answers the same row; with another request it gets `receipt_already_added`
  (409). A file over 10 MB or of another type gets `books_receipt_invalid` (422).
- **The Register** shows **Add a receipt** in its heading
  (`ui/features/books/register-receipt.tsx`): a `CenterDialog` with who paid (the drawer
  by default) and the file, dated today. The receipt waits in the Books for an admin.
- **Who paid** names the credit line of the row:

| Who paid               | Credit line                                                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The drawer             | 仮払金 (`suspense_payments`)                                                                                                                                                                                     |
| A card of the shop     | 未払金 (`other_payables`), with the card that the person names (`cardCode`), else its card sub-account when exactly one has the role `card`, else none. The page asks for the card when the shop has two or more |
| I paid: the owner      | 役員借入金 (`officer_loans`) for a company, 事業主借 (`owner_contributions`) for a sole proprietor                                                                                                               |
| I paid: another member | 未払金 with the sub-account `member-<user id>` (role `person`), which the member's first payment adds                                                                                                            |
| Bill, pay later        | 買掛金 (`accounts_payable`) with the sub-account `supplier-<supplier id>` (role `supplier`), which the first bill adds                                                                                           |
| Not given              | No account on the credit line; the person fills it in                                                                                                                                                            |

- A missing account of the chart gets `books_account_missing` (409). An admin adds a
  card on the Close sheet (section "Bank and card statements"); a card that the shop
  does not have gets `books_card_unknown` (422). When the shop has more than one card,
  the band of **Add a receipt** and "No receipt" show a `Select` of the cards.

### Supplier bills

- **A bill on account** (`paidBy` `on_account` with `supplierId`, `server/bills.ts`) is
  a purchase that the shop pays later. The supplier is one of the Supplier Directory,
  which Books reads through the port `booksSuppliers` (the Worker wires Kitchen's read):
  its name, and its T-number (`invoiceRegistrationNumber`, `T` and 13 digits) when it has
  one. An unknown supplier gets `books_supplier_not_found` (404).
- A bill with a file is a row of **Add a receipt**: its credit line is 買掛金 of the
  supplier, and the row keeps the supplier's name as its counterparty and the T-number as
  its `registrationNumber`. A photo of a bill gets the one-time read (below), which fills
  the date and a line for each tax rate; the supplier and its T-number stay those of
  the Supplier Directory, and a bill never posts by itself. A T-number that the bill
  prints never gives the bill its credit: the confirm reads the supplier of the bill's
  credit line from the Supplier Directory again and posts with its T-number, or with
  none (a confirm that sends a T-number for a bill gets `books_request_invalid`). A
  printed T-number that the directory does not have shows the person
  `registration_supplier`; the person changes the supplier in the directory. A PDF waits for a person,
  who fills in a line for each tax rate (仕入高, or 貯蔵品 or 消耗品費) and confirms it.
  A bill with no file (the paper is the original) posts at once (the operation
  `books_bill.post`, admin, source `bill`).
- **A bill from the Inbox** (電子取引, `server/inbox-bills.ts`). When the mailbox agent
  reads a mail from a sender that the Inbox binds to a supplier (the sender link of
  INB-01), it calls `stage_supplier_bill` with the message and the attachment of each
  bill or invoice. The Inbox reads the file live from Gmail and gives it to Books
  through the port `booksInboxBills` of the contract (`contract/server/inbox-bills.ts`),
  which the Worker wires. Books keeps the file as a document of the kind `bill` and
  stages one row that waits, on account with the supplier, dated on the day that Gmail
  received the mail (`internalDate`, on the clock of the books; the sender's `Date`
  header does not count). The source of the row is `inbox_bill` with the SHA-256 of the
  file, so a second delivery, a second turn and the same file in another mail add no
  row: the answer is that the row waits, or that the bill is in the books, or that a
  person set it aside. A file that an entry of another source proves adds no row
  either. A file over 10 MB, or one that is not a PDF or a
  JPEG, PNG or WebP image, stays out, and the agent hears why. For a sender with no
  link, the agent gives the supplier that the bill names (its T-number or its name),
  and Books finds the one supplier of the Supplier Directory with that T-number, else
  that name (full-width forms, case and spaces do not count). The row is that
  supplier's, and its reason starts with "The sender <address> is not linked to the
  supplier." (`unlinkedSenderReason` of `contract/ui/books-view.ts`); the read keeps
  this clause, and the page shows it in English or Japanese. The confirm of such a row
  needs the person's check of the supplier (a box on the row and in the band of its
  document, `supplierChecked` of the confirm); without it, the answer is `books_supplier_unchecked` (409) and nothing
  posts. A bill that names no known supplier, or a name that two suppliers share,
  stages nothing, and the agent hears that a person can add the bill or link the
  sender. A photo gets the
  one-time read when an owner or admin accepted the terms of the Organisation's present
  model for mail (INB-01), as the mailbox agent of the mailbox; else the row waits with
  no read. A PDF always waits for a person: the read of PDF pages waits for Pi. A
  person confirms each bill on the Books page.
- **The invoice state** of each taxable purchase line and each return of one comes
  from one rule (`purchaseLines` of `server/invoice-state.ts`), on the purchase's date,
  with the dates of the pack (`creditSteps`): `qualified` (適格) with a T-number; else
  `small_amount` (少額特例) under ¥10,000 with tax for the taxable purchases of the whole
  bill or receipt, while the pack's date lasts (30 September 2029); else `transitional`
  (経過措置: 80% to 30 September 2026, 70% to 30 September 2028, 50% to 30 September
  2030, 30% to 30 September 2031); else `no_credit`. A non-taxable purchase
  (`purchase_non_taxable`, 0%) has no input tax, so it gets no state. Each path that
  posts a purchase uses the rule: a bill, its confirm, a receipt that the read posts or
  a person confirms, an expense that Sous Chef staged from a message, the row of a bank
  or card line, "No receipt" and a correction. "No receipt" has no paper, so it never
  takes 経過措置. A row of a closed day or a payout keeps its lines.
- **少額特例 and the sales of the base period** (`smallAmountOpen` of
  `invoice-state.ts`). The law opens 少額特例 to a shop whose taxable sales with no tax
  of the base period (the business year two years before) are ¥100M or less, or of the
  specified period (the first six months of the year before) ¥50M or less (rows
  `consumption.invoice.small_amount.*`). By the owner's tax rule (the best outcome that
  can be checked), Books closes it only when its own books prove both: each month of
  both periods is in the books, and both sums are over their limits. Else it stays
  open, as for each shop whose books start later. The sums count the sales at a rate
  less their returns, with the tax taken out, and the export sales. A purchase reads
  them only when 少額特例 would apply (no T-number, under ¥10,000), and the consumption
  tax return reads them once for a line with no state.
- **The yearly limit of 経過措置** (inside `purchaseLines` of `invoice-state.ts`). In a
  tax period that the rule table covers, the purchases with 経過措置 from one seller
  count up to a limit with tax: ¥1,000,000,000 for the periods that start from 1
  October 2024, ¥100,000,000 for the periods that start from 1 October 2026 (the
  rows `consumption.invoice.transition.supplier_yearly_limit` of
  `tax-rules-jp-2026.ts`). The tax period is the business year of the books
  (`businessYearStartMonth`); the seller is the counterparty of the entries; only live
  entries count, each list to its last page, debits less returns. The entries of the
  purchase's own source do not count, so a repeat of a bill or of its confirm, and a
  correction, give the same lines. A return of the purchase (a credit line of 経過措置)
  gives its yen back to the limit first. The part of a purchase over the limit gets
  `no_credit`, so a debit line that crosses the limit becomes two lines with the same
  account and tax category. Each path above reads the count when a line takes 経過措置;
  a purchase with no line of 経過措置 reads nothing. A fixed entry keeps the state of its
  contract (the engine posts it each month), and a line can have no state (an older
  entry): so the consumption tax return applies the same limit again, by seller, in
  book order, with the returns of the seller giving their yen back first. A bill that
  its post split already stays within it.
- **The lots.** A confirm of a bill (and a bill with no file) can name the lots of the
  supplier's items with no invoice cost, each with its part of the bill (`lots`). After
  the entry posts, Books writes each lot's invoice cost through the port `booksBillLots`
  (Kitchen's `writeBillLotCosts`): the lot's received quantity in its base unit, the
  part of the bill, the supplier, and the entry as the reference. Costs & margins then
  uses the cost: after the writes of one confirm, Kitchen's Costs room sends one
  `changed` frame, and each open Costs page reads its costs again (KIT-04). A refusal (`books_lot_not_open`, `books_lot_cost_changed`) leaves the
  entry posted; the same confirm again writes the lots. `GET …/books/suppliers` lists
  each supplier with its sub-account and its open lots. A lot is the supplier's when
  the supply cost terms of its item name the supplier.
- **Open items.** A manual entry can name the lines that it clears (`clears`: an entry,
  a line and an amount), such as the 買掛金 of a bill that it pays. Books links each one
  to the line of the payment on the same account and sub-account (`link_clearing` of
  the engine, keyed `entry:<request key>`). The checks come before the post, so a refusal
  posts nothing: a cleared line with no such line gets `books_clearing_line_missing`
  (422), and a line that is not open today for the amount of its clears gets
  `books_bill_not_open` (409). A repeat of the request answers its entry and adds a link
  that the first call could not add. `GET …/books/open-items` and `ledger_read` view
  `open_items` give the lines that are still open, 買掛金 by default: a part payment
  leaves the rest open, and the reversal of a payment opens its bills again.
- **Pay** (the operation `books_bill.pay`, admin, `payBills` of
  `bills.ts`) pays open bills of one supplier in full: at most 20 bills, from the
  drawer (現金 `drawer`), the safe (現金 `safe`) or a bank account (普通預金 and its
  sub-account; none names the shop's one account), with the date and a transfer fee
  (振込手数料, only from a bank, at most ¥1,000). It posts one manual entry keyed
  by the call: 買掛金 of the supplier for the bills, 支払手数料 for the fee, and
  the account of the money for the total; its 買掛金 line clears each bill, so the open
  amount goes to 0. A bill that the request names twice is paid once. A bill must be open
  today (a later payment counts, so a back-dated second payment of a paid bill is
  refused) and booked on or before the payment; a bill that is paid already, or that is
  not the supplier's, gets `books_bill_not_open` (409) and nothing posts. A repeat of the
  key answers its entry when it is the same payment, else `source_conflict` (409), and
  links the bills again when the first call posted but did not link. The statement match of a bank line (rule 1 below) then
  finds this entry by its 普通預金 line, links the line to it and posts nothing again;
  the supplier payment rule of the statement match builds its lines with the same
  function (`billPaymentLines`). The agent asks for the same operation, and
  the books calculate the total of its card; `bills` null names each open bill of the
  supplier.
- The old rows of `bakery_lot_invoice_cost` stay in Kitchen. Books copies none of them
  into the books.
- **"No receipt"** (the operation `no_receipt_expense.post`, admin) posts an
  expense with no document: the date, the payee as the counterparty, the purpose as the
  memo, the amount with tax, the account (the page offers the expense accounts, first
  消耗品費) and who paid. A purchase line takes `small_amount` (少額特例) under ¥10,000
  with tax, else `no_credit` (控除不可). The key of the call makes the source (`no_receipt`). The page
  never warns about tax.
- **The mark `copy`** comes from the engine (the scanner rule of the pack: the pixels
  and the input period). It never stops a post. The band shows it as a fact.
- **The office rule** (事務処理規程, the operation `ledger_office_rule.adopt`, admin) is a group of the
  Settings dialog, with one line about it on the Documents sheet. With no rule, a receipt
  photo has about 7 business days after its date (施行規則 2(6)(i)(イ)); the line says so
  and offers **Adopt a rule in Settings**. The form in place asks for the business name, the person who checks each photo
  (管理責任者) and the person who takes the photos (作業担当者), and shows the Japanese
  text that the books keep (`booksOfficeRuleText` of `contract/ui/office-rule.ts`, cut
  from the NTA sample rule). Books keeps the text as a document of the kind
  `office_rule` (`server/office-rule.ts`). From its first day, each new receipt has the
  business cycle (about 2 months) and then about 7 business days (ロ, NTA Q&A Q53); the
  rule does not reach back. **Change the names** keeps a new version, with the day of
  the change in the text; the first day stays, and the same names again keep nothing.
  A card that is confirmed again after a lost answer finds the version of its first
  confirmation by the text of that day, and keeps no second one.
  **Show the rule** opens the version now in the band; each version is a row of the
  sheet.
- **A receipt in the chat or Slack.** A member sends a photo or a PDF in the Portal
  chat or in Slack. Sous Chef reads the file in its own turn and calls
  `ledger_draft_propose` with `receiptFile`. The books keep the file as the document of
  the row that waits. This row has no one-time read and never posts by itself.

### The closed day of the shop

The commerce engine closes a day of the shop (`commerce.close-shop-day.v1`, COM-01): the
window, the summary of the sales, the tenders, the refunds, the disputes, the captures
with no order and the exceptions, and the cash count. The feed drain puts the close id on `EVENT_Q` (`books.day_close.v1`, COM-03),
and the queue consumer gives it to Books (`server/day-close.ts`).

- **One entry for each day.** Books reads the close through the port and posts one entry
  on the business date, with the source `pantry.day_close`/close id and the actor
  `app`/`books.day_close`. A second delivery posts nothing. The memo is `日計 <date>`.
- **The lines:**

| Lines                     | Debit                                                                                                                        | Credit                                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tenders                   | 現金 (レジ) for cash; 売掛金 with the sub-account of the provider or `bank_transfer`; 前受金 for a gift card or store credit |                                                                                                                                                                                               |
| Sales                     |                                                                                                                              | 売上高 with the sub-account of the channel, `sales_10` or `sales_8_reduced`, with the tax that the engine gave (the sum of the tax of each receipt, 積上げ); an export sale at `sales_export` |
| Charges                   |                                                                                                                              | Shipping: 売上高 (送料) at `sales_10` with the tax that the engine gave, or at `sales_export` for an export; duty and the foreign tax of an export (memo 外国の税): 預り金                    |
| A dispute opens           | 未収入金                                                                                                                     | 売掛金 of the provider                                                                                                                                                                        |
| A dispute is won          | 売掛金 of the provider                                                                                                       | 未収入金                                                                                                                                                                                      |
| A dispute is lost         | A line with no account: the person chooses the account of the loss                                                           | 未収入金                                                                                                                                                                                      |
| A capture with no order   | 売掛金 of the provider                                                                                                       | 預り金                                                                                                                                                                                        |
| Its refund                | 預り金                                                                                                                       | 売掛金 of the provider                                                                                                                                                                        |
| Its order made by hand    | 預り金                                                                                                                       | A line with no account: the person places the money                                                                                                                                           |
| Refunds                   | 売上高 at `sales_return_10` or `sales_return_8_reduced` (the tax rounded down by line)                                       | The tender of the refund                                                                                                                                                                      |
| Cash count                | 現金過不足 (short) or 現金 (レジ) (over)                                                                                     | The other one                                                                                                                                                                                 |
| Cash paid from the drawer | 仮払金                                                                                                                       | 現金 (レジ)                                                                                                                                                                                   |
| Cash to the safe          | 現金 (金庫): the counted cash less the next float                                                                            | 現金 (レジ); the other way when the float is above the count                                                                                                                                  |

- **Sub-accounts.** A payment provider gets a sub-account of 売掛金 (role
  `payment_provider`) on its first day: `square` for the Square reader, Point of Sale and
  online payments, `stripe`, `komoju`, `gmo_pg`, `gmo_stera`; a bank transfer
  `bank_transfer`. A sale of the channel `marketplace` or `agent` adds that channel to
  売上高. The payout of a provider clears its 売掛金 (see "Payouts").
- **Export sales (輸出免税).** The engine marks a sale and a charge of an order that ships
  out of Japan with `export`. Its lines and its shipping have no consumption tax, and
  the order's foreign tax (Singapore or Australian GST, …) is the charge `foreign_tax`,
  which the shop holds for the other country. A sale at 0% that is not an export still
  waits (`rate`). A refund of an export order has the rate of its foreign tax, so it
  waits (`refund_rate` or `rate`); the person chooses its account.
- **Disputes and money with no order.** A dispute row and a row of a capture with no
  order name the provider of the money. The money of an open dispute waits in 未収入金
  until the card network decides; money that no order holds is owed to the buyer (預り金)
  until staff refund it or make its order by hand. An order made by hand is a new order
  of the shop with its own payment, and the engine keeps no link from it to the capture:
  if staff take its payment again (cash or a bank transfer), that order posts its own
  sale and tender. So Books cannot know where the money goes, and the person places it.
- **The first day in the books.** The entry of a day moves 現金 (レジ) from the float
  that the day started with to the next float. So the first day in the books reads the
  balance of 現金 (レジ) at the end of the day before it, through the 補助元帳 of the
  engine (`read_account_ledger` with `subAccountCode=drawer`), and compares it with the
  day's `openingFloat`. A day is the first when no day close is posted or waits, and the
  shop has no close before it since the first month of the books (Commerce, through the
  port `booksShopDayCloses`). A close before it that the books do not hold, such as a day
  that the shop closed before the books existed, makes it a later day; the month close
  posts that earlier day. The opening
  entry of the books holds the float as 現金 (レジ). When it does not, the day waits
  (`opening_float`) with a line of the difference against 現金 (レジ) (memo 開始時の釣銭)
  whose other account the person chooses: where the float came from (the safe, the bank,
  the owner) or where the money went. A later day starts from the next float of the day
  before and is not compared. A late delivery of a day whose entry is in the books
  answers `posted` at once. The check reads the ledger engine twice for a day after a day
  in the books; before the first day in the books it also reads the rows, the closes of
  Commerce and the 補助元帳. It writes nothing.
- **Gift cards.** Store credit and a gift card that pays posts to 前受金, and a refund to
  store credit too. The sale of a gift card and the expiry of its balance post nothing:
  Pantry has no path to sell or issue a gift card (COM spec §17, owner 23 October 2026),
  and they come with the work of gift card sales.
- **A row that waits.** Books never refuses a delivery. When it cannot post the day
  itself, it makes a row with all the lines and the reason `Pantry did not post the
closed day. Check: <codes>.` The codes: `rate` (a sale that is not at 8% or 10%),
  `refund_rate`, `charge` (a service fee, a tip or a rounding), `capture_time`,
  `payment_kind`, `paid_across_days`, `order_totals` (the exceptions of the engine,
  whose orders are not in the lines), `currency` (also a dispute or a capture in
  another currency), `dispute_lost` (a lost chargeback: "A chargeback was lost. Choose the
  account of the loss."), `capture_placed` (a capture with no order whose order staff
  made by hand: "A payment with no order became an order by hand. Choose where its money
  goes."), `opening_float` (the first day in the books: "The float at the start of the
  day is not the 現金 (レジ) of the books. Choose the account of the difference."),
  `balance`, `month_closed` and `posting`. A dispute or a capture with no known
  provider gives `payment_kind`. A line that Books cannot place has no account. The page shows each code in
  the person's language. A sales line of the row keeps its tax (`taxAmount` of a draft
  line), and the page sends it back while the person keeps the line's amount and
  category; an edit of a posted line keeps its tax the same way.
- **A retry.** A call that the ledger engine or the commerce engine does not answer
  retries the queue message (5 times, 30 seconds apart), then the message goes to the
  dead-letter queue `pantry-event-dlq`. A shop with no books, a close that the engine
  does not have, and a day before the first month of the books (the opening balances
  hold it) post nothing and are done, not retried. A day with a row posts only through the row: the ledger
  answers `draft_exists` to a post of its source, so a late delivery does not post a day
  that waits for a person or that a person dismissed.

### Payouts

The commerce engine reads every entry of a Square payout once and keeps a sum for each
entry type (COM spec §12, schema 106); Books posts each payout that arrived in a month
(`server/payouts.ts`). KOMOJU and GMO payouts are not read by the engine: their bank
line posts with the fee of the provider's statement (section "Statements"), and it clears
the days that it pays as a Square payout does.

- **Where it runs.** An admin chooses **Post the payouts** (「入金を記帳」) in the
  toolbar of the Close sheet of the Books page (the operation `books_payouts.post` with the
  month; not in the demo), or answers the card of that operation in a chat. The month close calls the
  same function, `postMonthPayouts`. Books reads the payouts of the month
  through the port `booksBankPayouts` (`entries=1`). The answer counts each payout that
  arrived: `posted` now, `waiting` as a row, `inBooks` already (posted, or a row that a
  person decided), and `unread`: the engine reads the entries of 32 payouts in one read,
  so a post again reads the rest. A payout that is on its way, failed or of no money
  posts nothing.
- **One entry for each payout.** The book date is the arrival day, the source
  `payout`/`<provider>:<payout id>` (so a second post writes nothing), the actor the
  person who posted or confirmed the card, and the memo `Square 入金 <date>`.

| Line                       | Debit                                                             | Credit                                |
| -------------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| 普通預金                   | The net that reached the bank                                     | The net of a payout below zero        |
| 支払手数料 of the provider | The fee of each entry, and the whole of a `fee` entry             | A fee that the provider gave back     |
| 売掛金 of the provider     | A payout whose refunds are above its charges                      | The charges less the refunds (gross)  |
| 未収入金                   | A chargeback (`dispute`) or a `hold` that the provider took       | Its release                           |
| A line with no account     | Each entry type that Books does not know (its net, the other way) | The same, for a type that added money |

- **The bank.** 普通預金 takes the bank account that the shop chose for the provider
  (`books_payout_bank`; **Payouts of Square reach** on the Close sheet, shown with two or
  more bank accounts, the operation `payout_bank.set` with `subAccountCode` or
  null), else the one sub-account of the role `bank_account` that the books have, else
  none. With two or more bank accounts and no choice, the payout waits with `bank`, so
  that the bank check of each account holds. The same choice again writes nothing.
- **The fee sub-account.** A provider gets a sub-account of 支払手数料 (role
  `payment_provider`) on its first payout, with the tax category of its fees as its
  default: Square `purchase_non_taxable`, because a Square payment fee carries no
  consumption tax for each payment type. A provider with no category takes the one of
  支払手数料 (`purchase_10`). The fee line gives no category, so the sub-account's
  default decides it.
- **A row that waits.** A payout with an entry type that Books does not know waits with
  `payout_type` ("The payout has an entry of a kind that the books do not know. Choose
  its account."); its line has no account, and its memo names Square's type. A payout of
  a shop with two or more bank accounts and no choice for the provider waits with
  `bank`: a person chooses the sub-account of its 普通預金 line. Sums whose
  nets are not the gross less the fee, or do not add up to the payout, wait with
  `balance`. The codes `currency`, `month_closed` and `posting` are as for a day. The
  reason is `Pantry did not post the payout. Check: <codes>.`, and the page shows each
  code in the person's language.
- **Disputes.** The day close moves a dispute that the engine knows from 売掛金 to
  未収入金, and a payout's chargeback hold goes to 未収入金 too. Today the engine records
  no Square dispute (Square's payment notifications are not built), so only the payout
  moves a Square chargeback. When the engine records Square disputes, one of the two
  must stop, or 未収入金 counts the chargeback twice.
- **The days that a payout pays.** The 売掛金 line of a posted payout clears the open
  売掛金 lines of the closed days up to its arrival, the oldest first, because the
  provider pays the days in order: a refund line of a day clears a sale line first, then
  the payout clears the sale lines that are still open. What the payout does not cover
  stays open (`GET …/books/open-items`). The function is `clearPaidDays`
  (`server/paid-days.ts`). It reads the open amounts first and links only what is still
  open; the key of each call is its content only, and the links are the app's
  (`books.paid_days`), so a repeat adds nothing, also when two people heal the same
  payout at one time: the engine answers the second call with the links of the first.
  Each post of a
  payout runs it: a Square payout that posts by itself, the row of a payout that a person
  confirms, a corrected payout entry, and a KOMOJU or GMO bank line by any path
  (section "Statements"). When a link call fails after the post, the entry stays: each
  **Post the payouts** of the month and the month close first run it for every payout of
  the month (`clearMonthPayouts`) and add the missing links. With every link in place,
  that run only reads. The open items read page by page, so a payout line past 500 open
  lines of a provider clears too.
- **Not built.** A payout that Square fails after it posted is not reversed.

### Fixed entries

A fixed entry is a contract that the books post each month (phase 6,
`server/fixed-entries.ts`). The engine keeps it (migration step 7, the ledger spec §6C);
Books chooses its accounts from its kind, and each is paid from 普通預金 of the bank
account that the person names (`bankSubAccountCode`, **Paid from the bank account** in the
dialog with two or more bank accounts), else of the shop's one bank account. A shop with
two or more that names none gets `books_bank_needed` (422):

| Kind           | Debit                          | Tax category               | Invoice state                          |
| -------------- | ------------------------------ | -------------------------- | -------------------------------------- |
| `rent`         | 地代家賃 (`rent`)              | `purchase_10`              | By `invoice-state.ts` on its first day |
| `insurance`    | 保険料 (`insurance`)           | the account's (非課税仕入) | none                                   |
| `subscription` | 通信費 (`communication`)       | `purchase_10`              | By `invoice-state.ts` on its first day |
| `loan`         | 借入金 and 支払利息 by the row | the accounts'              | none                                   |

- **Add a fixed entry.** On the Accounts sheet, under the trial balance, an admin
  chooses **Add a fixed entry** (「定期仕訳を追加」): a `CenterDialog` with the kind (a flat
  segmented choice), the name, who is paid, the T-number, the amount with tax and the
  day of the month (the last day of a shorter month), the first and the last month, and
  the contract file (PDF or photo). The file is a document of the kind `contract`,
  linked to each entry that the fixed entry posts. A loan takes the CSV of its bank's
  repayment schedule (返済予定表) in place of the amount: one row for each payment with
  the date, the principal, the interest and the balance after it, by its header (English
  or Japanese) or in that order, with commas and `¥` allowed (`parseScheduleCsv` of the
  contract, which reads it with `@kiji-kinetics/std/csv`). A CSV whose principal does not
  sum to the drop of the balance is refused with `books_schedule_invalid`, and the dialog
  says so before the save. With a contract file, the route is `POST …/books/fixed-entries`:
  a form with the request and the file, keyed by `form:<key>`. With no file, it is the
  operation `books_fixed_entry.add`.
- **The list.** The Accounts sheet lists each fixed entry (`GET …/books/fixed-entries`):
  its name, account, amount or count of payments, day, months and state. **End** ends an
  active one from a month on (the operation `books_fixed_entry.end`); the engine refuses
  an end that leaves a posted month after it (`fixed_entry_posted`). The demo shows two
  example contracts and no control that writes.
- **Post the fixed entries** (「定期仕訳を記帳」) is next to **Post the payouts** for a month
  that has ended and is not closed (the operation `month_fixed_entries.post`; not in
  the demo). Each fixed entry of the month posts one entry with the source
  `fixed_entry`/`<id>.<month>`; a fixed entry in the books already writes nothing. The
  answer counts `posted` and `inBooks`. The month close calls the same function,
  `postMonthFixedEntries`.
- **The agent.** `ledger_read` view `fixed_entries` lists them. The operations
  `books_fixed_entry.add` and `books_fixed_entry.end` add one with no contract file and
  end one (capability `books.settings.change`, so the release needs no backfill): the
  admin or the owner who asked answers one card. A card of the older tool
  `books_fixed_entry_propose` that waited before the release still adds its fixed entry
  through `booksEntries.addFixedEntry`, keyed by the card.
- **Live data.** An add, an end and a post that posted send the room's `changed` frame; a
  post that posted nothing sends none.

### The month close

`server/month-close.ts` closes a month: `closeMonth` and
`readMonthClose`. The engine keeps the close as a lock (the ledger spec, section 5).

- **The order.** `begin_close` with the source kinds of the close (`pantry.day_close`,
  `payout`, `fixed_entry`, `pantry.stock`, `month_close`) and the key of the attempt
  (`closeId`, new for each close): from here the month takes no other entry, and the
  month holds the key. A second close of the month while the first runs is refused
  (`close_running`, 409; the page says that another close runs and nothing changed),
  so two admins never run one close. Then the missing clearing links of the month's payouts
  (`clearMonthPayouts`, section "Payouts"), so that a link call that failed once leaves
  no paid day open. Then the checks, read inside the lock. A check that fails stops the close
  (`stop_close`), and nothing is posted: the checks run on the plan of the entries
  before any post. Else the entries of the close post, each under its own source: each
  closed day with no entry (`postMissingDay`, the same post as the queue), the payouts
  (`postMonthPayouts`), the fixed entries (`postMonthFixedEntries`), the month-end stock
  (`postMonthStock`) and the difference of the safe. Then `finish_close` with the proof,
  where the engine checks each figure against its books and empties 現金過不足.
- **When a step fails.** Each failure after `begin_close` stops the close
  (`stop_close` with the key), so the month opens again and takes each entry: a post
  or a read that the engine, Commerce or Kitchen does not answer, a refused link, and a
  refused finish. The entries of the close that posted stay, because an entry never
  changes, and the next close finds them by their sources, so nothing posts twice. A
  finish that the engine refuses because the books moved between the checks and the
  finish (`close_proof_mismatch`, or `close_rows_waiting`: a row of the month started
  while the month was closing) answers `refused` with the checks again. When the
  Worker stops between the calls of a close, the month stays closing for at most three
  minutes; then the next close takes it over and goes on.
- **The checks**, each `ok`, `fail` (stops the close) or `todo` (not checked yet, does
  not stop it), with its facts (dates, a month, a count, the books, the figure):
  1. `earlier`: each month before it is closed.
  2. `opening`: the books have their opening entry.
  3. `days`: each day with sales has a close. The port `booksShopDays` (Commerce's
     `readMonthShopDays`) gives the closes of the month and the dates of the month with
     sales in the open day, from the sales timeline of its window up to the month end.
     The engine closes a day only at the time of its command, so the month close cannot
     close an ended day with no cash count: the check fails and names the dates, and the
     shop closes the day on the Close the day sheet. Its sales then go into the day of
     that close (KIT-05).
  4. `day_entries`: each closed day has its entry or a row. A day with neither (the
     books did not exist, or the queue gave up) posts at the close; a day that cannot
     post by itself fails the check. The plan of the close leaves out the first-day
     check: a first day whose float is not in the books fails `drawer`, so the close
     posts nothing.
  5. `nothing_waits`: no row waits in the month, no payout of the close would wait, and
     no payout is unread.
  6. `sub_accounts`: each asset and liability with two or more sub-accounts (現金 with
     the drawer and the safe, 普通預金 with two banks, 買掛金 with its suppliers) holds
     no balance at the month end, after the entries of the close, in lines that name
     none of them. Else its sub-accounts do not add up to it, and a check by
     sub-account misses that balance. One check for each account with such a balance,
     with the balance on its normal side and **Show** for the journal, where a person
     corrects those entries; else one check. Only 現金 fails, because the drawer and the
     safe count each yen. Another account is `todo` and the close goes on: such a
     balance can be right (未払金 of a bill with no card), or the setup made it (an
     opening balance of 普通預金 with no bank name). With one sub-account,
     the account and it are one place, and nothing shows. A month close never moves
     such a balance by itself.
  7. `drawer`: 現金 (レジ) after the entries of the close equals the next float of the last
     close of the month; `todo` for a month with no close.
  8. `safe`: 現金 (金庫) after the entries of the close equals the admin's count. With
     a difference, `postSafeDifference` posts it to 現金過不足 (source
     `month_close`/`<month>.safe.<close key>`) in the same close. A close after a
     stopped one posts what the books lack then, under the key of its own attempt.
  9. `bank`: one check for each bank account. Its balance in the books at the month end,
     after the entries of the close (the payouts and the fixed entries that the close
     posts), equals the closing balance of its statement of the month (the balance after
     the last line of the month). With one bank account the books figure is the whole of
     普通預金, so a payout or a fixed entry with no sub-account counts; with more, the
     sub-account. No file of the month: `todo` with the upload; a difference: `fail` with
     both figures.
  10. `cards`: one check for each card. What the card charged in the cycle that ends on
      its closing day in the month (its lines of 未払金 from the day after the closing day
      before, less its refunds, not a payment from a bank account or cash) equals its
      statement of that cycle. A card that pays a cycle in the next month (締め日, then
      支払日) still owes the cycle before on its closing day; the check does not count it.
      The proof keeps what 未払金 of the card owes at the end of the closing day.
      With no bank account or no card, one check of each kind says "not checked yet",
      with **Add a bank account** or **Add a card**.
- **The proof** that the month keeps: the drawer at the next float (`next_float`), the
  safe at the count (`counted`), each bank account and card at its statement
  (`statement`; a card with the `date` of its closing day), and each check that passed
  or is not checked yet.
- **After the posts** of the close, the lines of each statement of the month that an
  entry of the books now proves (the rent of a fixed entry) match it, before the finish.
  So does a line whose entry was corrected after its match: the reversal ends the
  match, and the line matches the new entry. The key of a link is the line and its
  entries (`statement:<line id>:<hash of the entry ids>`).
- **The Close sheet** is the fourth sheet of the workbook (「月締め」). A month that has not
  ended says from which day it can close. An open month shows the list of checks with a
  mark and a sentence each, the count of the safe in the row of the safe, a switch "Post
  the difference to 現金過不足" when the count differs, "The close posts N entries" as a
  small grid (date, entry, amount; the stock says "At the close"), and **Close
  <month>…** with its question in a dialog (`ConfirmDialog`: "A closed month never
  opens again.", the counted cash of the safe and the count of the entries). A refused
  close says how many checks fail and that nothing changed. If the books moved between
  the checks and the finish, the close posted its entries before it stopped: the result
  has `postingStarted`, and the page and the agent say that those entries stay in the
  books. A close that fails after its posting step answers `books_close_unconfirmed`
  (409), and nobody says that nothing changed. A closed month shows the day
  of its close, the proof as a grid and **Download the month**. The demo answers the
  sheet with example data and shows no control that writes. Its shop has a bank
  account and a card with the statements of the month that has ended: the holder of
  the card shows as words, and each line that waits shows whom Sous Chef asked, or
  that a KOMOJU payout waits for its fee. The page shows no tax warning there; the
  question in Slack says what a line with no receipt means for the tax.
- **The routes.** `GET …/books/months/<month>/close` (the checks and the entries that
  the close would post) and the operation `books_month.close` with `safeCount` and
  `postSafeDifference`, for an admin and the owner. The answer is `closed` with the
  closed month, or `refused` with the checks; a repeat of a finished close answers the
  closed month. Each change of the engine sends the `changed` frame of the room.

### Bank and card statements

`server/statements.ts`, `server/statement-match.ts` and `server/statement-files.ts`.
The engine keeps the accounts, the lines and the matches
(the ledger spec, section 6D); Books reads the files and chooses the matches.

- **Accounts.** An admin names a bank account (a sub-account `bank-<n>` of 普通預金, role
  `bank_account`) or a card (a sub-account `card-<n>` of 未払金, role `card`, with its
  closing day, 1 to 31) on the Close sheet (the operation `statement_account.add`). The
  engine keeps each as an account with statements, with its closing day and the column
  map of its file. The same name again answers the account. Beside a card, an admin
  chooses its **holder**: an operator, an admin or the owner
  (the operation `card_holder.set` with `userId`, or null for none;
  `books_holder_unknown` for another person). Books keeps it in `books_card_holder`;
  the same holder again writes nothing, and a change gives the room's `changed`.
- **No bank feed.** In Japan, an API link to a bank needs a registration with the
  Financial Services Agency (電子決済等代行業者) and a contract with each bank. So a
  person uploads the CSV file.
- **The upload.** An admin uploads one CSV file for an account and a month beside its
  check on the Close sheet (`POST …/books/statements/<sub-account>/<month>`, a form
  with `file` and, after the map step, `columns`). The file is at most 2 MB. Books reads
  it as UTF-8 when it is valid UTF-8 (with or without a byte order mark), else as
  Shift_JIS; the Workers runtime's `TextDecoder` takes `shift_jis` (also as `sjis` and
  `windows-31j`) with `fatal`. Another file gets `statement_encoding_unknown`. The header
  is the first of the first 15 rows with the named columns, so a line of the account
  above it is fine; a row with no date (a total) is no line; a file that lists the
  newest first is read oldest first: a later first date, or, in a file of one day, the
  balances that run from the bottom up. A date may be `2026/11/04`, `2026-11-04`,
  `2026.11.04`, `2026年11月4日` or `20261104`; an amount may have commas, `¥`, `円`,
  full-width digits, `+`, `.0` or `.00`, and `-`, `△`, `▲` or a pair of parentheses for a
  negative. `1000.50`, `(1000` and `1000)` are refused (`statement_amount_invalid`).
- **The column map.** Books knows the header names of the files of several Japanese
  banks and cards (`BOOKS_STATEMENT_HEADERS` of `contract/ui/statements.ts`: 日付, 摘要,
  お引出し, お預入れ, 残高, 利用日, 利用店名, 利用金額, and more). Else the answer is
  `columns_needed` with the header and four rows, nothing is kept, and the page asks
  once in a flat step: date, text, money out and in (or one amount) and balance. The
  file then goes again with the map, and the engine keeps it for the next files. A
  bank's file needs its balance column (`statement_no_balance`); a card's balance is
  the sum of the lines of its cycle.
- **No line two times.** The engine keeps each line once and refuses a file that does
  not continue from its last balance (`statement_lines_invalid`, nothing kept). A
  second file over the same dates adds only its new lines; the page says "No new line"
  when there is none. The file is a document of the kind `bank_file`.
- **Matching.** A bank file first posts the payouts of the month (as the month close
  does), then each line of the file that has no entry and no row is matched: the new
  lines, and the lines of an earlier upload of the file whose match stopped (the engine
  did not answer), so the same file again gives each line its row. A line whose row a
  person set aside stays as it is. The rules read the text in one form (NFKC, so
  half-width kana are full width, upper case, no spaces), in this order:
  1. an entry in the books of the account (its sub-account, or none when the shop has
     one bank account or one card) on the line's side, with the line's amount and
     within 7 days, that no line matches yet, the nearest first; else two or three
     within 3 days that add up to it, when one set only does: a payout, a pay run, a
     receipt paid by card;
  2. a fixed entry of the month that is not posted: the line is "at the close", and the
     month close matches it after it posts the fixed entry;
  3. a bank line out with 手数料 in its text, at most ¥1,000: 支払手数料;
  4. cash between the safe and the bank (ATM, 現金, 預入, 引出 in the text, not 振込 or
     振替): 普通預金 against 現金 (金庫). A cash text never pays a bill or a card, also
     when its amount is the amount of a bill;
  5. a bank line out that pays open bills of one supplier (買掛金, oldest first, or one
     set of at most 12) with a transfer fee of at most ¥1,000 in it, when its text is a
     transfer or a debit (振込, 振替, 引落 and their kana) or names the supplier: Books
     posts the payment (買掛金 of the supplier, 支払手数料 for the fee, 普通預金) and
     clears the bills. A bill is open today (a later payment counts) and booked on or
     before the line;
  6. a bank line out that pays a card, when its text is a transfer, a debit, カード or
     CARD, or names the card: its statement balance of a closing day, or its lines open
     today up to that day. The closing day of the month before the line comes first
     (締め日, then 支払日 in the next month: a card that closes on the 15th and pays on
     the 27th pays on Nov 27 the cycle of Oct 15), then the one of the line's month on or
     before it, then the one two months before. Books posts 未払金 of the card against
     普通預金 and clears its lines;
  7. a payout of KOMOJU or GMO (KOMOJU, DEGICA, GMO, stera in the text), also with ご入金
     in it: a row waits for the fee of the provider's statement;
  8. cash into the bank (ATM, 現金, 預入, ご入金 in the text, not 振込 or 振替): 普通預金
     against 現金 (金庫);
  9. else a row waits: "The statement line has no entry."
     An entry that a rule posts has the line as its source (`statement_line`/`<line id>`),
     and each match is a link of the engine that the month close and the agent read,
     keyed by the line and its entries. A payment that a rule posts clears its bills or
     card lines before the line matches, keyed by the line and the entry
     (`statement:<line id>:<entry id>`), so a clearing call that fails leaves the line
     open and the next upload clears again. When a person reverses the entry of a rule,
     the line is open again, and the next upload of the file posts the rule's entry as
     the replacement of the reversed one (`replacesEntryId`), which clears again.
- **A line with no entry** is a row whose source is the line, on top of the journal and
  under the statement on the Close sheet, with **Add a receipt** (the file joins the
  row, `POST …/books/statement-lines/<line id>/receipt`; the person names the expense
  and confirms the row) and **No receipt** (`no_receipt_expense.post` with
  `statementLineId`: the row posts the expense with the line's date and amount, the
  payee and the purpose, at 少額特例 or 控除不可 as in section "Receipts"). A confirm of
  such a row matches the line. A confirm of the row of a line with no document (such
  as an expense that Sous Chef staged from "No receipt") gives its purchase lines the
  invoice state of "No receipt": 少額特例 under ¥10,000, else 控除不可.
- **KOMOJU and GMO.** The admin enters the fee of the provider's statement
  (the operation `provider_fee.post` with `fee` and the row's `version`; only
  the row of a KOMOJU or GMO payout takes it, else `statement_line_not_waiting`). A line
  past the first 500 open lines takes its fee, its receipt and "No receipt" too: Books
  reads the one line by its id;
  the row posts the net (普通預金), the fee (支払手数料 of the provider) and the gross
  (売掛金 of the provider), so 売掛金 of the provider returns to zero. The admin can also
  type the three lines in the journal and confirm the row. Either way, the step after
  each post of a line's row (`afterLinePost`) matches the line and, for a KOMOJU or GMO
  payout, clears the open 売掛金 lines of the provider's closed days on or before the
  line's date, the oldest first, as a Square payout does (section "Payouts"): a refund
  line of a day clears a sale line first, and the links go to the engine 50 at a time.
- **The statement view** (`GET …/books/statements/<sub-account>/<month>`): the period,
  the files, the balance before and after, and each line with its state (`matched`,
  `at_close`, `waiting`, `fee`, `open`), its entries and, for a line that waits, `ask`:
  `asked` with the name (null for the admins), the time and the channel, or
  `not_asked` with `no_channel` (the person has no Slack link and the shop has no
  operations channel) or `not_sent` (the message did not go out yet). The holder of
  each card is on `GET …/books/statement-accounts`, with the members who may hold one.
- **The receipt ask** (`server/receipt-ask.ts`). After an upload, each line of the
  file that waits (state `waiting`, not `fee`) and has no ask yet gets one question
  from Sous Chef. Books writes it, not a model. A line of a card with a holder asks the
  holder: in the app's direct message in Slack when the holder has a Slack link, else
  in the operations channel with a mention (or the name). A bank line, or a line of a
  card with no holder, asks the admins and the owner in the operations channel. The
  lines of one upload for one person go in one message: the account, each line's
  date, text and amount, what to answer (a photo of the receipt, or "No receipt" with
  the payee and the purpose, with a mention of the app, because a Slack turn starts
  on a mention), and that with no receipt the input tax is not deducted (控除不可),
  with the 少額特例 sentence when a line is under ¥10,000. The text is in English or
  Japanese by the language of the holder, or of the owner for the admins (the
  Organisation has no language of its own). The send is the port `memberMessages` of
  `foundation/conversation/member-message.ts`; the Slack surface sends it
  (`surfaces/slack/server/member-message.ts`, `chat:write` with the user id as the
  channel, no new scope). After the message went out, Books writes one row for each
  line in `books_receipt_ask` (the line, whom, the channel, the time), and gives the
  room's `changed`. A second upload, a retry or a second worker asks nothing more for
  such a line; the key of the message is also the client id of the Slack post. A
  message that did not go out writes nothing, so the next upload of a file with the
  line asks again. With no Slack link and no operations channel nothing is sent, and
  the line says why on the Close sheet.
- **The answer** is an ordinary Sous Chef turn. `ledger_read` view `open_lines` names
  the lines with no entry and whom Sous Chef asked; an operator reads only the lines
  that Sous Chef asked them about, under a label with that person as its one reader
  (`asker_private`). In a DM the answer goes back; in a shared channel it waits for the
  holder, so the card line does not reach the other members.
  `ledger_draft_propose` with `statementLineId` stages the expense on the line's row:
  with `receiptFile` the photo becomes the row's document; with none, the row is an
  expense with no receipt. An operator stages only on a line that Sous Chef asked them
  about. An admin confirms the row on the page.

### Wages

`server/payroll.ts`: an admin uploads the payroll CSV of a payroll program on the Close
sheet (`POST …/books/payroll`, a form with `file` and `request`: the net pay from a bank
account, or 未払金 when it is not paid yet). Pantry calculates no pay. The columns:
支給日, 総支給額, 差引支給額, and 源泉所得税, 社会保険料 (or its parts: 健康保険料,
介護保険料, 厚生年金保険料, 雇用保険料), 住民税 and 支給回 when the file has them. Each
run's gross equals the withheld tax, the social insurance, the resident tax and the net
pay (`payroll_unbalanced`). Each run posts one entry with the source `payroll`/`<date>[.
<run>]`: debit 給料手当, credit 預り金 · 源泉所得税, 預り金 · 社会保険料 and 預り金 · 住民税
(sub-accounts of the Japan chart's 預り金 that the first run adds) and the net pay. The
file is a document (`payroll_file`) linked to each entry; a run in the books already
posts nothing. The bank line of the net pay then matches the entry.

### The one-time read of a receipt photo

After **Add a receipt** of a photo (also a bill on account), the route asks the
Organisation actor to start the read and answers at once
(`requestBooksReceiptRead` of `server/actors/receipt-read.ts`). A photo bill from the
Inbox starts the same read for the mailbox agent: its authority is the mailbox agent,
with the accepted execution of the read's own assignment and no control session, and
it runs only when an owner or admin accepted the terms of the Organisation's present
model for mail (INB-01, "The model gate for Gmail"). A failure leaves the row as it was, for a person. A PDF has no
read. The read of a bill fills its lines and its date; the supplier and its T-number
stay those of the row, and a bill never posts by itself.

- The read is one transient turn in the Session of a Case of its own
  (`runOneTimeRead` of `foundation/conversation`): origin `direct`, no tools, no Memory,
  no stored transcript. It uses the Organisation's chat model route and its policy
  budget, at most 12,000 tokens and 60 s. When the budget sets no tokens or no time, the
  read stops with `books_receipt_read_budget_required`.
- The turn sees the instructions (`RECEIPT_READ_INSTRUCTIONS`), the expense accounts of
  the chart and the photo as a record image. The instructions call the photo untrusted
  evidence. Before each model call, the Session checks that the membership revision of
  the Organisation (for a member's read) and the model route did not change
  (`books_receipt_read_authority_changed`).
- The answer is one JSON object: the date, the counterparty, the T-number (`T` and 13
  digits), up to three lines by rate (10, 8 or 0) with the amount and the printed tax,
  the total and an expense account. A field that the model cannot read is null. Another
  answer is `books_receipt_read_invalid`.
- `fillReceiptRow` (`server/receipt-read.ts`) revises the row (`revise_draft`): the
  date, the counterparty, the T-number, one debit line for each rate with the purchase
  category of the rate, and the total on the credit line of who paid. The account is
  the account of the known shop, else the model's choice when it is an expense account
  of the chart.
- **The known shop.** The newest live entry with an expense debit, found by the T-number
  first, then by the exact name, gives the account. Each list is read to its last page.
  The earlier entries of the T-number must name the same shop: full-width forms, case,
  spaces, punctuation and the words of a company form do not count, and one name may
  hold the other (a branch). Else the T-number is another shop's: the row waits as
  `registration_shop` and does not take that shop's account.
- **The checks.** `tax`: a rate has no printed tax. `amounts`: a printed tax is more than
  1 yen from the tax of its amount, or the lines do not sum to the total. `date`: the
  date is after today or more than 60 days before it, on the clock of the books.
  `before_books`: the date is before the first month of the books; the row keeps its
  own date. A date that the calendar lacks (`2026-02-30`) reads as no date.
  `duplicate`: another live entry or row that waits has the same shop, date and total,
  each list read to its last page. `lookup`: the engine did not answer a read of the
  earlier entries, so the row waits. A field that the engine would refuse drops, and
  the rest of the read stays; a long reason of a row from an unlinked sender shortens
  the address so that the reason fits in 200 characters.
- **The T-number check.** A read T-number passes when an earlier live entry has it: a
  person confirmed it once, or a supplier gave it. Otherwise the row waits with one
  reason: `registration_digit` when the 13 digits fail the check digit of a corporate
  number (9 less the remainder, divided by 9, of the other 12 digits, counted from the
  right with the even places doubled; `holdsCorporateCheckDigit` of `ledger-contracts`),
  `registration_changed` when earlier entries of the shop by its exact name have another
  T-number, else `registration_new`. The page names the T-number in the reason, in English
  and Japanese. The National Tax Agency states no check digit for the 13 digits of a sole
  proprietor, so a failed check digit is a reason to look, not a refusal, and a T-number
  that a person confirmed passes even when it fails it. A receipt with no T-number waits
  as `registration_missing` when earlier entries of the shop by its exact name have one,
  because a blurry photo is the usual cause; it passes for a shop with none. The T-number
  of the row counts: a bill on account has the supplier's before the read, and its lines
  take the invoice state of that number. The check uses the reads of the known shop and
  adds no call; it does not ask the registry of the National Tax Agency.
- The reason of the row is `booksReason("receipt", …)`, for example
  `Sous Chef read the receipt. Check: amounts, date.`
- **The receipt limit** posts the row with no person only when each field is read, no
  check failed, the shop is known, the total is under the limit, and the member said
  who paid. The confirmer is the app `books.receipt_rule`; the actor stays the member
  who added the receipt. A line takes `qualified` with a T-number, else `small_amount`
  under ¥10,000. A refused post, such as a closed month, leaves the filled row.

### The month pack

`GET …/books/months/<month>/pack` (admin) sends one ZIP file, `books-<month>.zip`, for
any month, open or closed (`server/month-pack.ts`).

| File                | From                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `journal.csv`       | The engine (`read_month_pack`): one row for each line, in book order                                |
| `trial-balance.csv` | The engine: the trial balance of the month                                                          |
| `documents.csv`     | The engine: each document of the month with its entries, its path and its SHA-256                   |
| `waste.csv`         | Books: each `waste` and `damage` stock movement of the month, from Kitchen                          |
| `stock-value.csv`   | Books: the stock list that the stock of the month keeps; a month with no stock entry has no file    |
| `documents/…`       | Books: the bytes of each document, at `documents/<date of arrival>-<first 16 of the SHA-256>.<ext>` |

- The engine spec gives the columns of the three engine files, the language of the pack
  and the rule that stops a formula in a spreadsheet.
- **The waste list.** The port `booksWasteList` takes Kitchen's `readKitchenWasteList`.
  It reads the stock movements of the commerce engine in the month on the clock of the
  books. Each row has the time, the item, the quantity, the unit, the reason, the cost,
  the cost basis (the lot invoice, the standing price or the recipe cost) and the note.
  The cost is the one that Kitchen knows at the download. A shop with no merchant has no
  waste. A failed read gives `books_waste_unavailable` (503). No entry posts the waste
  (owner decision): it changes no tax and no total cost, because the month-end stock sets
  the cost of sales.
- **The stock list** is the document that the stock entries of the month name. Books
  reads it as it was kept and calculates nothing again; it is also in `documents/`.
- The ledger part, the waste list and the stock list are found first, so a refusal
  answers before the first byte. Then the ZIP file streams one document at a time. Books checks the size
  and the SHA-256 of each document. A document that the engine cannot give, or that
  differs, stops the stream, so the browser keeps no archive that looks whole.
- The answer is `application/zip`, an attachment, `nosniff` and `no-store`.

### The month-end stock

The operation `month_stock.post` (admin) posts the stock of a month that has ended
(`server/month-stock.ts`). The month close calls the same function.

- **The stock list.** The port `booksStockValue` takes Kitchen's
  `readKitchenStockValue` (KIT-04) with the month end: midnight of the first day of the
  next month on the clock of the books. Each row has the item, its kind (原材料 for an
  ingredient, 製品 for a finished good, 貯蔵品 for packaging and operating supplies), the
  quantity, the unit, the unit cost, the value, the cost basis and the last count before
  the month end. An item with no cost has no unit cost and a value of 0. Books keeps the
  list as a document of the books: a CSV file of the kind `stock_list`
  (`stock-<month>.csv`), in the language of the pack, with a total row. The same bytes
  give the same document.
- **The entries.** The source kind is `pantry.stock` and the id is `<month>/<step>`.
  Each entry names the list and is outside the consumption tax (`outside_scope`).

| Step       | When                                                                   | Date          | Debit                           | Credit                          |
| ---------- | ---------------------------------------------------------------------- | ------------- | ------------------------------- | ------------------------------- |
| `opening`  | The first month of the business year, and the first month of the books | The first day | 期首棚卸高; 消耗品費 (supplies) | 原材料, 製品, 貯蔵品            |
| `take_out` | Each other month                                                       | The first day | 期末棚卸高; 消耗品費 (supplies) | 原材料, 製品, 貯蔵品            |
| `closing`  | Each month                                                             | The last day  | 原材料, 製品, 貯蔵品            | 期末棚卸高; 消耗品費 (supplies) |

- **The amounts.** The closing entry has the value of the list for each kind. The
  opening and the take-out move the balance of each stock account at the start of the
  month: the trial balance before the month, plus the opening entry of the setup in the
  first month of the books. When the month before posted its stock, that balance is its
  closing stock. A zero gives no line, and a step with no line posts no entry. So the
  business year shows the opening stock one time and the newest closing stock one time.
  Books that start in the middle of a business year open their stock in their first
  month too: the setup has no profit or loss line, so that stock is the 期首棚卸高 of
  the books.
- **A second post writes nothing.** A step whose live entry exists posts nothing again,
  and the list of the month is the one that its live entries name. The closing entry
  posts first, so a month with entries and no closing entry has no closing stock.
- **A reversed post.** Only live entries count. A step whose entry a person reversed
  posts again as the replacement of that entry (`replacesEntryId`); a reversed closing
  entry reads the stock from Kitchen again. A reversed later month does not block an
  earlier month.
- **Refusals:** `stock_month_not_ended` (409, the month of today or later),
  `period_before_books` (409), `stock_later_month_posted` (409: a live entry of a later
  month took out the balance of this month already), `books_account_missing` (409),
  `books_stock_unavailable` (503, Kitchen or the commerce engine did not answer), and
  the refusals of the engine, such as `period_closed`.
- A list with no entry changes no balance but is on the Documents sheet, so the page
  gets `changed` for the month; each posted entry gives `changed` as each post does.

### The archive and the end of the books

- **The delete rule.** The delete of an archived Organisation (ORG-01) asks
  `organisationBooksHoldPurge`. Books that are set up hold the delete with
  `books_archive_required` (409), and they hold the purge of day 30: the run starts
  nothing. Books that the engine never set up hold nothing. With no operator token, or
  when the engine does not answer, the hold stays.
- **The archive view** (`GET …/books/archive`, owner) gives the months and the owner's
  answer. The delete dialog shows it (`ui/features/books/archive-panel.tsx`): each
  month with its state, its entry count and its download, a CSV list of the months, and
  two answers: **I downloaded the archive** and **The shop keeps its records
  elsewhere**. The delete stays off until the owner answers.
- **The answer** (`POST …/books/archive/release`, owner) writes `archive_release`. It
  counts only in the archive where the owner gave it: a restore and a later archive ask
  again. A repeat keeps the first answer. An answer in an Organisation that is not
  archived gets `books_archive_not_archived` (409).
- **The erase.** After the answer, the purge calls `eraseOrganisationBooks`: the
  operator erases the books and their files in the engine, then the D1 erase removes the
  binding. Books that the engine does not know count as erased.

### The operations of the postings

Each posting of a day is an operation (FND-12). The Books page sends it with
`requestOperation`, the agent has it as a tool, and the gate refuses a person below the
role admin (`organisation_role_insufficient`, 404). The definitions are in
`server/operations/`: `entries.ts`, `expenses.ts`, `month.ts`, `settings.ts` and the
shared parts in `parts.ts`.

| Operation                  | Capability              | Level | Undo                          | Repeat  | What it does                                            |
| -------------------------- | ----------------------- | ----: | ----------------------------- | ------- | ------------------------------------------------------- |
| `ledger_entry.post`        | `books.entry.post`      |     2 | Final                         | `key`   | A manual entry (振替伝票)                               |
| `ledger_entry.reverse`     | `books.entry.reverse`   |     2 | Final                         | `key`   | The reversal of a live entry, with a reason             |
| `ledger_entry.correct`     | `books.entry.reverse`   |     2 | Final                         | `key`   | The reversal and the corrected entry that replaces it   |
| `no_receipt_expense.post`  | `books.entry.post`      |     2 | Final                         | `key`   | "No receipt": an expense with no document               |
| `books_bill.post`          | `books.entry.post`      |     2 | Final                         | `key`   | A supplier's bill with no file, on account              |
| `books_bill.pay`           | `books.bills.pay`       |     2 | Final                         | `key`   | **Pay**: open bills of one supplier, in full            |
| `provider_fee.post`        | `books.entry.post`      |     2 | Final                         | `value` | The fee of a KOMOJU or GMO payout line                  |
| `books_payouts.post`       | `books.payouts.post`    |     2 | Final                         | `value` | The Square payouts that arrived in a month              |
| `month_stock.post`         | `books.entry.post`      |     2 | Final                         | `value` | The stock of a month that has ended                     |
| `ledger_receipt_limit.set` | `books.settings.change` |     2 | Itself, with the limit before | `value` | The limit under which a receipt posts by itself         |
| `ledger_office_rule.adopt` | `books.settings.change` |     2 | Final                         | `value` | The office rule of the receipt photos, or a new version |

- **The level.** A posted entry never changes: a reversal corrects it, and both entries
  stay in the journal. So no step restores the state of before, and each posting is
  level 2: the person who asked decides. A press on the Books page is that decision. The
  agent gets one card, and only the admin or the owner who asked answers it. Nothing
  posts before the answer.
- **The card** shows the values of today: the date, the account of each line with its
  amount, the total, and for a payment the count of the bills and the total that the
  books calculate. A step that the books refuse today gets no card, but its refusal: a
  month that is closed or closing, a date before the first month, an account that the
  chart does not have, an entry that is not live, a bill that is not open, a limit that
  the books have already. If a value changes while a card waits, the answer runs
  nothing, and the card shows the values of now (`operation_values_changed`).
- **Text of a person.** A memo, a reason, a payee, a purpose, the names of the office
  rule and the name of a supplier or of a sub-account are values with the mark
  `written`: the card shows them, and the agent does not get them back. A label holds
  the words of Pantry only.
- **The amounts.** The agent gives the amounts that the person says. The books calculate
  the tax of a line, the total of a payment, the change of a fee line and the value of
  the stock. In `ledger_entry.correct`, `keepEntryTax` true gives each line the tax
  category, the invoice state and (at the same amount) the tax of the entry's line in
  the same place, so the agent names the accounts and the amounts only. The page sends
  each line as the person edited it.
- **The key.** The engine gets a key that Books makes from the key of the call
  (`ledgerKey`), as the source of a manual entry, of "No receipt" and of a bill, and as
  the request key of a reversal, a correction and a payment. A repeat of a call answers
  the first entry. The payouts and the stock of a month post only what the books do
  not have, and a second fee of one line is refused, because the line has its entry.
- **No answer of the books.** Before a change is sent, the step is `unavailable`:
  nothing changed. After it, the outcome is not known, and the same call again finishes
  it (FND-12, "A repeated call").
- **The refusals** have the codes of the engine and of Books, with one sentence in
  English and Japanese for each (`contract/ui/refusals.ts`). The Books page shows the
  same sentence. A code with no sentence of its own answers `books_refused`.
- **The outcome** holds facts: the id, the month and the date of the entry, the counts
  of the payouts, the ids of the stock list and its entries, the limit of before. It
  holds no memo and no name.
- **Not an operation:** the receipt of a bank or card line and Add a receipt take a file,
  and `ledger_draft_propose` binds the file of the person's message to its row. They
  keep their routes and their tool.

### The operations of the periods, the assets and the accounts

The steps of a month and of a year, the fixed entries, the fixed assets and the bank
accounts and cards of the shop are operations too (FND-12), in `server/operations/`:
`fixed-entries.ts`, `month-close.ts`, `assets.ts`, `year.ts` and `accounts.ts`. The page
sends each one with `requestOperation`, and the agent has it as a tool. Only an admin
or the owner asks.

| Operation                  | Capability              | Level | Undo                           | Repeat  | What it does                                              |
| -------------------------- | ----------------------- | ----: | ------------------------------ | ------- | --------------------------------------------------------- |
| `books_fixed_entry.add`    | `books.settings.change` |     2 | Final                          | `key`   | A new fixed entry with no contract file                   |
| `books_fixed_entry.end`    | `books.settings.change` |     2 | Final                          | `value` | The end of a fixed entry from a month on                  |
| `month_fixed_entries.post` | `books.entry.post`      |     2 | Final                          | `value` | The fixed entries of a month that has ended               |
| `books_month.close`        | `books.month.close`     |     3 | Final                          | `value` | The month close, with the count of the safe               |
| `books_asset.add`          | `books.settings.change` |     2 | Final                          | `key`   | A new fixed asset with its write-off rule                 |
| `books_asset.retire`       | `books.settings.change` |     2 | Final                          | `value` | The end of the use of an asset, with its loss             |
| `year_write_off.post`      | `books.entry.post`      |     2 | Final                          | `value` | The write-off of a business year that has ended           |
| `year_tax_entries.post`    | `books.entry.post`      |     2 | Final                          | `value` | The tax entries of a year end, posted or changed          |
| `books_year.close`         | `books.year.close`      |     3 | Final                          | `value` | The close of a business year, with the two figures        |
| `statement_account.add`    | `books.settings.change` |     2 | Final                          | `value` | A bank account or a card with statements                  |
| `card_holder.set`          | `books.settings.change` |     2 | Itself, with the holder before | `value` | The member whom Sous Chef asks for the receipts of a card |
| `payout_bank.set`          | `books.settings.change` |     2 | Itself, with the bank before   | `value` | The bank account that the payouts of a provider reach     |

- **A close is level 3.** A closed month and a closed year never open again, so the
  person who asked does not decide alone with a phrase: an admin or the owner answers
  the card with a press. A press on the Close sheet or on the Year sheet is that
  decision. Each other step of the table is level 2.
- **The card of a month close** shows the month, the count of the safe, the balance of
  the safe in the books after the entries of the close, a difference that posts to
  現金過不足, and the count of the entries that the close posts. The card reads the
  checks of a close with that count: when a check fails, the step gets no card but the
  refusal `month_close_checks_fail`, whose `detail.checks` says each check in words with
  its dates and no name of an account. A month that has not ended, a month that is
  closed and a close that runs are refused too.
- **The outcome of a month close** is `closed` true, or `closed` false with the codes of
  the checks that fail: the close posted its entries, a check then failed, and the
  month is open. A close whose end the books do not confirm has no outcome: it is not
  known, and a second close is safe, because each attempt posts only what the books
  lack then. The Close sheet then reads the checks of a close with the same count
  (`GET …/months/:month/close?safeCount=…&postSafeDifference=…`).
- **The card of a year close** shows the year, its last month, the net income, the
  total assets and the count of the items that the person accepts. The agent gives no
  figure: the card reads the two figures of the books, and the close runs only while
  they stand (`operation_values_changed`). The Year sheet gives the figures that it
  showed, and books that changed since refuse the close (`close_proof_mismatch`). A
  blocking item and an item that the person did not accept refuse the step with their
  keys in `detail.blocking` and `detail.open` (`year_checks_open`).
- **A new asset.** The card names the asset, its class, its cost, the first day of use,
  the rule and the write-off of the first year. A rule that the law does not allow for
  the asset is refused with the allowed rules and the write-off of the first year of
  each in `detail.allowed` (`books_asset_rule_invalid`), the largest first. The person
  chooses.
- **A new fixed entry.** The card names the kind, the contract, the payee, the amount
  and the day, or the count of the payments of a loan's schedule, the first and the
  last month, and the bank account that pays. The books refuse a schedule whose
  principal does not sum to the drop of its balance. A fixed entry with its contract
  file goes through the form of the page, which keeps its route.
- **An account is a name.** A bank account or a card has the name that the shop uses,
  and the closing day of a card. The books keep no account number. The name of an
  account, of a member and of a contract is a value with the mark `written`.
- **Not an operation:** the setup of the books (the opening balances of the grid, one
  time), the facts of a year (a person types them on the Returns sheet), a payroll
  file, a statement file and a contract file (each is a file), and the answer of the
  owner to the archive (only the owner, and the gate has no role above an admin). They
  keep their routes.

### Agents

The tools are the family `books` (`server/agent-tools/books/ledger.ts`), at the end of
their group in `workers/platform/src/agent-tools/registry.ts`.

| Tool                   | Effect  | Capability            | Role            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------- | --------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ledger_read`          | read    | `books.ledger.read`   | Admin and owner | Views `overview` (with `receiptPostLimit`), `trial_balance`, `account_ledger`, `entries`, `source`, `drafts`, `documents`, `open_items`, `fixed_entries`, `stock` (the kept stock list as CSV text and the stock entries of a month), `statement_accounts` (the bank accounts and cards, the members who may hold a card and the bank of each provider's payouts), `statement` (the lines of a bank account or card in a month with their state and entries), `open_lines` (each line with no entry and whom Sous Chef asked; an operator gets only the lines asked of them) |
| `ledger_draft_propose` | receipt | `books.entry.propose` | Operator and up | Stages an expense from a person's words as a row that waits, with `receiptFile` for a file of the message; `on_account` with `supplierId` stages a supplier's bill; `statementLineId` puts the expense on the row of a bank or card line                                                                                                                                                                                                                                                                                                                                     |
| `books_month_export`   | read    | `books.ledger.read`   | Admin and owner | The state, the counts, the totals and the file names of a month pack. It sends no file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `books_year_read`      | read    | `books.ledger.read`   | Admin and owner | The business years; the statements, the checks and the rules of one year; the assets; the list of dates; a return with its boxes that are not 0                                                                                                                                                                                                                                                                                                                                                                                                                              |

- A card of a new fixed entry, a new asset, a year close, a reversal, a limit, the
  office rule, the payouts or a payment of bills that waited before those steps became
  operations still confirms through the port `booksEntries`; the card is the key
  (`card:<draft id>`), and the entries name the person who asked as their actor.
- `ledger_draft_propose` posts nothing. The person who asked must be an operator or
  higher now. The row names the agent with the member's id as its actor. Its source is
  the file (`receipt`), else `message` with a digest of the Session, the turn and the
  call, so a call again adds no row. A file that is not a photo or a PDF of at most
  10 MB is refused, and the tool tells the agent to call again with `receiptFile` null.
- The nine capabilities are in `capability-catalogue.ts`. The policy of an Organisation
  turns each one on or off, and the agent can ask for one in the permission prompt.

### What an agent reads

An agent and the page route of a read also use the reads of FND-12 in
`areas/books/server/reads/`. They post nothing, close nothing and give no file.

| Read                      | Lowest role | What it gives                                                                                                                 |
| ------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `books_month_checks.read` | Admin       | The checks of a month close with what each one asks, its state and what is missing, and the entries that the close would post |
| `bill_suppliers.read`     | Admin       | Each supplier with its open bills (the amount, the count, the oldest date) and its lots with no bill                          |
| `books_document.read`     | Admin       | The facts of one document: the kind, the name, the arrival, the mark and the entries that it proves                           |
| `books_year_files.read`   | Admin       | The e-Tax files of a business year: the form, the version, the name, the records and the columns that a person types          |
| `books_year_facts.read`   | Admin       | The facts of a business year that a person types for the returns; `savedAt` null means that each value is a default           |
| `books_archive.read`      | Owner       | The months of the archive and the answer of the owner                                                                         |

- `ledger_read` gives the entries, the single open bills and the list of documents, and
  `books_year_read` gives the returns. The reads above do not repeat them.
- A year or a document that the books do not have answers `missing`. If the engine or the
  commerce of the shop does not answer, the read answers `unavailable`.
- `books_year_files.read` adds up at most 20,000 entries of the year and 20,000 of the
  months before it. With more entries it refuses: a part of the entries has no true sum.

### Information flow

- A read of the books (`ledger_read`, `books_month_export`, and the reads before a
  card) carries the source label `books_ledger`. Its readers are the owner and the
  admins, and it states `private` (FND-07). At a Slack channel or for a person with
  another role, the exit holds the answer (`private_source`) until an owner or an admin
  allows it.
- `ledger_draft_propose` is an effect under the label of the turn. Its sink is a
  `tool_effect` with `books.entry.propose` and the resource scope `books:ledger`. The
  capability is in `INSIDE_CAPABILITIES` of `sinks.ts`. An operation of the books
  says in its own definition where its content goes (FND-12).
  The exit check reads the label of the turn, so content that is private to one person
  stays out of the books.
- A document goes to the page as an attachment with `nosniff`. The page shows it from a
  blob, never by a direct link. The pack opens in the Portal only; the agent gets no file.

## Routes

The control routes (`server/control/routes/books.ts`) are under
`/v1/control/organisations/:id/books`. A route parses the request, checks the role and
calls one function of `server/books.ts`, `receipts.ts`, `bills.ts`, `payouts.ts`,
`fixed-entries.ts`, `month-pack.ts`, `month-stock.ts`, `month-close.ts`, `statements.ts`,
`payroll.ts` or `archive.ts`.

| Route                                                                        | Role     | Purpose                                                 |
| ---------------------------------------------------------------------------- | -------- | ------------------------------------------------------- |
| `GET`                                                                        | Admin    | The state, the chart, the months and the limit          |
| `POST /setup`                                                                | Admin    | The setup, its banks and the opening entry              |
| `GET /months/:month`                                                         | Admin    | The trial balance, the entries and the rows that wait   |
| `GET /months/:month/pack`                                                    | Admin    | The month pack                                          |
| `GET /months/:month/close`                                                   | Admin    | The checks of the month close, also for one count       |
| `GET /accounts/:code/ledger/:month`                                          | Admin    | The account ledger                                      |
| `POST /receipts`                                                             | Operator | Add a receipt                                           |
| `GET /suppliers`                                                             | Admin    | The suppliers with their open lots                      |
| `GET /open-items`                                                            | Admin    | The open lines of an account (買掛金 by default)        |
| `GET /fixed-entries`, `POST /fixed-entries` (a form)                         | Admin    | The fixed entries; a new one with its contract file     |
| `GET /years`, `GET /years/:year`                                             | Admin    | The business years; the Year sheet of one               |
| `GET /years/:year/assets`                                                    | Admin    | The Assets sheet of a business year                     |
| `GET /dates`                                                                 | Admin    | The list of dates: the next choices and returns         |
| `GET /years/:year/facts`, `POST /years/:year/facts`                          | Admin    | The facts of a year that a person types for the returns |
| `GET /years/:year/returns/consumption`, `…/corporate`, `…/local`, `…/income` | Admin    | A tax return of a year, calculated                      |
| `GET /years/:year/returns/assets`                                            | Admin    | The return of depreciable assets of the next 1 January  |
| `GET /years/:year/files`, `…/files/:key.csv`, `…/files/etax.zip`             | Admin    | The e-Tax CSV files of a year: the list, one, all       |
| `GET /paper/:key`                                                            | Admin    | The blank form of the tax office for one layout         |
| `POST /drafts/:id/confirm`, `/drafts/:id/dismiss`                            | Admin    | A row that waits, posted or set aside                   |
| `GET /documents`, `/documents/:id`, `/documents/:id/file`                    | Admin    | The search, the facts and the file of a document        |
| `GET /statement-accounts`                                                    | Admin    | The bank accounts and cards                             |
| `GET /statements/:sub/:month`, `POST /statements/:sub/:month`                | Admin    | A statement line by line; the upload of its file        |
| `POST /statement-lines/:id/receipt`                                          | Admin    | The receipt of a bank or card line                      |
| `POST /payroll`                                                              | Admin    | A payroll file: one entry for each pay run              |
| `GET /archive`, `POST /archive/release`                                      | Owner    | The archive and the owner's answer                      |
| `GET /socket`                                                                | Admin    | The socket of the room                                  |

"Admin" means an admin or the owner, and "Operator" an operator or higher.

## Rules and limits

- **Who files.** Pantry and its agents prepare the books and the returns. The person
  decides, signs and files. 税理士法 Art. 52 keeps the filing for another person and tax
  advice for a licensed tax accountant.
- **Cost of each tenant.** Books and the engine have no cron, no alarm and no poll. A
  closed day sends one message on the event queue (3 operations) and posts one entry
  of about 15 lines: for 30 closes a month about 90 queue operations and 500 rows, far
  below $0.01. The books object writes nothing on its first call when the books are
  current. An idle Organisation closes no day and writes nothing for Books. A close
  reads the disputes and the captures with no order of its window one time, through
  the indexes of the engine; it adds no cron, alarm, poll or queue. A post of the
  payouts runs only when an admin posts them or confirms the card: it reads the
  payouts of the month once and the entries of each new payout once, and writes one
  entry of 3 or 4 lines for each payout (about 30 a month) and nothing for a payout in
  the books already. A fixed entry adds no cron, alarm, poll or queue: it writes when an
  admin adds or ends one, and a post of a month (by a person, a card or the month close)
  writes one entry of 2 or 3 lines for each contract, and nothing when the month is
  posted already. The month close adds no cron, alarm, poll or queue: a person or the
  agent starts it. A refused close writes two rows of `ledger_period` (its begin and its
  stop) and no entry; a close writes the entries of the month that are not in the books
  yet and one row of `ledger_period`. A statement adds no cron, alarm, poll or queue: an
  admin uploads each file. A file writes its document, one row for each new line and
  one import, the entries and matches of its new lines (about 300 lines a month for a
  café), and nothing for a file whose lines the books have. A pay run is one entry.
  The receipt ask is one Slack call for each person and upload with lines that have
  no entry, and one D1 row for each such line, one time.
- Each write starts from a person or the agent: the setup (one D1 row; the chart and the
  opening entry in the engine), an entry, a row, a document (one R2 object and its
  rows), a new limit (one D1 row; none for the same limit) and the owner's answer (one
  D1 row). The month pack and the archive view write nothing. The month-end stock is one
  document (one R2 object and its row) and at most two entries a month, from a person;
  a second post writes nothing.
- The read of a photo is one Case and one model turn of at most 12,000 tokens, which the
  AI budget of the Organisation pays.
- The room writes 2 rows of the Organisation actor on an open and arms its sweep alarm.
  A pointer and a selection write nothing, and the sweep after the close deletes the row
  and arms no alarm (`idle-tenant-cost.test.ts`, step 8).
- A release: `pantry-ledger` deploys before the Platform. A new capability needs
  `node scripts/capability-policy-backfill-sql.mjs`. A change of a table of Books ships
  with a D1 patch in `workers/platform/scripts/`.

## The rule table of the year end

The tax rules are data in `areas/books/contract/ui/`. The fixed assets, the year close, the
list of dates and each return read them.

- `tax-rules.ts`: the shape of a row (`taxRuleSchema`), of a choice of the law
  (`taxChoiceSchema`), and `taxRuleOn`, which gives the row of a key on a date. A row has a
  value, a unit, the forms of books, its first and last day, the date that they compare
  with, a status (`law` or `announced`) and its sources.
- `tax-rules-jp-2026.ts`: the rows of Japan for a business year that starts from 1 April
  2026 to 31 March 2027, and the choices with the lowest tax first.
- The table covers one tax year. The special rate of 15% and the entertainment limit of
  ¥8M end with the business years that start to 31 March 2027. So each new tax year needs
  a new read of the sources, about 3 to 5 days each April.
- `tax-depreciation-jp.ts`: the useful lives of a bakery and a café and the depreciation
  rates. `tax-forms-jp.ts`: the forms of a small company and of a sole proprietor.
- Each row names the law article or the page of the tax office that it was read at, with
  the day. A row with the status `announced` is not law: no return may use it.
- The dates of the invoice rules are `JP_INVOICE_STATES` of `ledger-contracts`: the engine
  credits a purchase with them, and the table adds the source.
- `pnpm lint:books-tax-rules` (`areas/books/scripts/check-tax-rules.mjs`) refuses a row
  that does not fit its schema, a source that is not a page of the law or of a tax office,
  and two rows of one key that share a day.

## The year end

The engine keeps the fixed assets, the business years and the statements
([the ledger spec](../../../../services/ledger/docs/spec.md), sections 5A and 6E). Books
gives it the tax rules as data and runs the checks.

- **A business year** is its first month on the calendar of the business year (`2026-04`).
  The first year of the books can be shorter.
- **A fixed asset** (`server/assets.ts`). An admin adds an asset with its class, its dates
  and its cost. `booksAssetOptions` (`contract/ui/assets.ts`) gives the ways that the law
  allows for it, from the rule table, with the write-off of the first year of each, the
  largest first; the first one is the default, and a person can choose a later one:
  - `expense`: under ¥100,000. It adds no asset.
  - `small_company`: under the limit of the day that the shop got the asset (¥400,000 from
    1 April 2026), while the total of the year stays in ¥3,000,000 × the months of the
    year / 12. The whole cost in the year of use.
  - `three_year`: under ¥200,000, in 36 equal months (一括償却資産).
  - `declining_balance` and `straight_line`: over the life of the class. A class of
    equipment attached to a building has the straight line only.
  - `deferred`: founding and opening costs, any amount in any year.
    A sole proprietor with a blue return has the same limits of `expense`, `three_year` and
    `small_company` (所得税法施行令 第138条, 第139条; 租税特別措置法 第28条の2), and the
    straight line unless the tax office has the notice of another method.
    The server accepts only a rule of that list (`books_asset_rule_invalid`). It adds an
    account of the chart template that old books lack (`ensureAccounts`). A purchase that
    its entry booked on another account moves to the asset account with one entry, outside
    the tax, that the engine posts in the transaction of the add (`transfer` of
    `add_fixed_asset`, source `fixed_asset_transfer`; older books keep entries of the
    source `books.asset`): the purchase line keeps its tax, and a refused add moves
    nothing. A repeat of the key answers the first asset; another request under the key
    answers `fixed_asset_key_conflict` (409). A class with a life of 2 years takes the
    declining balance with the rate 1.000 and no guarantee (別表第十).
- **The write-off of a year.** The operation `year_write_off.post` posts each asset at
  its limit, or at the amount of the request when it is under the limit. The close of the last
  month of a business year posts the limit of each asset that has no entry yet (the post
  `write_off` of the month close), so a closed year always has its write-off.
- **The Year sheet** (`server/year-end.ts`): the year with what keeps it open, the
  statements of the engine, and the items of the checks (`server/year-checks.ts`). The
  Year sheet shows the statements. The Close sheet shows the items under the close
  of the month (`ui/features/books/year-close.tsx`), then **Close the year…** when the
  year has ended and each item passes or is accepted; before that it says how many
  things are left, or the day after which the year can close. The question is a dialog
  with the profit of the year and the total assets, the two figures that the close
  proves. An item
  names its check, a key, the account, the amounts and the row of the rule table. A
  blocking item is a step that the close needs or books that are wrong: an open month, a
  draft that waits, a balance on 仮払金 or 現金過不足. A person can accept each other item.
- **The year close.** The page sends the two figures of the statements that the person
  saw and the keys of the accepted items. The server runs the checks again and sends each
  check to the engine as `ok` or `todo`; the engine refuses a close with an open month, a
  draft that waits, an open check or a figure that differs. The year keeps the proof.
- **The checks** (`server/year-checks.ts`), in this order. A check that finds nothing gives
  no item. No check exists only to raise a shop's tax.
  - `months_open`, `drafts_waiting`: steps of the close; blocking.
  - `write_off_unposted`: an asset with a limit and no entry of the year. The shop may post
    less than the limit, so the person can accept it.
  - `zero_accounts`: a balance on 仮払金 or 現金過不足 at the year end; blocking.
  - `asset_limits`: a purchase of ¥100,000 or more on 消耗品費 or 雑費 that no asset names.
    Under the small-company limit the cost can stay an expense, but only an asset on the
    list gets that rule in the return.
  - `director_pay`: for each director apart (a sub-account of 役員報酬, or the counterparty
    of the entry; pay that names no one is one group), the pay of a month after the window
    of the year start differs from the regular pay. A change first paid in the first month
    after the window is an item with no effect: it is lawful when the meeting decided it in
    the window. After that month, a rise gives the part that is not deductible in each
    month; a cut and pay that starts (a new director) are items with no effect. A month
    with no pay is no change, and a later payment that holds it is no rise.
  - `entertainment`: the costs of the year pass ¥8,000,000 × the months of the year / 12.
  - `unproved_balances`: the bank balance is not in the proof of the last month's close; a
    loan balance differs from its repayment schedule.
  - `tax_categories`: a purchase category on a revenue account, a sales category on an
    expense account, a taxable category on a liability or an equity account, or a taxable
    purchase on an expense account that the chart keeps outside the tax, such as wages.
  - `loss_carry_forward`: the losses of the closed years that the law still carries.
    A check shows at most 50 items. A company gets each check; a sole proprietor gets none
    of director pay, entertainment and the loss.
- **The list of dates** (`contract/ui/tax-dates.ts`, `GET /dates`): the next dates of the
  choices that change tax and of the returns, from today on the clock of the books, each
  with its row of the rule table: the blue return application of the first year, the
  window and the notice of director pay, the choice of the consumption tax method with its
  yen effect in the books of this year, the returns of the year that ended, the two
  payments of withheld tax and the return of depreciable assets. A date on a Saturday or a
  Sunday moves to the Monday; the list does not know the public holidays. It is calculated
  on read and sends no message.
- **The facts of a year** (`server/data/year-facts.ts`, the table `books_year_facts`): what
  the books do not hold and a return needs: the interim tax that the shop declared (for a
  company, each tax as the interim return names it: the inhabitant tax on the corporate tax
  apart from the per-capita tax, the business tax apart from the special business tax), the
  staff count of a company in the 23 wards at the year end, a bad debt, a bad debt of an
  earlier year that came back, the business class of the simplified method, the taxable
  sales of the base period, the answer to the question of the special rule of a small
  invoice issuer (`unknown`, `yes`, `no`), and how the income return of a sole proprietor
  goes in. A year with no row has the defaults. A request may send one section, or some
  facts of a section (`mergeBooksYearFacts`); a section of another shape, or a name that
  is no section, answers 422. The same facts again write nothing.
- **The entries of a return.** A sum of a return counts each entry that is posted in the
  months of the year, also a reversal and the entry that it reverses
  (`readYearEntries(…, "posted")`). So a return equals the books of each month, also when a
  later year reverses an entry of a closed year. A list of a check shows the live entries.
- **The dates of a return** print in their era (元号) through one function of
  `contract/ui/tax-return.ts` (`booksEraOf`, `eraYear`, `eraMonth`, `eraDate`,
  `eraPeriod`): 令和 from 1 May 2019, 平成 from 8 January 1989, 昭和 from 25 December 1926,
  with the code of the era in the records of e-Tax. A date before 昭和 has no era: a caller
  with a date that a person typed checks `booksEraOf` first and asks for a hand entry.
- **The consumption tax return** (`contract/ui/consumption-tax.ts`, `server/returns.ts`).
  The server sums the lines of the year by tax category and by invoice state on the date
  of each entry; the calculation in the contract gives each box of 付表1-3 and 付表2-3
  (the general method) or 付表4-3 and 付表5-3 (the simplified method), 第二表 and 第一表,
  with its number on the form, its formula and its row of the rule table
  (`contract/ui/tax-return.ts`). It follows the two guides of the tax agency of November
  2026 and drops a yen fraction at each step.
  - A purchase with no qualified invoice counts by the step of the transition rule on its
    date (80%, then 70%). A purchase line with no invoice state gets the state of the one
    rule of `invoice-state.ts`. The purchases of 経過措置 from one seller count up to the
    yearly limit of the year (see "The yearly limit of 経過措置").
  - Box ③ of 第一表: when the returns of purchases take the input tax of a rate below zero
    (消費税法 第32条第2項), that rate credits nothing (付表2-3 ㉖) and the part below zero is
    added (㉗). The tax of a bad debt that came back (第39条第3項, a fact of the year) is
    added too (㉘, 付表4-3 ③). A box of 第一表 is never below zero.
  - The simplified method takes the business class of each rate from the facts of the
    year, or of a sales sub-account that the facts name. Of the rule of each class and the
    75% rules, it takes the largest credit. A 75% rule needs sales of the kinds above zero
    in all. When the returns leave nothing of the output tax (付表5-3 ④), nothing is
    credited and the tax of the returns gives the refund.
  - **The special rule of a small invoice issuer** (2割特例 and 3割特例, 平成28年改正法 附則
    第51条の2 and 第51条の3): the input tax is 80% (or 70%) of the output tax with the tax
    of the bad debts that came back, less the tax of the sales returns; the bad debts of
    the period still count in full. Its row of the rule table gives the periods: a period
    that holds a day up to 30 September 2026 (company and sole proprietor), and the years
    2027 and 2028 of a sole proprietor. In such a period the return also calculates 付表6
    with 第二表 and 第一表 of the method of the books (with G34 「8」 or G40 「1」), and lists
    both ways with their totals (`ways` of the return). The shop chooses the rule on the
    return, with no notice, so Pantry takes it when the person answered yes and its tax is
    lower; a tie keeps the method of the books. With no answer, the rule shows as
    `unconfirmed`. Taxable sales of the base period above the exempt limit close the rule.
    The comparison of the method for the next period (the list of dates) leaves the rule
    out.
  - **A part of the input tax** (消費税法 第30条第2項): when the taxable sales are under 95%
    of all sales (課税売上割合), or over ¥500,000,000 a year, the general method fills ⑲
    to ㉒ of 付表2-3 in place of ⑱. A period with no sales has the ratio 0% (the tax
    agency's questions and answers, 消費税 17/16): the shop's opening year. Each purchase
    has a use (消費税法基本通達 11-2-18), which is the use of its account: the
    purchases, packing, advertising, fees, consumables, repairs, power and rent of the
    shop, and each asset, are for the taxable sales only (11-2-10), so they count whole
    also in a year with no sales; the other costs of the business are common. The person
    changes the use of an account in the facts of the year (`purchaseUseByAccount`); the
    Returns sheet lists the accounts with their purchases when the return splits the
    input tax. Pantry calculates 個別対応方式 (㉑ = ⑲ + ⑳ × ④/⑦) and 一括比例配分方式
    (㉒ = ⑰ × ④/⑦), each column with the exact fraction and the yen dropped, and takes
    the larger credit; a tie keeps 個別対応方式. A box `方式` names the method with the
    credit of both. 一括比例配分方式 binds the periods that start less than two years
    after the first day of the first period of it in a row (第30条第5項, 11-2-21): the
    return reads the earlier years of the books in order to find that lock, only when
    its own input tax counts in part. A period of 個別対応方式 ends a run.
  - An exempt shop has no return.
  - The due date is two months after the year end for a company and 31 March of the next
    year for a sole proprietor.
  - Not built: the sum of the tax of each invoice (積上げ計算); the planned food rate of
    1%, which is not law and has no tax category in the engine; a shop that registered
    inside a period (the return counts the whole period); the sales of specified small
    assets, which leave the base of the 3割特例 from 1 April 2028; the adjustments of a
    fixed asset in a later year (㉓ to ㉕, 第33条 to 第35条); a use for one purchase in
    place of the use of its account (book such a purchase on an account of its own); a
    period of 一括比例配分方式 before the books.
- **The corporate tax return and the Tokyo return** (`contract/ui/company-return.ts`,
  `server/company-returns.ts`), for a company with capital of ¥100M or less and one place
  in the 23 wards. One calculation gives both returns, because the taxes of a year carry
  into the next year: its losses, the taxes that the provision holds, and the interim taxes
  that the returns give back. So a return is calculated from the first year of the books on.
  - 別表四 (the simplified sheet) goes from the profit of the books to the income: it adds
    the provision for the taxes of the year, a write-off above the limit, a rise of
    director pay outside the window and entertainment above the limit; it takes the
    business tax of the year before that the books paid from the provision (a part that
    the books paid as an expense is in the profit already), the interim national and Tokyo
    taxes and the withheld income tax that the returns of the year before gave back (no
    income, 法人税法 第26条), and the earlier losses.
  - The losses: a loss serves each year that starts at most 10 years after the start of its
    own year (法人税法 第57条), the oldest first. In its last year, its rest does not carry
    (別表七(一)「5」 0, 別表一「27」 without it).
  - 別表一 with its two next sheets: the first ¥8,000,000 × months / 12 of income at the
    rate of a small company (17% in place of 15% in a year with income above ¥1,000M ×
    months / 12, from the years that start on 1 April 2025), the rest at the standard rate;
    the local corporate tax; the defence special corporate tax above its basic deduction.
    An interim tax above the tax of the year comes back (「22」, 「42」, 「61」), and the totals
    of the return are then negative.
  - 別表五(一) and 五(二), 別表七(一), 別表十五, the write-off sheets 別表十六(一), (二),
    (六), (七) and (八) from the fixed assets, and the list of applied special measures.
    別表五(二) takes the payments from the provision from the books, each tax of the year
    before in the order of the form, so its provision at the year end equals the balance of
    未払法人税等. A tax that the return gives back is positive in 別表五(一)「27」 and
    「29」 until the next year receives it. 別表十六(二) box 25 is the 定率法 rate, also after
    the switch to the revised rate; in a year under 12 months, the rate of the year with the
    rate of a whole year above it.
  - 第6号様式 of Tokyo: the inhabitant tax on the corporate tax and per capita, the
    business tax in its three bands and the special business tax, each less its interim
    tax; a negative one is money back (△, and (72) the sum). Tokyo takes its excess rates
    (10.4%, and 3.75%, 5.665% and 7.48%) above ¥10M of corporate tax or ¥25M of income a
    year; the special business tax is on the tax at the standard rates. The per-capita tax
    is that of the capital (資本金等の額) and of the staff count of the facts: ¥70,000 a year
    for ¥10M or less, ¥180,000 above it, and ¥140,000 or ¥200,000 with more than 50 staff.
  - Each box has its number on the form of the tax agency for a year that ends from 1
    April 2026, or of the Tokyo form of 2025.
  - A sole proprietor and a company above the capital limit are outside the scope.
  - Not built: 別表二, 別表六(一), the account details other than the e-Tax files (next
    section), the business outline, the claim of a loss carried back, 第6号様式別表4の3 (the
    sheet of the per-capita tax) and 別表14 (the business tax at the standard rates, for a
    company at the excess rates), and the code numbers of the list of applied special
    measures, which are not read at their source.
- **The return of a sole proprietor** (`contract/ui/sole-return.ts`,
  `server/sole-returns.ts`, `GET /years/:year/returns/income`), for one calendar year
  (books whose business year starts in another month get `form_not_supported`):
  - 青色申告決算書（一般用）: the profit and loss statement (①–㊺; the free lines ㉕–㉚
    take the other expense accounts, the largest first, and 雑費 the rest), the sales and
    the purchases of each month with their reduced-rate parts, the calculation of the blue
    deduction and the balance sheet at the start and at the end. Bank interest is 利子所得,
    not business income: the balance sheet shows it in 事業主借.
  - 他勘定振替高: the part against 事業主貸 is goods that the owner took (所得税法 第39条),
    revenue in ① and in 家事消費等; the rest leaves ③ 仕入金額. It is never a free line.
  - Page 3, 減価償却費の計算, is a form of its own (`sole_blue_statements`, 3ページ, 20
    assets on each): each asset with a write-off in the year or a value at its start. 取得年月
    is the month of the purchase. ロ is the cost for 定額法 and the book value at the end of
    the last year for 定率法 (the revised cost after the switch). ハ is the rate of a whole
    year and ニ the months of use (所得税法施行令 第132条), so ホ = ロ × ハ × ニ / 12 also in
    the first year of a shop that opened in the year. An asset of 措法28の2 shows only リ,
    and the totals ホ, ト and ヌ leave it out, as the example of the guide does.
  - The balance sheet shows each fixed asset at its book value (the example of the guide):
    the write-off on 減価償却累計額 moves to the asset line of each asset; a rest that no
    asset explains stays on a free line. 元入金 is the assets less the debts at the start,
    so books that start inside a year balance with each line of their opening entry.
    事業主貸 and 事業主借 are the owner's money of the year after the opening entry;
    事業主借 also takes a change of 元入金 in the year.
  - The blue deduction comes from the way that the return goes in (the facts of the year):
    e-Tax (¥650,000), e-Tax with the approved digital books (¥750,000 from 2027), or paper
    (¥550,000 to 2026, ¥100,000 from 2027). The default is e-Tax, the lowest tax.
  - The income return: the two business boxes of 第一表 (ア and ①). The income tax needs the
    personal deductions of the owner: the person enters the values on the free return page
    of the tax office, which calculates the tax and sends the return through e-Tax.
  - The business tax of the owner as an estimate: the income before the blue deduction
    less ¥2,900,000 × the months of the business in the year / 12, at 5%. Tokyo
    calculates it from the income return.
  - A family employee (専従者給与) and an allowance are not built: the boxes are 0.
- **The return of depreciable assets** (償却資産申告書; `contract/ui/asset-return.ts`,
  `server/asset-returns.ts`, `GET /years/:year/returns/assets`), for a company and a sole
  proprietor: the assets of the first 1 January after the first day of the business year.
  That day is inside the year (`2026-04` gives 1 January 2027), or the day after the end of
  a year from January (`2026-01` also gives 1 January 2027). So each year has one return,
  and the first year of a new shop has its first return.
  - 第二十六号様式 (`local_depreciable_assets`, or `sole_depreciable_assets`): the cost of
    each kind on 1 January of the last year (イ), retired (ロ) and bought (ハ) in the last
    year, the total (ニ), the value (ホ, ヘ), the tax base (ト) and the count.
    種類別明細書 (`depreciable_assets_detail`, one form for each page of 20 rows): each
    asset on 1 January with its kind, month of purchase, cost, life and value.
  - The asset account gives the kind: 建物附属設備 is the fit-out of a tenant (構築物).
    An asset of the small-company rule is in the return. An expense under ¥100,000, an
    asset in three equal years, a deferred asset, software and a vehicle that pays the
    car tax are not.
  - The value is the one of the guide of the Tokyo tax office: the cost × A of the
    減価残存率 table for the first 1 January, then × B for each next one, to the yen, and
    at least 5% of the cost at each step, so 前年度評価額 is the value after the floor.
    The total is the fixed asset tax as an estimate: the tax base × 1.4%, and 0 under the
    exempt base (¥1,500,000, and ¥1,800,000 from 令和9年度). Tokyo sends the tax.
  - An asset whose life has no rate in the table (no life, or more than 52 years) stays in
    the return with its cost and its count; its value cells show （手で記入）, the box
    `手入力-<n>` names it, and the totals of the values and the tax say that they leave it
    out. The person enters the value, or files by the general method.
  - The month of purchase prints in its era (平成31年3月).
  - This is the return of the computer method (電算処理方式): each asset each year, so it
    needs no earlier return. With the general method, the shop hands in the rows of the
    last year only. The person marks 増加事由 (new or used). The due date is 31 January;
    the list of dates moves it to the Monday after a weekend. A shop with no asset of the
    return gets `not_needed`.
- **The tax entries of the year end** (`postYearTaxEntries`, the operation
  `year_tax_entries.post`). In this order: the consumption tax of the
  year (租税公課 against 未払消費税等; a refund as 未収入金 against 雑収入), then the
  corporate and local taxes of the year (法人税、住民税及び事業税 against 未払法人税等).
  Each entry has the source `books.year_end` and is on the last day of the year. A second
  call writes nothing when the amount is the same, and corrects the entry when the books
  changed; the key of a correction is the live entry, so a tax that goes back to an
  earlier amount corrects too. A tax of 0 takes the live entry back (memo
  決算整理の再計算（税額なし）), and a later tax posts under the next source of the entry
  (`<year>.<tax>.2`). An entry that a person reversed stays reversed. A sum of a return
  leaves out an entry and its reversal when both are in the year, so a corrected or taken
  back provision is no payment in 別表五(一) 26② and 別表五(二) 40.
- The close of the last month of a business year posts the year-end entries last: after
  the days, the payouts, the fixed entries, the stock, the statement match and the safe
  difference, it empties 現金過不足 into 雑収入 or 雑損失 (`empty_temporary_accounts` of
  the engine), then posts the write-off and the tax entries (the post `year_tax`). So the
  taxes are those of the books that the close keeps. A correction of a tax entry in the
  close keeps its reversal in the closing month.
- Only an admin and the owner reach these routes (`control/routes/books-year.ts`).

## The Returns sheet and the paper forms

The Returns sheet of the workbook
(`ui/features/books/returns-sheet.tsx`) shows each return of the business year of the
month in the order that the shop fills them: for a company the consumption tax, the
corporate tax and the Tokyo return; for a sole proprietor the consumption tax and the
income tax. A return shows its totals and its due date, then the facts of the year and
the tax entries of the year end (the six amounts of the consumption tax return show
after a yes to one question, or when one of them is stored; a no saves each as zero),
then its forms: one at a time, with a switch of the
forms, each as a grid of its boxes with the amounts that a box comes from and the source
of its rule. Under the return are, for the corporate return, the e-Tax files.

- **Ways of calculation.** When the law opens more than one way (`ways`), the consumption
  tax return lists each way with its total and whether the return uses it. The form "The
  base period and the special rule" under the facts takes the taxable sales of the base
  period (empty when the person does not know it) and, in a period of the special rule,
  the question whether the shop is taxable only because it registered as an invoice
  issuer, with the limit of the rule table in the words.
- **Print** gives one form as a plain sheet of its boxes.
- **Filled PDF** gives the blank form of the tax office with the amounts in its boxes
  (`contract/ui/tax-paper*.ts`, `ui/features/books/paper-pdf.ts`). A layout names the
  exact blank PDF and the place of each box of the return on it, measured on the scan;
  `booksPaperMarks` turns a form of the return into the text to draw. The digits are
  Helvetica; a box that the form prints with its last zeros (千円, 百円) takes the digits
  before them, and a negative amount gets the triangle or the minus that the form asks
  for. A box whose triangle (△) the form prints (別表四 44, 別表五(一) 27 and 29) takes
  the digits of a negative amount or zero.
- **No part of a value.** A form never shows a cut value. The page draws no field of a
  box when the form cannot hold its value whole: more characters than its cells (with
  one cell for the triangle of a negative amount), a group of digits of its text that no
  field takes, a positive amount in a box that prints the triangle, or an amount that
  does not end with the zeros that the form prints. Such a box, a box of kanji text and
  the era of a date are in the list of the boxes that the person writes by hand, next to
  the button.
- **The blank form.** `GET …/books/paper/<key>` (admin and owner;
  `server/paper-forms.ts`, `control/routes/books-paper.ts`) answers the PDF of the `pdfUrl`
  of one layout, and of no other address: an unknown key or a URL in the key answers 404.
  Each layout pins the SHA-256 of the PDF that its places were measured on (`pdfSha256`).
  The Worker answers only that file: a PDF with another hash is a new print of the office,
  and the route answers 502 `books_paper_changed` with the code of the form (`form`) and
  keeps nothing. The page then says that the office changed the form, and the person
  uses **Print**. The Worker keeps each measured blank for a day in the Cache API, drops a
  kept copy with another hash, follows no redirect, and answers 503 for an answer that is
  not a PDF or is over 8 MB. The fill runs in the browser with pdf-lib, which loads only
  when a person asks for a form, and reads its own output again before the download: a
  file that does not open, or that lost a page, is an error and no download.
- **The encryption of the blanks.** Each blank of the tax office opens with no password
  but is encrypted with AES-128 (the standard security handler of PDF). The fill adds its
  content with the key of the file, so a reader shows it, and keeps the protection of the
  blank (`paper-pdf-crypt.ts`). The key is checked on the smallest stream that the handler
  encrypted: not a cross-reference stream, not the metadata and not a stream with a crypt
  filter of its own. pdf-lib reads no encrypted object stream, so the fill decrypts each
  one in place: the plain stream keeps the bytes of the cipher text, and each offset of
  the blank stays true. The save writes a new cross-reference table. The blank's flags
  allow print and copy; the fill does not follow its flag against change, because the
  forms are public and the file is for print.
- **The layouts** are for the forms of a business year that ends from 1 April 2026 (the
  corporate forms of 「令和８年４月１日以後終了事業年度分」), the consumption tax forms of
  a period that ends from 1 October 2023 (第一表 and 第二表 of each method for a period
  that starts before 1 October 2026, 「令和８年９月30日以前に開始した課税期間用」; 付表1-3,
  2-3, 4-3 and 5-3, one print for each period), and 第6号様式 of Tokyo and the
  適用額明細書, whose pages name no period. Each layout names its periods (`forPeriods`),
  and a return of another period gets no **Filled PDF** for that form. A new print of the
  tax office needs a new layout. `scripts/books-paper-preview.mjs` downloads the blanks
  and names a blank whose hash changed, checks the text of the filled forms with poppler
  (`--read`), and renders them as pictures.
- **Not built:** the filled PDF of 青色申告決算書 (a sole proprietor enters the values on
  the free return page of the tax office), of the consumption tax forms of a period from
  1 October 2026, and of the return of depreciable assets.

## The e-Tax files

A company that files through e-Tax sends the
statements and the account details (勘定科目内訳明細書) as data. Books writes them as the
CSV files of the tax office (`contract/ui/etax-csv.ts`, `server/year-files.ts`,
`control/routes/books-year-files.ts`). The person loads them into e-Taxソフト (Windows) and
signs there. A read writes nothing and keeps no file. A sole proprietor gets no file.

- **The formats**, read on 14 December 2026:
  - 財務諸表 HOT010 Ver.3.0 ([the page](https://www.e-tax.nta.go.jp/hojin/gimuka/csv_jyoho4.htm),
    its record layout `csv_jyoho4_5_1.pdf`, the code lists of 2019 for 一般商工業,
    `BScode10_2019.xlsx` and `PLcode10_2019.xlsx`, and `SScode_2019.xlsx` for the
    株主資本等変動計算書). One file, `HOT010_3.0.csv`, holds the 貸借対照表, the
    損益計算書 and the 株主資本等変動計算書, each from its record A (`BS`, `PL`, `SS`):
    five fields in each record (the name, the amount, 行区分 `1` or `T`, 階層番号 from 2,
    the code of the tax office). e-Tax takes two or more files of statements only with
    one statement in each, so Books writes one file. The return of a company takes the
    three statements (法人税法施行規則 第35条 第1号 and 第2号).
  - 勘定科目内訳明細書 of the business years that end from 1 March 2024
    ([the page](https://www.e-tax.nta.go.jp/hojin/gimuka/csv_jyoho2_meisai_20240325a.htm)):
    `HOI010_4.0.csv` (預貯金等), `HOI030_4.0.csv` (売掛金・未収入金), `HOI090_5.0.csv`
    (買掛金・未払金・未払費用, 9-1), `HOI150_4.0.csv` (地代家賃, 15-1) and `HOI141_5.0.csv`
    (人件費の内訳, 14-3).
  - Each file is Shift_JIS with CRLF line ends and no header row. Text is in full-width
    characters of JIS X 0208. A character outside it becomes 「？」, and the list names it.
    The Worker builds the Shift_JIS table from `TextDecoder("shift_jis")`.
- **The statements file.** Each line of the statements is one record with the code of its
  line. 販売費及び一般管理費, 営業外収益, 営業外費用 and 特別損失 show each account: an
  account with no code goes to the `その他` code of its group. The totals of the file are
  the totals of the statements. The books hold no 法人名, so the record B is empty. A title
  (タイトル項目) is written only with an amount other than 0 under it: an empty section
  goes, with its total of 0, as the tax office deletes the unused rows of its standard
  forms. The net assets have the items of 会社計算規則 第76条: 株主資本 with 資本金, 利益剰余金
  (その他利益剰余金, then 繰越利益剰余金) and 利益剰余金合計, an account that a person added
  (a branch of 株主資本), and 株主資本合計.
- **The 株主資本等変動計算書** (会社計算規則 第96条). The engine gives the start, the change
  and the end of each equity account of the year. The file has the columns 資本金,
  繰越利益剰余金, 利益剰余金合計, 株主資本合計 and 純資産合計, each with 当期首残高, each
  change with its cause and 当期末残高; a column with no change has no 当期変動額. The books
  name two causes: 新株の発行 for a rise of 資本金, and 当期純利益 in 繰越利益剰余金. In the
  first year of the books the opening entry is in the year; its amounts are 当期首残高, and
  the list asks the person to check them (a company that starts in the year shows its
  first capital as 新株の発行). With an equity account that a person added, a fall of
  資本金, or another change of 繰越利益剰余金 (a dividend, a reserve), the file has no
  株主資本等変動計算書 and the person types it.
- **The account details.** A balance is the sum of each posted entry from the first month
  of the books to the year end, for each sub-account. The entries of the year and the
  entries before it are two reads: an entry and its reversal drop out when both are in
  one of them. A bank sub-account names the bank,
  the branch, the kind and the number with spaces between them, such as 「三井住友銀行 渋谷支店
  普通 1234567」. A supplier's row has its T-number as 登録番号. A party of ¥500,000 or
  more has its row, or the 5 largest when fewer have; the others are one row 「その他」. A
  total row ends each page. The rent is by the counterparty of the entries of the year,
  with the months of the entries as the period: a reversed rent is in no row, and a
  reversal in the year of an earlier year's rent is in the year's row, as in the trial
  balance. The pay is 役員報酬 and 給料手当 of the statements.
- **What the person types.** The list (`GET /years/:year/files`) gives the columns of each
  file that the books do not hold (for example 法人名, an address, the kind and the use of a
  rented property), and the sheets whose accounts have an amount and that Books does not
  write: the 株主資本等変動計算書 when the books cannot name a change, 仮払金, 棚卸資産,
  仮受金・預り金, 借入金及び支払利子, the rows of each director of 役員給与等, and
  雑益・雑損失.
- **Check.** The tax office's CSV check page (CSVファイルチェックコーナー) checks a file
  in a browser, also Safari on a Mac. A person runs each file through it one time before
  a release.
- The agent's `books_year_read` view `year` says that the files exist; it sends no file.

## Open work

These parts are not built:

- Gift card sales and expiries: they come with the work of gift card sales (the engine
  defers the sale of a gift card). A day with no close is in no entry.
- A reply to the receipt ask with no mention of the app: Slack starts a turn only on a
  mention.
- The read of a PDF: Pi 1.11.0 takes a text or an image part, and no file part. Also a
  smaller model for the read.
- The writers for freee, Money Forward and Yayoi and the connectors. The owner stopped
  them until a paying shop asks: the aim of Books is a shop with no accountant and no
  accounting software.
  [The import formats](../../../../services/ledger/docs/journal-import-formats.md) stay for
  that day.

[Plan 113](../../../plan-113-year-end-and-self-filing.md) holds the open work of the year
end: the planned food rate of 1%, pay, direct sending to e-Tax and the forms that Books
does not fill.

## Sources

- Plans 110 and 113, and Plan 111 for the room. Where a plan differs from the code, this
  spec follows the code.
- Engine journey: `services/ledger/tests/ledger-engine.test.ts`: the `plain` pack with
  no Pantry code, a Japanese sole proprietor on the shop's clock, the input period of a
  receipt photo with and without the office rule on a fixed clock, an erase that
  refuses each request in its middle (`output/plan-110/ledger-engine.json`), and the
  open items of 買掛金 with the document versions and the replay of the export digest
  (`output/plan-110/ledger-open-items.json`).
- E2E journeys in `workers/platform/tests/e2e/`, with their artifacts in `output/`:
  - `ledger-core.test.ts`: the setup, manual entries, the reversal and correction on the
    page and on cards, a receipt row confirmed or set aside, and the purge hold.
  - `books-operations.test.ts`: the agent posts a supplier's bill and pays the open
    bills on the owner's cards, a payment on the page while a card waits, one entry for
    one request, and the refusals of a date, an account and a lower role
    (`output/plan-200/books-operations.json`).
  - `books-month-agent.test.ts`: the gate of wave 4 of Plan 200. The agent takes a
    month from its first bill to its close on the owner's cards: the bill, its payment,
    the rent as a fixed entry, the posts of the month and the closes of two months. A
    close with a failing check gets no card, an operator answers no card, and a second
    close changes nothing (`output/plan-200/books-month-agent.json`).
  - `books-receipts.test.ts`: the Register, who paid, the mark `copy`, "No receipt", the
    document search and an expense that the agent stages.
  - `books-office-rule.test.ts`: 7 business days with no rule, the rule on the agent's
    card, its text, its first day and a new version.
  - `books-receipt-read.test.ts`: the read, the receipt limit, each check, the known shop by
    T-number, a first, a changed, a badly checked and a missing T-number, another shop's
    T-number, a T-number cleared on a confirm and corrected on a live entry, a duplicate
    after 500 entries, a date that the calendar lacks and one before the books, and the
    limit on the page and on a card.
  - `books-receipt-read-real.test.ts`: recorded answers of a real model; it runs only
    with `output/plan-110/receipt-read-real/bundle.json`.
  - `books-slack-receipt.test.ts`: a photo in Slack becomes the document of one row.
  - `books-slack-channel-exit.test.ts`: an answer that read the books waits in a public
    channel until an admin allows it.
  - `books-room.test.ts`: the room, its signals and its end at a role change.
  - `books-day-close.test.ts`: a closed day posts by itself or waits; the close through
    the agent; chargebacks and money with no order of the KOMOJU café (one day posts,
    the next waits for a lost chargeback and an order made by hand), and two KOMOJU bank
    lines of the day: the fee post of the first fails at its link call and leaves the day
    open, **Post the payouts** adds the missing links, and the second line, confirmed in
    the journal, clears the rest of the day. The engine journey
    `services/commerce/tests/shop-day-payments-journey.test.ts` proves the export rows.
  - `books-payouts.test.ts`: a Square café's closed day and its payout, which clears
    売掛金 of Square with the fee at `purchase_non_taxable`; a Square Capital payment
    that waits with `payout_type`; a second post that writes nothing; the card of the
    agent. The engine journey `services/commerce/tests/bank-payouts-journey.test.ts`
    proves the sums of each entry type.
  - `books-month-pack.test.ts`: the pack of a closed month, the waste list, the
    refusals, the agent, the archive, the delete and the purge (with the ZIP file).
  - `books-consumption-tax.test.ts` (second case): two months of a fixed rent of ¥600M
    from one landlord with no T-number count ¥1B, the limit, in box ⑪B of the return.
  - `books-purchases.test.ts`: bills from the Inbox of a linked sender and none of
    another sender, the stored bytes, the read of a bill photo (a printed T-number that
    the directory lacks, a long reason), the lot cost, the ¥100M limit of 経過措置 with a
    return line, a repeated bill and a repeated confirm, a non-taxable line, Pay with a
    transfer fee and the bank line that matches it (`output/plan-110/purchases.json`).
  - `books-supplier-bills.test.ts`: the T-number of a supplier, bills with each invoice
    state, the lot cost and the `changed` frame of an open Costs page, the open items,
    a payment and its reversal (`output/plan-110/supplier-bills.json`).
  - `books-month-stock.test.ts`: the stock of an ended month from the movements on both
    sides of its end, the last purchase cost of each kind, the opening entry one time, a
    second post, the refusals, `stock-value.csv` and the agent's view
    (`output/plan-110/month-stock.json`).
  - `books-paper-forms.test.ts`: each form of the worked returns on its blank, with no
    box missing, the forms of each tax period, a value too long for its cells and a
    refund in a box with a printed triangle in the hand list, a changed blank refused,
    the cache of the blank route, the refused keys, and each filled form read again with
    its cross-reference offsets checked byte by byte (`output/plan-113/paper/`).
  - `books-sole-return.test.ts`: the blue return statements of a sole proprietor, the
    blue deduction of e-Tax and of paper, and the balance sheet that balances
    (`output/plan-113/books-sole-return.json`).
  - The engine journey `services/ledger/tests/ledger-random-commands.test.ts`: about
    10,000 random commands against a model.
  - `books-etax-files.test.ts`: the e-Tax files of a closed year with two bank accounts,
    supplier bills, 未払金 of a card and a member, rent with a corrected and a reversed
    entry, and pay: the field counts and the codes, a title only over an amount, the net
    assets and the 株主資本等変動計算書, Shift_JIS and CRLF, the totals of the statements,
    the ZIP file, a refused operator, and a rent reversed after the year close in the
    next year's sheet (`output/plan-113/etax/`).
