# Books — area guide

The books of the shop in the ledger engine: the Pantry adapter of [Plan
110](../../docs/plan-110-daily-close-and-accountant-pack.md). Read [the root
guide](../../AGENTS.md) first; this file adds only what is particular to this area.

- **Specs:** [BKS-01](../../docs/specs/areas/books/01-books.md) describes what this area does.
  The engine's API is [the ledger spec](../../services/ledger/docs/spec.md);
  `pnpm lint:ledger-spec` keeps its route table equal to the contract.
- **Packages:** `@kiji-kinetics/area-books` (`server/` for the Worker, `ui/` for the Portal) and
  `@kiji-kinetics/area-books-contract` (`contract/`). The engine is `services/ledger` (the Worker
  `pantry-ledger`) with `@kiji-kinetics/ledger-contracts` and `@kiji-kinetics/ledger-client`.
- **Operations** (`server/operations/`, FND-12): the postings of each day. The Books page
  and the agent run the same definition: `ledger_entry.post`, `ledger_entry.reverse`,
  `ledger_entry.correct`, `no_receipt_expense.post`, `books_bill.post`, `books_bill.pay`,
  `provider_fee.post`, `books_payouts.post`, `month_stock.post`,
  `ledger_receipt_limit.set` and `ledger_office_rule.adopt`. Each one is level 2: the
  admin or the owner who asked answers one card, and nothing posts before the answer.
  `parts.ts` holds what they share: the books of a step, the refusals with the words of
  `contract/ui/refusals.ts`, the lines of an entry, the facts of a card and the key of
  an engine command. A new posting is an operation there, with its sentence for each
  refusal in both languages. BKS-01, "The operations of the postings", has the rules.
  The periods, the assets and the accounts are operations too (`fixed-entries.ts`,
  `month-close.ts`, `assets.ts`, `year.ts`, `accounts.ts`): `books_fixed_entry.add` and
  `.end`, `month_fixed_entries.post`, `books_month.close`, `books_asset.add` and
  `.retire`, `year_write_off.post`, `year_tax_entries.post`, `books_year.close`,
  `statement_account.add`, `card_holder.set` and `payout_bank.set`. The two closes are
  level 3: an admin or the owner answers the card with a press. BKS-01, "The operations
  of the periods, the assets and the accounts", has the rules.
- **Agent tool family** (`server/agent-tools/books/`): `ledger_read`,
  `ledger_draft_propose` (an expense from a person's words, with the photo or the PDF of the
  message when one is the receipt, as a row that waits; capability
  `books.entry.propose`, operator and up). A card's change reaches
  Books through the port `booksEntries` of the contract, which the Worker wires. A new capability needs
  `node scripts/capability-policy-backfill-sql.mjs` on each regional database before the release.
  `ledger_read` view `drafts` lists the rows that wait; a person confirms them on the page.
  View `open_lines` lists the bank and card lines with no entry; an operator (granted
  `books.ledger.read`) reads only the lines that Sous Chef asked them about, and stages
  only on those. View
  `documents` searches the receipts and bills by date, amount and counterparty.
  `books_month_export` (phase 4) answers what the pack of a month holds, with the capability of
  `ledger_read`; it sends no file, and the pack downloads on the Books page only.
  `ledger_read` view `fixed_entries` lists the fixed entries, and view
  `statement_accounts` the bank accounts and cards with the members who may hold a card.
- **Server modules:** `server/books.ts` (setup, months, manual entries, reversals, corrections),
  `server/receipts.ts` (Add a receipt with who paid, the rows that wait, "No receipt", the
  document search), `server/receipt-read.ts` (the one-time read of a receipt photo: its
  instructions, its answer, the fill of the row and the rule of D4 that posts it, under the
  limit that `books_binding` keeps; see "The checks of a read" below) and
  `server/ledger-scope.ts` (the client of the books, the refusals and `ensureSubAccount`).
  `server/bills.ts` keeps the suppliers' bills on account (phase 3): 買掛金 of
  `supplier-<id>`, the bill with no file, the lots through the port `booksBillLots`
  (Kitchen's `writeBillLotCosts`), the suppliers through the port `booksSuppliers`, and
  the open items, and **Pay** (`payBills`, the operation `books_bill.pay`), whose 買掛金 line
  clears each bill. `server/inbox-bills.ts` stages a supplier's bill from the Inbox
  (電子取引) as a row that waits: the Inbox reaches it only through the port
  `booksInboxBills` of `contract/server/inbox-bills.ts`, which the Worker wires. A
  bill of a supplier that the mail names from a sender with no link has the reason
  `unlinkedSenderReason`; its confirm needs `supplierChecked`.
  `server/invoice-state.ts` is the one rule of the invoice state of a purchase
  (`purchaseLines`, for each path that posts one), with the dates of the pack, and the
  yearly limit of 経過措置 for one seller (the row of the rule table).
  `allEntries` of `ledger-scope.ts` reads a list of entries to its last page.
  `server/office-rule.ts` keeps the office rule (事務処理規程) as a text document of the
  kind `office_rule`; `contract/ui/office-rule.ts` writes its text for the server and the
  drawer of the Documents sheet, so both show the same words.
  `server/day-close.ts` posts a day that the shop closed (phase 2): the event queue gives
  the close id (`books.day_close.v1` of `contract/server/day-close-queue.ts`, through the
  port `booksDayCloseIntake`), Books reads the close through the port `booksShopDayClose`
  (Commerce's `readShopDayClose`), and the closes before the first day in the books
  through `booksShopDayCloses` (`readShopDayCloses`), and posts one entry with the source
  `pantry.day_close`, or a row that waits with the codes of `booksReason("day_close", …)`. `server/actors/` holds
  the two actor parts of the read: the Organisation actor starts it after **Add a receipt**
  (`receipt-read.ts`), and the Session runs the turn (`receipt-read-turn.ts`).
  `server/payouts.ts` posts the Square payouts of a month (phase 3): the port
  `booksBankPayouts` (Commerce's `readBankPayoutEntries`) gives each payout with the sums
  of its entries, and each payout is one entry with the source `payout`, or a row that
  waits with the codes of `booksReason("payout", …)`. `server/paid-days.ts` clears the
  売掛金 of the closed days that a payout pays (`clearPaidDays`): each post of a Square
  payout or of a KOMOJU or GMO bank line runs it, and **Post the payouts** and the month
  close run it for the month's payouts (`clearMonthPayouts`) to add a missing link. `server/fixed-entries.ts` keeps the fixed entries (phase 6): rent,
  insurance, a subscription or a loan with its schedule CSV (`contract/ui/fixed-entries.ts`
  reads the CSV and names the account of each kind); the engine posts one entry for each
  contract of a month, and the month close calls `postMonthFixedEntries`.
  `server/month-close.ts` closes a month (phase 7): `begin_close`, the checks on the plan
  of the entries (the shop days through the port `booksShopDays`, Commerce's
  `readMonthShopDays`), `stop_close` when one fails, else the entries of the close (the
  days with no entry, the payouts, the fixed entries, the stock, the safe) and
  `finish_close` with the proof. The Close sheet is `ui/features/books/close-sheet.tsx`.
  `server/statements.ts` keeps the bank accounts and cards with statements and their
  files (phase 7, part 2): `server/statement-files.ts` reads a CSV file (UTF-8 or
  Shift_JIS) and the payroll file, `server/statement-match.ts` matches each new line by
  its rules (an entry in the books, a fixed entry at the close, a supplier payment with
  its fee, a card bill, cash between the safe and the bank, a KOMOJU or GMO payout),
  and a line with no entry is a row whose source is the line (`statement_line`).
  `server/receipt-ask.ts` asks for the receipt of each such line one time after an
  upload: the holder of a card (`books_card_holder`) in the app's Slack direct message,
  else the operations channel; the admins for a bank line. The send is the port
  `memberMessages` (`foundation/conversation/member-message.ts`), and a mark in
  `books_receipt_ask` after the send stops a second question.
  `server/payroll.ts` posts one entry for each pay run of a payroll file. The month
  close checks each account against its statement and matches the lines again after
  its posts.
  `server/providers.ts` names a
  provider's sub-accounts of 売掛金 and 支払手数料 for the day close and the payouts.
  `server/month-pack.ts` streams the ZIP file of a month (phase 4): the engine's CSV files
  (`read_month_pack`), `waste.csv` through the port `booksWasteList` (Kitchen's
  `readKitchenWasteList`, which the Worker wires), `stock-value.csv` (the kept stock list)
  and each document, checked against its size and SHA-256. `server/month-stock.ts` posts
  the stock of a month that has ended (phase 3): the port `booksStockValue` (Kitchen's
  `readKitchenStockValue`) gives the stock at the month end, Books keeps it as a document
  of the kind `stock_list` and posts the steps `opening`, `take_out` and `closing` with the
  source `pantry.stock` (the operation `month_stock.post`, the button of the month on
  the page, `ledger_read` view `stock`). `server/pack-labels.ts` holds the words that the
  waste list and the stock list share. `server/archive.ts` is the archive for the owner of an archived Organisation
  and the owner's answer (`books_binding.archive_release`), which releases the purge and the
  delete (`organisationBooksHoldPurge` of the contract).
- **Portal feature** (`ui/features/books/`): the Books page, a workbook of one month on the shared
  `SheetGrid`: the Journal sheet (new entries and edits are rows of the grid) and the Accounts
  sheet (the trial balance and the ledger of one account). The setup types the opening balances
  in the same grid. The rows that wait (engine drafts, such as a receipt from **Add a receipt**)
  are tinted rows on top of the journal with Confirm and "Not for the shop"; a document shows in
  a band above the sheet (`document-band.tsx`). The band of **Add a receipt** asks who paid and
  has "No receipt" (`receipt-forms.tsx`). The Documents sheet (`documents-sheet.tsx`) searches
  every document; each cell has a `data-sheet-key` of its document and column (Plan 111).
- **The room of the page** (Plan 111, FND-10): the people who have the Books open see each
  other. `server/actors/books-collaboration-rooms.ts` holds one `PresenceRoom` of the kind
  `books` for each Organisation, in the Organisation actor; only an admin and the owner get a
  socket (`/books/socket`). It stores nothing. The selection is `{ sheet, cellKey, editing }`:
  `sheet` is the month and the sheet (`2026-12/journal`), a journal cell key is
  `entry:<id>:<line>:<column>` or `draft:<id>:<line>:<column>` (a new entry has none), and
  `editing` is `entry:<id>`, `draft:<id>`, `"new"` or null. Each other person's cell shows a
  mark, and an entry that another person edits shows "Aiko edits this entry": a warning, not a
  lock. The protocol is `contract/ui/books-room.ts` (`books_room.v1`); the page's part is
  `ui/features/books/books-presence.tsx`.
- **Live data.** After each change that the engine accepts, `boundLedger` tells the room the
  month (`BooksScope.changed`), and the room sends `changed` to each open page. A page waits
  300 ms for more frames, then reads the month once; it also reads once after each reopen of
  its socket. The route, the agent tools, the agent's confirmed card (`booksEntries`) and
  the receipt read all give `changed`. A new limit of D4 gives `changed` with no month, so
  that each band shows it; the same limit again gives nothing. A save that another person's change refused reads the
  month again and names that person; the typed row stays.
- **The Register** shows **Add a receipt** (`register-receipt.tsx`) for an operator. Café imports
  no Books file: the Portal surface gives the part to the Register's `headingActions` slot.
- **The rule table** (Plan 113, phase 1): `contract/ui/tax-rules.ts` (the shape and
  `taxRuleOn`), `tax-rules-jp-2026.ts` (the rows and the choices of Japan),
  `tax-depreciation-jp.ts` and `tax-forms-jp.ts`. A rate, a limit or a date of a tax rule is
  a row there with its source, never a number in the code. Read a new row at the law
  (e-Gov) or at the tax office, not at a secondary page, and run `pnpm lint:books-tax-rules`.
- **The year end** (Plan 113, phase 2): `server/assets.ts` (the fixed assets, the choice of
  the write-off rule from `contract/ui/assets.ts`, the write-off of a year),
  `server/year-end.ts` (the Year sheet and the year close), `server/year-checks.ts` (the
  checks) and `server/control/routes/books-year.ts` (the routes under `…/books/years` and
  `…/books/assets`). The engine keeps the assets, the years and the statements; Books
  holds each tax rule as a row of the rule table and gives the engine terms, never a rule.
  The close of the last month of a business year posts the write-off of the year.
  The tax checks, the list of dates (`contract/ui/tax-dates.ts`) and the consumption tax
  return (`contract/ui/consumption-tax.ts`, `server/returns.ts`, the facts in the table
  `books_year_facts`) are phases 3 and 4. A return is a calculation on read: forms with
  boxes (`contract/ui/tax-return.ts`), each with its number on the form of the tax office.
  The expected numbers of a return journey come from a worked example of the tax agency.
  The agent's read of the year end is `books_year_read`
  (`server/agent-tools/books/year-end.ts`, with its handler in
  `year-end-turn-services.ts`); a new asset and the year close are operations.
  The Portal sheets are `ui/features/books/assets-sheet.tsx` and `year-sheet.tsx`.
- **The returns** (Plan 113, phases 5 to 9): the corporate and Tokyo returns
  (`contract/ui/company-return.ts`, `server/company-returns.ts`, with the tax entries of the
  year end), the return of a sole proprietor (`contract/ui/sole-return.ts`,
  `server/sole-returns.ts`) and the return of depreciable assets (`contract/ui/asset-return.ts`,
  `server/asset-returns.ts`). A sum of a return reads `readYearEntries(…, "posted")`: each
  entry posted in the months, also a reversal; a check lists the `live` entries.
  `bindBooksYear` (`server/year-books.ts`) reads the books, their state and one business year.
  The Returns sheet is `ui/features/books/returns-sheet.tsx`. The paper route: the layouts
  of the blank forms (`contract/ui/tax-paper*.ts`, the place of each box, measured on the
  scan), the blank route `GET …/books/paper/<key>` (`server/paper-forms.ts`, only the
  `pdfUrl` of a layout) and the fill in the browser (`ui/features/books/paper-pdf.ts`, with
  pdf-lib). The e-Tax CSV files are `contract/ui/etax-csv.ts` and `server/year-files.ts`.
  The agent reads each return with `books_year_read` view `return_*`.
- **Files, tables and public files:** `node scripts/check-layers.mjs --areas books`, or
  [the layers page](../../docs/layers.md).

## Rules of the layers

- This area imports the foundation, the ledger packages and the contract package of another
  area. It imports no surface and no file of another area. `pnpm lint:layers` refuses a new
  crossing.
- Another area or a surface reaches this area through `contract/`. The confirmation of an agent's
  reversal reaches Books through the port `booksEntries`, which the Worker wires.
- Books owns five D1 tables: `books_binding` (the books id of an Organisation),
  `books_card_holder`, `books_receipt_ask` (the receipt ask), `books_payout_bank` (the
  bank account of each provider's payouts) and `books_year_facts` (the
  facts of a business year that a person types for the tax returns). The books themselves
  are in the engine; Books keeps no copy of an entry.

## Particular to this area

- **The engine is generic.** Pantry is one app of the engine. No Pantry, bakery or shop record
  goes into the engine; an entry names its source by a kind and an id. A country's chart, tax
  categories and file formats are a pack of the engine (`services/ledger/src/packs`); the
  Japan chart template is in `ledger-contracts`, because Pantry posts to its account codes.
- **An entry never changes.** A correction is a reversal and a new entry that replaces the
  first. The engine's triggers refuse an `UPDATE` and a `DELETE` of a posted row. "Save changes"
  on the page and a confirmed correction card send both steps through `correctLedgerEntry`; each
  step has its key in the engine, so a repeat after a failure between them posts each step once.
- **No stored status.** The status of an entry is `ledgerEntryStatus` of `ledger-contracts`
  (`live`, `reversal`, `reversed`, `replaced`). Books never keeps a copy of it, nor a status
  that compares Pantry with the engine: one read derives that each time (Plan 110, 1A).
- **The token.** Pantry's app token on a set of books comes from the operator token
  `LEDGER_SERVICE_TOKEN` and the Organisation (`organisationLedger`); Pantry stores no token.
- **Each change has a key.** An operation makes the key of its engine command from the
  key of its call (`ledgerKey` of `server/operations/parts.ts`): the source of a manual
  entry, the request key of a reversal. A card from before the operations sends
  `card:<draft id>`. The
  engine answers a repeat with the first result and refuses a different request under the key
  (Plan 110, 1A point 7), so Books needs no second read after a refusal. A receipt's file is the
  source of its row (`receipt`/document id), and a confirm carries the version of the row that the
  page showed (`decision_stale` when it changed).
- **The file of a document** goes to the page as an attachment with no sniffing; the page shows it
  from a blob (`controlFile`), never by a direct link. Add a receipt takes a JPEG, PNG, WebP or
  PDF of at most 10 MB.
- **The end of the books.** The purge of an Organisation erases its books in the engine before
  the D1 erase (`eraseOrganisationBooks`). Until the archive of phase 4, the purge does not
  start for books that are set up (`organisationBooksHoldPurge`): they are legal records.
- **Time.** The engine reads today and the end of a month on the clock of the pack's time zone
  (`Asia/Tokyo`), not of UTC. An edit of an entry is one engine call (`correct_entry`), so a
  refused replacement leaves the entry live and its documents carry over.
- **Only an admin and the owner** read the books, on the page and through the agent. An
  operator may only add a receipt (`POST …/books/receipts`, the Register route); the answer is
  the row of their own file.
- **Who paid** names the credit line: the drawer is 仮払金 (the day close clears it), a card of
  the shop is 未払金 (the card that the person names, else its one card sub-account, else
  none), and a member's own money is 未払金 of
  a person sub-account `member-<user id>` that the first payment adds, or 役員借入金 (company)
  or 事業主借 (sole proprietor) for the owner.
- **The checks of a read.** A receipt that Sous Chef read posts with no person only when each
  field is read, the member said who paid, the total is under the limit, and four checks
  hold. The shop is known: an earlier live entry found by the T-number that the model read,
  then by the exact name, gives the account; the entries of the T-number must name the
  same shop (`registration_shop`). The tax that the receipt prints for each rate
  fits the amount within 1 yen, and the lines sum to the total. The date is not after today
  and not more than 60 days before it, on the clock of the books (`timeZone` of the books
  state, `ledgerLocalDate`). No other live entry or waiting row has the same shop, date and
  total. A row that waits names the failed checks in its reason
  (`booksReason("receipt", …)` of the contract: `tax`, `amounts`, `date`, `before_books`,
  `duplicate`, `lookup` and the `registration_*` checks), and the page shows a sentence
  for each in English or Japanese. A failed read of the engine fails its check, and a
  field that the engine would refuse drops while the rest of the read stays. The entry
  and the row keep the T-number (`registrationNumber`); a person corrects or clears it
  on the confirm, on an edit and on a manual entry. A supplier's bill keeps the
  T-number of the Supplier Directory. A failed read leaves the row as it was.
- **A large month.** The Books page reads at most 5,000 entries of a month;
  `entriesTruncated` of the month view says that more exist, and the journal says so.
- **"No receipt"** posts an expense with no document, keyed by the request: the payee is the
  counterparty, the purpose the memo. A purchase line takes 少額特例 under ¥10,000 with tax, else
  控除不可. Books never warns about tax on the page (owner rule).
- **The mark `copy`** of a receipt photo comes from the engine (the pack's scanner rule); it
  never stops a post. With no office rule, the input period is about 7 business days; the
  business cycle (about 2 months) counts only for an entry from the rule's first day.
